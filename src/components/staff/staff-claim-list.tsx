import Link from "next/link";
import { claimListQuerySchema } from "@/lib/validation/claims";
import { getContainer } from "@/server/container";
import type { UserActor } from "@/server/domain/actor";
import { CLAIM_STATUSES } from "@/server/domain/claim-state-machine";
import { ClaimList } from "../claim-list";
import { hrefWith, Pagination } from "../pagination";
import { statusLabel } from "../status-badge";

interface StaffClaimListProps {
  actor: UserActor;
  title: string;
  emptyText: string;
  /** This page. */
  path: string;
  /** Where a claim opens. */
  claimPath: string;
  searchParams: Record<string, string | string[] | undefined>;
}

/** Claims this person may see, by status and page. The service decides which those are. */
export async function StaffClaimList(props: StaffClaimListProps) {
  const { actor, title, emptyText, path, claimPath, searchParams } = props;
  // A mistyped address shows the first page rather than an error.
  const parsed = claimListQuerySchema.safeParse(searchParams);
  const query = parsed.success ? parsed.data : claimListQuerySchema.parse({});
  const { status, page } = query;
  const { items, total, pageSize } = await getContainer().services.claimQueries.listClaims(actor, query);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-slate-600">
          {total} {total === 1 ? "claim" : "claims"}
        </p>
      </div>
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        {[undefined, ...CLAIM_STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={hrefWith(path, { status: s })}
            aria-current={s === status ? "page" : undefined}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 hover:bg-slate-50 aria-[current]:border-brand-600 aria-[current]:bg-brand-600 aria-[current]:text-white"
          >
            {s ? statusLabel(s) : "All"}
          </Link>
        ))}
      </nav>
      <ClaimList claims={items} showStaffColumns basePath={claimPath} emptyText={emptyText} />
      <Pagination path={path} params={{ status }} {...{ page, pageSize, total }} />
    </section>
  );
}
