/** POST /api/webhooks/annuity against the fixtures agreed with the annuity platform. */
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimRaised, IDS, paymentSettled, POLICY_NUMBER, policyDetails } from "../fixtures/annuity-events";
import { createUser, resetDb, testDb } from "../helpers/db";
import { FakeDirectory, fakeDependencies, NOW } from "../helpers/fakes";

const SECRET = "test-annuity-webhook-secret-0123456789";
process.env.ANNUITY_WEBHOOK_SECRET = SECRET;

let directory = new FakeDirectory();
let now = NOW;
let afterResponse: (() => Promise<void>)[] = [];

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => afterResponse.push(work),
}));
vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  return {
    ...actual,
    getContainer: () => actual.createContainer(fakeDependencies({ directory, clock: () => now })),
  };
});

const { POST } = await import("@/app/api/webhooks/annuity/route");
const { getContainer } = await import("@/server/container");

async function send(event: unknown, headers: Record<string, string> = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
  const res = await POST(
    new NextRequest("http://localhost:3001/api/webhooks/annuity", {
      method: "POST",
      body,
      headers: { "x-lifecore-timestamp": timestamp, "x-lifecore-signature": signature, ...headers },
    }),
  );
  return { status: res.status, body: (await res.json()) as { data?: { duplicate: boolean } } };
}
const runAfterResponse = async () => {
  for (const work of afterResponse.splice(0)) await work();
};
/** A second policy, and a lease holder that is not this test's. */
const OTHER = {
  policy: "0193b0a0-0000-7000-8000-0000000000f1",
  beneficiary: "0193b0a0-0000-7000-8000-0000000000f2",
  holder: "0193b0a0-0000-7000-8000-0000000000f3",
};
const later = (minutes: number) => (now = new Date(now.getTime() + minutes * 60_000));
const settlement = () => testDb().deathSettlement.findUnique({ where: { policyId: IDS.policy } });

beforeEach(async () => {
  await resetDb();
  directory = new FakeDirectory();
  now = NOW;
  afterResponse = [];
});

describe("ClaimRaised", () => {
  it("saves the settlement under the annuity platform's own ids", async () => {
    expect((await send(claimRaised())).status).toBe(200);
    const policy = await testDb().policy.findUniqueOrThrow({
      where: { id: IDS.policy },
      include: { customer: true, settlement: true, beneficiaries: { orderBy: { id: "asc" } } },
    });
    expect(policy).toMatchObject({
      policyNumber: POLICY_NUMBER,
      status: "TERMINATED",
      sumAssuredMinor: null,
      customer: { id: IDS.customer, fullName: null },
      settlement: { phase: "SAVING", fundValueMinor: 480_000_000n, contributionsAfterDeathMinor: 4_000_000n },
      beneficiaries: [
        { id: IDS.spouse, shareBps: 6000, fullName: null },
        { id: IDS.child, shareBps: 4000, fullName: null },
      ],
    });
  });

  it("does the work once, however often and however fast it is delivered", async () => {
    const event = claimRaised();
    const all = await Promise.all([send(event), send(event), send(event)]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(all.filter((r) => r.body.data!.duplicate)).toHaveLength(2);
    expect(await testDb().deathSettlement.count()).toBe(1);
    expect(await testDb().auditLog.count()).toBe(1);
  });

  it("accepts INCOME without a fund value, and a policy that was never activated", async () => {
    expect(
      (await send(claimRaised({ phase: "INCOME", fundValueMinor: null, activatedOn: null }))).status,
    ).toBe(200);
    expect(await settlement()).toMatchObject({ phase: "INCOME", fundValueMinor: null });
  });

  it("links a claim that was filed before the death was reported", async () => {
    const claimant = await createUser("CLAIMANT");
    const waiting = await testDb().claim.create({
      data: {
        reference: "LC-W",
        policyNumberSubmitted: POLICY_NUMBER,
        claimantId: claimant.id,
        dateOfDeath: new Date("2026-12-01"),
      },
    });
    await send(claimRaised());
    expect(await testDb().claim.findUnique({ where: { id: waiting.id } })).toMatchObject({
      policyId: IDS.policy,
      status: "SUBMITTED",
    });
    const actions = (await testDb().auditLog.findMany()).map((a) => a.action).sort();
    expect(actions).toEqual(["claim.policy_linked", "policy.death_reported"]);
  });
});

describe("PaymentSettledAfterTermination", () => {
  it("is kept when it arrives before its ClaimRaised", async () => {
    expect((await send(paymentSettled())).status).toBe(200);
    expect((await send(claimRaised({ paymentsInFlight: 1 }))).status).toBe(200);
    expect(await testDb().annuityEvent.count({ where: { policyId: IDS.policy } })).toBe(2);
    expect(await settlement()).not.toBeNull();
  });
});

describe("looking up names", () => {
  it("happens after the response, and fills in the people", async () => {
    directory.policies.set(IDS.policy, policyDetails);
    await send(claimRaised());
    expect((await settlement())!.detailsFetchedAt).toBeNull();
    await runAfterResponse();
    const names = await testDb().beneficiary.findMany({ orderBy: { id: "asc" }, select: { fullName: true } });
    expect(names).toEqual([{ fullName: "Bisi Adeyemi" }, { fullName: "Tobi Adeyemi" }]);
    expect((await settlement())!.detailsFetchedAt).not.toBeNull();
  });

  it("loses nothing while the annuity platform is down, and catches up later", async () => {
    expect((await send(claimRaised())).status).toBe(200);
    await runAfterResponse();
    expect(await settlement()).toMatchObject({ detailsFetchedAt: null, detailsAttempts: 1 });

    directory.policies.set(IDS.policy, policyDetails);
    later(60);
    await send(paymentSettled()); // any later event triggers another try
    await runAfterResponse();
    expect(await settlement()).toMatchObject({ detailsAttempts: 1, detailsRetryAt: null });
    expect((await settlement())!.detailsFetchedAt).not.toBeNull();
  });
});

describe("retrying name lookups", () => {
  const run = () => getContainer().services.annuityEvents.fetchMissingDetails();

  it("waits longer after each failure instead of retrying on every event", async () => {
    await send(claimRaised());
    await runAfterResponse();
    expect(directory.calls).toHaveLength(1);

    for (let i = 0; i < 5; i++) await run(); // a burst of events within the minute
    expect(directory.calls).toHaveLength(1);

    later(60);
    await run();
    expect(directory.calls).toHaveLength(2);
    expect((await settlement())!.detailsRetryAt).toEqual(new Date(now.getTime() + 2 * 60_000));
  });

  it("stops a run at the first failure, leaving the rest for the next", async () => {
    await send(claimRaised());
    await send(
      claimRaised(
        {
          policyNumber: "LCA-2026-000999",
          beneficiaries: [{ id: OTHER.beneficiary, shareBps: 10_000 }],
        },
        { policyId: OTHER.policy },
      ),
    );
    afterResponse = [];
    await run();
    expect(directory.calls).toEqual([IDS.policy]);
    expect(await testDb().deathSettlement.findUnique({ where: { policyId: OTHER.policy } })).toMatchObject({
      detailsAttempts: 0,
    });

    await run(); // the first is now waiting, so the second gets its turn
    expect(directory.calls).toEqual([IDS.policy, OTHER.policy]);
  });

  it("never runs twice at once, so overlapping events cause one lookup", async () => {
    await send(claimRaised());
    afterResponse = [];
    directory.policies.set(IDS.policy, policyDetails);
    let answer!: () => void;
    directory.hold = new Promise((resolve) => (answer = resolve));

    const first = run();
    await vi.waitUntil(() => directory.calls.length === 1);
    await Promise.all([run(), run(), run()]);
    answer();
    await first;

    expect(directory.calls).toHaveLength(1);
    expect((await settlement())!.detailsFetchedAt).not.toBeNull();
    expect(await testDb().jobLease.count()).toBe(0);
  });

  it("takes over from a run that died without letting go", async () => {
    await send(claimRaised());
    afterResponse = [];
    directory.policies.set(IDS.policy, policyDetails);
    await testDb().jobLease.create({
      data: { name: "annuity-lookups", holder: OTHER.holder, heldUntil: new Date(now.getTime() + 60_000) },
    });

    await run();
    expect(directory.calls).toHaveLength(0);

    later(1);
    await run();
    expect(directory.calls).toHaveLength(1);
  });
});

describe("refusals", () => {
  const nothingSaved = async () => expect(await testDb().annuityEvent.count()).toBe(0);

  it("401 for a bad, missing or old signature", async () => {
    const old = String(Math.floor(Date.now() / 1000) - 301);
    expect((await send(claimRaised(), { "x-lifecore-signature": "0".repeat(64) })).status).toBe(401);
    expect((await send(claimRaised(), { "x-lifecore-signature": "" })).status).toBe(401);
    expect((await send(claimRaised(), { "x-lifecore-timestamp": old })).status).toBe(401);
    await nothingSaved();
  });

  it("checks the signature before reading the body", async () => {
    expect((await send("{not json", { "x-lifecore-signature": "0".repeat(64) })).status).toBe(401);
    expect((await send("{not json")).status).toBe(422);
  });

  it.each([
    ["an unknown version", claimRaised({}, { version: 2 })],
    ["an unknown type", claimRaised({}, { type: "PolicySold" })],
    ["money that is not whole kobo", claimRaised({ fundValueMinor: 1.5 })],
    ["shares that do not total 100%", claimRaised({ beneficiaries: [{ id: IDS.spouse, shareBps: 6000 }] })],
    ["SAVING without a fund value", claimRaised({ fundValueMinor: null })],
    ["a payout without its month", paymentSettled({ periodStart: undefined })],
  ])("422 for %s", async (_name, event) => {
    expect((await send(event)).status).toBe(422);
    await nothingSaved();
  });

  it("does not store fields it did not expect", async () => {
    await send(claimRaised({ holderName: "Bola Adeyemi" }));
    expect(JSON.stringify(await testDb().annuityEvent.findMany())).not.toContain("Bola");
  });
});
