/**
 * The days a person has tapped, as a start and an end. One tap picks one day. A tap on a LATER day
 * stretches the run to it; any other tap starts again.
 */
export type DayRun = { end: string; start: string };

/** 0 = Sunday. Date-only arithmetic in UTC, so no clock or zone can move the day. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export function nextRun(current: DayRun | null, tapped: string, single: boolean): DayRun {
  if (!single && current && current.start === current.end && tapped > current.start) return { end: tapped, start: current.start };
  return { end: tapped, start: tapped };
}
