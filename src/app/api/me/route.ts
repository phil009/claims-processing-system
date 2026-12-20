import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** The signed-in user's identity and role. Used by the UI; never trusted by the server. */
export const GET = apiRoute({
  roles: ROLES,
  handler: async ({ actor }) => ({
    id: actor.id,
    email: actor.email,
    fullName: actor.fullName,
    role: actor.role,
  }),
});
