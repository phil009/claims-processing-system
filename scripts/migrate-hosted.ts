/**
 * Applies pending migrations to the hosted database. Vercel deploys but does not migrate, so run this
 * before deploying a change that adds a migration.
 *
 *   pnpm db:deploy:hosted              # reads .env.hosted
 *   pnpm db:deploy:hosted other.env
 *
 * The file needs DIRECT_URL (Supabase's session pooler, port 5432, nothing after the database name)
 * and DATABASE_CA_CERT (the certificate's path, or its contents).
 *
 * Prisma's migration engine does not use the app's driver settings, so TLS goes in the URL here. It
 * checks the server's certificate only with sslaccept=strict and sslcert; it ignores
 * sslmode=verify-full.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "dotenv";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const file = process.argv[2] ?? ".env.hosted";
if (!existsSync(file)) fail(`No ${file}. See README, Hosting.`);
const vars = parse(readFileSync(file));

const url = vars["DIRECT_URL"];
const cert = vars["DATABASE_CA_CERT"];
if (!url || !cert) fail(`${file} must set DIRECT_URL and DATABASE_CA_CERT.`);
if (url.includes("?")) fail("DIRECT_URL must end at the database name.");
if (!url.includes(":5432/")) fail("DIRECT_URL must be the session pooler or direct connection (port 5432).");

let certPath = cert;
let tempDir: string | undefined;
if (cert.includes("BEGIN CERTIFICATE")) {
  tempDir = mkdtempSync(join(tmpdir(), "lifecore-ca-"));
  certPath = join(tempDir, "ca.crt");
  writeFileSync(certPath, `${cert.replaceAll("\\n", "\n").trim()}\n`);
} else if (!existsSync(cert)) {
  fail("DATABASE_CA_CERT is neither a certificate nor a file.");
}

try {
  // Forward slashes: the engine reads the path from a URL.
  const sslcert = certPath.replaceAll("\\", "/");
  const result = spawnSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, DIRECT_URL: `${url}?sslmode=require&sslaccept=strict&sslcert=${sslcert}` },
  });
  process.exitCode = result.status ?? 1;
} finally {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
}
