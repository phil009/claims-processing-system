import { formatDateTime } from "@/lib/format";
import type { ClaimDetailDto } from "@/server/services/claim-query.service";
import { statusLabel } from "./status-badge";

export function ClaimTimeline({ steps }: { steps: ClaimDetailDto["timeline"] }) {
  return (
    <ol className="space-y-4 border-l-2 border-slate-200 pl-4">
      {steps.map((step) => (
        <li key={step.at}>
          <p className="text-sm font-medium">{statusLabel(step.status)}</p>
          <p className="text-xs text-slate-500">
            <time dateTime={step.at}>{formatDateTime(step.at)}</time>
            {step.changedBy && ` · ${step.changedBy}`}
          </p>
          {step.reason && <p className="mt-1 text-sm text-slate-700">{step.reason}</p>}
        </li>
      ))}
    </ol>
  );
}
