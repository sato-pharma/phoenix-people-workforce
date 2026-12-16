/** The monthly closing film — its reads. Every figure is the closing's own; the rules are in `film.ts`. */

import { expandAreaCodeForLine } from "@/lib/sales/closing-area-merges";
import { loadClosingPerformanceReview } from "@/lib/sales/closing-performance-review";
import { normalizeClosingLine } from "@/lib/sales/monthly-closing-publication";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { loadAreaBrickPins, medianCentre } from "@/lib/territory-management/service";

import { buildClosingFilm, FILM_LINES, type ClosingFilm, type PublishedMonth } from "./film";

/** The line's published months, each with the sales value stored at the moment it was published. */
export async function loadPublishedMonths(line: string): Promise<PublishedMonth[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("monthly_closing_publications")
    .select("period, published_at, snapshot_breakdown")
    .eq("normalized_line", normalizeClosingLine(line))
    .is("unpublished_at", null);
  // Not the publication module's own list: that one reads a failure as "nothing published", which here would
  // be a film refused for the wrong reason.
  if (error) throw error;
  return (data as Array<{ period: string; published_at: string; snapshot_breakdown: Array<{ v?: number }> | null }>).map((row) => ({
    period: row.period,
    publishedAt: row.published_at,
    sales: row.snapshot_breakdown ? row.snapshot_breakdown.reduce((total, cell) => total + Number(cell.v ?? 0), 0) : null,
  }));
}

export async function loadClosingFilm(line: string, period: string): Promise<ClosingFilm> {
  const known = FILM_LINES.find((candidate) => candidate.label === line);
  if (!known) throw new Error(`There is no monthly closing for "${line}". The lines are ${FILM_LINES.map((candidate) => candidate.label).join(", ")}.`);
  const published = await loadPublishedMonths(line);
  const [review, pins] = await Promise.all([
    loadClosingPerformanceReview({ availablePeriods: published.map((month) => month.period).sort().reverse(), line, period }),
    loadAreaBrickPins(),
  ]);
  return buildClosingFilm({
    line,
    period,
    placeOf: (areaCode) => {
      const centre = medianCentre(expandAreaCodeForLine(known.code, areaCode, period).flatMap((code) => pins.get(code) ?? []));
      return centre ? [centre.lng, centre.lat] : null;
    },
    published,
    review,
  });
}
