import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/card";
import { hrefWith } from "@/components/pagination";
import { statusLabel } from "@/components/status-badge";
import { formatDuration } from "@/lib/format";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "Metrics" };

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
    </div>
  );
}

const duration = (seconds: number | null) =>
  seconds === null ? "No decisions yet" : formatDuration(seconds);

export default async function MetricsPage() {
  const actor = await requirePageRole(["ADMIN"]);
  const { total, claimsByStatus, decisions } = await getContainer().services.metrics.get(actor);
  const most = Math.max(1, ...claimsByStatus.map((s) => s.count));
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Metrics</h1>
      <div className="grid gap-5 sm:grid-cols-3">
        <Figure
          label="Average time to a decision"
          value={duration(decisions.averageSeconds)}
          note={`From submission, over ${decisions.count} decided by officers`}
        />
        <Figure
          label="Median time to a decision"
          value={duration(decisions.medianSeconds)}
          note="Half were decided faster than this"
        />
        <Figure
          label="Rejected automatically"
          value={String(decisions.automaticRejections)}
          note="Not covered by the policy. Left out of the times"
        />
      </div>
      <Card title={`Claims by status (${total} in all)`}>
        {/* A real table, so the numbers are readable without the bars. One series, so one colour. */}
        <table className="w-full text-sm">
          <thead className="sr-only">
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Claims</th>
            </tr>
          </thead>
          <tbody>
            {claimsByStatus.map(({ status, count }) => (
              <tr key={status} className="group hover:bg-slate-50">
                <th scope="row" className="w-40 py-1.5 pr-4 text-left font-normal">
                  <Link
                    href={hrefWith("/admin/claims", { status })}
                    className="text-brand-700 hover:underline"
                  >
                    {statusLabel(status)}
                  </Link>
                </th>
                <td className="py-1.5">
                  <div className="flex items-center gap-2 border-l border-slate-300">
                    <div
                      aria-hidden
                      className="h-4 rounded-r bg-brand-600 group-hover:bg-brand-700"
                      style={{ width: `${(count / most) * 85}%` }}
                    />
                    <span className="tabular-nums">{count}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
