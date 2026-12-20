import { z } from "zod";
import { CLAIM_STATUSES } from "@/server/domain/claim-state-machine";

export const claimStatusSchema = z.enum(CLAIM_STATUSES);

export const claimIdParamsSchema = z.strictObject({ id: z.uuid() });

export const claimListQuerySchema = z.strictObject({
  status: claimStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ClaimListQuery = z.infer<typeof claimListQuerySchema>;

export const fileClaimSchema = z.strictObject({
  policyNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,30}$/, "Enter the policy number as shown on the policy."),
  dateOfDeath: z.iso.date("Enter the date of death."),
  deathCertificate: z.file("Upload the death certificate."),
  claimantId: z.file("Upload your ID."),
});

export type FileClaimInput = z.infer<typeof fileClaimSchema>;

/** The claimant's answer to a request for more information: at least one document. */
export const infoResponseSchema = z
  .strictObject({
    deathCertificate: z.file().optional(),
    claimantId: z.file().optional(),
    supporting: z.file().optional(),
  })
  .refine((f) => Object.values(f).some(Boolean), "Upload at least one document.");

export type InfoResponseInput = z.infer<typeof infoResponseSchema>;
