import { describe, expect, it } from "vitest";
import { assessBenefit, type AssessmentInput } from "@/server/domain/assessment";

const A = { id: "a", shareBps: 6000 };
const B = { id: "b", shareBps: 4000 };
const annuity = (o: Partial<AssessmentInput> = {}): AssessmentInput => ({
  policy: { sumAssuredMinor: null },
  settlement: {
    dateOfDeath: "2026-12-01",
    phase: "SAVING",
    fundValueMinor: 1000n,
    contributionsAfterDeathMinor: 1n,
    incomeOwedMinor: 0n,
    incomeOverpaidMinor: 0n,
    paymentsInFlight: 0,
  },
  latePayments: [],
  beneficiaries: [A, B],
  confirmedBeneficiaryId: "a",
  ...o,
});

describe("assessBenefit", () => {
  it("pays the confirmed beneficiary their share of the settlement", () =>
    expect(assessBenefit(annuity())).toMatchObject({ totalMinor: 1001n, payableMinor: 601n, blockers: [] }));

  it("uses the sum assured for a life policy", () =>
    expect(
      assessBenefit(
        annuity({ policy: { sumAssuredMinor: 500n }, settlement: null, confirmedBeneficiaryId: "b" }),
      ),
    ).toMatchObject({ totalMinor: 500n, payableMinor: 200n, blockers: [] }));

  it("blocks approval until the claim is linked to a policy", () =>
    expect(assessBenefit(annuity({ policy: null, settlement: null, beneficiaries: [] }))).toMatchObject({
      payableMinor: null,
      blockers: ["AWAITING_CONFIRMATION"],
    }));

  it("blocks approval until an officer confirms the beneficiary", () =>
    expect(assessBenefit(annuity({ confirmedBeneficiaryId: null }))).toMatchObject({
      payableMinor: null,
      blockers: ["BENEFICIARY_NOT_CONFIRMED"],
    }));

  it("blocks approval while a payment is in flight, and includes it once settled", () => {
    const settlement = { ...annuity().settlement!, paymentsInFlight: 1 };
    expect(assessBenefit(annuity({ settlement })).blockers).toEqual(["PAYMENTS_IN_FLIGHT"]);
    const latePayments = [
      { kind: "contribution", paymentIds: ["p"], amountMinor: 9n, outcome: "paid" },
    ] as const;
    expect(
      assessBenefit(
        annuity({ settlement, latePayments: latePayments.map((p) => ({ ...p, paymentIds: ["p"] })) }),
      ),
    ).toMatchObject({ totalMinor: 1010n, blockers: [] });
  });

  it("blocks approval when nothing is payable", () => {
    const settlement = { ...annuity().settlement!, fundValueMinor: null, contributionsAfterDeathMinor: 0n };
    expect(assessBenefit(annuity({ settlement })).blockers).toEqual(["NOTHING_PAYABLE"]);
  });

  it("does not call it nothing payable while a payment could still change that", () => {
    const settlement = {
      ...annuity().settlement!,
      fundValueMinor: null,
      contributionsAfterDeathMinor: 0n,
      paymentsInFlight: 1,
    };
    expect(assessBenefit(annuity({ settlement })).blockers).toEqual(["PAYMENTS_IN_FLIGHT"]);
  });

  it("blocks approval when the shares do not add up", () =>
    expect(assessBenefit(annuity({ beneficiaries: [A] }))).toMatchObject({
      payableMinor: null,
      blockers: ["SHARES_INCOMPLETE"],
    }));
});
