"use client";

import { useRouter } from "next/navigation";
import { FileField } from "@/components/file-field";
import { FormField } from "@/components/form-field";
import { UploadForm } from "@/components/upload-form";

export function ClaimForm() {
  const router = useRouter();
  return (
    <UploadForm
      action="/api/claims"
      submitLabel="Submit claim"
      onDone={(claim) => {
        router.push(`/claims/${(claim as { id: string }).id}`);
        router.refresh(); // filing leaves a notification, counted in the header
      }}
    >
      {(errors) => (
        <>
          <FormField
            label="Policy number"
            name="policyNumber"
            hint="It is on the policy document, for example LC-TL-100001."
            errors={errors.policyNumber ? [errors.policyNumber] : undefined}
          />
          <FormField
            label="Date of death"
            name="dateOfDeath"
            type="date"
            errors={errors.dateOfDeath ? [errors.dateOfDeath] : undefined}
          />
          <FileField
            label="Death certificate"
            name="deathCertificate"
            required
            error={errors.deathCertificate}
          />
          <FileField label="Your ID" name="claimantId" required error={errors.claimantId} />
        </>
      )}
    </UploadForm>
  );
}
