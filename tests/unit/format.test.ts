import { describe, expect, it } from "vitest";
import { formatNaira, formatShare } from "@/lib/format";

describe("formatNaira", () => {
  it.each([
    ["0", "₦0.00"],
    ["5", "₦0.05"],
    ["290400000", "₦2,904,000.00"],
    // Beyond what a JavaScript number holds exactly.
    ["900719925474099301", "₦9,007,199,254,740,993.01"],
  ])("%s kobo is %s", (kobo, expected) => {
    expect(formatNaira(kobo)).toBe(expected);
  });
});

describe("formatShare", () => {
  it.each([
    [10_000, "100%"],
    [3_333, "33.33%"],
    [6_050, "60.5%"],
  ])("%i basis points is %s", (bps, expected) => {
    expect(formatShare(bps)).toBe(expected);
  });
});
