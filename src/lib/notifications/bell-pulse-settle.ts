// The notification bell — what one session-pulse answer does to the list it is showing. A pure leaf (it imports
// nothing), so tests/notifications-slow-db.test.ts can run it without React.

/**
 * 🔴 A FAILED POLL NEVER WIPES A GOOD LIST (owner, 18 Dec 2026: "Fix Notifications").
 *
 * The bell's list rides the 30 s session pulse. On 8 Dec 22:22 and 15 Dec 19:08 Cairo the pulse's notices read timed
 * out, and the bell answered by emptying the list it already had: the rows vanished, the unread badge dropped to zero
 * and the panel read "We couldn't load your notifications." until the next good poll a minute later. The notices had
 * not changed; only one read had been slow.
 *
 *   - a list in the answer replaces what is shown (an empty list included: that is a real answer);
 *   - a failed answer KEEPS the list already shown, with no error, once a list has arrived at least once;
 *   - a failed answer before any list has arrived shows the error, as before: there is nothing to keep.
 *
 * The poll itself is not retried: the next tick is its retry, and every open tab sends one.
 */
export type BellPulseOutcome<T> = { kind: "list"; data: T[] } | { kind: "keep" } | { kind: "error" };

export function settleBellPulse<T>(hasShownList: boolean, notices: { data?: unknown }): BellPulseOutcome<T> {
  if (Array.isArray(notices.data)) return { kind: "list", data: notices.data as T[] };
  return hasShownList ? { kind: "keep" } : { kind: "error" };
}
