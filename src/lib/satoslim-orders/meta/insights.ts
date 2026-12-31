// Satoslim on Meta — the two things every read of Meta's figures shares: how an order is counted, and how a long answer is
// walked page by page. READ ONLY, through graphGet (./health.ts).

import { graphGet, type MetaFetch } from "./health";
import type { MetaReading } from "./health-shape";

const PAGE_SIZE = 500;

const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** How Meta can tie an order to an ad: a click in the last 7 days, or only having seen or watched it in the last day. */
export const META_ORDER_WINDOWS = ["7d_click", "1d_view", "1d_ev"] as const;

/**
 * The orders Meta counts on one line that came AFTER A CLICK: the only ones whose link the store can hold. Meta's plain
 * count adds buyers who saw the ad and never clicked it, and beside the store's that reads as a broken link. A line that
 * lists no purchase brought none; a purchase Meta ties to the ad in no way it was asked about is not understood (NaN).
 */
export function metaOrdersAfterClick(actions: unknown): number {
  if (!Array.isArray(actions)) return 0;
  const bought = actions.map(recordOf).find((action) => action.action_type === "purchase");
  if (!bought) return 0;
  if (!META_ORDER_WINDOWS.some((window) => window in bought)) return Number.NaN;
  const count = Number(bought["7d_click"] ?? 0);
  return Number.isInteger(count) && count >= 0 ? count : Number.NaN;
}

/** Every line of a list Meta answers in pages. One page that fails, or a list with no end, fails the whole reading. */
export async function graphList(path: string, token: string, fetcher: MetaFetch, maxPages: number): Promise<MetaReading<Record<string, unknown>[]>> {
  const base = `${path}&limit=${PAGE_SIZE}`;
  const lines: Record<string, unknown>[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const reading: MetaReading<Record<string, unknown>> = await graphGet(after ? `${base}&after=${encodeURIComponent(after)}` : base, token, fetcher);
    if (!reading.ok) return reading;
    if (!Array.isArray(reading.value.data)) return { ok: false, reason: "Meta answered without a list of spend.", refused: false };
    lines.push(...reading.value.data.map(recordOf));
    const paging = recordOf(reading.value.paging);
    after = textOf(paging.next) ? textOf(recordOf(paging.cursors).after) : null;
    if (!after) return { ok: true, value: lines };
  }
  return { ok: false, reason: "Meta's list of spend did not end.", refused: false };
}
