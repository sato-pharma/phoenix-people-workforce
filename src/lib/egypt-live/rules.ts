/**
 * EGYPT LIVE — the company drawn on Egypt in 3D (owner, 16 Dec 2026: "build Egypt Live in 3D with deck.gl").
 *
 * Three pictures on one map, one at a time:
 *   - SALES: a column per area, as tall as its sales value, coloured by its achievement against target;
 *   - A DAY'S VISITS: the visits of one day, played from the first to the last;
 *   - PEOPLE: where Egypt's people live (open data), so a gap in the field reads against a population.
 *
 * This file is pure and shared with the browser: the shapes that travel, the heights, the colours' steps and
 * the playback arithmetic. The reads are in `server.ts`.
 *
 * WHAT NEVER TRAVELS. A visit is drawn at the CUSTOMER'S CONFIRMED PLACE, never where the phone was: no phone
 * position, no accuracy, no distance and no location flag leave the server, because the place-versus-actual
 * report is closed to the CEO and the regional managers (.claude/rules/phoenix-crm.md) and this page is not.
 */

import type { MyMapLayer } from "@/lib/phoenix-crm/my-map-rules";

export type EgyptLiveView = "sales" | "visits" | "people";

export const EGYPT_LIVE_VIEW_LABEL: Record<EgyptLiveView, string> = {
  sales: "Sales",
  visits: "A day's visits",
  people: "Where people live",
};

// ── Sales ────────────────────────────────────────────────────────────────────────────────────────────

/** One area in one month: its value, never its units — units of different products are never added. */
export type EgyptLiveArea = {
  id: string;
  name: string;
  /** Null when no brick of the area has a pin of its own yet: it is listed in words, never drawn at a guess. */
  at: [lng: number, lat: number] | null;
  value: number;
  target: number;
  /** A ratio: 1 is the whole target. Null when the area carries no target. */
  achievement: number | null;
};

export type EgyptLiveSalesView = {
  line: string;
  lineLabel: string;
  areas: EgyptLiveArea[];
  total: { value: number; target: number; achievement: number | null };
  /** Sales the closing counts in the total that belong to no area. */
  withoutArea: number;
  /** Lines in the viewer's reach whose closing for this month is not published, by name. */
  linesNotPublished: string[];
};

export type EgyptLiveMonth = { period: string; views: EgyptLiveSalesView[] };

export type EgyptLiveSales = {
  /** Published months only, oldest first. */
  months: EgyptLiveMonth[];
  lines: Array<{ code: string; label: string }>;
  scopeLabel: string;
};

export const ALL_LINES = "all";

/** The steps the Sales vs Target screens colour by, in words. */
export const ACHIEVEMENT_LEGEND: ReadonlyArray<{ label: string; sample: number | null }> = [
  { label: "Target met", sample: 1 },
  { label: "80% to 99%", sample: 0.9 },
  { label: "50% to 79%", sample: 0.6 },
  { label: "Under 50%", sample: 0.2 },
  { label: "No target", sample: null },
];

/** The tallest area of one line over every month, so a month's columns can be compared with the next month's. */
export function salesPeak(sales: EgyptLiveSales, line: string): number {
  let peak = 0;
  for (const month of sales.months) {
    for (const area of month.views.find((view) => view.line === line)?.areas ?? []) peak = Math.max(peak, area.value);
  }
  return peak;
}

/** A share of the tallest column. Returns can make an area negative; it then stands at nothing, and the list says the figure. */
export function columnShare(value: number, peak: number): number {
  return peak > 0 ? Math.max(0, Math.min(1, value / peak)) : 0;
}

// ── A day's visits ───────────────────────────────────────────────────────────────────────────────────

export type EgyptLiveStop = {
  /** Index into `people`. */
  person: number;
  /** Minutes from midnight of the visit's day, Cairo. After midnight it runs past 1,440: the field day ends at 02:00. */
  minute: number;
  at: [lng: number, lat: number];
  list: MyMapLayer;
  customer: string;
};

export type PerListCount = Record<MyMapLayer, number>;

export type EgyptLiveDay = {
  date: string;
  people: string[];
  /** In time order. */
  stops: EgyptLiveStop[];
  /** AM, PM and Pharmacies are three counts apart, never one sum. */
  counts: PerListCount;
  /** Visits counted above whose customer has no confirmed pin, so they cannot be drawn. */
  withoutPin: PerListCount;
  /** The newest day that can be asked for, and the one opened first. */
  today: string;
};

export function emptyPerList(): PerListCount {
  return { AM: 0, PM: 0, Pharmacy: 0 };
}

export function perListTotalIsZero(counts: PerListCount): boolean {
  return counts.AM === 0 && counts.PM === 0 && counts.Pharmacy === 0;
}

/** "14:05" from minutes after midnight; past 1,440 it is the small hours of the next morning. */
export function clockOf(minute: number): string {
  const whole = Math.max(0, Math.floor(minute)) % 1440;
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

/** The slider's two ends: a few minutes around the day's first and last visit. */
export function playbackWindow(stops: ReadonlyArray<Pick<EgyptLiveStop, "minute">>): { from: number; to: number } {
  if (stops.length === 0) return { from: 0, to: 0 };
  let from = Infinity;
  let to = -Infinity;
  for (const stop of stops) {
    from = Math.min(from, stop.minute);
    to = Math.max(to, stop.minute);
  }
  return { from: Math.floor(from) - 5, to: Math.ceil(to) + 5 };
}

/** Each person's stops in time order. */
export function stopsByPerson(stops: ReadonlyArray<EgyptLiveStop>): Map<number, EgyptLiveStop[]> {
  const out = new Map<number, EgyptLiveStop[]>();
  for (const stop of stops) {
    const list = out.get(stop.person);
    if (list) list.push(stop);
    else out.set(stop.person, [stop]);
  }
  for (const list of out.values()) list.sort((a, b) => a.minute - b.minute);
  return out;
}

export type PersonTrail = { person: number; path: Array<[number, number]>; at: [number, number]; moving: boolean };

/**
 * Where one person's day stands at this minute: the stops made, joined by straight lines, and the point
 * they have reached on the way to the next one. The line is an estimate between two recorded visits — the screen says so —
 * and nobody is drawn before the first visit or moving after the last.
 */
export function trailAt(person: number, stops: ReadonlyArray<EgyptLiveStop>, minute: number): PersonTrail | null {
  const path: Array<[number, number]> = [];
  let last = -1;
  for (let index = 0; index < stops.length && stops[index].minute <= minute; index += 1) {
    path.push(stops[index].at);
    last = index;
  }
  if (last < 0) return null;
  const from = stops[last];
  const next = stops[last + 1];
  if (!next) return { person, path, at: from.at, moving: false };
  const span = next.minute - from.minute;
  const share = span > 0 ? Math.min(1, Math.max(0, (minute - from.minute) / span)) : 0;
  const at: [number, number] = [from.at[0] + (next.at[0] - from.at[0]) * share, from.at[1] + (next.at[1] - from.at[1]) * share];
  path.push(at);
  return { person, path, at, moving: share > 0 && (next.at[0] !== from.at[0] || next.at[1] !== from.at[1]) };
}

/** Visits made by this minute, per list, for everyone or one person. */
export function countsAt(stops: ReadonlyArray<EgyptLiveStop>, minute: number, person: number | null): PerListCount {
  const counts = emptyPerList();
  for (const stop of stops) if (stop.minute <= minute && (person === null || stop.person === person)) counts[stop.list] += 1;
  return counts;
}

/** Minutes of the field day a visit stays lit after it is made. */
export const VISIT_GLOW_MINUTES = 18;

/** 1 the moment a visit is made, easing to 0 over {@link VISIT_GLOW_MINUTES}. */
export function visitFreshness(stopMinute: number, minute: number): number {
  const age = minute - stopMinute;
  if (age < 0 || age >= VISIT_GLOW_MINUTES) return 0;
  const left = 1 - age / VISIT_GLOW_MINUTES;
  return left * left;
}

/** A whole day plays in this many seconds at normal speed. */
export const DAY_PLAY_SECONDS = 75;
export const PLAY_SPEEDS = [1, 2, 4] as const;

// ── People ───────────────────────────────────────────────────────────────────────────────────────────

/** One open-data hexagon: its centre, the people living in it and the pharmacies the open map knows there. */
export type EgyptLiveCell = [lng: number, lat: number, people: number, pharmacies: number];

export type EgyptLivePeople = { cells: EgyptLiveCell[]; radiusMeters: number; angle: number };

/** Upper edge of each step and its colour, light to dark. The last step has no upper edge. */
export const PEOPLE_STEPS: ReadonlyArray<{ upTo: number; label: string; colour: string }> = [
  { upTo: 1_000, label: "Under 1,000", colour: "#fecdd3" },
  { upTo: 10_000, label: "1,000 to 10,000", colour: "#fb7185" },
  { upTo: 50_000, label: "10,000 to 50,000", colour: "#be123c" },
  { upTo: Infinity, label: "Over 50,000", colour: "#4c0519" },
];

export function peopleStep(people: number): (typeof PEOPLE_STEPS)[number] {
  return PEOPLE_STEPS.find((step) => people < step.upTo) ?? PEOPLE_STEPS[PEOPLE_STEPS.length - 1];
}

/**
 * The height of a hexagon as a share of the tallest. The square root, not the number itself: half of Egypt's
 * hexagons hold under 80 people and the busiest 262,000, so a straight scale is one needle on a flat desert.
 */
export function peopleShare(people: number, peak: number): number {
  return peak > 0 && people > 0 ? Math.sqrt(Math.min(people, peak) / peak) : 0;
}

// ── Camera ───────────────────────────────────────────────────────────────────────────────────────────

export type EgyptLiveCamera = { id: string; label: string; center: { lat: number; lng: number }; zoom: number; pitch: number; bearing: number };

/** Places to fly to. Zooms are in the map engine's Google-style numbers. */
export const EGYPT_LIVE_CAMERAS: readonly EgyptLiveCamera[] = [
  { id: "egypt", label: "Egypt", center: { lat: 28.75, lng: 31.2 }, zoom: 6.55, pitch: 48, bearing: -12 },
  { id: "cairo", label: "Greater Cairo", center: { lat: 30.05, lng: 31.27 }, zoom: 10.6, pitch: 52, bearing: -16 },
  { id: "delta", label: "Delta", center: { lat: 30.85, lng: 31.1 }, zoom: 8.9, pitch: 50, bearing: -10 },
  { id: "alexandria", label: "Alexandria", center: { lat: 31.1, lng: 29.95 }, zoom: 10.3, pitch: 52, bearing: -14 },
  { id: "upper", label: "Upper Egypt", center: { lat: 26.6, lng: 31.8 }, zoom: 7.8, pitch: 48, bearing: -10 },
];

/** The box the cameras above were framed for, in pixels. */
const CAMERA_BOX = { height: 640, width: 560 };

/** What to add to a camera's zoom so a phone's box, or the full screen, holds the same ground with its columns. */
export function cameraZoomOffset(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 0;
  return Math.log2(Math.min(1.5, height / CAMERA_BOX.height, width / CAMERA_BOX.width));
}

/**
 * Metres per pixel of height at a zoom, so a column keeps its height on the screen as the map comes closer.
 * Without it a column sized for the whole of Egypt is a wall once the map is over Cairo.
 */
export function metresPerPixel(zoom: number, latitude = 28): number {
  return (156_543.03 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

// ── Names on the map ─────────────────────────────────────────────────────────────────────────────────

/**
 * The names that fit at this zoom without one covering another, the first in the list winning: at the whole of
 * Egypt only the biggest areas of Cairo and the Delta carry a name, and the rest appear as the map comes closer.
 * `standing` is how tall the thing under the name stands, in pixels: a name sits on its column's top, not on the ground.
 */
export function namesThatFit<T extends { at: [number, number]; name: string }>(items: ReadonlyArray<T>, zoom: number, standing: (item: T) => number = () => 0): T[] {
  const scale = (256 * 2 ** zoom) / 360;
  const kept: Array<{ x: number; y: number; half: number; item: T }> = [];
  for (const item of items) {
    const x = item.at[0] * scale;
    const north = (Math.log(Math.tan(Math.PI / 4 + (item.at[1] * Math.PI) / 360)) * 180 * scale) / Math.PI;
    // The map leans back about 48 degrees: the ground is foreshortened, and what stands on it rises.
    const y = north * 0.67 + standing(item) * 0.74;
    const half = item.name.length * 4.2 + 10;
    if (kept.every((other) => Math.abs(other.x - x) > other.half + half || Math.abs(other.y - y) > 24)) kept.push({ half, item, x, y });
  }
  return kept.map((entry) => entry.item);
}
