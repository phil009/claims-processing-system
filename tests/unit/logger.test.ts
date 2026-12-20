import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "@/server/logger";

function capture() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { logger: createLogger({ level: "info", destination }), lines };
}

describe("logger redaction", () => {
  it("redacts personal data and secrets at the top level and one level deep", () => {
    const { logger, lines } = capture();
    logger.info(
      {
        email: "jane@example.test",
        claimant: { fullName: "Jane Doe", policyNumber: "LC-123" },
        headers: { authorization: "Bearer abc", cookie: "sb=xyz" },
        claimId: "4b3c-uuid",
      },
      "event",
    );
    const out = lines.join("");
    for (const secret of ["jane@example.test", "Jane Doe", "LC-123", "Bearer abc", "sb=xyz"]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain("4b3c-uuid"); // identifiers are kept for tracing
  });

  it("serialises errors without arbitrary properties", () => {
    const { logger, lines } = capture();
    const err = Object.assign(new Error("failed"), { code: "P2002", meta: { target: "jane@example.test" } });
    logger.error({ err }, "boom");
    const out = lines.join("");
    expect(out).toContain("P2002");
    expect(out).not.toContain("jane@example.test");
  });
});
