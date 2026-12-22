import type { Db } from "../db";
import type { AnnuityEvent, ClaimRaised } from "../annuity/events";
import type { AnnuityPolicyDetails } from "../annuity/directory";
import { fromIsoDate } from "../domain/calendar";

export function createAnnuityRepository(db: Db) {
  return {
    /** Returns false if this event was already saved. A concurrent duplicate waits for the first. */
    async saveEvent(event: AnnuityEvent): Promise<boolean> {
      const { count } = await db.annuityEvent.createMany({
        data: {
          id: event.id,
          type: event.type,
          policyId: event.policyId,
          payload: event.payload,
          occurredAt: new Date(event.occurredAt),
        },
        skipDuplicates: true,
      });
      return count === 1;
    },

    async hasSettlement(policyId: string): Promise<boolean> {
      return (await db.deathSettlement.count({ where: { policyId } })) > 0;
    },

    /**
     * Records the policy, its people and the settlement under the annuity platform's own ids. Names
     * stay empty until `saveDetails`: the event does not carry them.
     */
    async saveSettlement(event: ClaimRaised): Promise<void> {
      const { policyId, payload: p } = event;
      await db.customer.upsert({ where: { id: p.customerId }, create: { id: p.customerId }, update: {} });
      await db.policy.create({
        data: {
          id: policyId,
          policyNumber: p.policyNumber,
          customerId: p.customerId,
          productType: "DEFERRED_ANNUITY",
          status: "TERMINATED",
          coverageStartDate: p.activatedOn && fromIsoDate(p.activatedOn),
          beneficiaries: { create: p.beneficiaries },
          settlement: {
            create: {
              eventId: event.id,
              dateOfDeath: fromIsoDate(p.dateOfDeath),
              phase: p.phase,
              contributionsMinor: p.contributionsMinor,
              contributionsAfterDeathMinor: p.contributionsAfterDeathMinor,
              fundValueMinor: p.fundValueMinor,
              incomePaidMinor: p.incomePaidMinor,
              incomeOwedMinor: p.incomeOwedMinor,
              incomeOverpaidMinor: p.incomeOverpaidMinor,
              paymentsInFlight: p.paymentsInFlight,
            },
          },
        },
      });
    },

    async isAwaitingDetails(policyId: string): Promise<boolean> {
      return (await db.deathSettlement.count({ where: { policyId, detailsFetchedAt: null } })) > 0;
    },

    /** Settlements still without names whose next try is due, those never tried first. */
    async listAwaitingDetails(take: number, now: Date): Promise<{ policyId: string; attempts: number }[]> {
      const rows = await db.deathSettlement.findMany({
        where: { detailsFetchedAt: null, OR: [{ detailsRetryAt: null }, { detailsRetryAt: { lte: now } }] },
        select: { policyId: true, detailsAttempts: true },
        orderBy: [{ detailsRetryAt: { sort: "asc", nulls: "first" } }, { receivedAt: "asc" }],
        take,
      });
      return rows.map((r) => ({ policyId: r.policyId, attempts: r.detailsAttempts }));
    },

    async recordLookupFailure(policyId: string, attempts: number, retryAt: Date): Promise<void> {
      await db.deathSettlement.update({
        where: { policyId },
        data: { detailsAttempts: attempts, detailsRetryAt: retryAt },
      });
    },

    /** Fills in names. Only touches people already known from the event, and never their shares. */
    async saveDetails(details: AnnuityPolicyDetails, fetchedAt: Date): Promise<void> {
      const { policyId, policyholder } = details;
      await db.customer.updateMany({
        where: { id: policyholder.id, policies: { some: { id: policyId } } },
        data: { fullName: policyholder.fullName, dateOfBirth: fromIsoDate(policyholder.dateOfBirth) },
      });
      for (const { id, fullName, relationship } of details.beneficiaries) {
        await db.beneficiary.updateMany({ where: { id, policyId }, data: { fullName, relationship } });
      }
      await db.deathSettlement.update({
        where: { policyId },
        data: { detailsFetchedAt: fetchedAt, detailsRetryAt: null },
      });
    },
  };
}

export type AnnuityRepository = ReturnType<typeof createAnnuityRepository>;
