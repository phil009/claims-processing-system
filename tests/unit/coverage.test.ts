import { describe, expect, it } from "vitest";
import { checkCoverage, type CoveragePolicy } from "@/server/domain/coverage";

const policy = (o: Partial<CoveragePolicy> = {}): CoveragePolicy => ({
  productType: "TERM_LIFE",
  status: "ACTIVE",
  coverageStartDate: "2015-01-01",
  coverageEndDate: "2035-01-01",
  hasDeathSettlement: false,
  ...o,
});
const check = (p: CoveragePolicy | null, dateOfDeath = "2026-10-01", policyNumber = "LC-TL-1") =>
  checkCoverage({ policyNumber, policy: p, dateOfDeath });

describe("life policies", () => {
  it("covers an active policy", () => expect(check(policy())).toEqual({ outcome: "COVERED" }));
  it("covers whole life with no end date", () =>
    expect(check(policy({ productType: "WHOLE_LIFE", coverageEndDate: null })).outcome).toBe("COVERED"));
  it("covers a death on the first and last day", () => {
    expect(check(policy(), "2015-01-01").outcome).toBe("COVERED");
    expect(check(policy(), "2035-01-01").outcome).toBe("COVERED");
  });
  it.each([
    ["an unknown policy", null, "2026-10-01", "POLICY_NOT_FOUND"],
    ["a lapsed policy", policy({ status: "LAPSED" }), "2026-10-01", "POLICY_NOT_ACTIVE"],
    ["a terminated policy", policy({ status: "TERMINATED" }), "2026-10-01", "POLICY_NOT_ACTIVE"],
    ["no death benefit", policy({ productType: "SAVINGS_ONLY" }), "2026-10-01", "NO_DEATH_BENEFIT"],
    ["a death before cover", policy(), "2014-12-31", "OUTSIDE_COVER_PERIOD"],
    ["a death after cover", policy(), "2035-01-02", "OUTSIDE_COVER_PERIOD"],
  ])("rejects %s with a reason", (_name, p, date, code) => {
    expect(check(p as CoveragePolicy | null, date as string)).toMatchObject({
      outcome: "REJECTED",
      code,
      reason: expect.stringMatching(/\w+/),
    });
  });
});

describe("annuity policies", () => {
  const annuity = (o: Partial<CoveragePolicy> = {}) =>
    policy({
      productType: "DEFERRED_ANNUITY",
      status: "TERMINATED",
      coverageStartDate: null,
      coverageEndDate: null,
      ...o,
    });

  it("treats the reported death as proof of cover, although the policy is TERMINATED", () =>
    expect(check(annuity({ hasDeathSettlement: true }), undefined, "LCA-7K3M-Q9PX").outcome).toBe("COVERED"));
  it("holds a claim when the death has not been reported", () => {
    expect(check(null, undefined, "LCA-7K3M-Q9PX").outcome).toBe("AWAITING_CONFIRMATION");
    expect(check(annuity(), undefined, "LCA-7K3M-Q9PX").outcome).toBe("AWAITING_CONFIRMATION");
  });
});
