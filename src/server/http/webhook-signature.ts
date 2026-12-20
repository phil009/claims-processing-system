import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_SECONDS = 5 * 60;

const hmac = (secret: string, timestamp: string, body: Buffer) =>
  createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();

/** Lowercase hex HMAC-SHA256 of `timestamp + "." + raw body`. */
export function signWebhook(secret: string, timestamp: string, body: Buffer): string {
  return hmac(secret, timestamp, body).toString("hex");
}

/**
 * Checks a webhook's signature. The timestamp is signed too, so a captured request cannot be replayed
 * after five minutes. Pass the body exactly as received: parsing and re-serialising it would change
 * the bytes.
 */
export function verifyWebhook(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  body: Buffer;
  now: Date;
}): boolean {
  const { secret, timestamp, signature, body, now } = input;
  if (!timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(Math.floor(now.getTime() / 1000) - Number(timestamp)) > MAX_AGE_SECONDS) return false;

  return timingSafeEqual(hmac(secret, timestamp, body), Buffer.from(signature, "hex"));
}
