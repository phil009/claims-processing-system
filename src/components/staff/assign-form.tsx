import type { ClaimSummaryDto } from "@/server/services/claim-query.service";
import type { OfficerDto } from "@/server/services/assignment.service";
import { ActionForm } from "../action-form";

const openClaims = ({ workload: w }: OfficerDto) => w.underReview + w.moreInfoNeeded;

/** Active officers, least busy first. */
export function AssignForm({ claim, officers }: { claim: ClaimSummaryDto; officers: OfficerDto[] }) {
  const choices = officers
    .filter((o) => o.isActive && o.id !== claim.assignedOfficer?.id)
    .sort((a, b) => openClaims(a) - openClaims(b));
  if (choices.length === 0) return <p className="text-sm text-slate-600">No other active officers.</p>;
  return (
    <ActionForm
      key={claim.version}
      url={`/api/claims/${claim.id}/assignment`}
      values={{ version: claim.version! }}
      submitLabel={claim.assignedOfficer ? "Reassign" : "Assign"}
    >
      <select
        name="officerId"
        aria-label={`Officer for ${claim.reference}`}
        className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
      >
        {choices.map((o) => (
          <option key={o.id} value={o.id}>
            {o.fullName} ({openClaims(o)} open)
          </option>
        ))}
      </select>
    </ActionForm>
  );
}
