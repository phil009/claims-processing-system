import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/lib/format";
import { requirePageRole } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requirePageRole(["CLAIMANT"]);
  const { items, unread } = await getContainer().services.notifications.list(actor);
  const newest = items[0];
  return (
    <section className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Notifications</h1>
        {unread > 0 && newest && (
          <ActionForm
            key={newest.id}
            url="/api/notifications/read"
            values={{ upTo: newest.createdAt }}
            submitLabel="Mark all as read"
            tone="plain"
          />
        )}
      </div>
      {items.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
          Nothing yet. We will tell you here when a claim changes.
        </p>
      )}
      <ul className="space-y-3">
        {items.map((n) => (
          <li
            key={n.id}
            className={`rounded-lg border bg-white p-4 text-sm shadow-sm ${n.read ? "border-slate-200" : "border-brand-600"}`}
          >
            <p className="font-medium">
              {n.title}
              {!n.read && (
                <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-900">New</span>
              )}
            </p>
            <p className="mt-1 whitespace-pre-line text-slate-700">{n.body}</p>
            <p className="mt-2 text-xs text-slate-500">
              <Link href={`/claims/${n.claim.id}`} className="font-mono text-brand-700 underline">
                {n.claim.reference}
              </Link>
              {" · "}
              <time dateTime={n.createdAt}>{formatDateTime(n.createdAt)}</time>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
