import { getContainer } from "@/server/container";
import { serverEnv } from "@/server/env";
import { webhookRoute } from "@/server/http/webhook-route";
import { paymentEventSchema } from "@/server/payments/events";

/** Events from the payment provider. The only way a claim becomes Paid. */
export const POST = webhookRoute({
  secret: () => serverEnv().PAYMENT_WEBHOOK_SECRET,
  headerPrefix: "x-payment",
  schema: paymentEventSchema,
  receive: (event) => getContainer().services.payouts.receive(event),
});
