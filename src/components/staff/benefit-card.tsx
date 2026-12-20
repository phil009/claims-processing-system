import { formatNaira, formatShare } from "@/lib/format";
import type { ClaimReviewDto } from "@/server/services/claim-review.service";
import { Card, Facts } from "../card";
import { ActionForm } from "../action-form";

const naira = (kobo: string | null) => (kobo === null ? null : formatNaira(kobo));

/** The policy and, for an annuity, the figures reported with the death. */
export function PolicyCard({ claimId, review }: { claimId: string; review: ClaimReviewDto }) {
  const { policy, settlement: s } = review;
  if (!policy) {
    return (
      <Card title="Policy">
        <p className="text-sm text-slate-700">
          The annuity platform has not reported a death for this policy number yet. The claim links itself as
          soon as it does.
        </p>
      </Card>
    );
  }
  return (
    <Card title="Policy">
      <div className="space-y-4">
        <Facts
          rows={[
            ["Product", policy.productType.replaceAll("_", " ").toLowerCase()],
            ["Policyholder", policy.policyholder.fullName ?? "Not available yet"],
            ["Date of birth", policy.policyholder.dateOfBirth],
            ["Cover starts", policy.coverageStartDate],
            ["Cover ends", policy.coverageEndDate],
            ["Date of death reported", s?.dateOfDeath],
          ]}
        />
        {s?.datesDiffer && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
            The claimant gave a different date of death. Check it against the certificate.
          </p>
        )}
        {policy.awaitingDetails && (
          <ActionForm url={`/api/claims/${claimId}/policy-details`} submitLabel="Get the names" tone="plain">
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
              The names on this policy have not arrived from the annuity platform yet.
            </p>
          </ActionForm>
        )}
        {s && (
          <Facts
            rows={[
              ["Phase at death", s.phase === "SAVING" ? "Saving" : "Income"],
              ["Contributions", naira(s.contributionsMinor)],
              ["Fund value", naira(s.fundValueMinor)],
              ["Contributions after death", naira(s.contributionsAfterDeathMinor)],
              ["Income paid", naira(s.incomePaidMinor)],
              ["Income owed", naira(s.incomeOwedMinor)],
              ["Income overpaid (not deducted)", naira(s.incomeOverpaidMinor)],
              ["Payments not settled", s.paymentsInFlight],
            ]}
          />
        )}
      </div>
    </Card>
  );
}

interface BeneficiariesCardProps {
  claimId: string;
  version: number;
  review: ClaimReviewDto;
  /** Only the officer, and only while the claim is under review. */
  canConfirm: boolean;
}

export function BeneficiariesCard({ claimId, version, review, canConfirm }: BeneficiariesCardProps) {
  if (review.beneficiaries.length === 0) return null;
  return (
    <Card title="Beneficiaries">
      <p className="mb-3 text-sm text-slate-600">
        Total benefit: <strong className="text-slate-900">{naira(review.totalMinor)}</strong>
      </p>
      <ul className="divide-y divide-slate-100">
        {review.beneficiaries.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div>
              <p className="font-medium">
                {b.fullName ?? "Name not available yet"}
                {b.relationship && <span className="font-normal text-slate-600"> · {b.relationship}</span>}
              </p>
              <p className="text-slate-600">
                {formatShare(b.shareBps)}
                {b.amountMinor !== null && ` · ${naira(b.amountMinor)}`}
              </p>
              {b.nameMatches && !b.confirmed && (
                <p className="text-xs text-slate-500">Name is like the claimant&apos;s. Check the ID.</p>
              )}
            </div>
            {b.confirmed ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                Confirmed as the claimant
              </span>
            ) : (
              canConfirm &&
              b.fullName && (
                <ActionForm
                  key={version}
                  url={`/api/claims/${claimId}/beneficiary`}
                  values={{ beneficiaryId: b.id, version }}
                  submitLabel="ID matches this person"
                  tone="plain"
                />
              )
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
