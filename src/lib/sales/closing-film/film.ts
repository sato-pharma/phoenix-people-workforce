/**
 * The monthly closing film — what it may say.
 *
 * A film is one PUBLISHED closing: one line, one month, about half a minute. This file turns the closing's
 * own review (`loadClosingPerformanceReview`) into the handful of figures the film shows, and refuses to make
 * one that would disagree with what was published. It computes no sales figure and no target of its own.
 *
 *   - VALUE ONLY. Units of different products are never added, so no unit reaches the film.
 *   - NO PEOPLE. The line identities keep a ranking of people off a closing piece; regions and products only.
 *   - A MONTH IS COMPARED only while it still reads what was published. A later price or mapping correction
 *     moves the live engine for an old month (August and September 2026 on two lines), and a film is forwarded
 *     and kept, so the run of months stops at the first one that no longer matches.
 */

import type { ClosingPerformanceReview } from "@/lib/sales/closing-performance-review";

/** The three lines that close, as the closing and its area folds each write them. */
export const FILM_LINES = [
  { code: "cns", label: "CNS" },
  { code: "anti_infective", label: "Anti Infective" },
  { code: "pedia", label: "Pedia" },
] as const;

export type FilmPlace = { at: [lng: number, lat: number]; sales: number };

export type FilmRegion = {
  name: string;
  sales: number;
  /** Null when the closing gives the region no target: it is named as such, never drawn at 0%. */
  target: number | null;
  achievement: number | null;
  /** The region's areas that have a place on the map. An area with no pin is counted, never drawn at a guess. */
  places: FilmPlace[];
};

export type FilmProduct = { name: string; sales: number; share: number };

export type ClosingFilm = {
  line: string;
  period: string;
  /** "November" */
  month: string;
  year: string;
  /** "10 December 2026", the Cairo day it was published. */
  publishedOn: string;
  sales: number;
  target: number;
  achievement: number;
  /** Oldest first, ending at the film's own month. One entry when the month before cannot be compared. */
  months: Array<{ period: string; month: string; sales: number }>;
  /** The film's month over the one before it, as a ratio: 0.26 is up 26%. */
  growth: number | null;
  products: FilmProduct[];
  regions: FilmRegion[];
};

export type PublishedMonth = { period: string; publishedAt: string; /** Null for a month published before snapshots were kept. */ sales: number | null };

/** One pound: the published snapshot and the engine round the same cells in a different order. */
const SAME_FIGURE = 1;
const MOST_MONTHS = 4;

/** The packs' own spelling. The product master writes these two another way. */
const PACK_SPELLING: Readonly<Record<string, string>> = { saginko: "Saginkgo", dopaminict: "Dopaminect" };

export function packSpelling(family: string): string {
  return PACK_SPELLING[family.trim().toLowerCase()] ?? family;
}

export class ClosingFilmRefused extends Error {}

function monthName(period: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${period}-01T00:00:00Z`));
}

function previousPeriod(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

function cairoDay(instant: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Cairo", year: "numeric" }).format(new Date(instant));
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

type ReviewForFilm = Pick<ClosingPerformanceReview, "areas" | "families" | "line" | "months" | "period" | "productValueByMonth" | "regions" | "totals">;

export function buildClosingFilm(input: {
  line: string;
  period: string;
  review: ReviewForFilm;
  published: readonly PublishedMonth[];
  /** Where each area of the closing stands, by area code. */
  placeOf: (areaCode: string) => [number, number] | null;
  /** The region the organogram gave each area in THIS month, by area code. Null for an area it never placed. */
  regionOf: (areaCode: string) => string | null;
}): ClosingFilm {
  const { line, period, review } = input;
  const name = `${line} ${monthName(period)} ${period.slice(0, 4)}`;
  const publishedByPeriod = new Map(input.published.map((month) => [month.period, month]));

  const own = publishedByPeriod.get(period);
  if (!own) throw new ClosingFilmRefused(`${name} is not published, so there is no closing to film.`);
  // The closing's loader answers with its first line, or its newest month, when it does not know the one asked for.
  if (review.line !== line || review.period !== period) {
    throw new ClosingFilmRefused(`Asked for ${name}, and the closing answered with ${review.line ?? "no line"} ${review.period ?? "no month"}.`);
  }
  const sales = review.totals.salesValue;
  if (!(sales > 0)) throw new ClosingFilmRefused(`${name} has no sales to show.`);
  const target = review.totals.targetValue;
  if (target === null || !(target > 0)) throw new ClosingFilmRefused(`${name} has no target, and the film reads the month against one.`);
  if (own.sales !== null && Math.abs(own.sales - sales) > SAME_FIGURE) {
    throw new ClosingFilmRefused(
      `${name} was published at ${Math.round(own.sales)} EGP and the closing now reads ${Math.round(sales)} EGP. A film keeps the figure it was made with, so this month is not filmed until the two agree.`,
    );
  }
  for (const [what, parts] of [["regions", review.regions], ["products", review.families]] as const) {
    const total = sum(parts.map((part) => part.salesValue));
    if (Math.abs(total - sales) > SAME_FIGURE) {
      throw new ClosingFilmRefused(`The ${what} of ${name} add up to ${Math.round(total)} EGP, and the closing is ${Math.round(sales)} EGP.`);
    }
  }

  // The closing keeps going on plain geography when the organogram cannot be read: same total, other regions.
  const named = new Set(review.regions.filter((region) => region.label !== region.regionCode).map((region) => region.regionCode));
  for (const area of review.areas) {
    const expected = input.regionOf(area.areaCode);
    if (!named.has(area.regionCode) || (expected !== null && expected !== area.regionCode)) {
      throw new ClosingFilmRefused(`${name} came back without the month's own regions, so its regions are not filmed. Run it again.`);
    }
  }

  const salesOf = (wanted: string): number | null => {
    const at = review.months.indexOf(wanted);
    if (at < 0) return null;
    const values = review.productValueByMonth.map((row) => row.perMonth[at]).filter((value): value is number => value !== null);
    return values.length > 0 ? sum(values) : null;
  };
  const months: ClosingFilm["months"] = [{ month: monthName(period), period, sales }];
  while (months.length < MOST_MONTHS) {
    const before = previousPeriod(months[0].period);
    const published = publishedByPeriod.get(before);
    const read = salesOf(before);
    if (!published || published.sales === null || read === null || read <= 0 || Math.abs(published.sales - read) > SAME_FIGURE) break;
    months.unshift({ month: monthName(before), period: before, sales: read });
  }

  const hasTarget = (target: number | null): target is number => target !== null && target > 0;
  const regions: FilmRegion[] = review.regions.map((region) => ({
    achievement: hasTarget(region.targetValue) ? region.salesValue / region.targetValue : null,
    name: region.label,
    places: review.areas
      .filter((area) => area.regionCode === region.regionCode && area.salesValue > 0)
      .flatMap((area) => {
        const at = input.placeOf(area.areaCode);
        return at ? [{ at, sales: area.salesValue }] : [];
      }),
    sales: region.salesValue,
    target: hasTarget(region.targetValue) ? region.targetValue : null,
  }));
  // Closest to target first; the regions with no target follow, by what they sold.
  regions.sort((left, right) => (right.achievement ?? -1) - (left.achievement ?? -1) || right.sales - left.sales);

  return {
    achievement: sales / target,
    growth: months.length > 1 ? sales / months[months.length - 2].sales - 1 : null,
    line,
    month: monthName(period),
    months,
    period,
    products: review.families
      .filter((family) => family.salesValue !== 0)
      .map((family) => ({
        name: packSpelling(family.family),
        sales: family.salesValue,
        share: family.salesValue / sales,
      }))
      .sort((left, right) => right.sales - left.sales),
    publishedOn: cairoDay(own.publishedAt),
    regions,
    sales,
    target,
    year: period.slice(0, 4),
  };
}
