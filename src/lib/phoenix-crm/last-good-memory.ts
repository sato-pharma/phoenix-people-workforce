// Phoenix CRM — the last answer a check gave, per viewer, for the moment the same check cannot be answered. A pure leaf
// (it imports nothing), so tests/phoenix-crm-entry-last-good.test.ts runs it with its own clock.

/**
 * 🔴 A CHECK THAT COULD NOT BE ANSWERED SHOWS WHAT WAS TRUE A MOMENT AGO, NEVER NOTHING (owner, 18 Dec 2026: "Fix the
 * CRM entry"). On 15 Dec at 16:52 Cairo the Phoenix CRM sidebar check timed out twice and then met Supabase's own
 * "521: Web server is down"; every portal page drawn in that minute dropped the Phoenix CRM rows without a word.
 *
 * Why a remembered answer and not one more try: that minute was an outage, so a repeat would have failed too, and the
 * check runs on EVERY portal page, where a repeat would make each one wait twice as long while the database is
 * struggling. A remembered answer costs nothing.
 *
 *   - `remember` stores a REAL answer (an empty one included) for one viewer key;
 *   - `recall` gives it back only while it is younger than `maxAgeMs`, else nothing;
 *   - `forget` drops it, for a refusal, which is also a real answer;
 *   - at most `maxEntries` viewers are held; the one answered longest ago goes first.
 *
 * It only ever shows a row: the page behind it checks access itself, so a row remembered past a permission change
 * opens onto that page's own refusal, never onto data.
 */
export type LastGoodMemory<T> = {
  remember(key: string, value: T): void;
  recall(key: string): T | null;
  forget(key: string): void;
  size(): number;
};

export function createLastGoodMemory<T>(options: {
  maxAgeMs: number;
  maxEntries: number;
  now?: () => number;
}): LastGoodMemory<T> {
  const now = options.now ?? (() => Date.now());
  const held = new Map<string, { value: T; at: number }>();
  return {
    remember(key, value) {
      held.delete(key);
      held.set(key, { value, at: now() });
      while (held.size > options.maxEntries) {
        const oldest = held.keys().next().value;
        if (oldest === undefined) break;
        held.delete(oldest);
      }
    },
    recall(key) {
      const entry = held.get(key);
      if (!entry) return null;
      if (now() - entry.at > options.maxAgeMs) {
        held.delete(key);
        return null;
      }
      return entry.value;
    },
    forget(key) {
      held.delete(key);
    },
    size() {
      return held.size;
    },
  };
}
