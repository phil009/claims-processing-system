import type { Metadata } from "next";
import { Card } from "@/components/card";
import { AssignForm } from "@/components/staff/assign-form";
import { loadStaffClaim, StaffClaim } from "@/components/staff/staff-claim";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";
import { ASSIGNABLE_STATUSES } from "@/server/services/assignment.service";

export const metadata: Metadata = { title: "Claim" };

export default async function AdminClaimPage({ params }: PageProps<"/admin/claims/[id]">) {
  const actor = await requirePageRole(["ADMIN"]);
  const { claim, review } = await loadStaffClaim(actor, params);
  const officers = await getContainer().services.assignment.listOfficers(actor);
  return (
    <StaffClaim
      claim={claim}
      review={review}
      back={{ href: "/admin/claims", label: "All claims" }}
      actions={
        ASSIGNABLE_STATUSES.includes(claim.status) && (
          <Card title={claim.assignedOfficer ? "Reassign" : "Assign"}>
            <AssignForm claim={claim} officers={officers} />
          </Card>
        )
      }
    />
  );
}
