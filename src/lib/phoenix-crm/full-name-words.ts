// ─────────────────────────────────────────────────────────────────────────────────────────────────
// THE FULL-NAME WORDS ON THE REP'S SCREENS — the light half of pm-name-rules.ts.
//
// The plan day only needs the tag beside a doctor whose name is short; the rest of pm-name-rules.ts
// reads a signboard against a name and carries the signboard rules with it. So the screen's own words
// live here, alone, and pm-name-rules.ts re-exports every one of them — an old import path still works.
// Pinned by tests/phoenix-crm-plan-light-open.test.ts.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** What Add visit and the visit save say about a blocked doctor: the way out, in his own words. */
export function fullNameNeededSentence(name: string): string {
  return `${name} needs a full name first. Open this customer in your list, tap Change the details and write the first and last name.`;
}

/**
 * The body of Add visit's note on a blocked doctor, under his name: the fix in one sentence, beside the
 * button that opens it (owner, 2026-11-09 — the old note repeated the name and offered no way out).
 */
export const FULL_NAME_WRITE_SENTENCE =
  "Write this customer's first and last name, as the signboard shows them, and the visit opens.";

/** The button under that note: it opens the List on this customer's Change the details screen. */
export const FULL_NAME_WRITE_BUTTON = "Write the full name";

/** The short label beside a blocked doctor in a picker. */
export const FULL_NAME_NEEDED_TAG = "Needs the full name";
