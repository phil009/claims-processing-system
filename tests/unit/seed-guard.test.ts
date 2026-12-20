import { describe, expect, it } from "vitest";
import { assertSeedTarget } from "../../prisma/seed-guard";

const db = (host: string) => `postgresql://postgres:postgres@${host}/postgres`;
const api = "http://127.0.0.1:55321";

describe("assertSeedTarget", () => {
  it("allows this project's local database", () =>
    expect(() => assertSeedTarget(db("127.0.0.1:55322"), api)).not.toThrow());

  it.each([
    ["the annuity platform's database", db("127.0.0.1:54322"), api],
    ["the annuity platform's auth server", db("127.0.0.1:55322"), "http://127.0.0.1:54321"],
    ["a remote database on the same port", db("db.example.com:55322"), api],
    ["a host that only looks local", db("localhost.example.com:55322"), api],
    ["local text hidden in the password", "postgresql://u:localhost@db.example.com:55322/x", api],
  ])("refuses %s", (_name, database, supabase) =>
    expect(() => assertSeedTarget(database, supabase)).toThrow(/refusing/),
  );
});
