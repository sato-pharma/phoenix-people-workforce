/**
 * WHAT COUNTS AS WATCHED (owner, 27 Dec 2026: "we will know if they skipped, if they ran through it, if they played it at
 * more than 1"). Pure: the browser and the server read the same rules.
 *
 *  - Only a second played at NORMAL SPEED is watched. A second skipped, or played faster, is counted beside it and has to be
 *    played again.
 *  - A part is finished when all of it was watched, in any order, on any day.
 *  - The browser says what was played; the server never credits more seconds than have passed since it last heard from it.
 */
export type Span = readonly [number, number];

/** Nobody's clock and nobody's phone line are exact: this many seconds of a part may be missing, and a beat may run this long over. */
export const PART_TOLERANCE_SECONDS = 3;
export const BEAT_SLACK_SECONDS = 5;
/** Faster than this is fast. A browser's own rounding is not. */
export const NORMAL_SPEED = 1.01;

const tenth = (value: number): number => Math.round(value * 10) / 10;

/** Spans in order, inside the part, joined where they touch. Anything that is not a span is left out. */
export function mergeSpans(spans: readonly unknown[], seconds: number): Span[] {
  const clean = spans
    .flatMap((span): [number, number][] => {
      if (!Array.isArray(span) || span.length !== 2 || !span.every((value) => typeof value === "number" && Number.isFinite(value))) return [];
      const from = Math.max(0, span[0] as number);
      const to = Math.min(seconds, span[1] as number);
      return to > from ? [[from, to]] : [];
    })
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [from, to] of clean) {
    const last = out.at(-1);
    // Half a second between two beats is the player's own step, not a skip.
    if (last && from <= last[1] + 0.5) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out.map(([from, to]) => [tenth(from), tenth(to)] as const);
}

export const spanSeconds = (spans: readonly Span[]): number => tenth(spans.reduce((sum, [from, to]) => sum + (to - from), 0));

/** What is still to be watched, in order: the holes a skip left, and the end. */
export function gapsOf(spans: readonly Span[], seconds: number): Span[] {
  const gaps: Span[] = [];
  let at = 0;
  for (const [from, to] of spans) {
    if (from - at > 0.5) gaps.push([tenth(at), from]);
    at = Math.max(at, to);
  }
  if (seconds - at > 0.5) gaps.push([tenth(at), tenth(seconds)]);
  return gaps;
}

/** How much between two points was never watched. A jump over what was already watched skips nothing. */
export function unwatchedBetween(spans: readonly Span[], from: number, to: number, seconds: number): number {
  return tenth(gapsOf(spans, seconds).reduce((sum, [gapFrom, gapTo]) => sum + Math.max(0, Math.min(to, gapTo) - Math.max(from, gapFrom)), 0));
}

export const isPartWatched = (spans: readonly Span[], seconds: number): boolean => spanSeconds(spans) >= seconds - PART_TOLERANCE_SECONDS;

/** 0 to 100, and 100 only when the part is finished. */
export function watchedPercent(spans: readonly Span[], seconds: number): number {
  if (isPartWatched(spans, seconds)) return 100;
  return Math.min(99, Math.floor((spanSeconds(spans) / seconds) * 100));
}

/**
 * The spans after one beat. `elapsed` is the time since the server last heard from this person on this part: more new seconds
 * than that were not watched, so the beat's spans are cut to what fits, from their start.
 */
export function creditSpans(before: readonly Span[], beat: readonly unknown[], seconds: number, elapsed: number): Span[] {
  let room = Math.max(0, elapsed) + BEAT_SLACK_SECONDS;
  let watched = mergeSpans(before, seconds);
  for (const [from, to] of mergeSpans(beat, seconds)) {
    const next = mergeSpans([...watched, [from, to]], seconds);
    const added = spanSeconds(next) - spanSeconds(watched);
    if (added <= room) {
      watched = next;
      room -= added;
      continue;
    }
    // Too long for the time that passed: only as much of it as fits, counted from its first new second.
    const start = gapsOf(watched, seconds).find(([gapFrom, gapTo]) => gapTo > from && gapFrom < to);
    if (!start || room <= 0) break;
    const at = Math.max(from, start[0]);
    watched = mergeSpans([...watched, [at, Math.min(to, at + room)]], seconds);
    break;
  }
  return watched;
}

/** A place in the video, as a player shows it: "2:10". */
export function clockLabel(value: number): string {
  const whole = Math.max(0, Math.round(value));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "8 min 46 s", "42 s". A number never parts from its unit at the end of a line. */
export function lengthLabel(value: number): string {
  const whole = Math.round(value);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes === 0) return `${rest}\u00a0s`;
  return rest === 0 ? `${minutes}\u00a0min` : `${minutes}\u00a0min ${rest}\u00a0s`;
}
