import { idParamsSchema } from "@/lib/validation/claims";
import { STAFF_ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Staff only: the policy, settlement figures, beneficiaries and amount payable. */
export const GET = apiRoute({
  roles: STAFF_ROLES,
  params: idParamsSchema,
  handler: ({ actor, params, services }) => services.claimReview.getReview(actor, params.id),
});
