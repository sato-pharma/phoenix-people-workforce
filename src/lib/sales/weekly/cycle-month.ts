// A weekly upload's month-cycle is stored as the FIRST day of its month ("2026-11-01"), and
// de-cumulation groups a distributor's sheets by that exact value (decumulate.ts). Any other day of the
// same month is a second group: nothing is subtracted from its sheet, so its whole month-to-date figure
// books as one week, and the month is offered twice in the filter. Pure, so the request parser and the
// re-tag hold a value to the same rule.

/** The first of the month of a real YYYY-MM-DD date ("2026-11-15" → "2026-11-01"); null when it is not one. */
export function cycleMonthOf(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Built and read in UTC, so the server's own time zone can never move a day into the month before.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[1]}-${match[2]}-01`;
}
