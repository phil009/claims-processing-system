import { apiRoute } from "@/server/http/api-route";

/** Admin only: claims by status, and how long decisions take. */
export const GET = apiRoute({
  roles: ["ADMIN"],
  handler: ({ actor, services }) => services.metrics.get(actor),
});
