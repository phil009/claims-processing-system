import type { Metadata } from "next";
import { ClaimList } from "@/components/claim-list";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "All claims" };

export default async function AdminPage() {
  const actor = await requirePageRole(["ADMIN"]);
  const { services } = getContainer();
  const [{ items, total }, officers] = await Promise.all([
    services.claimQueries.listClaims(actor, { page: 1, pageSize: 50 }),
    services.users.listOfficers(actor),
  ]);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold">All claims</h1>
        <p className="text-sm text-slate-600">
          {total} claims · {officers.length} active officers
        </p>
      </div>
      <ClaimList claims={items} showStaffColumns emptyText="No claims yet." />
    </section>
  );
}
