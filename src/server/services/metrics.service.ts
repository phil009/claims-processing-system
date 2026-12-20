import { requireRole } from "../domain/access-policy";
import type { UserActor } from "../domain/actor";
import { CLAIM_STATUSES, type ClaimStatus } from "../domain/claim-state-machine";
import type { Repositories } from "../repositories";

export interface MetricsDto {
  total: number;
  /** Every status, in lifecycle order, including those with no claims. */
  claimsByStatus: { status: ClaimStatus; count: number }[];
  /** From submission to an officer's decision. Null until there is one. */
  decisions: {
    count: number;
    averageSeconds: number | null;
    medianSeconds: number | null;
    /** Kept apart: they take no time, so they would make the average look better than it is. */
    automaticRejections: number;
  };
}

export function createMetricsService(deps: { repos: Repositories }) {
  const { repos } = deps;
  return {
    async get(actor: UserActor | null): Promise<MetricsDto> {
      requireRole(actor, ["ADMIN"]);
      const [counts, decisions] = await Promise.all([
        repos.claims.countByStatus(),
        repos.claims.decisionTimes(),
      ]);
      const claimsByStatus = CLAIM_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }));
      const total = claimsByStatus.reduce((sum, s) => sum + s.count, 0);
      return { total, claimsByStatus, decisions };
    },
  };
}

export type MetricsService = ReturnType<typeof createMetricsService>;
