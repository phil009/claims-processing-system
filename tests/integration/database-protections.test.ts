import { beforeEach, describe, expect, it } from "vitest";
import { createPolicy, createUser, resetDb, testDb } from "../helpers/db";

beforeEach(resetDb);

describe("database-level protections", () => {
  it("rejects UPDATE and DELETE on the audit log", async () => {
    const db = testDb();
    const admin = await createUser("ADMIN");
    const entry = await db.auditLog.create({
      data: {
        actorId: admin.id,
        actorRole: "ADMIN",
        action: "test.action",
        entityType: "claim",
        entityId: "x",
      },
    });

    await expect(
      db.auditLog.update({ where: { id: entry.id }, data: { action: "tampered" } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
  });

  it("has row-level security enabled on every application table", async () => {
    const rows = await testDb().$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
      SELECT c.relname, c.relrowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'`;
    expect(rows.length).toBeGreaterThanOrEqual(13);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("enforces one payout per claim and unique idempotency keys", async () => {
    const db = testDb();
    const claimant = await createUser("CLAIMANT");
    const policy = await createPolicy();
    const claim = await db.claim.create({
      data: {
        reference: "LC-T-1",
        policyNumberSubmitted: policy.policyNumber,
        policyId: policy.id,
        claimantId: claimant.id,
        dateOfDeath: new Date("2026-10-01"),
        status: "APPROVED",
      },
    });
    const payout = { claimId: claim.id, policyId: policy.id, amountMinor: 100n, currency: "NGN" };
    await db.payout.create({ data: { ...payout, idempotencyKey: "k-1" } });
    await expect(db.payout.create({ data: { ...payout, idempotencyKey: "k-2" } })).rejects.toThrow();
  });

  it("rejects non-positive money amounts via CHECK constraints", async () => {
    const db = testDb();
    const customer = await db.customer.create({
      data: { fullName: "X", dateOfBirth: new Date("1970-01-01"), kycStatus: "VERIFIED" },
    });
    await expect(
      db.policy.create({
        data: {
          policyNumber: "LC-NEG",
          customerId: customer.id,
          productType: "TERM_LIFE",
          status: "ACTIVE",
          sumAssuredMinor: -1n,
          coverageStartDate: new Date("2020-01-01"),
        },
      }),
    ).rejects.toThrow();
  });
});
