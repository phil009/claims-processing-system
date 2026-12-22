import type { Db } from "../db";
import { createAnnuityRepository } from "./annuity.repository";
import { createAuditRepository } from "./audit.repository";
import { createClaimRepository } from "./claim.repository";
import { createJobLeaseRepository } from "./job-lease.repository";
import { createNotificationRepository } from "./notification.repository";
import { createPayoutRepository } from "./payout.repository";
import { createPolicyRepository } from "./policy.repository";
import { createUserRepository } from "./user.repository";

export function createRepositories(db: Db) {
  return {
    users: createUserRepository(db),
    claims: createClaimRepository(db),
    policies: createPolicyRepository(db),
    annuity: createAnnuityRepository(db),
    payouts: createPayoutRepository(db),
    notifications: createNotificationRepository(db),
    audit: createAuditRepository(db),
    leases: createJobLeaseRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;

/** Runs the callback in one database transaction: everything it writes is saved, or nothing is. */
export type UnitOfWork = <T>(work: (repos: Repositories) => Promise<T>) => Promise<T>;
