import { z } from "zod";
import { AUDIT_ACTIONS } from "@/server/domain/audit-actions";

/** An empty filter box is sent as "", which means no filter. */
const blankIsUnset = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

export const auditListQuerySchema = z.strictObject({
  claim: blankIsUnset(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,30}$/, "Enter a claim reference, for example LC-2026-000101."),
  ),
  action: blankIsUnset(z.enum(AUDIT_ACTIONS)),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

/** The time of the newest notification the person was shown. */
export const markReadSchema = z.strictObject({ upTo: z.iso.datetime().transform((v) => new Date(v)) });
