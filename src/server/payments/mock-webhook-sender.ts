import { signWebhook } from "../http/webhook-signature";
import type { Logger } from "../logger";
import type { PaymentEvent } from "./events";

const DELAY_MS = 1_500;

/**
 * The mock provider's side of the webhook: a signed HTTP request to this app, a moment later, through
 * the same public route a real provider would use. It tries once; asking for the payment again resends it.
 */
export function createMockWebhookSender(config: { url: string; secret: string | undefined; logger: Logger }) {
  const { url, secret, logger } = config;

  async function send(event: PaymentEvent): Promise<void> {
    if (!secret) throw new Error("PAYMENT_WEBHOOK_SECRET is not set");
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const res = await fetch(url, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-payment-timestamp": timestamp,
        "x-payment-signature": signWebhook(secret, timestamp, Buffer.from(body)),
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Payment webhook answered ${res.status}`);
  }

  return (event: PaymentEvent): void => {
    setTimeout(() => {
      send(event).catch((err: unknown) =>
        logger.warn({ err, eventId: event.id }, "mock webhook not delivered"),
      );
    }, DELAY_MS);
  };
}
