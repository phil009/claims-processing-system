import type { Metadata } from "next";
import { StaffClaimList } from "@/components/staff/staff-claim-list";
import { requirePageRole } from "@/server/auth/page-guards";

export const metadata: Metadata = { title: "My assigned claims" };

export default async function OfficerDashboardPage({ searchParams }: PageProps<"/officer">) {
  const actor = await requirePageRole(["CLAIMS_OFFICER"]);
  return (
    <StaffClaimList
      actor={actor}
      title="My assigned claims"
      emptyText="No claims to show."
      path="/officer"
      claimPath="/officer/claims"
      searchParams={await searchParams}
    />
  );
}
