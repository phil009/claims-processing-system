import Link from "next/link";
import { Brand } from "@/components/brand";
import { homePathFor, requirePageRole } from "@/server/auth/page-guards";
import { ROLES } from "@/server/domain/actor";
import { signOutAction } from "../(public)/actions";

/** Per-user content: always rendered at request time, never prerendered or cached. */
export const dynamic = "force-dynamic";

const ROLE_LABEL = {
  CLAIMANT: "Claimant",
  CLAIMS_OFFICER: "Claims officer",
  ADMIN: "Administrator",
} as const;

/** Claimants and officers have a single list, so only admins need a menu. */
const ADMIN_LINKS = [
  { href: "/admin", label: "Assign" },
  { href: "/admin/claims", label: "All claims" },
] as const;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await requirePageRole(ROLES);
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link href={homePathFor(actor.role)}>
              <Brand />
            </Link>
            {actor.role === "ADMIN" && (
              <nav aria-label="Main" className="flex gap-4 text-sm">
                {ADMIN_LINKS.map(({ href, label }) => (
                  <Link key={href} href={href} className="text-brand-700 hover:underline">
                    {label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-slate-600 sm:inline">
              {actor.fullName} · {ROLE_LABEL[actor.role]}
            </span>
            <form action={signOutAction}>
              <button
                type="submit"
                className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </>
  );
}
