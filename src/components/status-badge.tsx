import type { ClaimSummaryDto } from "@/server/services/claim-query.service";

type Status = ClaimSummaryDto["status"];

const LABELS: Record<Status, string> = {
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  MORE_INFO_NEEDED: "More info needed",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  PAID: "Paid",
  CLOSED: "Closed",
};

const STYLES: Record<Status, string> = {
  SUBMITTED: "bg-slate-100 text-slate-800",
  UNDER_REVIEW: "bg-blue-100 text-blue-800",
  MORE_INFO_NEEDED: "bg-amber-100 text-amber-900",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-red-100 text-red-800",
  PAID: "bg-brand-100 text-brand-900",
  CLOSED: "bg-slate-200 text-slate-700",
};

export function statusLabel(status: Status) {
  return LABELS[status];
}

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status]}`}>
      {LABELS[status]}
    </span>
  );
}
