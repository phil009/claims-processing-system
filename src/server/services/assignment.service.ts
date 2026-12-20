import { claimScopeFor, requireRole } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import type { ClaimStatus } from "../domain/claim-state-machine";
import { ConflictError, InvalidTransitionError, NotFoundError, ValidationError } from "../domain/errors";
import type { Repositories, UnitOfWork } from "../repositories";
import { STALE_CLAIM } from "../repositories/claim.repository";
import { transitionClaim } from "./claim-transition";

export const ASSIGNABLE_STATUSES: readonly ClaimStatus[] = ["SUBMITTED", "UNDER_REVIEW", "MORE_INFO_NEEDED"];

export interface OfficerDto {
  id: string;
  fullName: string;
  /** False for a deactivated officer who still holds claims that need reassigning. */
  isActive: boolean;
  /** Claims they still have to finish. */
  workload: { underReview: number; moreInfoNeeded: number; approved: number };
}

export function createAssignmentService(deps: { repos: Repositories; uow: UnitOfWork; clock: () => Date }) {
  const { repos, uow, clock } = deps;
  return {
    async listOfficers(actor: UserActor | null): Promise<OfficerDto[]> {
      requireRole(actor, ["ADMIN"]);
      const counts = await repos.claims.countByOfficer(["UNDER_REVIEW", "MORE_INFO_NEEDED", "APPROVED"]);
      const officers = await repos.users.listOfficers(counts.map((c) => c.officerId));
      return officers.map(({ id, fullName, isActive }) => {
        const held = (status: ClaimStatus) =>
          counts.find((c) => c.officerId === id && c.status === status)?.count ?? 0;
        return {
          id,
          fullName,
          isActive,
          workload: {
            underReview: held("UNDER_REVIEW"),
            moreInfoNeeded: held("MORE_INFO_NEEDED"),
            approved: held("APPROVED"),
          },
        };
      });
    },

    /** Gives a claim to an officer. The first assignment starts the review; later ones only move it. */
    async assign(
      actorInput: UserActor | null,
      claimId: string,
      input: { officerId: string; version: number },
    ): Promise<void> {
      const actor = requireRole(actorInput, ["ADMIN"]);
      await uow(async (tx) => {
        const claim = await tx.claims.findByIdInScope(claimScopeFor(actor), claimId);
        if (!claim) throw new NotFoundError("Claim");
        if (claim.version !== input.version) throw new ConflictError(STALE_CLAIM);
        if (!ASSIGNABLE_STATUSES.includes(claim.status)) {
          throw new InvalidTransitionError("This claim has been decided, so it cannot be reassigned.");
        }
        const invalid = (message: string) => new ValidationError([{ path: "officerId", message }]);
        const officer = await tx.users.findById(input.officerId);
        if (!officer || officer.role !== "CLAIMS_OFFICER" || !officer.isActive) {
          throw invalid("Choose an active claims officer.");
        }
        if (claim.assignedOfficerId === officer.id) throw invalid("This officer already has the claim.");

        const at = clock();
        await tx.claims.update(claim, { assignedOfficerId: officer.id, assignedAt: at });
        await tx.audit.append({
          actor,
          action: "claim.assigned",
          entityType: "claim",
          entityId: claimId,
          before: { officerId: claim.assignedOfficerId },
          after: { officerId: officer.id },
        });
        if (claim.status === "SUBMITTED") {
          const updated = { ...claim, version: claim.version + 1 };
          await transitionClaim(tx, updated, { to: "UNDER_REVIEW", actor, at });
        }
      });
    },
  };
}

export type AssignmentService = ReturnType<typeof createAssignmentService>;
