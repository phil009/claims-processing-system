import type { IsoDate } from "./calendar";

export interface CoveragePolicy {
  productType: "TERM_LIFE" | "WHOLE_LIFE" | "DEFERRED_ANNUITY" | "SAVINGS_ONLY";
  status: "ACTIVE" | "LAPSED" | "CANCELLED" | "MATURED" | "TERMINATED";
  coverageStartDate: IsoDate | null;
  coverageEndDate: IsoDate | null;
  /** The annuity platform has told us the policyholder died. */
  hasDeathSettlement: boolean;
}

export type CoverageRejection =
  "POLICY_NOT_FOUND" | "POLICY_NOT_ACTIVE" | "NO_DEATH_BENEFIT" | "OUTSIDE_COVER_PERIOD";

export type CoverageResult =
  | { outcome: "COVERED" }
  /** An annuity whose death has not been reported to us. A person decides, not this check. */
  | { outcome: "AWAITING_CONFIRMATION" }
  | { outcome: "REJECTED"; code: CoverageRejection; reason: string };

/** Shown to the claimant, so they say what is wrong without revealing anything about the policy. */
const REASONS: Record<CoverageRejection, string> = {
  POLICY_NOT_FOUND: "We could not find a policy with this number. Please check it and file again.",
  POLICY_NOT_ACTIVE: "This policy is not active, so it does not cover a claim.",
  NO_DEATH_BENEFIT: "This policy does not include a benefit on death.",
  OUTSIDE_COVER_PERIOD: "The date of death is outside the period this policy covers.",
};

const reject = (code: CoverageRejection): CoverageResult => ({
  outcome: "REJECTED",
  code,
  reason: REASONS[code],
});

/** Policy numbers issued by the annuity platform. */
export const isAnnuityPolicyNumber = (policyNumber: string) => policyNumber.startsWith("LCA-");

/** "Is the policy active, and does it cover this claim?" */
export function checkCoverage(input: {
  policyNumber: string;
  policy: CoveragePolicy | null;
  dateOfDeath: IsoDate;
}): CoverageResult {
  const { policy, dateOfDeath } = input;
  if (!policy) {
    return isAnnuityPolicyNumber(input.policyNumber)
      ? { outcome: "AWAITING_CONFIRMATION" }
      : reject("POLICY_NOT_FOUND");
  }
  // An annuity ends the moment its death is reported, so its status says nothing about cover.
  // The report itself is the proof.
  if (policy.productType === "DEFERRED_ANNUITY") {
    return { outcome: policy.hasDeathSettlement ? "COVERED" : "AWAITING_CONFIRMATION" };
  }
  if (policy.productType === "SAVINGS_ONLY") return reject("NO_DEATH_BENEFIT");
  if (policy.status !== "ACTIVE") return reject("POLICY_NOT_ACTIVE");
  const started = policy.coverageStartDate !== null && dateOfDeath >= policy.coverageStartDate;
  const ended = policy.coverageEndDate !== null && dateOfDeath > policy.coverageEndDate;
  return started && !ended ? { outcome: "COVERED" } : reject("OUTSIDE_COVER_PERIOD");
}
