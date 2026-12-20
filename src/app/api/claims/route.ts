import { claimListQuerySchema, fileClaimSchema } from "@/lib/validation/claims";
import { ROLES } from "@/server/domain/actor";
import { apiRoute } from "@/server/http/api-route";

/** Claims visible to the caller: claimants see their own, officers their assigned, admins all. */
export const GET = apiRoute({
  roles: ROLES,
  query: claimListQuerySchema,
  handler: ({ actor, query, services }) => services.claimQueries.listClaims(actor, query),
});

/** File a claim, with a death certificate and ID. May come back already REJECTED, with a reason. */
export const POST = apiRoute({
  roles: ["CLAIMANT"],
  body: fileClaimSchema,
  bodyFormat: "multipart",
  successStatus: 201,
  handler: ({ actor, body, services }) => services.claimFiling.fileClaim(actor, body),
});
