import { describe, expect, it } from "vitest";
import { namesMatch } from "@/server/domain/name-match";

describe("namesMatch", () => {
  it.each([
    ["Bisi Adeyemi", "bisi  ADEYEMI"],
    ["Bisi Adeyemi", "Adeyemi, Bisi"],
    ["Ọlá Ṣọlá", "Ola Sola"],
    ["Mary-Jane O'Neil", "Mary Jane ONeil"],
  ])("%s = %s", (a, b) => expect(namesMatch(a, b)).toBe(true));

  it.each([
    ["Bisi Adeyemi", "Tobi Adeyemi"],
    ["Bisi Adeyemi", "Bisi"],
    ["Bisi Adeyemi", "Bisi Tobi Adeyemi"],
    ["", ""],
  ])("%s ≠ %s", (a, b) => expect(namesMatch(a, b)).toBe(false));
});
