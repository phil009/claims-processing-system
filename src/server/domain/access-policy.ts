import type { Role, UserActor } from "./actor";
import { ForbiddenError, UnauthenticatedError } from "./errors";

/**
 * The single source of truth for "who may see which claims".
 *
 * Claim visibility is expressed as a *scope* that repositories add to every claim query, so a claim
 * outside the caller's scope is simply never loaded. This is stronger than loading the row and then
 * checking it: a forgotten check cannot leak data, because the data was never fetched.
 */
export type ClaimScope =
  { kind: "all" } | { kind: "claimant"; claimantId: string } | { kind: "assignedOfficer"; officerId: string };

export function claimScopeFor(actor: UserActor): ClaimScope {
  switch (actor.role) {
    case "ADMIN":
      return { kind: "all" };
    case "CLAIMS_OFFICER":
      return { kind: "assignedOfficer", officerId: actor.id };
    case "CLAIMANT":
      return { kind: "claimant", claimantId: actor.id };
    default: {
      // Exhaustiveness: adding a role without deciding its scope is a compile error.
      const unreachable: never = actor.role;
      throw new ForbiddenError(`Unknown role ${String(unreachable)}`);
    }
  }
}

/** In-memory form of the same rule, for objects already loaded (e.g. inside a transaction). */
export function isClaimInScope(
  scope: ClaimScope,
  claim: { claimantId: string; assignedOfficerId: string | null },
): boolean {
  switch (scope.kind) {
    case "all":
      return true;
    case "claimant":
      return claim.claimantId === scope.claimantId;
    case "assignedOfficer":
      return claim.assignedOfficerId === scope.officerId;
  }
}

export function requireActor(actor: UserActor | null): UserActor {
  if (!actor) throw new UnauthenticatedError();
  return actor;
}

export function requireRole<R extends Role>(
  actor: UserActor | null,
  allowed: readonly R[],
): UserActor & { role: R } {
  const a = requireActor(actor);
  if (!(allowed as readonly Role[]).includes(a.role)) {
    throw new ForbiddenError();
  }
  return a as UserActor & { role: R };
}
