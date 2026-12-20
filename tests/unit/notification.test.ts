import { describe, expect, it, vi } from "vitest";
import { CLAIM_STATUSES } from "@/server/domain/claim-state-machine";
import { notificationFor } from "@/server/domain/notification";
import { createResendSender } from "@/server/email/resend";
import { formatDuration } from "@/lib/format";

describe("notificationFor", () => {
  it.each(CLAIM_STATUSES)("has something to say about %s", (status) => {
    const { title, body } = notificationFor(status, null);
    expect(title).not.toBe("");
    expect(body).not.toBe("");
  });

  it("passes on reasons written for the claimant, and never an internal note", () => {
    expect(notificationFor("REJECTED", "The policy had lapsed.").body).toContain("The policy had lapsed.");
    expect(notificationFor("MORE_INFO_NEEDED", "Send a clearer scan.").body).toContain(
      "Send a clearer scan.",
    );
    expect(notificationFor("APPROVED", "internal note").body).not.toContain("internal note");
  });
});

describe("the Resend sender", () => {
  const email = { idempotencyKey: "n1", to: "a@example.test", subject: "S", text: "T" };
  const sender = (status: number) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("{}", { status }));
    return { fetch, ...createResendSender({ apiKey: "re_key", from: "LC <x@example.test>", fetch }) };
  };

  it("sends a key with each email, so a repeat is not delivered twice", async () => {
    const { send, fetch } = sender(200);
    expect(await send(email)).toBe("sent");
    const init = fetch.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get("idempotency-key")).toBe("n1");
    expect(JSON.parse(init.body as string)).toEqual({
      from: "LC <x@example.test>",
      to: ["a@example.test"],
      subject: "S",
      text: "T",
    });
  });

  it("tells a refusal from a problem worth trying again", async () => {
    expect(await sender(422).send(email)).toBe("refused");
    await expect(sender(429).send(email)).rejects.toThrow();
    await expect(sender(500).send(email)).rejects.toThrow();
    // A wrong API key is our problem, not the address's.
    await expect(sender(401).send(email)).rejects.toThrow();
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "less than a minute"],
    [60, "1 minute"],
    [25 * 60, "25 minutes"],
    [3 * 3600, "3 hours"],
    [26 * 3600, "1 day 2 hours"],
    [48 * 3600, "2 days"],
    [86399, "23 hours"],
  ])("%i seconds is %s", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});
