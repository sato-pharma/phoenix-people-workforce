import { CROSS_ORIGIN_MASKED_DISPLAY } from "@/lib/error-monitor/cross-origin-masked";

/**
 * Browser reports that say nothing about Phoenix, kept out of the new-error Telegram (new-error-alert-rules.ts).
 *
 * Every browser throws a fixed, engine-specific message when a page's own `fetch` is cut off: the person walked
 * into a lift, the phone changed network, the tab was put to sleep. Safari says "Load failed", Chrome "Failed to
 * fetch" and, for a streamed page, "Error in input stream", Firefox "NetworkError when attempting to fetch
 * resource.". They carry no stack of ours and no cause, and on 2026-10-17 they were five of the fourteen open
 * error reports (0 users each). The other is the browser's own placeholder for a script it injected
 * (cross-origin-masked.ts) — never app code.
 *
 * The match is EXACT, apart from the host the browser may name after its words (`withoutNamedHost`). "Connection closed." is deliberately NOT here: the repo has seen it as a real Supabase
 * failure, and a filter that hides a genuine fault is worse than the noise it removes (benign-disconnect.ts).
 * Only the Telegram is skipped. The system error table still records them, but a BURST of bare ones (no stack
 * frame at all) is one row with its count since 24 Oct 2026 — network-failure-burst.ts.
 */
const BROWSER_NETWORK_FAILURE_MESSAGES = new Set([
  "Load failed",
  "Failed to fetch",
  "Error in input stream",
  "network error",
  "NetworkError when attempting to fetch resource.",
]);

/**
 * Safari's own words when iOS shuts down the browser's storage process under a page that holds an IndexedDB
 * connection. It is NOT a network failure, so it stays out of the burst rule above. On the Phoenix portal the
 * holder is the OneSignal push SDK, which keeps its state in IndexedDB on every portal page. Phoenix's own two
 * IndexedDB users (the vacation form and the marketing validation drafts) were not on the page either time it
 * arrived: 14 Nov 2026, and 19 Dec 2026 18:04 Cairo on Visits, 17 minutes after the rep's iPhone opened the page.
 * Both rows had no stack and no user impact. The match is EXACT, with no full stop, as WebKit writes it.
 */
const BROWSER_STORAGE_PROCESS_LOST_MESSAGES = new Set([
  "Connection to Indexed Database server lost. Refresh the page to try again",
]);

/**
 * Newer Chrome names the host after its own words: "Failed to fetch (phoenix-hr.satopharma.com)", filed as a new error
 * on 11 Nov 2026 because the set above holds the bare words only. Only a real host in brackets at the very end counts,
 * so "Failed to fetch (visit list)" is still a message of ours.
 */
const NAMED_HOST = /\s\((?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?\)$/i;

/** The browser's words without the host it named after them; any other text comes back as it was. */
export function withoutNamedHost(message: string): string {
  return message.replace(NAMED_HOST, "");
}

/** One of the engines' own words for a cut-off `fetch` — the network half of the noise, without the cross-origin placeholder. */
export function isBrowserNetworkFailureMessage(message: string | null | undefined): boolean {
  return BROWSER_NETWORK_FAILURE_MESSAGES.has(withoutNamedHost(String(message ?? "").trim()));
}

export function isBrowserNoiseMessage(message: string | null | undefined): boolean {
  const text = String(message ?? "").trim();
  return (
    text === CROSS_ORIGIN_MASKED_DISPLAY ||
    isBrowserNetworkFailureMessage(text) ||
    BROWSER_STORAGE_PROCESS_LOST_MESSAGES.has(text)
  );
}
