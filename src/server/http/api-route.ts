import "server-only";
import { randomUUID } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "../domain/access-policy";
import type { Role, UserActor } from "../domain/actor";
import { DomainError, ForbiddenError, ValidationError, type ValidationIssue } from "../domain/errors";
import { getCurrentActor } from "../auth/session";
import { getContainer, type Services } from "../container";
import { logger } from "../logger";

const MAX_JSON_BODY_BYTES = 64 * 1024;
const MAX_MULTIPART_BODY_BYTES = 16 * 1024 * 1024; // three 5 MB files and the form around them

type Schema = z.ZodType;
type Infer<S> = S extends Schema ? z.infer<S> : undefined;

export interface ApiContext<P, Q, B> {
  actor: UserActor;
  params: P;
  query: Q;
  body: B;
  requestId: string;
  request: NextRequest;
  services: Services;
}

export interface ApiRouteConfig<PS, QS, BS> {
  /** Roles allowed to call this route. Required: there is no "any role" default to forget. */
  roles: readonly Role[];
  params?: PS;
  query?: QS;
  body?: BS;
  /** How the body is sent. Defaults to JSON; use multipart for file uploads. */
  bodyFormat?: "json" | "multipart";
  successStatus?: number;
  handler: (ctx: ApiContext<Infer<PS>, Infer<QS>, Infer<BS>>) => Promise<unknown>;
}

type RouteContext = { params: Promise<Record<string, string | string[] | undefined>> };

/**
 * Wraps every authenticated JSON route handler:
 *   request id → origin check (mutations) → authenticate → role check → validate params/query/body
 *   → handler (which calls a service) → JSON envelope, or a mapped error.
 *
 * Services re-check authorization themselves; the role list here is a first, cheap gate, not the
 * only one.
 */
export function apiRoute<
  PS extends Schema | undefined = undefined,
  QS extends Schema | undefined = undefined,
  BS extends Schema | undefined = undefined,
>(config: ApiRouteConfig<PS, QS, BS>) {
  return async function handle(request: NextRequest, context: RouteContext): Promise<Response> {
    const requestId = request.headers.get("x-request-id") ?? randomUUID();
    const log = logger.child({ requestId, method: request.method, path: request.nextUrl.pathname });

    const isMutation = request.method !== "GET" && request.method !== "HEAD";
    try {
      if (isMutation) assertSameOrigin(request);

      const read = config.bodyFormat === "multipart" ? readMultipart : readJson;
      const actor = requireRole(await getCurrentActor(), config.roles);

      const params = parse(config.params, await context.params, "params");
      const query = parse(config.query, Object.fromEntries(request.nextUrl.searchParams), "query");
      const body = config.body ? parse(config.body, await read(request), "body") : undefined;

      const services = getContainer().services;
      const result = await config.handler({
        actor,
        params: params as Infer<PS>,
        query: query as Infer<QS>,
        body: body as Infer<BS>,
        requestId,
        request,
        services,
      });
      // Any change may have left a notification. Here, so that no route can forget.
      if (isMutation && services.notifications.emailEnabled) after(() => services.notifications.sendEmails());

      log.info({ actorId: actor.id, status: config.successStatus ?? 200 }, "request handled");
      return json({ data: result ?? null }, config.successStatus ?? 200, requestId);
    } catch (err) {
      return errorResponse(err, requestId, log);
    }
  };
}

function parse(schema: Schema | undefined, input: unknown, location: string): unknown {
  if (!schema) return undefined;
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(toIssues(result.error, location));
  }
  return result.data;
}

export function toIssues(error: z.ZodError, location?: string): ValidationIssue[] {
  // Paths and messages only. Zod issues can carry the received input, which may be personal data.
  return error.issues.map((i) => ({
    path: [location, ...i.path.map(String)].filter(Boolean).join("."),
    message: i.message,
  }));
}

async function readJson(request: NextRequest): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new ValidationError([{ path: "body", message: "Content-Type must be application/json." }]);
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_JSON_BODY_BYTES) {
    throw new ValidationError([{ path: "body", message: "Request body is too large." }]);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError([{ path: "body", message: "Malformed JSON." }]);
  }
}

async function readMultipart(request: NextRequest): Promise<unknown> {
  // Unlike JSON, a cross-site form can send multipart without a preflight, so Origin is mandatory here.
  if (!request.headers.get("origin")) throw new ForbiddenError("Cross-origin request rejected.");
  const invalid = (message: string) => new ValidationError([{ path: "body", message }]);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_MULTIPART_BODY_BYTES) {
    throw invalid("The upload is too large.");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalid("Malformed form data.");
  }
  const fields = new Map<string, FormDataEntryValue>();
  for (const [name, value] of form) {
    if (fields.has(name)) throw invalid("Each field may be sent only once.");
    fields.set(name, value);
  }
  return Object.fromEntries(fields);
}

/**
 * CSRF defence for cookie-authenticated mutations: a browser always sends Origin on cross-site
 * POST/PUT/PATCH/DELETE, so reject any whose Origin is not this host. (JSON-only bodies add a second
 * layer: cross-site forms cannot send application/json without a CORS preflight, which we never grant.)
 */
function assertSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser client; it still needs valid auth cookies.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError("Cross-origin request rejected.");
  }
  if (!host || originHost !== host) {
    throw new ForbiddenError("Cross-origin request rejected.");
  }
}

export function json(body: unknown, status: number, requestId: string) {
  return NextResponse.json(body, {
    status,
    headers: { "x-request-id": requestId, "cache-control": "no-store" },
  });
}

export function errorResponse(
  err: unknown,
  requestId: string,
  log: Pick<typeof logger, "warn" | "error">,
): Response {
  if (err instanceof DomainError) {
    log.warn({ code: err.code, status: err.httpStatus }, "request rejected");
    const error: Record<string, unknown> = { code: err.code, message: err.message };
    if (err instanceof ValidationError) error.issues = err.issues;
    return json({ error }, err.httpStatus, requestId);
  }
  log.error({ err }, "unhandled error");
  return json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong. Quote this reference if you contact support.",
        requestId,
      },
    },
    500,
    requestId,
  );
}
