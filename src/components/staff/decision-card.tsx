import { formatNaira } from "@/lib/format";
import { NOTHING_PAYABLE_REASON } from "@/server/domain/assessment";
import type { ClaimDetailDto } from "@/server/services/claim-query.service";
import type { ClaimReviewDto } from "@/server/services/claim-review.service";
import { Card } from "../card";
import { ActionForm } from "./action-form";

const SHOWN_TO_CLAIMANT = "The claimant will see this.";

/** What the officer can do next. The server checks every one of these rules again. */
export function DecisionCard({ claim, review }: { claim: ClaimDetailDto; review: ClaimReviewDto }) {
  const url = `/api/claims/${claim.id}/transitions`;
  const version = claim.version!;

  if (claim.status !== "UNDER_REVIEW") {
    const text =
      claim.status === "MORE_INFO_NEEDED"
        ? "Waiting for the claimant to send what you asked for."
        : claim.status === "APPROVED"
          ? "Approved. Waiting for payment."
          : null;
    return text && <Card title="Decision">{<p className="text-sm text-slate-700">{text}</p>}</Card>;
  }

  const nothingPayable = review.blockers.some((b) => b.code === "NOTHING_PAYABLE");
  return (
    <Card title="Decision">
      {/* A new version means new facts, so half-written answers are dropped. */}
      <div key={version} className="divide-y divide-slate-100 *:py-6 *:first:pt-0 *:last:pb-0">
        {review.blockers.length > 0 || review.payableMinor === null ? (
          <div className="text-sm">
            <p className="font-medium">This claim cannot be approved yet:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
              {review.blockers.map((b) => (
                <li key={b.code}>{b.message}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ActionForm
            url={url}
            values={{ action: "approve", version, amountMinor: review.payableMinor }}
            submitLabel={`Approve ${formatNaira(review.payableMinor)}`}
            reason={{ label: "Why it is approved", hint: "An internal note. The claimant will not see it." }}
          />
        )}
        <ActionForm
          url={url}
          values={{ action: "request-info", version }}
          submitLabel="Ask the claimant"
          tone="plain"
          reason={{ label: "Information needed", hint: SHOWN_TO_CLAIMANT }}
        />
        <ActionForm
          url={url}
          values={{ action: "reject", version }}
          submitLabel="Reject"
          tone="danger"
          reason={{
            label: "Why it is rejected",
            hint: SHOWN_TO_CLAIMANT,
            defaultValue: nothingPayable ? NOTHING_PAYABLE_REASON : undefined,
          }}
        />
      </div>
    </Card>
  );
}
