import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";
import { claimIdParamsSchema } from "@/lib/validation/claims";

/** One claim, if it is in the caller's scope. Out-of-scope claims return 404, not 403. */
export const GET = apiRoute({
  roles: ROLES,
  params: claimIdParamsSchema,
  handler: ({ actor, params, services }) => services.claimQueries.getClaim(actor, params.id),
});
