"use client";

import { useState } from "react";

type Turned = { belongsTo: unknown; page: number };

function sameList(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((row, index) => Object.is(row, right[index]));
}

/** The page to draw: the one last turned to while the list is still that list, never past the end; else the page holding row `openAt`. */
export function pageToShow(turned: Turned, belongsTo: unknown, total: number, pageSize: number, openAt = 0): number {
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  return sameList(turned.belongsTo, belongsTo) ? Math.min(turned.page, lastPage) : Math.min(Math.max(0, Math.floor(openAt / pageSize)), lastPage);
}

/**
 * One page of a long list, with the props `PaginationControls` takes.
 *
 * The page number belongs to the list it was turned on: other rows, or the same rows in another order
 * (a search, a filter, a sort), open at page 1. A new array holding the same rows is the same list:
 * some callers build one on every render, and "Next" would never leave page 1. When a press reloads the
 * rows and the reader should stay where they are, pass `belongsTo`, a string that changes only when the
 * filter or the sort does. `openAt` is the row a list opens on when a link named one. Totals, tiles and exports read the whole list, never `rows`. Put
 * `ref={markTop}` on the element the next page should open at:
 * `const [paged, markTop] = usePagedList(list, 100);`
 */
export function usePagedList<T>(list: readonly T[], pageSize: number, belongsTo: unknown = list, openAt = 0) {
  const [turned, setTurned] = useState<Turned>({ belongsTo, page: Math.max(0, Math.floor(openAt / pageSize)) });
  const [top, markTop] = useState<HTMLElement | null>(null);
  const page = pageToShow(turned, belongsTo, list.length, pageSize, openAt);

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
