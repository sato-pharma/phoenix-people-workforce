/**
 * WHAT A DEDUCTION ROW SAYS ABOUT ONE OF ITS DAYS — carried beside the reason so it survives the daily tally.
 *
 * The Deductions tab shows one row a draft, so a connector can write a remark about a day straight into `reason`.
 * Daily Deductions adds a person's drafts into ONE line and keeps the first draft's reason, so the second leave's
 * "work is also recorded on Wednesday" was lost (24 Dec 2026, found on a rep with two unpaid leaves in the month).
 *
 * A connector therefore files its remarks under `evidence.dayNotes` and builds `reason` with `reasonWithDayNotes`; the
 * tally takes them back off, keeps those of the days it kept, and prints each once after the shared reason. Pure.
 */

export type DeductionDayNote = { date: string; note: string };

const JOIN = " — ";

function distinctNotes(notes: readonly string[]): string[] {
  return [...new Set(notes.map((note) => note.trim()).filter(Boolean))];
}

/** The reason followed by each different remark once. */
export function reasonWithDayNotes(base: string, notes: readonly string[]): string {
  return [base, ...distinctNotes(notes)].filter(Boolean).join(JOIN);
}

/** The remarks a draft carries; none for a draft that files none, or one written before they existed. */
export function dayNotesOf(evidence: unknown): DeductionDayNote[] {
  const raw = evidence && typeof evidence === "object" ? (evidence as Record<string, unknown>).dayNotes : null;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const { date, note } = (entry ?? {}) as Record<string, unknown>;
    return typeof date === "string" && typeof note === "string" && note.trim() ? [{ date, note: note.trim() }] : [];
  });
}

/** The reason as the connector wrote it before its remarks were added. */
export function reasonWithoutDayNotes(reason: string | null | undefined, notes: readonly DeductionDayNote[]): string | null {
  if (reason == null) return null;
  const tail = distinctNotes(notes.map((entry) => entry.note)).map((note) => `${JOIN}${note}`).join("");
  return tail && reason.endsWith(tail) ? reason.slice(0, -tail.length) : reason;
}
