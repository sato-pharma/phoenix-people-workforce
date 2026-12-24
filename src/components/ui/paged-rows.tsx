"use client";

import { Fragment, type ReactNode } from "react";

import { PaginationControls } from "@/components/ui/pagination-controls";
import { usePagedList } from "@/components/ui/use-paged-list";

/** A heading of the table and the share of its width. */
export type PagedColumn = { label: string; percent: number };
/** One record, drawn by the server twice: the table cells for a laptop, the card for a phone. */
export type PagedRow = { card: ReactNode; cells: ReactNode; key: string };

/**
 * The same for a list of cards that look alike at every width. `openOn` is the key of the card a link
 * named: the list opens on that card's page.
 */
export function PagedCards({ belongsTo, cards, openOn = null, pageSize }: { belongsTo: string; cards: readonly { card: ReactNode; key: string }[]; openOn?: string | null; pageSize: number }) {
  const [shown, markTop] = usePagedList(cards, pageSize, belongsTo, cards.findIndex((entry) => entry.key === openOn));
  return (
    <div className="scroll-mt-28" ref={markTop}>
      <div className="grid gap-3 bg-slate-50 p-3 sm:p-4">
        {shown.rows.map((entry) => (
          <Fragment key={entry.key}>{entry.card}</Fragment>
        ))}
      </div>
      <PaginationControls {...shown.controls} />
    </div>
  );
}

/**
 * A long list that a SERVER page draws, one page of it at a time: a table from `lg` up, cards below.
 *
 * The page still builds every row, so its counts and its search read them all; only the rows of the page
 * on screen are put in the document. `cols` are its headings, whose widths add up to 100%. `belongsTo` names
 * the filter and the sort, so another choice opens at page 1. A client screen uses `usePagedList` itself.
 */
export function PagedRows({ belongsTo, cols, pageSize, rows }: { belongsTo: string; cols: readonly PagedColumn[]; pageSize: number; rows: readonly PagedRow[] }) {
  const [shown, markTop] = usePagedList(rows, pageSize, belongsTo);
  return (
    <div className="scroll-mt-28" ref={markTop}>
      <div className="hidden lg:block">
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            {cols.map((column) => (
              <col key={column.label} style={{ width: `${column.percent}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
              {cols.map((column) => (
                <th className="px-5 py-3" key={column.label}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.rows.map((row) => (
              <tr className="border-b border-slate-100 align-top even:bg-slate-50/60" key={row.key}>
                {row.cells}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 px-3 py-3 sm:px-6 sm:py-4 lg:hidden">
        {shown.rows.map((row) => (
          <div className="border border-slate-200 bg-white p-3 sm:p-4" key={row.key}>
            {row.card}
          </div>
        ))}
      </div>
      <PaginationControls {...shown.controls} />
    </div>
  );
}
