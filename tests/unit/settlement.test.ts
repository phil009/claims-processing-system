import { describe, expect, it } from "vitest";
import {
  applyLatePayments,
  splitByShare,
  type LatePayment,
  type SettlementFigures,
} from "@/server/domain/settlement";

const figures = (o: Partial<SettlementFigures> = {}): SettlementFigures => ({
  dateOfDeath: "2026-12-01",
  phase: "SAVING",
  fundValueMinor: 480_000_000n,
  contributionsAfterDeathMinor: 4_000_000n,
  incomeOwedMinor: 0n,
  incomeOverpaidMinor: 0n,
  paymentsInFlight: 0,
  ...o,
});
const income = (o: Partial<SettlementFigures> = {}) =>
  figures({ phase: "INCOME", fundValueMinor: null, contributionsAfterDeathMinor: 0n, ...o });
const late = (o: Partial<LatePayment> = {}): LatePayment => ({
  kind: "contribution",
  paymentIds: ["p1"],
  amountMinor: 5_000_000n,
  outcome: "paid",
  ...o,
});

describe("benefit payable", () => {
  it("SAVING: fund value plus contributions taken after the death", () =>
    expect(applyLatePayments(figures(), []).benefitMinor).toBe(484_000_000n));
  it("INCOME: income owed, plus any contribution taken after the death", () => {
    expect(applyLatePayments(income({ incomeOwedMinor: 10_000_000n }), []).benefitMinor).toBe(10_000_000n);
    expect(applyLatePayments(income({ contributionsAfterDeathMinor: 7n }), []).benefitMinor).toBe(7n);
  });
  it("shows overpaid income but never deducts it", () =>
    expect(applyLatePayments(income({ incomeOwedMinor: 10n, incomeOverpaidMinor: 99n }), [])).toMatchObject({
      benefitMinor: 10n,
      incomeOverpaidMinor: 99n,
    }));
  it("can be zero when every month was paid", () =>
    expect(applyLatePayments(income(), []).benefitMinor).toBe(0n));
});

describe("payments that settle after the policy ended", () => {
  const inFlight = income({ paymentsInFlight: 1 });
  const payout = (o: Partial<LatePayment>) => late({ kind: "payout", periodStart: "2026-12-01", ...o });

  it.each([
    ["contribution paid: refunded", late(), 5_000_000n, 0n],
    ["contribution failed: nothing due", late({ outcome: "failed" }), 0n, 0n],
    ["payout failed, month lived to see: owed", payout({ outcome: "failed" }), 5_000_000n, 0n],
    [
      "payout failed, month after death: nothing",
      payout({ outcome: "failed", periodStart: "2026-12-02" }),
      0n,
      0n,
    ],
    ["payout paid, month lived to see: nothing", payout({}), 0n, 0n],
    ["payout paid, month after death: overpaid", payout({ periodStart: "2026-12-02" }), 0n, 5_000_000n],
  ])("%s", (_name, payment, benefitMinor, incomeOverpaidMinor) => {
    expect(applyLatePayments(inFlight, [payment])).toMatchObject({
      benefitMinor,
      incomeOverpaidMinor,
      paymentsInFlight: 0,
    });
  });

  it("counts payments, not events: one event can settle several", () => {
    const s = figures({ paymentsInFlight: 3 });
    expect(applyLatePayments(s, [late({ paymentIds: ["a", "b"] })]).paymentsInFlight).toBe(1);
    expect(
      applyLatePayments(s, [late({ paymentIds: ["a", "b"] }), late({ paymentIds: ["c"] })]).paymentsInFlight,
    ).toBe(0);
  });
  it("ignores a payment it has already counted", () => {
    const once = applyLatePayments(inFlight, [late()]);
    expect(applyLatePayments(inFlight, [late(), late()])).toEqual(once);
  });
});

describe("splitByShare", () => {
  const split = (total: bigint, shares: number[]) => [
    ...splitByShare(
      total,
      shares.map((shareBps, i) => ({ id: `b${i}`, shareBps })),
    ).values(),
  ];

  it("splits exactly when it can", () => expect(split(1000n, [6000, 4000])).toEqual([600n, 400n]));
  it("gives leftover kobo to the lowest ids, one each", () => {
    expect(split(100n, [3333, 3333, 3334])).toEqual([34n, 33n, 33n]);
    expect(split(1n, [5000, 5000])).toEqual([1n, 0n]);
  });
  it("does not depend on the order beneficiaries are listed in", () => {
    const a = { id: "a", shareBps: 5000 };
    const b = { id: "b", shareBps: 5000 };
    expect(splitByShare(3n, [b, a]).get("a")).toBe(2n);
    expect(splitByShare(3n, [a, b]).get("a")).toBe(2n);
  });
  it("always adds up to the total", () => {
    for (const total of [0n, 1n, 7n, 99_999n, 484_000_001n]) {
      for (const shares of [
        [10000],
        [1, 9999],
        [3333, 3333, 3334],
        [1429, 1429, 1429, 1429, 1428, 1428, 1428],
      ]) {
        expect(split(total, shares).reduce((x, y) => x + y, 0n)).toBe(total);
      }
    }
  });
  it("refuses shares that do not total 100%", () => expect(() => split(100n, [5000, 4999])).toThrow(/10000/));
});
