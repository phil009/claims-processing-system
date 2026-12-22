/**
 * How we connect to Postgres. Shared by the app and the seed script, so it must not import
 * "server-only".
 */

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLocalDatabase(connectionString: string): boolean {
  return LOCAL_HOSTS.has(new URL(connectionString).hostname);
}

/**
 * TLS settings for the driver, which otherwise connects in plain text without complaint.
 *
 * A database on this machine needs none. Any other must present a certificate we can verify.
 * Supabase signs with its own authority, so its certificate is passed in as text (not a path:
 * hosting platforms give us variables, not files).
 *
 * TLS options in the URL are refused rather than stripped: the driver lets them override these
 * settings, and `sslmode=no-verify` would silently turn verification off.
 */
export function databaseTls(
  connectionString: string,
  caCertificate: string | undefined,
): { rejectUnauthorized: true; ca?: string } | undefined {
  const url = new URL(connectionString);
  for (const key of url.searchParams.keys()) {
    if (key.startsWith("ssl")) {
      throw new Error(
        `DATABASE_URL must not set ${key}: TLS is configured by the app (see DATABASE_CA_CERT).`,
      );
    }
  }
  if (isLocalDatabase(connectionString)) return undefined;
  const ca = caCertificate?.replaceAll("\\n", "\n").trim();
  return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
}
