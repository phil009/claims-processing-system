import { after } from "next/server";
import { getContainer } from "@/server/container";
import { serverEnv } from "@/server/env";
import { webhookRoute } from "@/server/http/webhook-route";
import { paymentEventSchema } from "@/server/payments/events";

/** Events from the payment provider. The only way a claim becomes Paid. */
export const POST = webhookRoute({
  secret: () => serverEnv().PAYMENT_WEBHOOK_SECRET,
  headerPrefix: "x-payment",
  schema: paymentEventSchema,
  async receive(event) {
    const { payouts, notifications } = getContainer().services;
    const result = await payouts.receive(event);
    after(() => notifications.sendEmails());
    return result;
  },
});
