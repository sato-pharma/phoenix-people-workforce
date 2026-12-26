// The day a badge names, as people read it ("12 Dec 2026"). Pure and free of node:crypto, so the
// training-pass screen can share it with the server without pulling the signing code into the browser.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "12 Dec 2026" for a real YYYY-MM-DD day, or null for anything else (31 Feb included). */
export function badgeDayLabel(date: string): string | null {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

/** "Field coaching, 12 Dec 2026" as its two facts, so a screen can set the name and the day apart. */
export function splitBadgeTitle(title: string): { day: string | null; name: string } {
  const found = /^(.+), (\d{1,2} [A-Z][a-z]{2} \d{4})$/.exec(title);
  return found ? { day: found[2], name: found[1] } : { day: null, name: title };
}
