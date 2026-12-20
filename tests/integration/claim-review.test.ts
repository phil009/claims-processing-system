/** Assignment, review and decisions, through the real routes and database. */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { annuityEventSchema } from "@/server/annuity/events";
import type { UserActor } from "@/server/domain/actor";
import type { OfficerDto } from "@/server/services/assignment.service";
import type { ClaimReviewDto } from "@/server/services/claim-review.service";
import { claimRaised, IDS, paymentSettled, POLICY_NUMBER, policyDetails } from "../fixtures/annuity-events";
import { asActor, createClaim, createPolicy, createUser, resetDb, testDb } from "../helpers/db";
import { FakeDirectory, fakeDependencies } from "../helpers/fakes";
import { callRoute } from "../helpers/routes";

let actor: UserActor | null = null;
let directory = new FakeDirectory();

// Paying starts after the response; payout.test.ts covers it.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));
vi.mock("@/server/auth/session", () => ({ getCurrentActor: vi.fn(async () => actor) }));
vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  return { ...actual, getContainer: () => actual.createContainer(fakeDependencies({ directory })) };
});

const { getContainer } = await import("@/server/container");
const { GET: listClaims } = await import("@/app/api/claims/route");
const { GET: listOfficers } = await import("@/app/api/admin/officers/route");
const { POST: assignRoute } = await import("@/app/api/claims/[id]/assignment/route");
const { POST: beneficiaryRoute } = await import("@/app/api/claims/[id]/beneficiary/route");
const { POST: transitionRoute } = await import("@/app/api/claims/[id]/transitions/route");
const { GET: reviewRoute } = await import("@/app/api/claims/[id]/review/route");
const { POST: detailsRoute } = await import("@/app/api/claims/[id]/policy-details/route");
const { GET: linkRoute } = await import("@/app/api/documents/[id]/signed-url/route");

type Route = typeof assignRoute;
const post = (route: Route, id: string, body?: unknown) =>
  callRoute(route, "/api/claims/x", { method: "POST", params: { id }, body });
const claimRow = (id: string) => testDb().claim.findUniqueOrThrow({ where: { id } });
const version = async (id: string) => (await claimRow(id)).version;

const assign = async (id: string, officerId: string) =>
  post(assignRoute, id, { officerId, version: await version(id) });
const confirm = async (id: string, beneficiaryId: string) =>
  post(beneficiaryRoute, id, { beneficiaryId, version: await version(id) });
const act = async (id: string, action: string, body: Record<string, unknown> = {}) =>
  post(transitionRoute, id, { action, version: await version(id), ...body });
const approve = (id: string, amountMinor: string) =>
  act(id, "approve", { reason: "ID checked.", amountMinor });
const review = async (id: string) =>
  (await callRoute(reviewRoute, "/api/claims/x/review", { params: { id } })).data as ClaimReviewDto;

const receive = (event: unknown) =>
  getContainer().services.annuityEvents.receive(annuityEventSchema.parse(event));

let admin: UserActor, officer: UserActor, otherOfficer: UserActor, claimant: UserActor;

beforeEach(async () => {
  await resetDb();
  directory = new FakeDirectory();
  admin = asActor(await createUser("ADMIN"));
  officer = asActor(await createUser("CLAIMS_OFFICER"));
  otherOfficer = asActor(await createUser("CLAIMS_OFFICER"));
  claimant = asActor(await createUser("CLAIMANT"));
});

/** A claim on the fixture annuity, already under review by `officer`. */
async function annuityClaim(payload: Record<string, unknown> = {}, names = true) {
  directory.policies.set(IDS.policy, policyDetails);
  await receive(claimRaised(payload));
  if (names) await getContainer().services.annuityEvents.fetchMissingDetails();
  return claimOnAnnuity(claimant.id);
}
const claimOnAnnuity = (claimantId: string) =>
  testDb().claim.create({
    data: {
      reference: `LC-${randomUUID()}`,
      policyNumberSubmitted: POLICY_NUMBER,
      policyId: IDS.policy,
      claimantId,
      assignedOfficerId: officer.id,
      status: "UNDER_REVIEW",
      dateOfDeath: new Date("2026-12-01"),
    },
  });

describe("assignment", () => {
  const submitted = async () => createClaim({ claimantId: claimant.id, policyId: (await createPolicy()).id });

  it("gives the claim to an officer and starts the review", async () => {
    const claim = await submitted();
    actor = admin;
    expect((await assign(claim.id, officer.id)).status).toBe(200);
    expect(await claimRow(claim.id)).toMatchObject({ status: "UNDER_REVIEW", assignedOfficerId: officer.id });
    const audit = await testDb().auditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(audit.map((a) => a.action).sort()).toEqual(["claim.assigned", "claim.status_changed"]);
    expect(audit.find((a) => a.action === "claim.assigned")).toMatchObject({
      actorId: admin.id,
      before: { officerId: null },
      after: { officerId: officer.id },
    });
  });

  it("moves a claim between officers without a status change, and the first loses sight of it", async () => {
    const claim = await submitted();
    actor = admin;
    await assign(claim.id, officer.id);
    expect((await assign(claim.id, otherOfficer.id)).status).toBe(200);
    expect(await testDb().claimStatusHistory.count({ where: { claimId: claim.id } })).toBe(1);
    actor = officer;
    expect((await callRoute(reviewRoute, "/x", { params: { id: claim.id } })).status).toBe(404);
  });

  it("refuses a claimant, an admin, a deactivated officer and the current officer", async () => {
    const claim = await submitted();
    const inactive = await createUser("CLAIMS_OFFICER", { isActive: false });
    actor = admin;
    for (const id of [claimant.id, admin.id, inactive.id, randomUUID()]) {
      expect((await assign(claim.id, id)).status).toBe(422);
    }
    await assign(claim.id, officer.id);
    expect((await assign(claim.id, officer.id)).status).toBe(422);
  });

  it("lets only one of two admins assign the same claim", async () => {
    const claim = await submitted();
    actor = admin;
    const results = await Promise.all([assign(claim.id, officer.id), assign(claim.id, otherOfficer.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("refuses a decided claim, and anyone but an admin", async () => {
    const claim = await submitted();
    for (const a of [officer, claimant]) {
      actor = a;
      expect((await assign(claim.id, officer.id)).status).toBe(403);
    }
    await testDb().claim.update({ where: { id: claim.id }, data: { status: "APPROVED" } });
    actor = admin;
    expect((await assign(claim.id, officer.id)).status).toBe(409);
  });

  it("the queue holds unassigned claims only, oldest first", async () => {
    const policyId = (await createPolicy()).id;
    const older = await createClaim({ claimantId: claimant.id, policyId });
    const newer = await createClaim({ claimantId: claimant.id, policyId });
    await testDb().claim.update({ where: { id: older.id }, data: { submittedAt: new Date("2026-01-01") } });
    await createClaim({ claimantId: claimant.id, policyId, status: "REJECTED" }); // automatic, no officer
    await createClaim({
      claimantId: claimant.id,
      policyId,
      assignedOfficerId: officer.id,
      status: "UNDER_REVIEW",
    });
    const queue = async () =>
      ((await callRoute(listClaims, "/api/claims?queue=unassigned")).data as { items: { id: string }[] })
        .items;
    actor = admin;
    expect((await queue()).map((c) => c.id)).toEqual([older.id, newer.id]);
    // The filter must not widen what an officer can see.
    actor = officer;
    expect(await queue()).toEqual([]);
  });

  it("shows each officer's workload, including a deactivated officer who still holds claims", async () => {
    const policyId = (await createPolicy()).id;
    const left = await createUser("CLAIMS_OFFICER", { isActive: false });
    for (const [assignedOfficerId, status] of [
      [officer.id, "UNDER_REVIEW"],
      [officer.id, "UNDER_REVIEW"],
      [officer.id, "MORE_INFO_NEEDED"],
      [officer.id, "CLOSED"],
      [left.id, "UNDER_REVIEW"],
    ] as const) {
      await createClaim({ claimantId: claimant.id, policyId, assignedOfficerId, status });
    }
    actor = admin;
    const officers = (await callRoute(listOfficers, "/api/admin/officers")).data as OfficerDto[];
    const of = (id: string) => officers.find((o) => o.id === id);
    expect(of(officer.id)?.workload).toEqual({ underReview: 2, moreInfoNeeded: 1, approved: 0 });
    expect(of(otherOfficer.id)?.workload).toEqual({ underReview: 0, moreInfoNeeded: 0, approved: 0 });
    expect(of(left.id)).toMatchObject({ isActive: false, workload: { underReview: 1 } });
  });
});

describe("review", () => {
  it("shows the settlement, the shares and what blocks approval", async () => {
    const claim = await annuityClaim();
    await testDb().user.update({ where: { id: claimant.id }, data: { fullName: "ADEYEMI Bisi" } });
    actor = officer;
    expect(await review(claim.id)).toMatchObject({
      policy: { policyholder: { fullName: "Bola Adeyemi" }, awaitingDetails: false },
      settlement: { phase: "SAVING", fundValueMinor: "480000000", datesDiffer: false },
      beneficiaries: [
        {
          fullName: "Bisi Adeyemi",
          shareBps: 6000,
          amountMinor: "290400000",
          nameMatches: true,
          confirmed: false,
        },
        { fullName: "Tobi Adeyemi", shareBps: 4000, amountMinor: "193600000", nameMatches: false },
      ],
      totalMinor: "484000000",
      payableMinor: null,
      blockers: [{ code: "BENEFICIARY_NOT_CONFIRMED" }],
    });
  });

  it("is for staff only, and an officer sees only their own claims", async () => {
    const claim = await annuityClaim();
    const get = () => callRoute(reviewRoute, "/x", { params: { id: claim.id } });
    actor = claimant;
    expect((await get()).status).toBe(403);
    actor = otherOfficer;
    expect((await get()).status).toBe(404);
    actor = admin;
    expect((await get()).status).toBe(200);
  });

  it("can fetch missing names again, and says so when the annuity platform is down", async () => {
    const claim = await annuityClaim({}, false);
    actor = officer;
    expect((await review(claim.id)).policy?.awaitingDetails).toBe(true);
    // Without a name there is nothing to check the ID against.
    expect((await confirm(claim.id, IDS.spouse)).status).toBe(422);

    directory.policies.clear();
    expect((await post(detailsRoute, claim.id)).status).toBe(503);
    directory.policies.set(IDS.policy, policyDetails);
    expect((await post(detailsRoute, claim.id)).status).toBe(200);
    expect((await review(claim.id)).policy?.awaitingDetails).toBe(false);
  });
});

describe("approval", () => {
  it("fixes the confirmed beneficiary's share", async () => {
    const claim = await annuityClaim();
    actor = officer;
    expect((await confirm(claim.id, IDS.spouse)).status).toBe(200);
    expect((await approve(claim.id, "290400000")).status).toBe(200);
    expect(await claimRow(claim.id)).toMatchObject({
      status: "APPROVED",
      approvedAmountMinor: 290_400_000n,
      decidedAt: expect.any(Date),
    });
    const actions = (await testDb().auditLog.findMany({ where: { entityId: claim.id } })).map(
      (a) => a.action,
    );
    expect(actions.sort()).toEqual([
      "claim.amount_approved",
      "claim.beneficiary_confirmed",
      "claim.status_changed",
      "payout.created",
    ]);
  });

  it("pays a life policy's sum assured", async () => {
    const policy = await createPolicy();
    const bene = await testDb().beneficiary.create({
      data: { policyId: policy.id, fullName: "B", shareBps: 10_000 },
    });
    const claim = await createClaim({
      claimantId: claimant.id,
      policyId: policy.id,
      assignedOfficerId: officer.id,
      status: "UNDER_REVIEW",
    });
    actor = officer;
    await confirm(claim.id, bene.id);
    expect((await approve(claim.id, "500000000")).status).toBe(200);
  });

  const unchanged = async (id: string) => {
    expect(await claimRow(id)).toMatchObject({ status: "UNDER_REVIEW", approvedAmountMinor: null });
    expect(await testDb().claimStatusHistory.count({ where: { claimId: id } })).toBe(0);
  };

  it("is refused, and changes nothing, until the beneficiary is confirmed", async () => {
    const claim = await annuityClaim();
    actor = officer;
    expect((await approve(claim.id, "290400000")).status).toBe(409);
    await unchanged(claim.id);
  });

  it("is refused while a payment is in flight, then uses the settled amount", async () => {
    const claim = await annuityClaim({ paymentsInFlight: 1 });
    actor = officer;
    await confirm(claim.id, IDS.spouse);
    const before = await review(claim.id);
    expect(before.blockers).toMatchObject([{ code: "PAYMENTS_IN_FLIGHT" }]);
    expect((await approve(claim.id, before.payableMinor!)).status).toBe(409);
    await unchanged(claim.id);

    await receive(paymentSettled({ kind: "contribution", periodStart: undefined, amountMinor: 1_000_000 }));
    // The officer still has the old amount on screen.
    expect((await approve(claim.id, before.payableMinor!)).status).toBe(409);
    await unchanged(claim.id);
    expect((await review(claim.id)).payableMinor).toBe("291000000");
    expect((await approve(claim.id, "291000000")).status).toBe(200);
  });

  it("is refused when nothing is payable; the claim can be rejected instead", async () => {
    const claim = await annuityClaim({
      phase: "INCOME",
      fundValueMinor: null,
      contributionsAfterDeathMinor: 0,
    });
    actor = officer;
    await confirm(claim.id, IDS.spouse);
    expect((await review(claim.id)).blockers).toMatchObject([{ code: "NOTHING_PAYABLE" }]);
    expect((await approve(claim.id, "0")).status).toBe(409);
    expect((await act(claim.id, "reject", { reason: "No benefit due." })).status).toBe(200);
  });

  it("is refused for an admin, who may assign but not decide", async () => {
    const claim = await annuityClaim();
    actor = officer;
    await confirm(claim.id, IDS.spouse);
    actor = admin;
    expect((await approve(claim.id, "290400000")).status).toBe(403);
    expect((await act(claim.id, "reject", { reason: "Because." })).status).toBe(403);
    await unchanged(claim.id);
  });

  it("happens once when sent twice", async () => {
    const claim = await annuityClaim();
    actor = officer;
    await confirm(claim.id, IDS.spouse);
    const results = await Promise.all([approve(claim.id, "290400000"), approve(claim.id, "290400000")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await testDb().claimStatusHistory.count({ where: { claimId: claim.id } })).toBe(1);
  });
});

describe("one claim per beneficiary", () => {
  it("stops a second claimant being confirmed as the same person, until the first is rejected", async () => {
    const first = await annuityClaim();
    const second = await claimOnAnnuity((await createUser("CLAIMANT")).id);
    actor = officer;
    expect((await confirm(first.id, IDS.spouse)).status).toBe(200);
    expect((await confirm(second.id, IDS.spouse)).status).toBe(409);
    expect((await confirm(second.id, IDS.child)).status).toBe(200);

    await act(first.id, "reject", { reason: "Not the person named on the policy." });
    expect((await confirm(second.id, IDS.spouse)).status).toBe(200);
  });

  it("refuses a beneficiary of another policy", async () => {
    const claim = await annuityClaim();
    const other = await testDb().beneficiary.create({
      data: { policyId: (await createPolicy()).id, fullName: "X", shareBps: 10_000 },
    });
    actor = officer;
    expect((await confirm(claim.id, other.id)).status).toBe(422);
  });
});

describe("other decisions", () => {
  it("asks for information, with a message the claimant can see", async () => {
    const claim = await annuityClaim();
    actor = officer;
    expect((await act(claim.id, "request-info", { reason: "Please send a clearer scan." })).status).toBe(200);
    expect(await testDb().infoRequest.findMany()).toMatchObject([
      { claimId: claim.id, message: "Please send a clearer scan.", requestedById: officer.id },
    ]);
  });

  it("needs a reason, the current version and the assigned officer", async () => {
    const claim = await annuityClaim();
    actor = officer;
    expect((await act(claim.id, "reject", { reason: "  " })).status).toBe(422);
    expect((await act(claim.id, "reject", { reason: "Because.", version: 99 })).status).toBe(409);
    actor = otherOfficer;
    expect((await act(claim.id, "reject", { reason: "Because." })).status).toBe(404);
    actor = claimant;
    expect((await act(claim.id, "reject", { reason: "Because." })).status).toBe(403);
  });

  it("closes a rejected claim, but not one still under review", async () => {
    const claim = await annuityClaim();
    actor = admin;
    expect((await act(claim.id, "close")).status).toBe(409);
    actor = officer;
    await act(claim.id, "reject", { reason: "Because." });
    actor = admin;
    expect((await act(claim.id, "close")).status).toBe(200);
  });
});

describe("document links", () => {
  it("are short-lived, scoped and audited", async () => {
    const claim = await annuityClaim();
    const document = await testDb().claimDocument.create({
      data: {
        claimId: claim.id,
        docType: "CLAIMANT_ID",
        storageKey: "claims/k.pdf",
        originalFilename: "id.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
        sha256: "0".repeat(64),
        uploadedById: claimant.id,
      },
    });
    const link = () => callRoute(linkRoute, "/x", { params: { id: document.id } });
    for (const a of [otherOfficer, asActor(await createUser("CLAIMANT"))]) {
      actor = a;
      expect((await link()).status).toBe(404);
    }
    expect(await testDb().auditLog.count({ where: { action: "document.viewed" } })).toBe(0);

    actor = officer;
    expect((await link()).data).toEqual({
      url: "https://storage.test/claims/k.pdf?expires=60",
      mimeType: "application/pdf",
    });
    expect(await testDb().auditLog.findMany({ where: { action: "document.viewed" } })).toMatchObject([
      { actorId: officer.id, entityId: claim.id, after: { documentId: document.id } },
    ]);
  });
});
