/**
 * Phoenix CRM — the shared copy of Potential vs sales' company-wide read (owner, 18 Dec 2026: "Speed it up").
 *
 * WHY. Every approval window's Customer potential box, and every open of the Potential vs sales page, read the WHOLE
 * company's saved potentials, pharmacy links, their customers and their codes: ~2,500 potentials and ~5,650 links,
 * about four seconds of the box's five (measured as the CEO on 18 Dec 2026), even for an order that matched nobody.
 * Those rows change only when a rep saves a potential or a link, so one copy is kept in this server's memory.
 *
 * HOW LONG. Five minutes at most — the same window as the organogram read (`org.ts`). A rep's own save clears it at
 * once (`forgetPotentialSalesBasis`, called by every write in `customer-potential.ts`), so his change is on the next
 * window. What can lag by up to the five minutes is an edit made somewhere else that still moves a figure: a
 * distributor code on a direct-order, marketing or Phoenix CRM pharmacy, or a customer taken off the list.
 *
 * WHY MEMORY AND NOT `unstable_cache`. The rows are about 2.7 MB as JSON — over the data cache's 2 MB an entry — and
 * the website runs as one replica (docs/deployment.md), so a clear here reaches every reader.
 *
 * This module holds only the clock and the clear. It imports the shared memory and nothing else, so `customer-potential.ts`
 * can clear it without importing the Potential vs sales reader (and that reader's imports) into the write path.
 *
 * ONE CLEAR FOR BOTH PAGES: the Potential summary holds the same saved potentials (`heldRangeCustomers`), so a rep's save
 * drops its copy here too, and no write has two things to remember.
 */

import { bumpSharedReadGeneration } from "@/lib/cache/shared-read";

/** The Potential summary's held customers, in the shared memory (owner, 27 Dec 2026: "make it more faster"). */
export const POTENTIAL_RANGE_CUSTOMERS_SHARED = "phoenix-crm-potential-range-customers";

/** How long one copy is served before it is read again. */
export const POTENTIAL_SALES_BASIS_TTL_MS = 5 * 60 * 1000;

type Held<T> = { at: number; generation: number; value: Promise<T> };

let generation = 0;
let held: Held<unknown> | null = null;

/** Drop both copies: the next reader reads the company again. Called after every potential or link write. */
export function forgetPotentialSalesBasis(): void {
  generation += 1;
  held = null;
  bumpSharedReadGeneration(POTENTIAL_RANGE_CUSTOMERS_SHARED, "a potential or a pharmacy link was saved");
}

/**
 * The held copy while it is younger than the TTL and nothing was written since; otherwise `build()` once, shared by
 * every caller that arrives while it runs. A failed read is never kept: the next caller tries again.
 */
export function heldPotentialSalesBasis<T>(build: () => Promise<T>, now: number = Date.now()): Promise<T> {
  const current = held as Held<T> | null;
  if (current && current.generation === generation && now - current.at < POTENTIAL_SALES_BASIS_TTL_MS) return current.value;
  const value = build();
  const entry: Held<T> = { at: now, generation, value };
  held = entry as Held<unknown>;
  value.catch(() => {
    if (held === (entry as Held<unknown>)) held = null;
  });
  return value;
}
