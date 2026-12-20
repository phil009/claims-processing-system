import type { Metadata } from "next";
import { requirePageRole } from "@/server/auth/page-guards";
import { ClaimForm } from "./claim-form";

export const metadata: Metadata = { title: "File a claim" };

export default async function NewClaimPage() {
  await requirePageRole(["CLAIMANT"]);
  return (
    <section className="mx-auto max-w-lg space-y-4">
      <h1 className="text-xl font-semibold">File a claim</h1>
      <p className="text-sm text-slate-600">
        We are sorry for your loss. You will need the policy number, the death certificate and your own ID.
      </p>
      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <ClaimForm />
      </div>
    </section>
  );
}
