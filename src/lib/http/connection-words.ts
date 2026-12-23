import { isBrowserNetworkFailureMessage } from "@/lib/error-monitor/browser-noise";

/**
 * What a screen SAYS when a request failed.
 *
 * A request the browser could not deliver rejects with the browser's own words: "Failed to fetch" in Chrome,
 * "Load failed" in Safari, "NetworkError when attempting to fetch resource." in Firefox. Until 24 Dec 2026 some
 * 770 places across the screens printed the caught error as it came, so a dropped connection read as jargon
 * that names nothing a person can act on. Every client screen now asks one of the two functions below for its
 * sentence, and tests/connection-words.test.ts refuses a screen that prints a caught error by itself.
 *
 * READ OR SAVE. The two differ because the advice does. A read can simply be asked again. A save may have reached
 * Phoenix with only the ANSWER lost on the way back, so the screen never says it was saved and never says it was
 * not: it says so, and asks the person to look before pressing again. When in doubt, use the save.
 *
 * WORDS ONLY. The error itself is never changed, wrapped or swallowed here, and the global `fetch` is never
 * patched: the error monitor counts dropped connections by the browser's raw words
 * (src/lib/error-monitor/network-failure-burst.ts, browser-noise.ts), so it must keep receiving them.
 */

/** A read that never reached Phoenix. */
export const UNREACHABLE_MESSAGE = "Phoenix could not be reached from this browser. Check the connection and try again.";

/** A save, a send, a decision or a delete whose answer never came back. It claims neither outcome. */
export const UNCONFIRMED_SAVE_MESSAGE =
  "The connection dropped before Phoenix answered, so this may or may not have gone through. Check the connection, then check whether it was done before trying again.";

/**
 * The engines' other wordings for the same event. The five the error monitor counts live in browser-noise.ts and are
 * asked for there, so the two lists cannot drift; these are the ones older Safari hands a page straight from the
 * phone's own network layer, and Firefox's for an answer cut off half way.
 */
const OTHER_NETWORK_FAILURE_MESSAGES = new Set([
  "The network connection was lost.",
  "The Internet connection appears to be offline.",
  "Could not connect to the server.",
  "A server with the specified hostname could not be found.",
  "Error in body stream",
]);

/** Chrome names the host after its own words: "Failed to fetch (phoenix-hr.satopharma.com)" (seen 11 Nov 2026). */
const NAMED_HOST = /\s\([^()\s]+\)$/;

/** Is this the browser saying a request was cut off, and nothing else? Exact wording, never a loose match. */
export function isConnectionFailure(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const words = raw.trim().replace(NAMED_HOST, "");
  return isBrowserNetworkFailureMessage(words) || OTHER_NETWORK_FAILURE_MESSAGES.has(words);
}

function messageOr(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

/**
 * The sentence for something that only READ: a list, a search, a preview, a download. A dropped connection says so and
 * asks for another try; any other error keeps its own message, and an error with none gets `fallback`.
 */
export function readFailureMessage(error: unknown, fallback: string): string {
  return isConnectionFailure(error) ? UNREACHABLE_MESSAGE : messageOr(error, fallback);
}

/**
 * The sentence for anything that CHANGES something: a save, a decision, a send, an upload, a delete. A dropped connection
 * never claims the outcome; any other error keeps its own message, and an error with none gets `fallback`.
 */
export function saveFailureMessage(error: unknown, fallback: string): string {
  return isConnectionFailure(error) ? UNCONFIRMED_SAVE_MESSAGE : messageOr(error, fallback);
}
