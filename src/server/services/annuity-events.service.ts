import type { AnnuityDirectory } from "../annuity/directory";
import type { AnnuityEvent } from "../annuity/events";
import { systemActor } from "../domain/actor";
import type { Logger } from "../logger";
import type { Repositories, UnitOfWork } from "../repositories";

const annuityPlatform = systemActor("annuity-webhook");
const LOOKUPS_PER_RUN = 20;

export function createAnnuityEventsService(deps: {
  repos: Repositories;
  uow: UnitOfWork;
  directory: AnnuityDirectory;
  logger: Logger;
  clock: () => Date;
}) {
  const { repos, uow, directory, logger, clock } = deps;
  return {
    /**
     * Saves an event, once. Delivery is at least once, so a repeat does nothing.
     *
     * A late payment only needs saving: the benefit is worked out from all saved events each time it is
     * needed, which is why it may even arrive before its ClaimRaised.
     */
    async receive(event: AnnuityEvent): Promise<{ duplicate: boolean }> {
      return uow(async (tx) => {
        if (!(await tx.annuity.saveEvent(event))) return { duplicate: true };
        if (event.type !== "ClaimRaised") return { duplicate: false };

        const { policyId } = event;
        await tx.policies.lockPolicyNumber(event.payload.policyNumber);
        if (await tx.annuity.hasSettlement(policyId)) {
          // The annuity platform promises one per policy. Keep the first; a person can compare the two.
          logger.error({ policyId, eventId: event.id }, "second ClaimRaised for one policy ignored");
          return { duplicate: false };
        }
        await tx.annuity.saveSettlement(event);
        await tx.audit.append({
          actor: annuityPlatform,
          action: "policy.death_reported",
          entityType: "policy",
          entityId: policyId,
          after: { eventId: event.id },
        });
        for (const claimId of await tx.claims.linkWaiting(event.payload.policyNumber, policyId)) {
          await tx.audit.append({
            actor: annuityPlatform,
            action: "claim.policy_linked",
            entityType: "claim",
            entityId: claimId,
            before: { policyId: null },
            after: { policyId },
          });
        }
        return { duplicate: false };
      });
    },

    /**
     * Looks up names for settlements that do not have them yet. Runs after an event is saved, never
     * as part of it, so the annuity platform being down cannot lose a claim. Whatever fails is tried
     * again next time.
     */
    async fetchMissingDetails(): Promise<void> {
      for (const policyId of await repos.annuity.listAwaitingDetails(LOOKUPS_PER_RUN)) {
        try {
          const details = await directory.getPolicy(policyId);
          await uow((tx) => tx.annuity.saveDetails(details, clock()));
        } catch (err) {
          logger.warn({ err, policyId }, "annuity lookup failed; will retry");
        }
      }
    },
  };
}

export type AnnuityEventsService = ReturnType<typeof createAnnuityEventsService>;
