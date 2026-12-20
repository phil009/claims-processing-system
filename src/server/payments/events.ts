import { z } from "zod";

/** Events the payment provider sends to POST /api/webhooks/payments. */
const payment = {
  /** The provider's id for the payment. */
  reference: z.string().min(1).max(100),
  idempotencyKey: z.string().min(1).max(100),
  amountMinor: z.string().regex(/^\d{1,18}$/),
  currency: z.string().length(3),
};
const envelope = { id: z.string().min(1).max(100) };

export const paymentEventSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("payment.succeeded"), data: z.object(payment) }),
  z.object({
    ...envelope,
    type: z.literal("payment.failed"),
    data: z.object({ ...payment, failureCode: z.string().regex(/^[a-z_]{1,50}$/) }),
  }),
]);

export type PaymentEvent = z.infer<typeof paymentEventSchema>;
