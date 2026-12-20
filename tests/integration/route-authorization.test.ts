/**
 * Role and scope enforcement on the real route handlers, against a real database.
 * Only authentication is faked (which user is "signed in"); everything from the route wrapper down
 * to SQL is the production code path.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserActor } from "@/server/domain/actor";
import { asActor, createClaim, createPolicy, createUser, resetDb } from "../helpers/db";
import { fakeDependencies } from "../helpers/fakes";
import { callRoute } from "../helpers/routes";

let currentActor: UserActor | null = null;

vi.mock("@/server/auth/session", () => ({
  getCurrentActor: vi.fn(async () => currentActor),
}));

vi.mock("@/server/container", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/container")>();
  return { ...actual, getContainer: () => actual.createContainer(fakeDependencies()) };
});

const { GET: getMe } = await import("@/app/api/me/route");
const { GET: listClaims } = await import("@/app/api/claims/route");
const { GET: getClaim } = await import("@/app/api/claims/[id]/route");
const { GET: listOfficers } = await import("@/app/api/admin/officers/route");

type ClaimDto = { id: string; claimant?: unknown; assignedOfficer?: unknown };

async function world() {
  const [admin, officerA, officerB, claimantA, claimantB] = await Promise.all([
    createUser("ADMIN"),
    createUser("CLAIMS_OFFICER"),
    createUser("CLAIMS_OFFICER"),
    createUser("CLAIMANT"),
    createUser("CLAIMANT"),
  ]);
  const policy = await createPolicy();
  const claimA1 = await createClaim({
    claimantId: claimantA.id,
    policyId: policy.id,
    assignedOfficerId: officerA.id,
    status: "UNDER_REVIEW",
  });
  const claimA2 = await createClaim({ claimantId: claimantA.id, policyId: policy.id });
  const claimB1 = await createClaim({
    claimantId: claimantB.id,
    policyId: policy.id,
    assignedOfficerId: officerB.id,
    status: "UNDER_REVIEW",
  });
  return { admin, officerA, officerB, claimantA, claimantB, claimA1, claimA2, claimB1 };
}

beforeEach(async () => {
  await resetDb();
  currentActor = null;
});

describe("unauthenticated requests", () => {
  it.each([
    ["GET /api/me", () => callRoute(getMe, "/api/me")],
    ["GET /api/claims", () => callRoute(listClaims, "/api/claims")],
    [
      "GET /api/claims/:id",
      () => callRoute(getClaim, "/api/claims/x", { params: { id: crypto.randomUUID() } }),
    ],
    ["GET /api/admin/officers", () => callRoute(listOfficers, "/api/admin/officers")],
  ])("%s → 401", async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(res.error?.code).toBe("UNAUTHENTICATED");
  });
});

describe("GET /api/admin/officers (admin only)", () => {
  it("rejects claimants and officers with 403", async () => {
    const w = await world();
    for (const user of [w.claimantA, w.officerA]) {
      currentActor = asActor(user);
      const res = await callRoute(listOfficers, "/api/admin/officers");
      expect(res.status).toBe(403);
    }
  });

  it("lists only active officers for an admin", async () => {
    const w = await world();
    await createUser("CLAIMS_OFFICER", { isActive: false });
    currentActor = asActor(w.admin);
    const res = await callRoute(listOfficers, "/api/admin/officers");
    expect(res.status).toBe(200);
    const ids = (res.data as { id: string }[]).map((o) => o.id).sort();
    expect(ids).toEqual([w.officerA.id, w.officerB.id].sort());
  });
});

describe("GET /api/claims (scoped list)", () => {
  it("a claimant sees only their own claims, without staff-only fields", async () => {
    const w = await world();
    currentActor = asActor(w.claimantA);
    const res = await callRoute(listClaims, "/api/claims");
    const items = (res.data as { items: ClaimDto[] }).items;
    expect(items.map((c) => c.id).sort()).toEqual([w.claimA1.id, w.claimA2.id].sort());
    for (const c of items) {
      expect(c).not.toHaveProperty("claimant");
      expect(c).not.toHaveProperty("assignedOfficer");
    }
  });

  it("an officer sees only claims assigned to them", async () => {
    const w = await world();
    currentActor = asActor(w.officerA);
    const res = await callRoute(listClaims, "/api/claims");
    const items = (res.data as { items: ClaimDto[] }).items;
    expect(items.map((c) => c.id)).toEqual([w.claimA1.id]);
  });

  it("an officer cannot widen their scope with query parameters", async () => {
    const w = await world();
    currentActor = asActor(w.officerA);
    const res = await callRoute(listClaims, `/api/claims?assignedOfficerId=${w.officerB.id}`);
    expect(res.status).toBe(422); // unknown query keys are rejected, not ignored
  });

  it("an admin sees every claim", async () => {
    const w = await world();
    currentActor = asActor(w.admin);
    const res = await callRoute(listClaims, "/api/claims");
    expect((res.data as { total: number }).total).toBe(3);
  });

  it("validates the status filter", async () => {
    const w = await world();
    currentActor = asActor(w.admin);
    const ok = await callRoute(listClaims, "/api/claims?status=SUBMITTED");
    expect((ok.data as { items: ClaimDto[] }).items.map((c) => c.id)).toEqual([w.claimA2.id]);
    const bad = await callRoute(listClaims, "/api/claims?status=HACKED");
    expect(bad.status).toBe(422);
  });
});

describe("GET /api/claims/:id (scoped read)", () => {
  it("returns 404, not 403, for another officer's claim (no id probing)", async () => {
    const w = await world();
    currentActor = asActor(w.officerA);
    const res = await callRoute(getClaim, "/api/claims/x", { params: { id: w.claimB1.id } });
    expect(res.status).toBe(404);
  });

  it("returns 404 for another claimant's claim", async () => {
    const w = await world();
    currentActor = asActor(w.claimantA);
    const res = await callRoute(getClaim, "/api/claims/x", { params: { id: w.claimB1.id } });
    expect(res.status).toBe(404);
  });

  it("returns the claim to its assigned officer and to an admin", async () => {
    const w = await world();
    for (const user of [w.officerB, w.admin]) {
      currentActor = asActor(user);
      const res = await callRoute(getClaim, "/api/claims/x", { params: { id: w.claimB1.id } });
      expect(res.status).toBe(200);
      expect((res.data as ClaimDto).id).toBe(w.claimB1.id);
    }
  });

  it("rejects a malformed id with 422 before touching the database", async () => {
    const w = await world();
    currentActor = asActor(w.admin);
    const res = await callRoute(getClaim, "/api/claims/x", { params: { id: "../../etc/passwd" } });
    expect(res.status).toBe(422);
  });
});
