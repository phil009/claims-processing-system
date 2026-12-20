import { applyLatePayments, splitByShare, type LatePayment, type SettlementFigures } from "./settlement";

/** Why a claim cannot be approved yet, in the order an officer would deal with them. */
export type ApprovalBlocker =
  | "AWAITING_CONFIRMATION" // no policy linked: the death has not been reported to us
  | "BENEFICIARY_NOT_CONFIRMED"
  | "SHARES_INCOMPLETE" // the policy's shares do not total 100%
  | "PAYMENTS_IN_FLIGHT" // the amount may still change
  | "NOTHING_PAYABLE";

/** Offered to the officer when nothing is payable, so every such claimant is told the same thing. */
export const NOTHING_PAYABLE_REASON =
  "There is no benefit to pay on this policy. All income due up to the date of death has already been paid.";

export interface AssessmentInput {
  policy: { sumAssuredMinor: bigint | null } | null;
  /** Annuities only. */
  settlement: SettlementFigures | null;
  latePayments: LatePayment[];
  beneficiaries: { id: string; shareBps: number }[];
  confirmedBeneficiaryId: string | null;
}

export interface Assessment {
  /** Payable to all beneficiaries together. Null until the claim is linked to a policy. */
  totalMinor: bigint | null;
  incomeOverpaidMinor: bigint;
  paymentsInFlight: number;
  shares: Map<string, bigint>;
  /** What this claimant would be paid. Null until a beneficiary is confirmed. */
  payableMinor: bigint | null;
  blockers: ApprovalBlocker[];
}

/** Works out what a claim is worth and whether it can be approved. The only place that decides either. */
export function assessBenefit(input: AssessmentInput): Assessment {
  const { policy, settlement, beneficiaries, confirmedBeneficiaryId } = input;
  const position = settlement && applyLatePayments(settlement, input.latePayments);
  const totalMinor = position?.benefitMinor ?? policy?.sumAssuredMinor ?? null;
  const incomeOverpaidMinor = position?.incomeOverpaidMinor ?? 0n;
  const paymentsInFlight = position?.paymentsInFlight ?? 0;

  if (totalMinor === null) {
    return {
      totalMinor,
      incomeOverpaidMinor,
      paymentsInFlight,
      shares: new Map(),
      payableMinor: null,
      blockers: ["AWAITING_CONFIRMATION"],
    };
  }

  const sharesComplete = beneficiaries.reduce((sum, b) => sum + b.shareBps, 0) === 10_000;
  const shares = sharesComplete ? splitByShare(totalMinor, beneficiaries) : new Map<string, bigint>();
  const payableMinor = confirmedBeneficiaryId ? (shares.get(confirmedBeneficiaryId) ?? null) : null;

  const blockers: ApprovalBlocker[] = [];
  if (!confirmedBeneficiaryId) blockers.push("BENEFICIARY_NOT_CONFIRMED");
  if (!sharesComplete) blockers.push("SHARES_INCOMPLETE");
  if (paymentsInFlight > 0) blockers.push("PAYMENTS_IN_FLIGHT");
  // Only certain once every payment has settled.
  else if (totalMinor === 0n || payableMinor === 0n) blockers.push("NOTHING_PAYABLE");

  return { totalMinor, incomeOverpaidMinor, paymentsInFlight, shares, payableMinor, blockers };
}
