import type { MockPayment, PrismaClient } from "@/generated/prisma/client";
import type { PaymentEvent } from "./events";
import type { PaymentGateway } from "./gateway";

export const MOCK_MODES = ["normal", "timeout-once", "fail"] as const;
/**
 * - normal: accepts, then confirms by webhook
 * - timeout-once: makes the payment but loses its first answer, the case that tempts a caller to pay twice
 * - fail: accepts, then reports by webhook that the payment failed
 */
export type MockMode = (typeof MOCK_MODES)[number];

/**
 * A pretend payment provider. No money moves. It keeps its payments in its own table, so like a real
 * provider it still remembers a key after this app restarts. Asking again also sends the webhook again.
 */
export function createMockPaymentGateway(deps: {
  prisma: PrismaClient;
  mode: MockMode;
  /** Sends a webhook. Must not block: a real provider's webhooks arrive on their own time. */
  deliver: (event: PaymentEvent) => void;
}): PaymentGateway {
  const { prisma, mode, deliver } = deps;
  return {
    async createPayment({ idempotencyKey, amountMinor, currency }) {
      const failureCode = mode === "fail" ? "account_closed" : null;
      const { count } = await prisma.mockPayment.createMany({
        data: { idempotencyKey, amountMinor, currency, failureCode },
        skipDuplicates: true, // the unique key is what makes a repeat harmless
      });
      const payment = await prisma.mockPayment.findUniqueOrThrow({ where: { idempotencyKey } });
      if (payment.amountMinor !== amountMinor || payment.currency !== currency) {
        throw new Error("Idempotency key reused for a different payment");
      }
      deliver(toEvent(payment));
      if (mode === "timeout-once" && count === 1) throw new Error("Payment provider timed out (simulated)");
      return { reference: payment.id };
    },
  };
}

function toEvent(payment: MockPayment): PaymentEvent {
  const { id: reference, idempotencyKey, currency, failureCode } = payment;
  const data = { reference, idempotencyKey, amountMinor: payment.amountMinor.toString(), currency };
  // One event id per payment, so every delivery of it is recognisably the same event.
  const id = `evt_${reference}`;
  return failureCode
    ? { id, type: "payment.failed", data: { ...data, failureCode } }
    : { id, type: "payment.succeeded", data };
}
