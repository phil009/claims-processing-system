import { z } from "zod";

/** The annuity platform's answer to "who are the people on this policy?" */
const detailsSchema = z.object({
  policyId: z.uuid(),
  policyholder: z.object({ id: z.uuid(), fullName: z.string().min(1), dateOfBirth: z.iso.date() }),
  // It also sends a phone number, which we have no use for and so do not keep.
  beneficiaries: z.array(
    z.object({ id: z.uuid(), fullName: z.string().min(1), relationship: z.string().nullish() }),
  ),
});

export type AnnuityPolicyDetails = z.infer<typeof detailsSchema>;

export interface AnnuityDirectory {
  /** Throws if the annuity platform cannot be reached or gives an unusable answer. */
  getPolicy(policyId: string): Promise<AnnuityPolicyDetails>;
}

export function createHttpAnnuityDirectory(config: {
  baseUrl: string;
  secret: string | undefined;
  fetch?: typeof fetch;
}): AnnuityDirectory {
  const request = config.fetch ?? fetch;
  return {
    async getPolicy(policyId) {
      if (!config.secret) throw new Error("CLAIMS_API_SECRET is not set");
      const url = new URL(
        `/api/integrations/claims/policies/${encodeURIComponent(policyId)}`,
        config.baseUrl,
      );
      const res = await request(url, {
        headers: { authorization: `Bearer ${config.secret}` },
        redirect: "error", // never carry the secret to another address
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`Annuity platform answered ${res.status}`);
      const parsed = detailsSchema.safeParse(await res.json());
      // The parse error is not included: it could quote a name.
      if (!parsed.success || parsed.data.policyId !== policyId) throw new Error("Unexpected annuity answer");
      return parsed.data;
    },
  };
}
