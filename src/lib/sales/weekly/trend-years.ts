/**
 * Which colour a year takes on the weekly sales-value trend: the newest year drawn is the one in focus, the
 * year before it recedes, and anything older is neutral. Never a list of years: until 31 Dec 2026 the chart
 * named 2025 and 2026, so from the first week of 2027 the running year would have been drawn as a leftover
 * and 2026 would have stayed the one in focus.
 */
export type TrendYearRole = "now" | "before" | "older";

/** The year a week belongs to: its sales month's, so a first week that starts in December is January's. */
export function trendYearOf(point: { cycleMonth: string | null; weekStart: string }): string {
  return (point.cycleMonth || point.weekStart).slice(0, 4);
}

export function trendYearRole(year: string, newestYear: string): TrendYearRole {
  const behind = Number(newestYear) - Number(year);
  if (behind <= 0) return "now";
  return behind === 1 ? "before" : "older";
}
