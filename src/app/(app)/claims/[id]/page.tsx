import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge, statusLabel } from "@/components/status-badge";
import { claimIdParamsSchema } from "@/lib/validation/claims";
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

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Lagos",
});

const CARD = "rounded-lg border border-slate-200 bg-white p-5 shadow-sm";

export default async function ClaimPage({ params }: PageProps<"/claims/[id]">) {
  const actor = await requirePageRole(["CLAIMANT"]);
  const id = claimIdParamsSchema.safeParse(await params);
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

      <section className={CARD}>
        <h2 className="mb-3 font-semibold">Progress</h2>
        <ol className="space-y-4 border-l-2 border-slate-200 pl-4">
          {claim.timeline.map((step) => (
            <li key={step.at}>
              <p className="text-sm font-medium">{statusLabel(step.status)}</p>
              <time dateTime={step.at} className="text-xs text-slate-500">
                {dateTime.format(new Date(step.at))}
              </time>
              {step.reason && <p className="mt-1 text-sm text-slate-700">{step.reason}</p>}
            </li>
          ))}
        </ol>
      </section>

      <section className={CARD}>
        <h2 className="mb-3 font-semibold">Details</h2>
        <dl className="grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-slate-600">Policy</dt>
          <dd className="text-right font-mono">{claim.policyNumber}</dd>
          <dt className="text-slate-600">Date of death</dt>
          <dd className="text-right">{claim.dateOfDeath}</dd>
          {claim.documents.map((d) => (
            <div key={d.id} className="contents">
              <dt className="text-slate-600">{DOCUMENT_LABEL[d.type]}</dt>
              <dd className="truncate text-right">{d.filename}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
