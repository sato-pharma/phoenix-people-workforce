"use client";

import { useState } from "react";

/**
 * One page of a long list, with the props `PaginationControls` takes.
 *
 * The page number belongs to the list it was turned on: hand over a new list (a search, a filter, a
 * sort) and it opens at page 1. When the list is rebuilt on every render, pass `belongsTo`, a string
 * that changes only when the filter or the sort does. Totals, tiles and exports read the whole list,
 * never `rows`. Put `ref={markTop}` on the element the next page should open at:
 * `const [paged, markTop] = usePagedList(list, 100);`
 */
export function usePagedList<T>(list: readonly T[], pageSize: number, belongsTo: unknown = list) {
  const [turned, setTurned] = useState<{ belongsTo: unknown; page: number }>({ belongsTo, page: 0 });
  const [top, markTop] = useState<HTMLElement | null>(null);
  const lastPage = Math.max(0, Math.ceil(list.length / pageSize) - 1);
  const page = Object.is(turned.belongsTo, belongsTo) ? Math.min(turned.page, lastPage) : 0;

  // A pair, not one object: whatever carries a ref may not be read while the screen is drawn.
  return [
    {
      controls: {
        onPageChange: (next: number) => {
          setTurned({ belongsTo, page: next });
          top?.scrollIntoView({ block: "start" });
        },
        page,
        pageSize,
        total: list.length,
      },
      rows: list.slice(page * pageSize, (page + 1) * pageSize),
    },
    markTop,
  ] as const;
}
