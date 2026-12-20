"use client";

import { useRouter } from "next/navigation";
import { FileField } from "@/components/file-field";
import { UploadForm } from "@/components/upload-form";

export function InfoResponseForm({ claimId }: { claimId: string }) {
  const router = useRouter();
  return (
    <UploadForm
      action={`/api/claims/${claimId}/documents`}
      submitLabel="Send documents"
      onDone={() => router.refresh()}
    >
      {(errors) => (
        <>
          <FileField label="Death certificate" name="deathCertificate" error={errors.deathCertificate} />
          <FileField label="Your ID" name="claimantId" error={errors.claimantId} />
          <FileField label="Another document" name="supporting" error={errors.supporting} />
        </>
      )}
    </UploadForm>
  );
}
