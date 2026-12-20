/** Filing a claim and answering a request for documents, through the real routes and database. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserActor } from "@/server/domain/actor";
import { asActor, createClaim, createPolicy, createUser, resetDb, testDb } from "../helpers/db";
import { FakeStorage, fakeDependencies } from "../helpers/fakes";
import { pdf, upload } from "../helpers/files";
import { callRoute } from "../helpers/routes";

let actor: UserActor | null = null;
let storage = new FakeStorage();

vi.mock("@/server/auth/session", () => ({ getCurrentActor: vi.fn(async () => actor) }));
vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  return { ...actual, getContainer: () => actual.createContainer(fakeDependencies({ storage })) };
});

const { POST: fileClaimRoute } = await import("@/app/api/claims/route");
const { GET: getClaimRoute } = await import("@/app/api/claims/[id]/route");
const { POST: respondRoute } = await import("@/app/api/claims/[id]/documents/route");

type Filed = { id: string; reference: string; status: string };
const file = (policyNumber: string, fields: Record<string, string | File> = {}) =>
  callRoute(fileClaimRoute, "/api/claims", {
    method: "POST",
    form: {
      policyNumber,
      dateOfDeath: "2026-12-01",
      deathCertificate: pdf("certificate.pdf"),
      claimantId: pdf("id.pdf"),
      ...fields,
    },
  });
const detail = async (id: string) =>
  (await callRoute(getClaimRoute, "/api/claims/x", { params: { id } })).data as {
    status: string;
    awaitingConfirmation: boolean;
    infoRequest: string | null;
    timeline: { status: string; reason: string | null }[];
    documents: { type: string; filename: string }[];
  };

beforeEach(async () => {
  await resetDb();
  storage = new FakeStorage();
  actor = asActor(await createUser("CLAIMANT"));
});

describe("POST /api/claims", () => {
  it("files a claim on a policy that covers it", async () => {
    const policy = await createPolicy();
    const res = await file(` ${policy.policyNumber.toLowerCase()} `);
    expect(res.status).toBe(201);
    const filed = res.data as Filed;
    expect(filed).toMatchObject({ status: "SUBMITTED", reference: expect.stringMatching(/^LC-2026-\d{6}$/) });

    expect(await detail(filed.id)).toMatchObject({
      status: "SUBMITTED",
      awaitingConfirmation: false,
      timeline: [{ status: "SUBMITTED" }],
      documents: [{ type: "DEATH_CERTIFICATE", filename: "certificate.pdf" }, { type: "CLAIMANT_ID" }],
    });
    expect(storage.files.size).toBe(2);
    // Keys say nothing about the claim, the person or the original name.
    for (const key of storage.files.keys()) expect(key).toMatch(/^claims\/[0-9a-f-]{36}\.pdf$/);
    expect(await testDb().auditLog.findMany()).toMatchObject([{ action: "claim.filed", entityId: filed.id }]);
  });

  it.each([
    ["unknown", async () => "LC-NOPE-1", /could not find/],
    ["lapsed", async () => (await createPolicy({ status: "LAPSED" })).policyNumber, /not active/],
    [
      "without a death benefit",
      async () => (await createPolicy({ productType: "SAVINGS_ONLY" })).policyNumber,
      /benefit/,
    ],
  ])(
    "rejects at once when the policy is %s, with a reason and without keeping documents",
    async (_n, number, why) => {
      const res = await file(await number());
      expect(res).toMatchObject({ status: 201, data: { status: "REJECTED" } });
      const claim = await detail((res.data as Filed).id);
      expect(claim.timeline.map((t) => t.status)).toEqual(["SUBMITTED", "REJECTED"]);
      expect(claim.timeline[1]!.reason).toMatch(why);
      expect(claim.documents).toEqual([]);
      expect(storage.files.size).toBe(0);
      const audit = await testDb().auditLog.findMany({ where: { action: "claim.status_changed" } });
      expect(audit).toMatchObject([
        {
          actorId: null,
          actorRole: "SYSTEM:coverage-check",
          before: { status: "SUBMITTED" },
          after: { status: "REJECTED" },
        },
      ]);
    },
  );

  it("holds a claim on an annuity whose death has not been reported", async () => {
    const res = await file("LCA-7K3M-Q9PX");
    expect(res.data).toMatchObject({ status: "SUBMITTED" });
    expect(await detail((res.data as Filed).id)).toMatchObject({
      status: "SUBMITTED",
      awaitingConfirmation: true,
    });
  });

  it("allows one open claim per policy, even when two are sent at once", async () => {
    const { policyNumber } = await createPolicy();
    const results = await Promise.all([file(policyNumber), file(policyNumber)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await testDb().claim.count()).toBe(1);
    expect(storage.files.size).toBe(2); // the loser's uploads were removed
  });

  it("lets someone file again after a rejection", async () => {
    await file("LC-NOPE-1");
    expect((await file("LC-NOPE-1")).status).toBe(201);
  });

  it("leaves nothing behind when an upload fails", async () => {
    const { policyNumber } = await createPolicy();
    storage.failOnPut = 2;
    expect((await file(policyNumber)).status).toBe(500);
    expect(storage.files.size).toBe(0);
    expect(await testDb().claim.count()).toBe(0);
  });

  it("stops after ten claims in a day", async () => {
    for (let i = 0; i < 10; i++) expect((await file(`LC-NOPE-${i}`)).status).toBe(201);
    expect((await file("LC-NOPE-10")).status).toBe(429);
  });

  it.each([
    ["a date in the future", { dateOfDeath: "2026-12-21" }],
    ["an impossible date", { dateOfDeath: "2026-02-30" }],
    ["a malformed policy number", { policyNumber: "x' OR 1=1" }],
    ["text in place of a file", { claimantId: "not a file" }],
    [
      "a file that is not what it claims",
      { claimantId: upload(Buffer.from("<html>"), "id.pdf", "application/pdf") },
    ],
    ["unknown fields", { status: "APPROVED" }],
  ])("refuses %s", async (_name, fields) => {
    const { policyNumber } = await createPolicy();
    expect((await file(policyNumber, fields as Record<string, string>)).status).toBe(422);
    expect(await testDb().claim.count()).toBe(0);
    expect(storage.files.size).toBe(0);
  });

  it("is only for claimants, and refuses another site's form", async () => {
    const claimant = actor;
    for (const role of ["CLAIMS_OFFICER", "ADMIN"] as const) {
      actor = asActor(await createUser(role));
      expect((await file("LC-1234")).status).toBe(403);
    }
    actor = null;
    expect((await file("LC-1234")).status).toBe(401);
    actor = claimant;
    const crossSite = await callRoute(fileClaimRoute, "/api/claims", {
      method: "POST",
      form: { policyNumber: "LC-1234" },
      headers: { origin: "https://evil.example" },
    });
    expect(crossSite.status).toBe(403);
  });
});

describe("POST /api/claims/:id/documents", () => {
  const respond = (id: string, form: Record<string, File>) =>
    callRoute(respondRoute, "/api/claims/x/documents", { method: "POST", params: { id }, form });

  async function claimNeedingInfo() {
    const officer = await createUser("CLAIMS_OFFICER");
    const policy = await createPolicy();
    const { id } = (await file(policy.policyNumber)).data as Filed;
    await testDb().claim.update({
      where: { id },
      data: { status: "MORE_INFO_NEEDED", assignedOfficerId: officer.id },
    });
    await testDb().infoRequest.create({
      data: { claimId: id, requestedById: officer.id, message: "Unreadable." },
    });
    return id;
  }

  it("replaces the document, answers the request and returns the claim to review", async () => {
    const id = await claimNeedingInfo();
    expect((await detail(id)).infoRequest).toBe("Unreadable.");
    const res = await respond(id, { deathCertificate: pdf("clearer.pdf") });
    expect(res).toMatchObject({ status: 200, data: { status: "UNDER_REVIEW" } });

    const claim = await detail(id);
    expect(claim).toMatchObject({ status: "UNDER_REVIEW", infoRequest: null });
    expect(claim.documents.map((d) => d.filename).sort()).toEqual(["clearer.pdf", "id.pdf"]);
    // The unreadable one is kept on record.
    expect(await testDb().claimDocument.count({ where: { supersededAt: { not: null } } })).toBe(1);
  });

  it("accepts only one of two answers sent at once", async () => {
    const id = await claimNeedingInfo();
    const results = await Promise.all([
      respond(id, { deathCertificate: pdf() }),
      respond(id, { deathCertificate: pdf() }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(storage.files.size).toBe(3);
  });

  it("needs a document, a claim that is waiting for one, and the claim's own claimant", async () => {
    const id = await claimNeedingInfo();
    expect((await respond(id, {})).status).toBe(422);
    const other = await createClaim({ claimantId: actor!.id, policyId: (await createPolicy()).id });
    expect((await respond(other.id, { supporting: pdf() })).status).toBe(409);
    actor = asActor(await createUser("CLAIMANT"));
    expect((await respond(id, { supporting: pdf() })).status).toBe(404);
  });
});
