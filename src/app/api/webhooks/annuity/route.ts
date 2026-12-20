import { randomUUID } from "node:crypto";
import { after, type NextRequest } from "next/server";
import { annuityEventSchema } from "@/server/annuity/events";
import { getContainer } from "@/server/container";
import { UnauthenticatedError, UnavailableError, ValidationError } from "@/server/domain/errors";
import { serverEnv } from "@/server/env";
import { errorResponse, json, toIssues } from "@/server/http/api-route";
import { verifyWebhook } from "@/server/http/webhook-signature";
import { logger } from "@/server/logger";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Events from the annuity platform. Server to server, so there is no session: the signature is the
 * authentication, and it is checked on the raw bytes before anything is parsed.
 *
 * 200 saved, or already saved · 401 bad signature · 422 invalid, do not retry · 5xx try again
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const log = logger.child({ requestId, path: request.nextUrl.pathname });
  try {
    const secret = serverEnv().ANNUITY_WEBHOOK_SECRET;
    // 503 and not 401, so the sender keeps the event until we are configured.
    if (!secret) throw new UnavailableError("This webhook is not configured.");

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
      throw new ValidationError([{ path: "body", message: "Request body is too large." }]);
    }
    const body = Buffer.from(await request.arrayBuffer());
    const verified = verifyWebhook({
      secret,
      timestamp: request.headers.get("x-lifecore-timestamp"),
      signature: request.headers.get("x-lifecore-signature"),
      body,
      now: new Date(),
    });
    if (!verified) throw new UnauthenticatedError("Invalid signature.");

    const parsed = annuityEventSchema.safeParse(parseJson(body));
    if (!parsed.success) throw new ValidationError(toIssues(parsed.error));
    const event = parsed.data;

    const { annuityEvents } = getContainer().services;
    const { duplicate } = await annuityEvents.receive(event);
    log.info({ eventId: event.id, type: event.type, policyId: event.policyId, duplicate }, "event received");
    after(() => annuityEvents.fetchMissingDetails());
    return json({ data: { received: true, duplicate } }, 200, requestId);
  } catch (err) {
    return errorResponse(err, requestId, log);
  }
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new ValidationError([{ path: "body", message: "Malformed JSON." }]);
  }
}
