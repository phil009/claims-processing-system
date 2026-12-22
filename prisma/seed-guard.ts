/** This project's local Supabase (supabase/config.jsonc). */
const DATABASE_PORT = "55322";
const API_PORT = "55321";

/** A Supabase project ref: 20 lowercase letters. */
const PROJECT_REF = /^[a-z]{20}$/;

export type SeedOptions = {
  /** "hosted" allows a Supabase cloud project. Anything else means this machine only. */
  target?: string | undefined;
  /** The Supabase project to seed. Required with target "hosted". */
  projectRef?: string | undefined;
};

/**
 * The seed empties every table, so where it runs is never inferred.
 *
 * Locally it runs only against this project's own database. Being local is not enough: the annuity
 * platform's database is on the same machine, on port 54322.
 *
 * A hosted project needs SEED_TARGET=hosted and SEED_PROJECT_REF, and both the database and the auth
 * server must belong to that project. Typing the ref is the deliberate step; the match means a
 * copied URL from another project (the annuity platform's, say) is refused.
 */
export function assertSeedTarget(databaseUrl: string, supabaseUrl: string, options: SeedOptions = {}): void {
  if (options.target === "hosted") return assertHostedTarget(databaseUrl, supabaseUrl, options.projectRef);

  const isOurs = (value: string, port: string) => {
    const url = new URL(value);
    return ["127.0.0.1", "localhost"].includes(url.hostname) && url.port === port;
  };
  if (!isOurs(databaseUrl, DATABASE_PORT) || !isOurs(supabaseUrl, API_PORT)) {
    throw new Error(
      `Seed: refusing to run. It only resets this project's local database (port ${DATABASE_PORT}). ` +
        "For a hosted project see README, Hosting.",
    );
  }
}

function assertHostedTarget(databaseUrl: string, supabaseUrl: string, ref: string | undefined): void {
  if (!ref || !PROJECT_REF.test(ref)) {
    throw new Error("Seed: refusing to run. SEED_TARGET=hosted needs SEED_PROJECT_REF (the project's ref).");
  }
  const db = new URL(databaseUrl);
  // Direct connection: db.<ref>.supabase.co, user postgres. Pooler: shared host, user postgres.<ref>.
  const dbIsProject =
    db.hostname === `db.${ref}.supabase.co` ||
    (db.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(db.username) === `postgres.${ref}`);
  const api = new URL(supabaseUrl);
  const apiIsProject = api.protocol === "https:" && api.hostname === `${ref}.supabase.co`;
  if (!dbIsProject || !apiIsProject) {
    throw new Error(
      `Seed: refusing to run. DATABASE_URL and NEXT_PUBLIC_SUPABASE_URL must both belong to project ${ref}.`,
    );
  }
}
