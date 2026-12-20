import type { Metadata } from "next";
import Link from "next/link";
import { ClaimList } from "@/components/claim-list";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "My claims" };

export default async function ClaimantClaimsPage() {
  const actor = await requirePageRole(["CLAIMANT"]);
  const { items } = await getContainer().services.claimQueries.listClaims(actor, { page: 1, pageSize: 50 });
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">My claims</h1>
        <Link
          href="/claims/new"
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          File a claim
        </Link>
      </div>
      <ClaimList claims={items} basePath="/claims" emptyText="You have not filed any claims yet." />
    </section>
  );
}
