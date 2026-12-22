import { describe, expect, it } from "vitest";
import { nextLookupAt } from "@/server/domain/lookup-backoff";

const NOW = new Date("2026-12-21T10:00:00Z");
const minutesLater = (failed: number) => (nextLookupAt(failed, NOW).getTime() - NOW.getTime()) / 60_000;

describe("nextLookupAt", () => {
  it("waits a minute after the first failure and doubles after each one", () =>
    expect([1, 2, 3, 4, 5].map(minutesLater)).toEqual([1, 2, 4, 8, 16]));

  it("never waits more than six hours", () => {
    expect(minutesLater(10)).toBe(360);
    expect(minutesLater(1_000)).toBe(360);
  });
});
