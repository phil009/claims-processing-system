import { z } from "zod";
import { CLAIM_STATUSES } from "@/server/domain/claim-state-machine";

export const claimStatusSchema = z.enum(CLAIM_STATUSES);

export const idParamsSchema = z.strictObject({ id: z.uuid() });

export const claimListQuerySchema = z.strictObject({
  status: claimStatusSchema.optional(),
  /** "unassigned": claims waiting for an officer, oldest first. */
  queue: z.literal("unassigned").optional(),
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

/**
 * The version of the claim the person was looking at. If the claim has changed since, the action is
 * refused, so nobody acts on something they have not seen.
 */
const version = z.number().int().nonnegative();

export const assignClaimSchema = z.strictObject({ officerId: z.uuid("Choose an officer."), version });
export const confirmBeneficiarySchema = z.strictObject({
  beneficiaryId: z.uuid("Choose a beneficiary."),
  version,
});

const reason = z.string().trim().min(5, "Give a reason of at least 5 characters.").max(1000);

export const claimActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("request-info"), version, reason }),
  z.strictObject({
    action: z.literal("approve"),
    version,
    reason,
    /** The amount shown to the officer, in kobo. Approval is refused if it is no longer right. */
    amountMinor: z.string().regex(/^\d{1,18}$/),
  }),
  z.strictObject({ action: z.literal("reject"), version, reason }),
  z.strictObject({ action: z.literal("close"), version }),
]);

export type ClaimAction = z.infer<typeof claimActionSchema>;
