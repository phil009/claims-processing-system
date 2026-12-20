import { idParamsSchema } from "@/lib/validation/claims";
import { STAFF_ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Tries an unfinished payment again. Safe to repeat: the provider pays at most once. */
export const POST = apiRoute({
  roles: STAFF_ROLES,
  params: idParamsSchema,
  handler: ({ actor, params, services }) => services.payouts.retry(actor, params.id),
});
