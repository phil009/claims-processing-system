import { apiRoute } from "@/server/http/api-route";

/** Admin only: active claims officers (for the assignment screen in Phase 3). */
export const GET = apiRoute({
  roles: ["ADMIN"],
  handler: ({ actor, services }) => services.users.listOfficers(actor),
});
