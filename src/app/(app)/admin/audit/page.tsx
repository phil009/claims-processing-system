import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/pagination";
import { statusLabel } from "@/components/status-badge";
import { formatDateTime, formatNaira } from "@/lib/format";
import { auditListQuerySchema } from "@/lib/validation/oversight";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";
import { AUDIT_ACTIONS, type AuditAction } from "@/server/domain/audit-actions";
import { CLAIM_STATUSES, type ClaimStatus } from "@/server/domain/claim-state-machine";
import type { AuditEntryDto } from "@/server/services/audit-query.service";

export const metadata: Metadata = { title: "Audit log" };

const ACTION_LABEL: Record<AuditAction, string> = {
  "claim.filed": "Filed a claim",
  "claim.assigned": "Assigned an officer",
  "claim.status_changed": "Changed status",
  "claim.beneficiary_confirmed": "Confirmed the beneficiary",
  "claim.amount_approved": "Approved an amount",
  "claim.documents_added": "Added documents",
  "claim.policy_linked": "Linked to a policy",
  "document.viewed": "Viewed a document",
  "payout.created": "Created the payment",
  "payout.retried": "Retried the payment",
  "payout.confirmed": "Payment confirmed",
  "payout.failed": "Payment failed",
  "policy.death_reported": "Death reported",
};

const ROLE_LABEL: Record<string, string> = {
  CLAIMANT: "Claimant",
  CLAIMS_OFFICER: "Claims officer",
  ADMIN: "Administrator",
};

const INPUT = "block rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm";

function showValue(field: string, value: string | null): string {
  if (value === null) return "none";
  if (field === "amountMinor") return formatNaira(value);
  return CLAIM_STATUSES.includes(value as ClaimStatus) ? statusLabel(value as ClaimStatus) : value;
}

/** "claimStatus" to "claim status". */
const showField = (field: string) =>
  field === "amountMinor" ? "amount" : field.replace(/([A-Z])/g, " $1").toLowerCase();

function Changes({ changes }: Pick<AuditEntryDto, "changes">) {
  return (
    <ul className="space-y-1">
      {changes.map(({ field, before, after }) => (
        <li key={field} className="break-words">
          <span className="text-slate-500">{showField(field)}:</span>{" "}
          {before !== null && `${showValue(field, before)} → `}
          {showValue(field, after)}
        </li>
      ))}
    </ul>
  );
}

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const actor = await requirePageRole(["ADMIN"]);
  const input = await searchParams;
  const parsed = auditListQuerySchema.safeParse(input);
  const query = parsed.success ? parsed.data : auditListQuerySchema.parse({});
  const { items, total, page, pageSize } = await getContainer().services.auditLog.list(actor, query);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold">Audit log</h1>
        <p className="text-sm text-slate-600">
          {total} {total === 1 ? "entry" : "entries"}
        </p>
      </div>
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="space-y-1">
          <span className="block font-medium text-slate-700">Claim reference</span>
          <input name="claim" defaultValue={query.claim} placeholder="LC-2026-000101" className={INPUT} />
        </label>
        <label className="space-y-1">
          <span className="block font-medium text-slate-700">Action</span>
          <select name="action" defaultValue={query.action ?? ""} className={INPUT}>
            <option value="">All actions</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700"
        >
          Search
        </button>
      </form>
      {!parsed.success && (
        <p role="alert" className="text-sm text-red-700">
          That search was not understood, so every entry is shown.
        </p>
      )}
      <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm shadow-sm">
        {items.length === 0 && <li className="p-6 text-center text-slate-600">No entries to show.</li>}
        {items.map((e) => (
          <li key={e.id} className="grid gap-x-4 gap-y-1 p-4 md:grid-cols-[10rem_12rem_1fr_1.4fr]">
            <time dateTime={e.at} className="text-slate-500">
              {formatDateTime(e.at)}
            </time>
            <div>
              <p className="font-medium">{e.actor ?? "System"}</p>
              <p className="text-xs text-slate-500">
                {ROLE_LABEL[e.actorRole] ?? e.actorRole.replace("SYSTEM:", "").replaceAll("-", " ")}
              </p>
            </div>
            <div>
              <p>{ACTION_LABEL[e.action as AuditAction] ?? e.action}</p>
              {e.subject.claimId ? (
                <Link
                  href={`/admin/claims/${e.subject.claimId}`}
                  className="font-mono text-brand-700 underline"
                >
                  {e.subject.label}
                </Link>
              ) : (
                <span className="font-mono text-slate-600">{e.subject.label}</span>
              )}
            </div>
            <Changes changes={e.changes} />
          </li>
        ))}
      </ol>
      <Pagination
        path="/admin/audit"
        params={{ claim: query.claim, action: query.action }}
        {...{ page, pageSize, total }}
      />
    </section>
  );
}
