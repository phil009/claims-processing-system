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

describe("assertSeedTarget for a hosted project", () => {
  const ref = "abcdefghijklmnopqrst";
  const other = "zyxwvutsrqponmlkjihg";
  const pooler = (r: string) =>
    `postgresql://postgres.${r}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
  const direct = (r: string) => `postgresql://postgres:pw@db.${r}.supabase.co:5432/postgres`;
  const auth = (r: string) => `https://${r}.supabase.co`;
  const hosted = { target: "hosted", projectRef: ref };

  it.each([
    ["through the pooler", pooler(ref)],
    ["directly", direct(ref)],
  ])("allows the named project's database %s", (_name, database) =>
    expect(() => assertSeedTarget(database, auth(ref), hosted)).not.toThrow(),
  );

  it("is never assumed: a hosted URL without SEED_TARGET is refused", () =>
    expect(() => assertSeedTarget(pooler(ref), auth(ref))).toThrow(/refusing/));

  it.each([
    ["without a project ref", pooler(ref), auth(ref), { target: "hosted" }],
    ["a malformed project ref", pooler(ref), auth(ref), { target: "hosted", projectRef: "abc" }],
    ["another project's database", pooler(other), auth(ref), hosted],
    ["another project's auth server", pooler(ref), auth(other), hosted],
    [
      "a lookalike host",
      `postgresql://postgres:pw@db.${ref}.supabase.co.example.com:5432/x`,
      auth(ref),
      hosted,
    ],
    ["plain http", pooler(ref), `http://${ref}.supabase.co`, hosted],
    ["this machine", db("127.0.0.1:55322"), api, hosted],
  ])("refuses %s", (_name, database, supabase, options) =>
    expect(() => assertSeedTarget(database, supabase, options)).toThrow(/refusing/),
  );
});
