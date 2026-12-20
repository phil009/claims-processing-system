import { auditListQuerySchema } from "@/lib/validation/oversight";
import { apiRoute } from "@/server/http/api-route";

/** Admin only: who did what, and when. */
export const GET = apiRoute({
  roles: ["ADMIN"],
  query: auditListQuerySchema,
  handler: ({ actor, query, services }) => services.auditLog.list(actor, query),
});
