import { formatDateTime, formatNaira } from "@/lib/format";
import type { ClaimReviewDto } from "@/server/services/claim-review.service";
import { Card, Facts } from "../card";
import { ActionForm } from "../action-form";
import { AutoRefresh } from "./auto-refresh";

type Payout = NonNullable<ClaimReviewDto["payout"]>;

const STATUS: Record<Payout["status"], string> = {
  PENDING: "Sending to the payment provider",
  ACCEPTED: "Accepted, waiting for confirmation",
  SUCCEEDED: "Confirmed",
  FAILED: "Failed",
};

/** Where the money is. A claim is Paid only once the provider has confirmed it. */
export function PaymentCard({ claimId, review }: { claimId: string; review: ClaimReviewDto }) {
  const { payout, approvedAmountMinor } = review;
  if (!payout) return null;
  const inProgress = payout.status === "PENDING" || payout.status === "ACCEPTED";
  return (
    <Card title="Payment">
      <div className="space-y-4">
        <Facts
          rows={[
            ["Amount", approvedAmountMinor && formatNaira(approvedAmountMinor)],
            ["Status", STATUS[payout.status]],
            ["Attempts", payout.attempts],
            ["Confirmed", payout.confirmedAt && formatDateTime(payout.confirmedAt)],
          ]}
        />
        {payout.lastError && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">{payout.lastError}</p>
        )}
        {payout.status !== "SUCCEEDED" && (
          <ActionForm
            // A new attempt is a new form, or the button would stay on "Saving…".
            key={`${payout.status}-${payout.attempts}`}
            url={`/api/claims/${claimId}/payout`}
            submitLabel="Try again"
            tone="plain"
          >
            <p className="text-sm text-slate-600">Trying again never pays twice.</p>
          </ActionForm>
        )}
        {inProgress && <AutoRefresh />}
      </div>
    </Card>
  );
}
