import Link from "next/link";
import type { ClaimSummaryDto } from "@/server/services/claim-query.service";
import { StatusBadge } from "./status-badge";

interface ClaimListProps {
  claims: ClaimSummaryDto[];
  emptyText: string;
  showStaffColumns?: boolean;
  /** Where each reference links to, e.g. "/claims". Plain text if not given. */
  basePath?: string;
}

function Reference({ claim, basePath }: { claim: ClaimSummaryDto; basePath?: string }) {
  if (!basePath) return claim.reference;
  return (
    <Link href={`${basePath}/${claim.id}`} className="text-brand-700 underline">
      {claim.reference}
    </Link>
  );
}

/** Cards on small screens, a table from `md` up. */
export function ClaimList({ claims, emptyText, showStaffColumns = false, basePath }: ClaimListProps) {
  if (claims.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
        {emptyText}
      </p>
    );
  }
  return (
    <>
      <ul className="space-y-3 md:hidden">
        {claims.map((c) => (
          <li key={c.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium">
                <Reference claim={c} basePath={basePath} />
              </span>
              <StatusBadge status={c.status} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-1 text-sm text-slate-600">
              <dt>Policy</dt>
              <dd className="text-right font-mono">{c.policyNumber}</dd>
              <dt>Submitted</dt>
              <dd className="text-right">{c.submittedAt.slice(0, 10)}</dd>
              {showStaffColumns && (
                <>
                  <dt>Officer</dt>
                  <dd className="text-right">{c.assignedOfficer?.fullName ?? "Unassigned"}</dd>
                </>
              )}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm md:block">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
            <tr>
              <th scope="col" className="px-4 py-3">
                Reference
              </th>
              <th scope="col" className="px-4 py-3">
                Policy
              </th>
              {showStaffColumns && (
                <th scope="col" className="px-4 py-3">
                  Claimant
                </th>
              )}
              {showStaffColumns && (
                <th scope="col" className="px-4 py-3">
                  Officer
                </th>
              )}
              <th scope="col" className="px-4 py-3">
                Submitted
              </th>
              <th scope="col" className="px-4 py-3">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {claims.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-mono">
                  <Reference claim={c} basePath={basePath} />
                </td>
                <td className="px-4 py-3 font-mono">{c.policyNumber}</td>
                {showStaffColumns && <td className="px-4 py-3">{c.claimant?.fullName}</td>}
                {showStaffColumns && (
                  <td className="px-4 py-3">
                    {c.assignedOfficer?.fullName ?? <span className="text-slate-400">Unassigned</span>}
                  </td>
                )}
                <td className="px-4 py-3">{c.submittedAt.slice(0, 10)}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={c.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
