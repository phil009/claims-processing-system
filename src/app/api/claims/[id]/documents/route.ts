import { claimIdParamsSchema, infoResponseSchema } from "@/lib/validation/claims";
import { apiRoute } from "@/server/http/api-route";

/** Answer a request for more information. Puts the claim back under review. */
export const POST = apiRoute({
  roles: ["CLAIMANT"],
  params: claimIdParamsSchema,
  body: infoResponseSchema,
  bodyFormat: "multipart",
  handler: ({ actor, params, body, services }) =>
    services.claimFiling.respondToInfoRequest(actor, params.id, body),
});
