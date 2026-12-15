import type { CoachingArchivedEvaluationRow } from "@/lib/coaching/archived";

/*
 * How an archived evaluation is named on screen. 58 of the 69 were imported from sheets headed by the
 * area alone, "( Qena 2 / E )", with no rep written in them, and that raw heading was printed where the
 * rep's name belongs. The row itself is never changed: it is the predecessor's record, kept as it came.
 */

type ArchivedRow = Pick<
  CoachingArchivedEvaluationRow,
  "overall_score" | "rep_name" | "scores" | "source_name" | "territory"
>;

/** "( Qena 2 / E )" is a place and a grade, never a person. */
function placeOnly(text: string | null | undefined) {
  const match = String(text ?? "").trim().match(/^\(\s*([^)/]+?)\s*(?:\/[^)]*)?\)$/);
  return match?.[1] ?? null;
}

export function archivedRepName(row: Pick<ArchivedRow, "rep_name" | "source_name">): string | null {
  const raw = row.rep_name?.trim() || row.source_name?.trim() || "";
  if (!raw || placeOnly(raw)) return null;
  // The sheets write "Aya.Abdelwahab"; the dot is the sheet's separator, not part of the name.
  return raw.replace(/\.(?=\S)/g, " ");
}

export function archivedRepPlace(row: Pick<ArchivedRow, "rep_name" | "source_name" | "territory">): string | null {
  return row.territory?.trim() || placeOnly(row.rep_name) || placeOnly(row.source_name);
}

/** A sheet whose twenty points are all blank was never scored; "0/100" read as the worst mark there is. */
export function archivedScoreText(row: Pick<ArchivedRow, "overall_score" | "scores">): string {
  const points = Object.values(row.scores ?? {}).reduce((total, value) => total + (Number(value) || 0), 0);
  const score = row.overall_score === null ? points : Number(row.overall_score);
  return score > 0 ? `${score}/100` : "Not scored";
}
