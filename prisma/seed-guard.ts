/** This project's local Supabase (supabase/config.jsonc). */
const DATABASE_PORT = "55322";
const API_PORT = "55321";

/**
 * The seed empties every table, so it runs only against this project's own local database. Being local
 * is not enough: the annuity platform's database is on the same machine, on port 54322.
 */
export function assertSeedTarget(databaseUrl: string, supabaseUrl: string): void {
  const isOurs = (value: string, port: string) => {
    const url = new URL(value);
    return ["127.0.0.1", "localhost"].includes(url.hostname) && url.port === port;
  };
  if (!isOurs(databaseUrl, DATABASE_PORT) || !isOurs(supabaseUrl, API_PORT)) {
    throw new Error(
      `Seed: refusing to run. It only resets this project's local database (port ${DATABASE_PORT}).`,
    );
  }
}
