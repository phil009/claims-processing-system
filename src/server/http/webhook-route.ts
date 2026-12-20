import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { z } from "zod";
import { UnauthenticatedError, UnavailableError, ValidationError } from "../domain/errors";
import { logger } from "../logger";
import { errorResponse, json, toIssues } from "./api-route";
import { verifyWebhook } from "./webhook-signature";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Wraps a webhook: server to server, so there is no session. The signature is the authentication, and
 * it is checked on the raw bytes before anything is parsed.
 *
 * 200 saved, or already saved · 401 bad signature · 422 invalid, do not retry · 5xx try again
 */
export function webhookRoute<E extends { id: string; type: string }>(config: {
  /** Read per request. Until it is set, the webhook refuses everything. */
  secret: () => string | undefined;
  /** Headers are `<prefix>-timestamp` and `<prefix>-signature`. */
  headerPrefix: string;
  schema: z.ZodType<E>;
  receive: (event: E) => Promise<{ duplicate: boolean }>;
}) {
  return async function POST(request: NextRequest): Promise<Response> {
    const requestId = randomUUID();
    const log = logger.child({ requestId, path: request.nextUrl.pathname });
    try {
      const secret = config.secret();
      // 503 and not 401, so the sender keeps the event until we are configured.
      if (!secret) throw new UnavailableError("This webhook is not configured.");

      if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
        throw new ValidationError([{ path: "body", message: "Request body is too large." }]);
      }
      const body = Buffer.from(await request.arrayBuffer());
      const verified = verifyWebhook({
        secret,
        timestamp: request.headers.get(`${config.headerPrefix}-timestamp`),
        signature: request.headers.get(`${config.headerPrefix}-signature`),
        body,
        now: new Date(),
      });
      if (!verified) throw new UnauthenticatedError("Invalid signature.");

      const parsed = config.schema.safeParse(parseJson(body));
      if (!parsed.success) throw new ValidationError(toIssues(parsed.error));
      const event = parsed.data;

      const { duplicate } = await config.receive(event);
      log.info({ eventId: event.id, type: event.type, duplicate }, "event received");
      return json({ data: { received: true, duplicate } }, 200, requestId);
    } catch (err) {
      return errorResponse(err, requestId, log);
    }
  };
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new ValidationError([{ path: "body", message: "Malformed JSON." }]);
  }
}
