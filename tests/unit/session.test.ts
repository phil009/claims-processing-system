import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRecord } from "@/server/repositories/user.repository";

let authUser: { id: string } | null = null;
let dbUser: UserRecord | null = null;

vi.mock("@/server/supabase/server-client", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: authUser }, error: authUser ? null : new Error("no session") }),
    },
  }),
}));
vi.mock("@/server/container", () => ({
  getContainer: () => ({ repos: { users: { findById: async () => dbUser } } }),
}));

const { getCurrentActor } = await import("@/server/auth/session");

const record = (overrides: Partial<UserRecord> = {}): UserRecord => ({
  id: "u-1",
  email: "u@example.test",
  fullName: "U",
  role: "CLAIMS_OFFICER",
  isActive: true,
  ...overrides,
});

beforeEach(() => {
  authUser = null;
  dbUser = null;
});

describe("getCurrentActor", () => {
  it("returns null without a Supabase session", async () => {
    dbUser = record();
    expect(await getCurrentActor()).toBeNull();
  });

  it("returns null for an authenticated user with no application account", async () => {
    authUser = { id: "u-1" };
    expect(await getCurrentActor()).toBeNull();
  });

  it("returns null for a deactivated user", async () => {
    authUser = { id: "u-1" };
    dbUser = record({ isActive: false });
    expect(await getCurrentActor()).toBeNull();
  });

  it("takes the role from the application database", async () => {
    authUser = { id: "u-1" };
    dbUser = record({ role: "ADMIN" });
    expect(await getCurrentActor()).toEqual({
      kind: "user",
      id: "u-1",
      role: "ADMIN",
      email: "u@example.test",
      fullName: "U",
    });
  });
});
