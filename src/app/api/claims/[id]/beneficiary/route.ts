import { confirmBeneficiarySchema, idParamsSchema } from "@/lib/validation/claims";
import { apiRoute } from "@/server/http/api-route";

/** The assigned officer confirms which beneficiary the claimant is. */
export const POST = apiRoute({
  roles: ["CLAIMS_OFFICER"],
  params: idParamsSchema,
  body: confirmBeneficiarySchema,
  handler: ({ actor, params, body, services }) =>
    services.claimReview.confirmBeneficiary(actor, params.id, body),
});
