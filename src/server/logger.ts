import pino from "pino";

/**
 * Structured JSON logger with PII redaction.
 *
 * Policy: log identifiers (UUIDs, claim references, request ids) and outcomes, never personal data
 * (names, emails, dates of birth, policy numbers), credentials, tokens or storage keys. Redaction is
 * the safety net for mistakes; call sites should not pass such fields in the first place.
 */
export const REDACTED_KEYS = [
  "email",
  "fullName",
  "full_name",
  "name",
  "dateOfBirth",
  "dateOfDeath",
  "causeOfDeath",
  "policyNumber",
  "policyNumberSubmitted",
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
  "set-cookie",
  "storageKey",
  "signedUrl",
  "secret",
  "apiKey",
] as const;

// pino's redact supports one wildcard level; cover top-level and one level of nesting.
const redactPaths = REDACTED_KEYS.flatMap((k) => [k, `*.${k}`, `*["${k}"]`]);

export function createLogger(options: { level?: string; destination?: pino.DestinationStream } = {}) {
  return pino(
    {
      level: options.level ?? process.env.LOG_LEVEL ?? "info",
      base: { service: "lifecore-claims" },
      redact: { paths: redactPaths, censor: "[REDACTED]" },
      serializers: {
        // Keep error type, code and stack, but not arbitrary error properties (which may hold input).
        err: (err: unknown) => {
          if (!(err instanceof Error)) return { message: "non-error thrown" };
          return {
            type: err.name,
            message: err.message,
            code: (err as { code?: unknown }).code,
            stack: err.stack,
          };
        },
      },
    },
    options.destination,
  );
}

export const logger = createLogger();
export type Logger = pino.Logger;
