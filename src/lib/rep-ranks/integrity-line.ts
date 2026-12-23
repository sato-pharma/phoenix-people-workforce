import { PHOENIX_CRM_INTEGRITY_LABELS, type PhoenixCrmIntegrityFlag } from "@/lib/phoenix-crm/location-integrity";

/** The admin's integrity counts, as the nightly stores them (`RankAdminMetrics`, server/read.ts). */
export type RankIntegrityMetrics = {
  fieldSaves?: number;
  flaggedSaves?: number;
  flaggedPlaces?: number;
  flaggedUncountedVisits?: number;
  integrityFlags?: Record<string, number>;
};

/**
 * Integrity in detail, the admin's alone (owner, 2026-10-05: "admin sees detail"). Null on a row stored
 * before these counts existed.
 *
 * Three counts, never one sum: "N of M saves" is a fraction of the saves that count, so a case against a
 * PLACE he validated and a flagged visit that counts in no figure are each said apart. With no counted save
 * there is nothing to divide by, the pillar is null and left out of the average (`qualityScores`), and the
 * line says "not scored" rather than "0 of 0 saves flagged".
 */
export function rankIntegrityLine(metrics: RankIntegrityMetrics): { text: string; flagged: boolean } | null {
  if (metrics.fieldSaves === undefined) return null;
  const saves = metrics.flaggedSaves ?? 0;
  const places = metrics.flaggedPlaces ?? 0;
  const uncounted = metrics.flaggedUncountedVisits ?? 0;
  const parts = [
    metrics.fieldSaves > 0 ? `${saves} of ${metrics.fieldSaves} saves flagged` : "not scored, no counted save",
    ...(places > 0 ? [`${places} validated ${places === 1 ? "place" : "places"} flagged`] : []),
    ...(uncounted > 0 ? [`${uncounted} flagged ${uncounted === 1 ? "visit" : "visits"} not counted in any figure`] : []),
  ];
  if (saves + places + uncounted === 0) {
    return { flagged: false, text: metrics.fieldSaves > 0 ? `Integrity: ${metrics.fieldSaves} saves, none flagged` : `Integrity: ${parts[0]}` };
  }
  const flags = Object.entries(metrics.integrityFlags ?? {})
    .map(([flag, count]) => `${PHOENIX_CRM_INTEGRITY_LABELS[flag as PhoenixCrmIntegrityFlag] ?? flag} (${count})`)
    .join(" · ");
  return { flagged: true, text: `Integrity: ${parts.join(" · ")} — ${flags}` };
}
