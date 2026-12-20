import Link from "next/link";
import { Brand } from "@/components/brand";
import { homePathFor, requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";
import { ROLES } from "@/server/domain/actor";
import { signOutAction } from "../(public)/actions";

/** Per-user content: always rendered at request time, never prerendered or cached. */
export const dynamic = "force-dynamic";

const ROLE_LABEL = {
  CLAIMANT: "Claimant",
  CLAIMS_OFFICER: "Claims officer",
  ADMIN: "Administrator",
} as const;

const ADMIN_LINKS = [
  { href: "/admin", label: "Assign" },
  { href: "/admin/claims", label: "All claims" },
  { href: "/admin/metrics", label: "Metrics" },
  { href: "/admin/audit", label: "Audit log" },
] as const;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await requirePageRole(ROLES);
  const unread =
    actor.role === "CLAIMANT" ? await getContainer().services.notifications.countUnread(actor) : 0;
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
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
            {actor.role === "CLAIMANT" && (
              <Link href="/notifications" className="text-brand-700 hover:underline">
                Notifications{" "}
                {unread > 0 && (
                  <span className="ml-1 rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">
                    {unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </Link>
            )}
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
