"use client";

import { ChevronDown, ChevronUp, ChevronsUpDown, Search, X } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";
import type { SortState } from "@/components/ui/use-sortable-table";
import { phxFieldClassName } from "@/components/ui/form-tokens";

export { useSortableTable, visibleMax } from "@/components/ui/use-sortable-table";
export type {
  SortState,
  SortDir,
  SortType,
  SortableColumn,
  UseSortableTableOptions,
  UseSortableTableResult,
} from "@/components/ui/use-sortable-table";

// Sortable header cell. Drops into an existing <thead><tr>. Omit `sortKey` for an inert column
// (sparkline / actions). `variant` matches the two header skins used across the sales tables:
//   "dark"  -> near-black header (#020617) with white text  (weekly, sos-coverage)
//   "light" -> light header (#F8FAFC) with slate text       (product master, import summaries)

type SortableThProps = {
  label: string;
  sortKey?: string;
  sort?: SortState | null;
  onSort?: (key: string) => void;
  align?: "left" | "right";
  variant?: "dark" | "light";
  className?: string;
};

/**
 * The sort CONTROL on its own, without the `<th>` around it.
 *
 * Extracted from {@link SortableTh} on 2026-09-03, when Reps Plans was rebuilt to fit the screen
 * (owner's golden rule: never a horizontal scroll, mobile AND desktop friendly). Fitting means
 * MERGING columns rather than shrinking type, and a merged column carries two measures — a proved
 * rate with the reported one beneath it — so its single header cell needs TWO sort controls. One
 * `<th>` cannot be two `<th>`s, and losing the second measure's sort was the alternative.
 *
 * `SortableTh` is this button in a `<th>`, so the two can never drift on the chevron, the hover
 * affordance or the accessible name. Reach for the `<th>` version unless a cell holds more than one
 * sortable measure — and when it does, set `aria-sort` on the surrounding `<th>` yourself, from
 * whichever key is active.
 */
export function SortButton({
  align = "left",
  className,
  label,
  onSort,
  sort,
  sortKey,
}: {
  align?: "left" | "right";
  className?: string;
  label: string;
  onSort: (key: string) => void;
  sort?: SortState | null;
  sortKey: string;
}) {
  const active = sort?.key === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label}`}
      className={cn(
        // `max-w-full` on the button and `min-w-0 break-words` on the label are what let a sortable
        // header WRAP instead of clipping. A flex item's default `min-width: auto` is its longest
        // word, so inside a `table-fixed` column narrower than the word, the button simply overran
        // its `<th>` — and because the wrapper is `overflow-hidden`, nothing scrolled to reveal it.
        // Measured on Customer Directory at a 941px viewport: the "Distributor" header wanted 109px
        // in a 101px cell and lost its last letters. No effect at any width where the label fits.
        // `-my-1.5 py-1.5` grows the PRESS AREA to the header cell's own height (a 16px label was
        // the whole target) without moving the label by a pixel: the padding is taken back by
        // the margin, so the row is exactly as tall as it was.
        //
        // On a phone the arrow goes under the label when the two do not fit side by side: beside it, the
        // arrow took 16px of a 38px column and "Reps" read "Re / ps".
        "group -my-1.5 inline-flex max-w-full select-none items-center gap-1 py-1.5 transition hover:opacity-90 max-md:flex-wrap",
        align === "right" && "flex-row-reverse",
        active && "text-phx-accent",
        className,
      )}
    >
      <span className="min-w-0 break-words">{label}</span>
      {active ? (
        sort?.dir === "asc" ? (
          <ChevronUp className="h-3 w-3 shrink-0" />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0" />
        )
      ) : (
        // Faint at rest, never invisible: a column that sorts has to say so before it is
        // pointed at — on a phone there is no pointer to find it with. Same 12px box as the
        // active arrow, so no header changes width.
        <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-30 transition group-hover:opacity-70" />
      )}
    </button>
  );
}

export function SortableTh({
  label,
  sortKey,
  sort,
  onSort,
  align = "left",
  variant = "dark",
  className,
}: SortableThProps) {
  const lightBase = "px-4 py-3 text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft";
  const darkBase = "px-3 py-2";
  const base = variant === "light" ? lightBase : darkBase;
  const alignClass = align === "right" ? "text-right" : "text-left";

  // Inert (non-sortable) column.
  if (!sortKey || !onSort) {
    return (
      <th className={cn(base, alignClass, className)} scope="col">
        {label}
      </th>
    );
  }

  const active = sort?.key === sortKey;

  return (
    <th
      className={cn(base, alignClass, className)}
      aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : "none"}
      scope="col"
    >
      <SortButton align={align} label={label} onSort={onSort} sort={sort} sortKey={sortKey} />
    </th>
  );
}

// Quick per-table search box. Square corners, established #D8E0EA/#FDBA74 styling.
type TableSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  placeholder?: string;
  size?: "sm" | "md";
  className?: string;
};

export function TableSearchInput({
  value,
  onChange,
  onClear,
  placeholder = "Filter…",
  size = "sm",
  className,
}: TableSearchInputProps) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-phx-ink-faint" />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        // Where the row leaves the width to the box, it opens as wide as its own hint: a hint cannot wrap.
        size={Math.max(20, placeholder.length)}
        className={cn(
          phxFieldClassName,
          "pl-8 pr-7",
          // The compact table keeps a shorter box; everything else is the
          // shared field's own 40px.
          size === "sm" && "h-8",
        )}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={onClear}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-phx-ink-faint transition hover:text-phx-accent"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

// Empty-state row, distinct copy for "filtered everything out" vs "genuinely empty".
type TableNoResultsProps = {
  colSpan: number;
  filtered: boolean;
  label?: string;
};

export function TableNoResults({ colSpan, filtered, label = "rows" }: TableNoResultsProps) {
  return (
    <tr>
      <td className="px-3 py-5 text-center text-phx-ink-faint" colSpan={colSpan}>
        {filtered ? `No ${label} match your search.` : `No ${label}.`}
      </td>
    </tr>
  );
}
