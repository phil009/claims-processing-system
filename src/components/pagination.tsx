import Link from "next/link";

interface PaginationProps {
  path: string;
  /** Filters to keep when moving between pages. */
  params: Record<string, string | undefined>;
  page: number;
  pageSize: number;
  total: number;
}

/** An address with its query, leaving out empty filters and page 1. */
export function hrefWith(path: string, params: Record<string, string | undefined>, page = 1): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `${path}?${query}` : path;
}

export function Pagination({ path, params, page, pageSize, total }: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (lastPage === 1 && page === 1) return null;
  const link = (to: number, label: string) => (
    <Link href={hrefWith(path, params, to)} className="text-brand-700 underline">
      {label}
    </Link>
  );
  return (
    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
      {page > 1 ? link(Math.min(page - 1, lastPage), "Previous") : <span />}
      <span className="text-slate-600">
        Page {page} of {lastPage}
      </span>
      {page < lastPage ? link(page + 1, "Next") : <span />}
    </nav>
  );
}
