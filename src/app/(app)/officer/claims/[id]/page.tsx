import type { Metadata } from "next";
import { DecisionCard } from "@/components/staff/decision-card";
import { loadStaffClaim, StaffClaim } from "@/components/staff/staff-claim";
import { requirePageRole } from "@/server/auth/page-guards";

export const metadata: Metadata = { title: "Review claim" };

export default async function OfficerClaimPage({ params }: PageProps<"/officer/claims/[id]">) {
  const actor = await requirePageRole(["CLAIMS_OFFICER"]);
  const { claim, review } = await loadStaffClaim(actor, params);
  return (
    <StaffClaim
      claim={claim}
      review={review}
      back={{ href: "/officer", label: "My assigned claims" }}
      canConfirm={claim.status === "UNDER_REVIEW"}
      actions={<DecisionCard claim={claim} review={review} />}
    />
  );
}
