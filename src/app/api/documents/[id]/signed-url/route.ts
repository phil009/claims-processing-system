import { idParamsSchema } from "@/lib/validation/claims";
import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** A 60-second link to one document, if its claim is in the caller's scope. */
export const GET = apiRoute({
  roles: ROLES,
  params: idParamsSchema,
  handler: ({ actor, params, services }) => services.documents.getLink(actor, params.id),
});
