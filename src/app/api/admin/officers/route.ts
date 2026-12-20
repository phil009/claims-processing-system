import { apiRoute } from "@/server/http/api-route";

/** Admin only: claims officers and how much work each has. */
export const GET = apiRoute({
  roles: ["ADMIN"],
  handler: ({ actor, services }) => services.assignment.listOfficers(actor),
});
