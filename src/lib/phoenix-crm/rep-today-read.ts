import { isReadTimeout } from "@/lib/phoenix-crm/manager-visit-detail";

/**
 * 🔴 THE REP'S DAY: A READ THAT FAILED IS SAID, NEVER A PANEL THAT VANISHES (owner, 18 Dec 2026: "Fix the
 * Today panel"). Between 8 and 16 Dec the "Your day" panel on the rep's landing disappeared 24 times, in
 * four bursts of database timeouts, and nothing told him why or that a reload would bring it back.
 *
 * The rule, kept apart from the loader so it can be run on its own:
 *   - a read that TIMES OUT is tried once more (`isReadTimeout`, the manager-day page's rule: only a lost
 *     request, never a database answer, and never a third time). It is a read, so a repeat is safe;
 *   - an ordinary answer thrown as an error (a closed line, a missing permission) is "no day": `null`;
 *   - any other failure is reported and answers `REP_TODAY_UNREAD`, which the panel draws as a note;
 *   - "no approved day" stays `null`, and the panel draws nothing, as it always has.
 */
export type RepTodayUnread = { unread: true };
export const REP_TODAY_UNREAD: RepTodayUnread = Object.freeze({ unread: true as const });

export async function settleRepTodayRead<T>(
  read: () => Promise<T | null>,
  options: { isOrdinary: (error: unknown) => boolean; onFailure: (error: unknown) => void },
): Promise<T | RepTodayUnread | null> {
  try {
    try {
      return await read();
    } catch (error) {
      if (!isReadTimeout(error)) throw error;
      return await read();
    }
  } catch (error) {
    if (options.isOrdinary(error)) return null;
    options.onFailure(error);
    return REP_TODAY_UNREAD;
  }
}
