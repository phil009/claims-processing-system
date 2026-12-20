import { idParamsSchema } from "@/lib/validation/claims";
import { STAFF_ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Staff only: ask the annuity platform again for names that are still missing. */
export const POST = apiRoute({
  roles: STAFF_ROLES,
  params: idParamsSchema,
  handler: ({ actor, params, services }) => services.annuityEvents.retryDetailsForClaim(actor, params.id),
});
