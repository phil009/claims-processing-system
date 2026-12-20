import { assignClaimSchema, idParamsSchema } from "@/lib/validation/claims";
import { apiRoute } from "@/server/http/api-route";

/** Admin only: assign a claim to an officer, or move it to another. */
export const POST = apiRoute({
  roles: ["ADMIN"],
  params: idParamsSchema,
  body: assignClaimSchema,
  handler: ({ actor, params, body, services }) => services.assignment.assign(actor, params.id, body),
});
