import { markReadSchema } from "@/lib/validation/oversight";
import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Marks the caller's own notifications as read. */
export const POST = apiRoute({
  roles: ROLES,
  body: markReadSchema,
  handler: ({ actor, body, services }) => services.notifications.markRead(actor, body.upTo),
});
