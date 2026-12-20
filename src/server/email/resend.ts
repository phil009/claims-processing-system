import type { EmailSender } from "./sender";

/** Answers that mean this email will never be accepted. Anything else may be our fault or temporary. */
const FINAL = new Set([400, 422]);

export function createResendSender(config: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}): EmailSender {
  const request = config.fetch ?? fetch;
  return {
    async send({ idempotencyKey, to, subject, text }) {
      const res = await request("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
        },
        body: JSON.stringify({ from: config.from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return "sent";
      if (FINAL.has(res.status)) return "refused";
      // The answer is not included: it could quote the address.
      throw new Error(`Resend answered ${res.status}`);
    },
  };
}
