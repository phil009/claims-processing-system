import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook } from "@/server/http/webhook-signature";

const secret = "s".repeat(32);
const now = new Date("2026-12-20T12:00:00Z");
const seconds = Math.floor(now.getTime() / 1000);
const body = Buffer.from('{"a":"é"}');
const sign = (t: string, b: Buffer = body, s = secret) =>
  createHmac("sha256", s).update(`${t}.`).update(b).digest("hex");
const verify = (o: Partial<Parameters<typeof verifyWebhook>[0]> = {}) =>
  verifyWebhook({ secret, timestamp: String(seconds), signature: sign(String(seconds)), body, now, ...o });

describe("verifyWebhook", () => {
  it("accepts a correct signature", () => expect(verify()).toBe(true));
  it("matches the agreed format: lowercase hex HMAC-SHA256 of timestamp + '.' + body", () => {
    // Fixed vector (checked with openssl), so a change of format on our side fails here and not in front of the annuity platform.
    expect(
      verifyWebhook({
        secret: "0123456789abcdef0123456789abcdef",
        timestamp: "1700000000",
        signature: "1e2c2ee6355795ab95eec5a8f97988ba976569417658f9de7bfeed1214274e28",
        body: Buffer.from('{"x":1}'),
        now: new Date(1_700_000_000_000),
      }),
    ).toBe(true);
  });
  it("rejects a changed body, a different secret and a reused signature with a new timestamp", () => {
    expect(verify({ body: Buffer.from('{"a":"e"}') })).toBe(false);
    expect(verify({ signature: sign(String(seconds), body, "x".repeat(32)) })).toBe(false);
    expect(verify({ timestamp: String(seconds + 1) })).toBe(false);
  });
  it("allows five minutes either way and no more", () => {
    for (const [offset, ok] of [
      [300, true],
      [-300, true],
      [301, false],
      [-301, false],
    ] as const) {
      const t = String(seconds + offset);
      expect(verify({ timestamp: t, signature: sign(t) }), String(offset)).toBe(ok);
    }
  });
  it("rejects missing or malformed headers", () => {
    for (const signature of [null, "", "zz", sign(String(seconds)).toUpperCase()])
      expect(verify({ signature })).toBe(false);
    for (const timestamp of [null, "", "NaN", "1e9", " 1"]) {
      expect(verify({ timestamp, signature: sign(timestamp ?? "") })).toBe(false);
    }
  });
});
