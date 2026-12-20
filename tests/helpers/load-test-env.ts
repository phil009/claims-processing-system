import path from "node:path";
import { config } from "dotenv";

/**
 * Loads .env.test, overriding anything in the shell so tests can never hit a real database.
 * TEST_DATABASE_URL may point at another disposable database (e.g. `prisma dev`) — it is an
 * explicit opt-in, so the database-name guard is skipped for it.
 */
export function loadTestEnv() {
  const explicit = process.env.TEST_DATABASE_URL;
  config({ path: path.resolve(process.cwd(), ".env.test"), override: true, quiet: true });
  if (explicit) {
    process.env.DATABASE_URL = explicit;
    return;
  }
  if (!/lifecore_test/.test(process.env.DATABASE_URL ?? "")) {
    throw new Error("Refusing to run integration tests: DATABASE_URL is not the test database.");
  }
}
