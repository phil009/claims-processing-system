import { after } from "next/server";
import { claimActionSchema, idParamsSchema } from "@/lib/validation/claims";
import { STAFF_ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Request information, approve, reject or close. The state machine decides who may do which. */
export const POST = apiRoute({
  roles: STAFF_ROLES,
  params: idParamsSchema,
  body: claimActionSchema,
  async handler({ actor, params, body, services }) {
    await services.claimReview.act(actor, params.id, body);
    // The payout is already saved, so nothing is lost if the provider is down or this never runs.
    if (body.action === "approve") after(() => services.payouts.sendPending());
  },
});
