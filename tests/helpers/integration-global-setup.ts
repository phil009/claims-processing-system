import { execSync } from "node:child_process";
import { loadTestEnv } from "./load-test-env";

/** Applies all migrations to the test database once per run. */
export default function setup() {
  loadTestEnv();
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DIRECT_URL: process.env.DATABASE_URL },
  });
}
