import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { AssignForm } from "@/components/staff/assign-form";
import { formatDateTime } from "@/lib/format";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "Assign claims" };

export default async function AdminPage() {
  const actor = await requirePageRole(["ADMIN"]);
  const { services } = getContainer();
  const [queue, officers] = await Promise.all([
    services.claimQueries.listClaims(actor, { queue: "unassigned", page: 1, pageSize: 20 }),
    services.assignment.listOfficers(actor),
  ]);
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Assign claims</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Card title={`Waiting for an officer (${queue.total})`}>
          {queue.items.length === 0 && <p className="text-sm text-slate-600">Every claim has an officer.</p>}
          <ul className="divide-y divide-slate-100">
            {queue.items.map((claim) => (
              <li key={claim.id} className="grid gap-3 py-4 sm:grid-cols-2">
                <div className="text-sm">
                  <Link href={`/admin/claims/${claim.id}`} className="font-mono text-brand-700 underline">
                    {claim.reference}
                  </Link>
                  <p>{claim.claimant?.fullName}</p>
                  <p className="text-slate-600">Policy {claim.policyNumber}</p>
                  <p className="text-slate-600">Submitted {formatDateTime(claim.submittedAt)}</p>
                </div>
                <AssignForm claim={claim} officers={officers} />
              </li>
            ))}
          </ul>
          {queue.total > queue.items.length && (
            <p className="text-sm text-slate-600">Showing the {queue.items.length} oldest.</p>
          )}
        </Card>
        <Card title="Workload">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th scope="col" className="pb-2 font-medium">
                  Officer
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Review
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Info
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Approved
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {officers.map((o) => (
                <tr key={o.id}>
                  <th scope="row" className="py-2 text-left font-normal">
                    {o.fullName}
                    {!o.isActive && <span className="ml-2 text-xs text-red-700">Deactivated</span>}
                  </th>
                  <td className="text-right tabular-nums">{o.workload.underReview}</td>
                  <td className="text-right tabular-nums">{o.workload.moreInfoNeeded}</td>
                  <td className="text-right tabular-nums">{o.workload.approved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
