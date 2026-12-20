import { claimActionSchema, idParamsSchema } from "@/lib/validation/claims";
import { STAFF_ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Request information, approve, reject or close. The state machine decides who may do which. */
export const POST = apiRoute({
  roles: STAFF_ROLES,
  params: idParamsSchema,
  body: claimActionSchema,
  handler: ({ actor, params, body, services }) => services.claimReview.act(actor, params.id, body),
});
