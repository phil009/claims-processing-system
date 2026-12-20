import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** The caller's own notifications, newest first. */
export const GET = apiRoute({
  roles: ROLES,
  handler: ({ actor, services }) => services.notifications.list(actor),
});
