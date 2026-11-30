/**
 * The one door for the marketing approval panels' reads — the requested-product strip, the full
 * request detail and the sales evidence panel.
 *
 * Why it exists (30 Nov 2026, "the system is deadly unacceptable slow"): the approver inbox draws
 * TWO live panels on every card, and every panel fetched on mount. A queue of 20 requests therefore
 * fired 40 heavy reads the instant the inbox opened, each one ~12 database calls, and fired all 40
 * again every time the approver came back from deciding one. Measured on production that morning
 * (Railway HTTP log + the web process's own supabase.fetch timing, 10:36–10:38 Cairo): one approver
 * working a 20-request queue took the app's database traffic from ~90 to ~2,100 calls a minute, the
 * typical database call went from 0.19 s to 0.67 s for EVERY user, and the panels themselves took
 * 7–25 s each. The same pattern made the 29 Nov 13:50 slow window.
 *
 * Three limits, none of which changes what a card shows:
 *   1. A panel starts its read only when its card is near the screen (useNearViewport), so opening
 *      the inbox reads the two or three cards in view, not the whole queue.
 *   2. At most MARKETING_PANEL_MAX_IN_FLIGHT panel reads run at once across the page; the rest wait
 *      their turn in the order they asked, so a fast scroll cannot rebuild the storm.
 *   3. An answer is reused for MARKETING_PANEL_REUSE_MS inside this tab, and two panels asking for
 *      the same thing at once share one read — coming back to the inbox, or opening the decision
 *      page for a card whose evidence is already loaded, costs nothing.
 *
 * A failed or refused read is NEVER reused: the next panel that asks reads again, so a blip cannot
 * pin an "unavailable" message for three minutes.
 *
 * Server-side access control is untouched — every read still goes through its route's own gate;
 * this only decides WHEN the browser asks and how many times.
 */

export type MarketingPanelReadResult = {
  ok: boolean;
  payload: unknown;
  status: number;
};

/** How long a panel's answer is reused inside one tab. */
export const MARKETING_PANEL_REUSE_MS = 3 * 60_000;

/** How many panel reads may be in flight at once, page-wide. */
export const MARKETING_PANEL_MAX_IN_FLIGHT = 3;

type RememberedRead = { at: number; promise: Promise<MarketingPanelReadResult> };

const rememberedReads = new Map<string, RememberedRead>();
const waitingForSlot: Array<() => void> = [];
let readsInFlight = 0;

function takeSlot(): Promise<void> {
  if (readsInFlight < MARKETING_PANEL_MAX_IN_FLIGHT) {
    readsInFlight += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitingForSlot.push(() => {
      readsInFlight += 1;
      resolve();
    });
  });
}

function giveSlotBack() {
  readsInFlight -= 1;
  const next = waitingForSlot.shift();
  if (next) next();
}

/**
 * Read one marketing panel endpoint through the shared queue. Resolves with the parsed body and
 * whether the response was OK; rejects only when the network itself failed — the same two outcomes
 * the panels already handled from a bare fetch.
 */
export function readMarketingPanel(url: string, now: number = Date.now()): Promise<MarketingPanelReadResult> {
  const remembered = rememberedReads.get(url);
  if (remembered && now - remembered.at < MARKETING_PANEL_REUSE_MS) return remembered.promise;

  const promise = (async (): Promise<MarketingPanelReadResult> => {
    await takeSlot();
    try {
      const response = await fetch(url, { cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      return { ok: response.ok, payload, status: response.status };
    } finally {
      giveSlotBack();
    }
  })();

  const entry: RememberedRead = { at: now, promise };
  rememberedReads.set(url, entry);
  const forget = () => {
    if (rememberedReads.get(url) === entry) rememberedReads.delete(url);
  };
  promise.then((result) => {
    if (!result.ok) forget();
  }, forget);
  return promise;
}

/** Test seam: how many reads are running and waiting right now. */
export function marketingPanelQueueState() {
  return { inFlight: readsInFlight, waiting: waitingForSlot.length };
}

/** Test seam: forget every remembered answer. */
export function resetMarketingPanelReadsForTests() {
  rememberedReads.clear();
}
