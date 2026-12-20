import type { Metadata } from "next";
import { ClaimList } from "@/components/claim-list";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "My assigned claims" };

export default async function OfficerDashboardPage() {
  const actor = await requirePageRole(["CLAIMS_OFFICER"]);
  // The service scopes this to claims assigned to this officer; nothing else is ever loaded.
  const { items } = await getContainer().services.claimQueries.listClaims(actor, { page: 1, pageSize: 50 });
  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">My assigned claims</h1>
      <ClaimList claims={items} showStaffColumns emptyText="No claims are assigned to you." />
    </section>
  );
}
