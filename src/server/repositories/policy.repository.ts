import type { Db } from "../db";
import { toIsoDate } from "../domain/calendar";
import type { CoveragePolicy } from "../domain/coverage";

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
  };
}

export type PolicyRepository = ReturnType<typeof createPolicyRepository>;
