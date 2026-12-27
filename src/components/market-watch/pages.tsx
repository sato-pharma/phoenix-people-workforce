import Link from "next/link";

import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { filterQuery, type MarketFilters } from "@/lib/market-watch/rules";

export function Pages({ basePath, filters, label, page, pages }: { basePath: string; filters: MarketFilters; label: string; page: number; pages: number }) {
  if (pages < 2) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-3">
      {page > 1 ? (
        <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: page - 1 })}`}>
          Previous
        </Link>
      ) : null}
      <span className="text-sm font-bold text-slate-700">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: page + 1 })}`}>
          Next
        </Link>
      ) : null}
    </nav>
  );
}
