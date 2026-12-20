import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { formatNaira } from "@/lib/format";
import { idParamsSchema } from "@/lib/validation/claims";
import { getContainer } from "@/server/container";
import type { UserActor } from "@/server/domain/actor";
import { NotFoundError } from "@/server/domain/errors";
import type { ClaimDetailDto } from "@/server/services/claim-query.service";
import type { ClaimReviewDto } from "@/server/services/claim-review.service";
import { Card, Facts } from "../card";
import { ClaimTimeline } from "../claim-timeline";
import { StatusBadge } from "../status-badge";
import { ActionForm } from "../action-form";
import { BeneficiariesCard, PolicyCard } from "./benefit-card";
import { DocumentViewer } from "./document-viewer";
import { PaymentCard } from "./payment-card";

/** Loads a claim for a staff page. One outside the person's scope is "not found", like one that never was. */
export async function loadStaffClaim(actor: UserActor, params: Promise<{ id: string }>) {
  const parsed = idParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const { claimQueries, claimReview } = getContainer().services;
  try {
    const [claim, review] = await Promise.all([
      claimQueries.getClaim(actor, parsed.data.id),
      claimReview.getReview(actor, parsed.data.id),
    ]);
    return { claim, review };
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
}

interface StaffClaimProps {
  claim: ClaimDetailDto;
  review: ClaimReviewDto;
  back: { href: string; label: string };
  canConfirm?: boolean;
  /** What this role can do with the claim. */
  actions?: ReactNode;
}

export function StaffClaim({ claim, review, back, canConfirm = false, actions }: StaffClaimProps) {
  const version = claim.version!;
  return (
    <div className="space-y-5">
      <Link href={back.href} className="text-sm text-brand-700 underline">
        {back.label}
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-mono text-xl font-semibold">{claim.reference}</h1>
        <StatusBadge status={claim.status} />
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-5">
          <Card title="Claim">
            <Facts
              rows={[
                ["Claimant", claim.claimant?.fullName],
                [
                  "Policy number",
                  <span key="n" className="font-mono">
                    {claim.policyNumber}
                  </span>,
                ],
                ["Date of death given", claim.dateOfDeath],
                ["Officer", claim.assignedOfficer?.fullName ?? "Unassigned"],
                ["Approved amount", review.approvedAmountMinor && formatNaira(review.approvedAmountMinor)],
              ]}
            />
          </Card>
          <Card title="Documents">
            <DocumentViewer documents={claim.documents} />
          </Card>
          <PolicyCard claimId={claim.id} review={review} />
          <BeneficiariesCard claimId={claim.id} version={version} review={review} canConfirm={canConfirm} />
        </div>
        <div className="min-w-0 space-y-5">
          {actions}
          <PaymentCard claimId={claim.id} review={review} />
          {(claim.status === "REJECTED" || claim.status === "PAID") && (
            <Card title="Close">
              <ActionForm
                url={`/api/claims/${claim.id}/transitions`}
                values={{ action: "close", version }}
                submitLabel="Close claim"
                tone="plain"
              />
            </Card>
          )}
          <Card title="History">
            <ClaimTimeline steps={claim.timeline} />
          </Card>
        </div>
      </div>
    </div>
  );
}
