/** Paying an approved claim: exactly once, whatever the network does, and Paid only after the webhook. */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserActor } from "@/server/domain/actor";
import { signWebhook } from "@/server/http/webhook-signature";
import { createMockPaymentGateway, type MockMode } from "@/server/payments/mock-gateway";
import type { PaymentEvent } from "@/server/payments/events";
import type { PaymentGateway } from "@/server/payments/gateway";
import { asActor, createClaim, createPolicy, createUser, resetDb, testDb } from "../helpers/db";
import { fakeDependencies } from "../helpers/fakes";
import { callRoute } from "../helpers/routes";

const SECRET = "test-payment-webhook-secret-0123456789";
process.env.PAYMENT_WEBHOOK_SECRET = SECRET;

let actor: UserActor | null = null;
let payments: PaymentGateway;
/** Webhooks the provider has sent but that have not reached us yet. */
let inTransit: PaymentEvent[] = [];
let afterResponse: (() => Promise<void>)[] = [];

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => afterResponse.push(work),
}));
vi.mock("@/server/auth/session", () => ({ getCurrentActor: vi.fn(async () => actor) }));
vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  return { ...actual, getContainer: () => actual.createContainer(fakeDependencies({ payments })) };
});

const { getContainer } = await import("@/server/container");
const { POST: transitionRoute } = await import("@/app/api/claims/[id]/transitions/route");
const { POST: retryRoute } = await import("@/app/api/claims/[id]/payout/route");
const { POST: webhookRoute } = await import("@/app/api/webhooks/payments/route");

const provider = (mode: MockMode) =>
  createMockPaymentGateway({ prisma: testDb(), mode, deliver: (e) => void inTransit.push(e) });
/** The provider cannot be reached at all. */
const unreachable: PaymentGateway = {
  createPayment: async () => {
    throw new Error("connect ETIMEDOUT");
  },
};

const runAfterResponse = async () => {
  for (const work of afterResponse.splice(0)) await work();
};
async function webhook(event: unknown, headers: Record<string, string> = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signWebhook(SECRET, timestamp, Buffer.from(body));
  const res = await webhookRoute(
    new NextRequest("http://localhost:3001/api/webhooks/payments", {
      method: "POST",
      body,
      headers: { "x-payment-timestamp": timestamp, "x-payment-signature": signature, ...headers },
    }),
  );
  return res.status;
}
const deliverAll = async () => {
  for (const event of inTransit.splice(0)) expect(await webhook(event)).toBe(200);
};

const claimRow = (id: string) => testDb().claim.findUniqueOrThrow({ where: { id } });
const payout = (claimId: string) => testDb().payout.findUniqueOrThrow({ where: { claimId } });
const paymentsMade = () => testDb().mockPayment.findMany({ where: { failureCode: null } });
const timesPaid = (claimId: string) =>
  testDb().claimStatusHistory.count({ where: { claimId, toStatus: "PAID" } });

const AMOUNT = 500_000_000n;
let officer: UserActor, admin: UserActor, claimant: UserActor;

async function reviewedClaim() {
  const policy = await createPolicy();
  const beneficiary = await testDb().beneficiary.create({
    data: { policyId: policy.id, fullName: "B", shareBps: 10_000 },
  });
  const claim = await createClaim({
    claimantId: claimant.id,
    policyId: policy.id,
    assignedOfficerId: officer.id,
    status: "UNDER_REVIEW",
  });
  return testDb().claim.update({ where: { id: claim.id }, data: { beneficiaryId: beneficiary.id } });
}
const approve = (claim: { id: string; version: number }, amountMinor = AMOUNT.toString()) =>
  callRoute(transitionRoute, "/x", {
    method: "POST",
    params: { id: claim.id },
    body: { action: "approve", version: claim.version, reason: "ID checked.", amountMinor },
  });
async function approvedClaim() {
  const claim = await reviewedClaim();
  expect((await approve(claim)).status).toBe(200);
  return claim.id;
}
const retry = (id: string) => callRoute(retryRoute, "/x", { method: "POST", params: { id } });

beforeEach(async () => {
  await resetDb();
  inTransit = [];
  afterResponse = [];
  payments = provider("normal");
  officer = asActor(await createUser("CLAIMS_OFFICER"));
  admin = asActor(await createUser("ADMIN"));
  claimant = asActor(await createUser("CLAIMANT"));
  actor = officer;
});

describe("approving", () => {
  it("saves the payout with the decision, and calls the provider only after responding", async () => {
    const id = await approvedClaim();
    expect(await payout(id)).toMatchObject({
      status: "PENDING",
      amountMinor: AMOUNT,
      currency: "NGN",
      attempts: 0,
    });
    expect(await paymentsMade()).toHaveLength(0);
    await runAfterResponse();
    expect(await payout(id)).toMatchObject({ status: "ACCEPTED", attempts: 1 });
    expect(await paymentsMade()).toMatchObject([{ amountMinor: AMOUNT }]);
  });

  it("saves no payout when approval is refused, or a second one when it is sent twice", async () => {
    const claim = await reviewedClaim();
    expect((await approve(claim, "1")).status).toBe(409);
    expect(await testDb().payout.count()).toBe(0);
    const results = await Promise.all([approve(claim), approve(claim)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await testDb().payout.count()).toBe(1);
  });

  it("does not make the claim Paid, even once the provider has accepted", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    expect((await claimRow(id)).status).toBe("APPROVED");
  });
});

describe("a retry never pays twice", () => {
  it("when the provider paid but its answer was lost", async () => {
    payments = provider("timeout-once");
    const id = await approvedClaim();
    await runAfterResponse();
    expect(await payout(id)).toMatchObject({ status: "ACCEPTED", attempts: 2, lastError: null });
    expect(await paymentsMade()).toHaveLength(1);
    await deliverAll();
    expect((await claimRow(id)).status).toBe("PAID");
    expect(await timesPaid(id)).toBe(1);
  });

  it("when the provider is down for every attempt and recovers later", async () => {
    payments = unreachable;
    const id = await approvedClaim();
    await runAfterResponse();
    const before = await payout(id);
    expect(before).toMatchObject({ status: "PENDING", attempts: 3, lastError: expect.any(String) });
    expect((await retry(id)).status).toBe(503);

    payments = provider("normal");
    expect((await retry(id)).status).toBe(200);
    expect(await payout(id)).toMatchObject({ status: "ACCEPTED", idempotencyKey: before.idempotencyKey });
    expect(await paymentsMade()).toHaveLength(1);
  });

  it("when many senders run at once", async () => {
    payments = provider("timeout-once");
    const id = await approvedClaim();
    await Promise.all([runAfterResponse(), retry(id), retry(id), retry(id)]);
    expect(await paymentsMade()).toHaveLength(1);
    await deliverAll();
    expect(await timesPaid(id)).toBe(1);
  });

  it("when a payout left behind by a crash is sent with the next one", async () => {
    const stranded = await approvedClaim();
    afterResponse = []; // the server stopped before it could call the provider
    const next = await approvedClaim();
    await runAfterResponse();
    expect((await payout(stranded)).status).toBe("ACCEPTED");
    expect((await payout(next)).status).toBe("ACCEPTED");
    expect(await paymentsMade()).toHaveLength(2);
  });

  it("when asked again after it is paid", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    await deliverAll();
    expect((await retry(id)).status).toBe(409);
    await getContainer().services.payouts.sendPending();
    expect(await paymentsMade()).toHaveLength(1);
  });
});

describe("the webhook", () => {
  it("makes the claim Paid, recorded as the system's doing", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    await deliverAll();
    expect((await claimRow(id)).status).toBe("PAID");
    expect(await payout(id)).toMatchObject({ status: "SUCCEEDED", confirmedAt: expect.any(Date) });
    expect(await testDb().claimStatusHistory.findFirst({ where: { toStatus: "PAID" } })).toMatchObject({
      changedById: null,
    });
    const audit = await testDb().auditLog.findMany({ where: { entityId: id } });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(["payout.created", "payout.confirmed"]),
    );
  });

  it("counts once, however often and however fast it is delivered", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    const event = inTransit[0]!;
    expect(await Promise.all(Array.from({ length: 5 }, () => webhook(event)))).toEqual(Array(5).fill(200));
    // The same news under another event id changes nothing either.
    expect(await webhook({ ...event, id: "evt_other" })).toBe(200);
    expect(await timesPaid(id)).toBe(1);
  });

  it("may arrive before the provider's own answer", async () => {
    const real = provider("normal");
    payments = {
      async createPayment(request) {
        const answer = await real.createPayment(request);
        await deliverAll();
        return answer;
      },
    };
    const id = await approvedClaim();
    await runAfterResponse();
    expect((await payout(id)).status).toBe("SUCCEEDED"); // not put back to ACCEPTED
    expect((await claimRow(id)).status).toBe("PAID");
  });

  it("is kept for a person, and pays nothing, if the amount or the payout is not ours", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    const event = inTransit[0]!;
    const other = (change: object) => ({
      ...event,
      id: `evt_${randomUUID()}`,
      data: { ...event.data, ...change },
    });
    expect(await webhook(other({ amountMinor: "1" }))).toBe(200);
    expect(await webhook(other({ currency: "USD" }))).toBe(200);
    expect(await webhook(other({ idempotencyKey: "someone-elses" }))).toBe(200);
    expect((await claimRow(id)).status).toBe("APPROVED");
    expect(await testDb().paymentWebhookEvent.count({ where: { processedAt: null } })).toBe(3);
  });

  it("is refused unsigned, with the annuity secret, or malformed", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    const event = inTransit[0]!;
    const body = Buffer.from(JSON.stringify(event));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const wrong = signWebhook("another-secret-another-secret-another", timestamp, body);
    expect(await webhook(event, { "x-payment-signature": "" })).toBe(401);
    expect(await webhook(event, { "x-payment-signature": wrong })).toBe(401);
    expect(await webhook({ ...event, type: "payment.maybe" })).toBe(422);
    expect((await claimRow(id)).status).toBe("APPROVED");
    expect(await testDb().paymentWebhookEvent.count()).toBe(0);
  });
});

describe("a payment the provider refuses", () => {
  async function failedClaim() {
    payments = provider("fail");
    const id = await approvedClaim();
    await runAfterResponse();
    await deliverAll();
    payments = provider("normal");
    return id;
  }

  it("leaves the claim Approved, and is not retried by itself", async () => {
    const id = await failedClaim();
    expect(await payout(id)).toMatchObject({
      status: "FAILED",
      lastError: expect.stringContaining("account_closed"),
    });
    expect((await claimRow(id)).status).toBe("APPROVED");
    await getContainer().services.payouts.sendPending();
    expect(await paymentsMade()).toHaveLength(0);
  });

  it("can be tried again by staff, under a new key, once even when clicked twice", async () => {
    const id = await failedClaim();
    const { idempotencyKey: oldKey } = await payout(id);
    await Promise.all([retry(id), retry(id)]);
    expect((await payout(id)).idempotencyKey).not.toBe(oldKey);
    expect(await paymentsMade()).toHaveLength(1);
    await deliverAll();
    expect((await claimRow(id)).status).toBe("PAID");
    expect(await timesPaid(id)).toBe(1);
  });

  it("is not paid again by a click that saw the failure before someone else retried", async () => {
    const id = await failedClaim();
    const seen = await payout(id);
    await retry(id);
    const after = await payout(id);
    expect(await getContainer().repos.payouts.renew(seen.id, seen.idempotencyKey)).toBe(false);
    // Even if the second attempt has failed too, the old click must not speak for it.
    await testDb().payout.update({ where: { id: seen.id }, data: { status: "FAILED" } });
    expect(await getContainer().repos.payouts.renew(seen.id, seen.idempotencyKey)).toBe(false);
    expect((await payout(id)).idempotencyKey).toBe(after.idempotencyKey);
  });

  it("cannot undo a payment that has succeeded", async () => {
    const id = await approvedClaim();
    await runAfterResponse();
    const event = inTransit[0]!;
    await deliverAll();
    const { reference, idempotencyKey, amountMinor, currency } = event.data;
    const data = { reference, idempotencyKey, amountMinor, currency, failureCode: "late" };
    expect(await webhook({ ...event, id: "evt_late", type: "payment.failed", data })).toBe(200);
    expect((await payout(id)).status).toBe("SUCCEEDED");
    expect((await claimRow(id)).status).toBe("PAID");
  });
});

describe("who may retry", () => {
  it("is the assigned officer or an admin", async () => {
    const id = await approvedClaim();
    actor = claimant;
    expect((await retry(id)).status).toBe(403);
    actor = asActor(await createUser("CLAIMS_OFFICER"));
    expect((await retry(id)).status).toBe(404);
    expect(await paymentsMade()).toHaveLength(0);
    actor = admin;
    expect((await retry(id)).status).toBe(200);
  });

  it("and only for an approved claim", async () => {
    expect((await retry((await reviewedClaim()).id)).status).toBe(409);
  });
});

describe("the mock provider", () => {
  it("refuses a key reused for a different amount", async () => {
    const gateway = provider("normal");
    const request = { idempotencyKey: "k", amountMinor: 100n, currency: "NGN" };
    const first = await gateway.createPayment(request);
    expect(await gateway.createPayment(request)).toEqual(first);
    await expect(gateway.createPayment({ ...request, amountMinor: 200n })).rejects.toThrow();
  });
});
