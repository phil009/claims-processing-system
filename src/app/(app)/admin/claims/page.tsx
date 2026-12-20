import type { Metadata } from "next";
import { StaffClaimList } from "@/components/staff/staff-claim-list";
import { requirePageRole } from "@/server/auth/page-guards";

export const metadata: Metadata = { title: "All claims" };

export default async function AllClaimsPage({ searchParams }: PageProps<"/admin/claims">) {
  const actor = await requirePageRole(["ADMIN"]);
  return (
    <StaffClaimList
      actor={actor}
      title="All claims"
      emptyText="No claims to show."
      path="/admin/claims"
      claimPath="/admin/claims"
      searchParams={await searchParams}
    />
  );
}
