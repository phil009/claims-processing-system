import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Facts } from "@/components/card";
import { ClaimTimeline } from "@/components/claim-timeline";
import { StatusBadge } from "@/components/status-badge";
import { idParamsSchema } from "@/lib/validation/claims";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";
import { NotFoundError } from "@/server/domain/errors";
import { InfoResponseForm } from "./info-response-form";

export const metadata: Metadata = { title: "Claim" };

const DOCUMENT_LABEL: Record<string, string> = {
  DEATH_CERTIFICATE: "Death certificate",
  CLAIMANT_ID: "Your ID",
  SUPPORTING: "Supporting document",
};

export default async function ClaimPage({ params }: PageProps<"/claims/[id]">) {
  const actor = await requirePageRole(["CLAIMANT"]);
  const id = idParamsSchema.safeParse(await params);
  if (!id.success) notFound();
  const claim = await getContainer()
    .services.claimQueries.getClaim(actor, id.data.id)
    .catch((err: unknown) => {
      if (err instanceof NotFoundError) notFound();
      throw err;
    });

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/claims" className="text-sm text-brand-700 underline">
        All my claims
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-mono text-xl font-semibold">{claim.reference}</h1>
        <StatusBadge status={claim.status} />
      </header>

      {claim.awaitingConfirmation && (
        <p className="rounded-md bg-brand-50 p-4 text-sm text-brand-900">
          We have your claim and are confirming the policy details. You do not need to do anything.
        </p>
      )}

      {claim.status === "MORE_INFO_NEEDED" && (
        <section className="space-y-4 rounded-lg border border-amber-300 bg-amber-50 p-5">
          <div>
            <h2 className="font-semibold text-amber-950">We need something from you</h2>
            {claim.infoRequest && <p className="mt-1 text-sm text-amber-950">{claim.infoRequest}</p>}
          </div>
          <InfoResponseForm claimId={claim.id} />
        </section>
      )}

      <Card title="Progress">
        <ClaimTimeline steps={claim.timeline} />
      </Card>

      <Card title="Details">
        <Facts
          rows={[
            ["Policy", claim.policyNumber],
            ["Date of death", claim.dateOfDeath],
          ]}
        />
        <ul className="mt-4 space-y-1 text-sm">
          {claim.documents.map((d) => (
            <li key={d.id} className="flex justify-between gap-4">
              <span className="text-slate-600">{DOCUMENT_LABEL[d.type]}</span>
              <span className="truncate">{d.filename}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
