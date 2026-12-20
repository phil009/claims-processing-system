import { describe, expect, it } from "vitest";
import { claimScopeFor, isClaimInScope, requireActor, requireRole } from "@/server/domain/access-policy";
import type { Role, UserActor } from "@/server/domain/actor";
import { ForbiddenError, UnauthenticatedError } from "@/server/domain/errors";

const actor = (role: Role, id = "u-1"): UserActor => ({
  kind: "user",
  id,
  role,
  email: "x@example.test",
  fullName: "X",
});

describe("claimScopeFor", () => {
  it("gives admins every claim", () => {
    expect(claimScopeFor(actor("ADMIN"))).toEqual({ kind: "all" });
  });
  it("limits officers to claims assigned to them", () => {
    expect(claimScopeFor(actor("CLAIMS_OFFICER", "o-1"))).toEqual({
      kind: "assignedOfficer",
      officerId: "o-1",
    });
  });
  it("limits claimants to claims they filed", () => {
    expect(claimScopeFor(actor("CLAIMANT", "c-1"))).toEqual({ kind: "claimant", claimantId: "c-1" });
  });
});

describe("isClaimInScope", () => {
  const claim = { claimantId: "c-1", assignedOfficerId: "o-1" };
  it.each([
    [actor("ADMIN"), true],
    [actor("CLAIMS_OFFICER", "o-1"), true],
    [actor("CLAIMS_OFFICER", "o-2"), false],
    [actor("CLAIMANT", "c-1"), true],
    [actor("CLAIMANT", "c-2"), false],
  ])("%o → %s", (a, expected) => {
    expect(isClaimInScope(claimScopeFor(a), claim)).toBe(expected);
  });

  it("an officer never matches an unassigned claim", () => {
    expect(
      isClaimInScope(claimScopeFor(actor("CLAIMS_OFFICER", "o-1")), {
        claimantId: "c-1",
        assignedOfficerId: null,
      }),
    ).toBe(false);
  });
});

describe("requireActor / requireRole", () => {
  it("throws Unauthenticated for a missing actor", () => {
    expect(() => requireActor(null)).toThrow(UnauthenticatedError);
    expect(() => requireRole(null, ["ADMIN"])).toThrow(UnauthenticatedError);
  });
  it("throws Forbidden for a role outside the allowed list", () => {
    expect(() => requireRole(actor("CLAIMS_OFFICER"), ["ADMIN"])).toThrow(ForbiddenError);
    expect(() => requireRole(actor("CLAIMANT"), ["CLAIMS_OFFICER", "ADMIN"])).toThrow(ForbiddenError);
  });
  it("returns the actor when the role is allowed", () => {
    const a = actor("ADMIN");
    expect(requireRole(a, ["CLAIMS_OFFICER", "ADMIN"])).toBe(a);
  });
});
