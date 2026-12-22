import { describe, expect, it } from "vitest";
import { databaseTls, isLocalDatabase } from "@/server/database-connection";

const CA = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
const hosted =
  "postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres";

describe("databaseTls", () => {
  it("leaves a database on this machine alone", () => {
    expect(databaseTls("postgresql://postgres:postgres@127.0.0.1:55322/postgres", undefined)).toBeUndefined();
    expect(isLocalDatabase("postgresql://u:p@localhost:5432/x")).toBe(true);
  });

  it("verifies any other server against the given certificate", () =>
    expect(databaseTls(hosted, CA)).toEqual({ rejectUnauthorized: true, ca: CA }));

  it("still verifies, against the usual authorities, without one", () =>
    expect(databaseTls(hosted, undefined)).toEqual({ rejectUnauthorized: true }));

  it("accepts a certificate whose line breaks were written as \\n", () =>
    expect(databaseTls(hosted, CA.replaceAll("\n", "\\n"))?.ca).toBe(CA));

  it.each(["sslmode=no-verify", "sslmode=require", "ssl=false", "sslrootcert=/x.crt"])(
    "refuses TLS settings in the URL (%s), which would override verification",
    (query) => expect(() => databaseTls(`${hosted}?${query}`, CA)).toThrow(/must not set ssl/),
  );

  it("does not treat a local-looking host as local", () =>
    expect(isLocalDatabase("postgresql://u:p@localhost.example.com:5432/x")).toBe(false));
});
