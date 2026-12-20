import type { Db } from "../db";
import { toIsoDate } from "../domain/calendar";
import { paymentSettledPayload } from "../annuity/events";
import type { CoveragePolicy } from "../domain/coverage";
import type { LatePayment } from "../domain/settlement";

export function createPolicyRepository(db: Db) {
  return {
    /**
     * Makes filing a claim and receiving the matching death report take turns, until the transaction
     * ends. Without it each could miss the other, leaving a claim that is never linked to its policy.
     */
    async lockPolicyNumber(policyNumber: string): Promise<void> {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${policyNumber}, 0))`;
    },

    async findForCoverage(policyNumber: string): Promise<(CoveragePolicy & { id: string }) | null> {
      const p = await db.policy.findUnique({
        where: { policyNumber },
        select: {
          id: true,
          productType: true,
          status: true,
          coverageStartDate: true,
          coverageEndDate: true,
          settlement: { select: { id: true } },
        },
      });
      return (
        p && {
          id: p.id,
          productType: p.productType,
          status: p.status,
          coverageStartDate: p.coverageStartDate && toIsoDate(p.coverageStartDate),
          coverageEndDate: p.coverageEndDate && toIsoDate(p.coverageEndDate),
          hasDeathSettlement: p.settlement !== null,
        }
      );
    },

    /** Everything needed to work out what a claim on this policy is worth. */
    async findForAssessment(policyId: string) {
      const policy = await db.policy.findUniqueOrThrow({
        where: { id: policyId },
        include: { customer: true, settlement: true, beneficiaries: { orderBy: { id: "asc" } } },
      });
      const events = await db.annuityEvent.findMany({
        where: { policyId, type: "PaymentSettledAfterTermination" },
        orderBy: { occurredAt: "asc" },
      });
      const latePayments = events.map((e): LatePayment => {
        const p = paymentSettledPayload.parse(e.payload);
        return { ...p, amountMinor: BigInt(p.amountMinor) };
      });
      const settlement = policy.settlement && {
        ...policy.settlement,
        dateOfDeath: toIsoDate(policy.settlement.dateOfDeath),
      };
      return { ...policy, settlement, latePayments };
    },
  };
}

export type PolicyRepository = ReturnType<typeof createPolicyRepository>;
