import type { IsoDate } from "./calendar";

/** What the annuity platform reported when the policyholder died. Money is in kobo. */
export interface SettlementFigures {
  dateOfDeath: IsoDate;
  phase: "SAVING" | "INCOME";
  /** Null in INCOME: the fund has bought a lifetime income. */
  fundValueMinor: bigint | null;
  contributionsAfterDeathMinor: bigint;
  incomeOwedMinor: bigint;
  incomeOverpaidMinor: bigint;
  /** Payments whose outcome was still unknown when the death was reported. */
  paymentsInFlight: number;
}

/** A payment that was in flight, now settled. */
export interface LatePayment {
  kind: "contribution" | "payout";
  paymentIds: string[];
  amountMinor: bigint;
  outcome: "paid" | "failed";
  /** The month a payout was for. */
  periodStart?: IsoDate;
}

export interface BenefitPosition {
  /** Payable to all beneficiaries together. Can be zero. */
  benefitMinor: bigint;
  /** For the officer to see. Never deducted automatically. */
  incomeOverpaidMinor: bigint;
  /** Approval is blocked until this is zero. */
  paymentsInFlight: number;
}

/**
 * Brings the reported figures up to date with payments that settled afterwards. Works from the full
 * list every time, so the order events arrive in does not matter.
 *
 * One formula serves both phases: a figure that does not apply to a phase is zero in it.
 */
export function applyLatePayments(figures: SettlementFigures, payments: LatePayment[]): BenefitPosition {
  let benefitMinor =
    (figures.fundValueMinor ?? 0n) + figures.contributionsAfterDeathMinor + figures.incomeOwedMinor;
  let incomeOverpaidMinor = figures.incomeOverpaidMinor;
  const settled = new Set<string>();

  for (const p of payments) {
    if (p.paymentIds.every((id) => settled.has(id))) continue;
    p.paymentIds.forEach((id) => settled.add(id));

    if (p.kind === "contribution") {
      if (p.outcome === "paid") benefitMinor += p.amountMinor; // taken after the policy ended: due back
      continue;
    }
    const livedToSeeIt = p.periodStart !== undefined && p.periodStart <= figures.dateOfDeath;
    if (p.outcome === "failed" && livedToSeeIt) benefitMinor += p.amountMinor;
    if (p.outcome === "paid" && !livedToSeeIt) incomeOverpaidMinor += p.amountMinor;
  }

  return {
    benefitMinor,
    incomeOverpaidMinor,
    // Counts payments, not events: a first purchase settles several in one event.
    paymentsInFlight: Math.max(0, figures.paymentsInFlight - settled.size),
  };
}

const FULL_SHARE_BPS = 10_000;

/**
 * Splits an amount by share, in whole kobo. Each share is rounded down, then the leftover kobo go one
 * each to beneficiaries in id order, so every share is the same whoever is approved first and they
 * always add up to the total.
 */
export function splitByShare(
  totalMinor: bigint,
  beneficiaries: { id: string; shareBps: number }[],
): Map<string, bigint> {
  const bps = beneficiaries.reduce((sum, b) => sum + b.shareBps, 0);
  if (bps !== FULL_SHARE_BPS) throw new Error(`Shares total ${bps}, expected ${FULL_SHARE_BPS}`);

  const ordered = [...beneficiaries].sort((a, b) => (a.id < b.id ? -1 : 1));
  const shares = ordered.map((b) => (totalMinor * BigInt(b.shareBps)) / BigInt(FULL_SHARE_BPS));
  const leftover = totalMinor - shares.reduce((sum, s) => sum + s, 0n);
  return new Map(ordered.map((b, i) => [b.id, shares[i]! + (BigInt(i) < leftover ? 1n : 0n)]));
}
