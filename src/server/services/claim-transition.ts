import { actorIdOf, type Actor } from "../domain/actor";
import { assertTransition, type ClaimStatus } from "../domain/claim-state-machine";
import type { Repositories } from "../repositories";

/**
 * The one way to change a claim's status: checks the state machine, then writes the status, its
 * history row and the audit entry. Call it inside a transaction so they are saved together or not at all.
 */
export async function transitionClaim(
  repos: Repositories,
  claim: { id: string; status: ClaimStatus; version: number },
  change: { to: ClaimStatus; actor: Actor; reason?: string; at: Date },
): Promise<void> {
  const { to, actor, reason, at } = change;
  assertTransition({ from: claim.status, to, actor, reason });
  await repos.claims.changeStatus({
    id: claim.id,
    expectedVersion: claim.version,
    from: claim.status,
    to,
    changedById: actorIdOf(actor),
    reason: reason ?? null,
    at,
  });
  await repos.audit.append({
    actor,
    action: "claim.status_changed",
    entityType: "claim",
    entityId: claim.id,
    before: { status: claim.status },
    after: { status: to },
  });
}
