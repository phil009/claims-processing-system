import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type ClaimStatus, type Role } from "@/generated/prisma/client";
import type { UserActor } from "@/server/domain/actor";

let prisma: PrismaClient | undefined;

export function testDb(): PrismaClient {
  if (!prisma) {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
      // Prisma waits 2s by default; a cold connection on a loaded machine can take longer (P2028).
      transactionOptions: { maxWait: 15_000, timeout: 15_000 },
    });
  }
  return prisma;
}

export async function disconnectTestDb() {
  await prisma?.$disconnect();
  prisma = undefined;
}

/**
 * Empties every application table. The audit log is append-only (a trigger blocks DELETE), so the
 * trigger is bypassed for this session only via `session_replication_role`.
 */
export async function resetDb() {
  const db = testDb();
  await db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    db.$executeRawUnsafe(`
      TRUNCATE TABLE
        audit_log, notifications, payment_webhook_events, mock_payments, payouts, info_requests,
        claim_status_history, claim_documents, claims, death_settlements, annuity_events, beneficiaries, policies, customers, users
      RESTART IDENTITY CASCADE
    `),
  ]);
}

// ---------- factories ----------

let seq = 0;
const next = () => ++seq;

export async function createUser(role: Role, overrides: { isActive?: boolean } = {}) {
  const n = next();
  return testDb().user.create({
    data: {
      id: randomUUID(),
      email: `${role.toLowerCase()}-${n}@example.test`,
      fullName: `Test ${role} ${n}`,
      role,
      isActive: overrides.isActive ?? true,
    },
  });
}

export function asActor(user: { id: string; role: Role; email: string; fullName: string }): UserActor {
  return { kind: "user", id: user.id, role: user.role, email: user.email, fullName: user.fullName };
}

export async function createPolicy(
  overrides: { status?: "ACTIVE" | "LAPSED"; productType?: "TERM_LIFE" | "SAVINGS_ONLY" } = {},
) {
  const n = next();
  const customer = await testDb().customer.create({
    data: { fullName: `Policyholder ${n}`, dateOfBirth: new Date("1960-01-01"), kycStatus: "VERIFIED" },
  });
  return testDb().policy.create({
    data: {
      policyNumber: `LC-TEST-${String(n).padStart(6, "0")}`,
      customerId: customer.id,
      productType: overrides.productType ?? "TERM_LIFE",
      status: overrides.status ?? "ACTIVE",
      sumAssuredMinor: 5_000_000_00n,
      coverageStartDate: new Date("2015-01-01"),
    },
  });
}

export async function createClaim(input: {
  claimantId: string;
  policyId: string;
  assignedOfficerId?: string | null;
  status?: ClaimStatus;
}) {
  const n = next();
  return testDb().claim.create({
    data: {
      reference: `LC-TEST-C${String(n).padStart(5, "0")}`,
      policyNumberSubmitted: `LC-TEST-${n}`,
      policyId: input.policyId,
      claimantId: input.claimantId,
      assignedOfficerId: input.assignedOfficerId ?? null,
      status: input.status ?? "SUBMITTED",
      dateOfDeath: new Date("2026-10-01"),
    },
  });
}
