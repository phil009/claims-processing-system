import "server-only";
import { z } from "zod";
import { MOCK_MODES } from "./payments/mock-gateway";

/**
 * Server environment, validated once on first use. Failing fast here gives a clear error at boot
 * instead of an undefined value deep inside a request.
 *
 * Parsing is lazy (not at import time) so `next build` can compile route modules without every
 * runtime secret being present in the build environment.
 */
/** An empty value in .env means "not set". */
const optionalSecret = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional());

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  /** The database server's certificate authority, as text. Required in practice for Supabase. */
  DATABASE_CA_CERT: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(100).optional()),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  /** Service-role / secret key. Server only: used for storage signing and admin user management. */
  SUPABASE_SECRET_KEY: z.string().min(20),
  SUPABASE_STORAGE_BUCKET: z.string().min(3).default("claim-documents"),
  APP_URL: z.url().default("http://localhost:3001"),
  /** Without it the annuity webhook refuses everything. */
  ANNUITY_WEBHOOK_SECRET: optionalSecret,
  /** Without it, names are not looked up on the annuity platform. */
  CLAIMS_API_SECRET: optionalSecret,
  ANNUITY_API_URL: z.url().default("http://127.0.0.1:3000"),
  /** Without it the payment webhook refuses everything, so no claim can become Paid. */
  PAYMENT_WEBHOOK_SECRET: optionalSecret,
  /** How the pretend payment provider behaves. */
  MOCK_PAYMENT_MODE: z.enum(MOCK_MODES).default("timeout-once"),
  /** Without it, claimants are told of changes in the app only. */
  RESEND_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(10).optional()),
  EMAIL_FROM: z.string().min(3).default("LifeCore Claims <onboarding@resend.dev>"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Report variable *names* only — never echo values, which may be secrets.
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server environment: ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
