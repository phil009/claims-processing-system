/** Notifications, the audit log and the metrics, through the real routes and database. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimStatus } from "@/server/domain/claim-state-machine";
import { systemActor, type Actor, type UserActor } from "@/server/domain/actor";
import type { Email } from "@/server/email/sender";
import type { AuditEntryDto } from "@/server/services/audit-query.service";
import type { Paged } from "@/server/services/claim-query.service";
import { transitionClaim } from "@/server/services/claim-transition";
import type { MetricsDto } from "@/server/services/metrics.service";
import type { NotificationsDto } from "@/server/services/notification.service";
import { asActor, createClaim, createPolicy, createUser, resetDb, testDb } from "../helpers/db";
import { fakeDependencies, NOW } from "../helpers/fakes";
import { pdf } from "../helpers/files";
import { callRoute } from "../helpers/routes";

let actor: UserActor | null = null;
let outbox: Email[] = [];
let answer: () => Promise<"sent" | "refused">;
let emailOn = true;
let afterResponse: (() => Promise<void>)[] = [];

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => afterResponse.push(work),
}));
vi.mock("@/server/auth/session", () => ({ getCurrentActor: vi.fn(async () => actor) }));
vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  const send = async (email: Email) => {
    outbox.push(email);
    return answer();
  };
  return {
    ...actual,
    getContainer: () => actual.createContainer(fakeDependencies({ email: emailOn ? { send } : null })),
  };
});

const { getContainer } = await import("@/server/container");
const { createRepositories } = await import("@/server/repositories");
const { POST: fileRoute } = await import("@/app/api/claims/route");
const { POST: assignRoute } = await import("@/app/api/claims/[id]/assignment/route");
const { GET: listRoute } = await import("@/app/api/notifications/route");
const { POST: readRoute } = await import("@/app/api/notifications/read/route");
const { GET: auditRoute } = await import("@/app/api/admin/audit/route");
const { GET: metricsRoute } = await import("@/app/api/admin/metrics/route");

let admin: UserActor, officer: UserActor, claimant: UserActor, policyId: string, policyNumber: string;

beforeEach(async () => {
  await resetDb();
  outbox = [];
  afterResponse = [];
  emailOn = true;
  answer = async () => "sent";
  admin = asActor(await createUser("ADMIN"));
  officer = asActor(await createUser("CLAIMS_OFFICER"));
  claimant = asActor(await createUser("CLAIMANT"));
  ({ id: policyId, policyNumber } = await createPolicy());
});

const runAfterResponse = async () => {
  for (const work of afterResponse.splice(0)) await work();
};
const newClaim = (status: ClaimStatus = "SUBMITTED", assignedOfficerId: string | null = null) =>
  createClaim({ claimantId: claimant.id, policyId, status, assignedOfficerId });
const assign = async (claimId: string) => {
  actor = admin;
  const res = await callRoute(assignRoute, "/x", {
    method: "POST",
    params: { id: claimId },
    body: { officerId: officer.id, version: 0 },
  });
  expect(res.status).toBe(200);
};
const inbox = async (who: UserActor) => {
  actor = who;
  return (await callRoute(listRoute, "/api/notifications")).data as NotificationsDto;
};

describe("notifications", () => {
  it("tells the claimant about every status change", async () => {
    const claim = await newClaim();
    const provider = systemActor("payment-webhook");
    const steps: [ClaimStatus, Actor, string?][] = [
      ["UNDER_REVIEW", admin],
      ["MORE_INFO_NEEDED", officer, "Please send a clearer scan."],
      ["UNDER_REVIEW", claimant],
      ["APPROVED", officer, "internal note"],
      ["PAID", provider],
      ["CLOSED", admin],
    ];
    let current = { id: claim.id, status: claim.status as ClaimStatus, version: 0 };
    for (const [i, [to, by, reason]] of steps.entries()) {
      await transitionClaim(createRepositories(testDb()), current, {
        to,
        actor: by,
        reason,
        at: new Date(NOW.getTime() + i),
      });
      current = { ...current, status: to, version: current.version + 1 };
    }
    const { items, unread } = await inbox(claimant);
    expect(unread).toBe(6);
    expect(items.map((n) => n.status).reverse()).toEqual(steps.map(([to]) => to));
    expect(items.every((n) => n.claim.id === claim.id)).toBe(true);
    expect(JSON.stringify(items)).toContain("clearer scan");
    expect(JSON.stringify(items)).not.toContain("internal note");
  });

  it("confirms a filed claim, and an automatic rejection with its reason", async () => {
    const file = (number: string) =>
      callRoute(fileRoute, "/api/claims", {
        method: "POST",
        form: { policyNumber: number, dateOfDeath: "2026-12-01", deathCertificate: pdf(), claimantId: pdf() },
      });
    actor = claimant;
    expect((await file(policyNumber)).status).toBe(201);
    expect((await inbox(claimant)).items.map((n) => n.status)).toEqual(["SUBMITTED"]);
    expect((await file("LC-NONE-1")).status).toBe(201);
    expect((await inbox(claimant)).items.map((n) => n.status)).toEqual([
      "REJECTED",
      "SUBMITTED",
      "SUBMITTED",
    ]);
  });

  it("is not sent for a change that did not happen", async () => {
    const claim = await newClaim();
    const attempt = getContainer().services.assignment.assign(admin, claim.id, {
      officerId: claimant.id,
      version: 0,
    });
    await expect(attempt).rejects.toThrow();
    expect(await testDb().notification.count()).toBe(0);
  });

  it("belongs to one person: others cannot read it or mark it read", async () => {
    await assign((await newClaim()).id);
    const other = asActor(await createUser("CLAIMANT"));
    const { items } = await inbox(claimant);
    const markRead = () =>
      callRoute(readRoute, "/x", { method: "POST", body: { upTo: items[0]!.createdAt } });

    expect(await inbox(other)).toEqual({ items: [], unread: 0 });
    expect((await markRead()).status).toBe(200);
    expect((await inbox(claimant)).unread).toBe(1);
    actor = claimant;
    await markRead();
    expect((await inbox(claimant)).unread).toBe(0);
    actor = null;
    expect((await markRead()).status).toBe(401);
  });

  it("leaves ones that arrived after the page was loaded unread", async () => {
    await assign((await newClaim()).id);
    const seen = (await inbox(claimant)).items[0]!;
    await testDb().notification.create({
      data: {
        userId: claimant.id,
        claimId: seen.claim.id,
        type: "CLOSED",
        title: "t",
        body: "b",
        createdAt: new Date(Date.parse(seen.createdAt) + 1),
      },
    });
    await callRoute(readRoute, "/x", { method: "POST", body: { upTo: seen.createdAt } });
    expect((await inbox(claimant)).unread).toBe(1);
  });
});

describe("email", () => {
  const status = async () => (await testDb().notification.findFirstOrThrow()).emailStatus;

  it("goes out once, after the response, with no detail that could expose the claim", async () => {
    const claim = await newClaim();
    await testDb().notification.deleteMany();
    await assign(claim.id);
    expect(outbox).toHaveLength(0);
    await runAfterResponse();
    expect(outbox).toMatchObject([{ to: claimant.email, idempotencyKey: expect.any(String) }]);
    expect(outbox[0]!.text).toContain(claim.reference);
    expect(JSON.stringify(outbox)).not.toContain(claimant.fullName);
    expect(await status()).toBe("SENT");
    await getContainer().services.notifications.sendEmails();
    expect(outbox).toHaveLength(1);
  });

  it("never holds up a claim: an outage is tried again under the same key, a refusal is not", async () => {
    answer = async () => {
      throw new Error("down");
    };
    await assign((await newClaim()).id);
    await runAfterResponse();
    expect(await status()).toBeNull();
    answer = async () => "refused";
    await getContainer().services.notifications.sendEmails();
    expect(outbox[1]!.idempotencyKey).toBe(outbox[0]!.idempotencyKey);
    expect(await status()).toBe("FAILED");
    await getContainer().services.notifications.sendEmails();
    expect(outbox).toHaveLength(2);
  });

  it("is off without a key, and old news is not sent when one is added", async () => {
    emailOn = false;
    await assign((await newClaim()).id);
    expect(afterResponse).toHaveLength(0);
    await testDb().notification.updateMany({ data: { createdAt: new Date(NOW.getTime() - 25 * 3600_000) } });
    emailOn = true;
    await getContainer().services.notifications.sendEmails();
    expect(outbox).toHaveLength(0);
  });
});

describe("the audit log", () => {
  const search = async (query = "") =>
    (await callRoute(auditRoute, `/api/admin/audit${query}`)).data as Paged<AuditEntryDto>;

  it("shows who did what, when, with before and after", async () => {
    const claim = await newClaim();
    await assign(claim.id);
    const { items, total } = await search(`?claim=${claim.reference.toLowerCase()}`);
    expect(total).toBe(2);
    expect(items.find((e) => e.action === "claim.assigned")).toMatchObject({
      actor: admin.fullName,
      actorRole: "ADMIN",
      at: expect.any(String),
      subject: { label: claim.reference, claimId: claim.id },
      // Names instead of ids, for a person to read.
      changes: [{ field: "officer", before: null, after: officer.fullName }],
    });
    expect(items.find((e) => e.action === "claim.status_changed")).toMatchObject({
      changes: [{ field: "status", before: "SUBMITTED", after: "UNDER_REVIEW" }],
    });
  });

  it("filters by claim and action, in pages", async () => {
    const [one, two] = [await newClaim(), await newClaim()];
    await assign(one.id);
    await assign(two.id);
    expect((await search()).total).toBe(4);
    expect((await search("?action=claim.assigned")).total).toBe(2);
    expect((await search(`?action=claim.assigned&claim=${one.reference}`)).total).toBe(1);
    expect((await search("?claim=LC-NOBODY")).total).toBe(0);
    const [a, b] = [await search("?pageSize=3"), await search("?pageSize=3&page=2")];
    expect(new Set([...a.items, ...b.items].map((e) => e.id)).size).toBe(4);
  });

  it("is for admins only", async () => {
    for (const [who, status] of [
      [null, 401],
      [claimant, 403],
      [officer, 403],
      [admin, 200],
    ] as const) {
      actor = who;
      expect((await callRoute(auditRoute, "/x")).status).toBe(status);
      expect((await callRoute(metricsRoute, "/x")).status).toBe(status);
    }
  });
});

describe("metrics", () => {
  const metrics = async () => {
    actor = admin;
    return (await callRoute(metricsRoute, "/x")).data as MetricsDto;
  };

  it("counts every status, including those with no claims", async () => {
    await newClaim();
    await newClaim();
    await newClaim("PAID", officer.id);
    const { claimsByStatus, total } = await metrics();
    expect(total).toBe(3);
    expect(claimsByStatus).toEqual([
      { status: "SUBMITTED", count: 2 },
      { status: "UNDER_REVIEW", count: 0 },
      { status: "MORE_INFO_NEEDED", count: 0 },
      { status: "APPROVED", count: 0 },
      { status: "REJECTED", count: 0 },
      { status: "PAID", count: 1 },
      { status: "CLOSED", count: 0 },
    ]);
  });

  it("averages the time officers take, leaving automatic rejections out", async () => {
    const decided = async (status: ClaimStatus, officerId: string | null, hours: number) => {
      const { id } = await newClaim(status, officerId);
      const submittedAt = new Date("2026-12-01T00:00:00Z");
      const decidedAt = new Date(submittedAt.getTime() + hours * 3600_000);
      await testDb().claim.update({ where: { id }, data: { submittedAt, decidedAt } });
    };
    await decided("APPROVED", officer.id, 10);
    await decided("REJECTED", officer.id, 20);
    await decided("CLOSED", officer.id, 90); // still counts once it has moved on
    await decided("REJECTED", null, 0); // automatic
    await newClaim("UNDER_REVIEW", officer.id); // not decided
    expect((await metrics()).decisions).toEqual({
      count: 3,
      averageSeconds: 40 * 3600,
      medianSeconds: 20 * 3600,
      automaticRejections: 1,
    });
  });

  it("has no average before the first decision", async () => {
    await newClaim();
    expect((await metrics()).decisions).toEqual({
      count: 0,
      averageSeconds: null,
      medianSeconds: null,
      automaticRejections: 0,
    });
  });
});
