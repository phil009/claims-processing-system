import { describe, expect, it } from "vitest";
import { loginSchema, signupSchema } from "@/lib/validation/auth";

describe("signupSchema", () => {
  const valid = { fullName: "Ada Obi", email: "Ada@Example.test", password: "Str0ngPassword" };

  it("accepts a valid sign-up and normalises the email", () => {
    expect(signupSchema.parse(valid).email).toBe("ada@example.test");
  });

  it.each([
    ["too short", "Ab1defgh"],
    ["no uppercase", "lowercase123"],
    ["no lowercase", "UPPERCASE123"],
    ["no digit", "NoDigitsHere"],
  ])("rejects a password that is %s", (_why, password) => {
    expect(signupSchema.safeParse({ ...valid, password }).success).toBe(false);
  });

  it("does not accept a role field (it is ignored, never trusted)", () => {
    const parsed = signupSchema.parse({ ...valid, role: "ADMIN" });
    expect(parsed).not.toHaveProperty("role");
  });
});

describe("loginSchema", () => {
  it("rejects a malformed email", () => {
    expect(loginSchema.safeParse({ email: "nope", password: "x" }).success).toBe(false);
  });
});
