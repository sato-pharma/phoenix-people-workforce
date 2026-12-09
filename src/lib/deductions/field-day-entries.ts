// Unified Deductions module: WHAT WAS ENTERED on a flagged day — the Phoenix CRM day activity behind a
// field-day-review row, and the comment written on it.
//
// Owner, 2026-12-09, reading the Other tab before deciding November's flagged days:
//   "in deduction module in others show me the type of the admin work they entered and if their a
//    comment also show me"
//
// A flagged day's reason says only "Admin work recorded in Phoenix CRM for half a day (Monday)". What
// the person wrote under it — "Sales and forecast", "استلام بضاعه" — is the thing the Super Admin
// decides the day value on, and it was on no screen of this module.
//
// READ LIVE, NEVER STORED. A candidate's key is its source, person, month and days — not its reason or
// evidence — so a re-collect leaves a live row's stored text exactly as it was first written
// (`insertCandidateDrafts` skips an existing key). Putting the comment in the connector's evidence
// would therefore have shown it on NEW rows only and on none of the month already collected. So the
// screen's own route asks Phoenix CRM for the day each time, the way it asks for the disputes.
//
// DISPLAY ONLY. Nothing here decides, prices or flags a day: the rule is field-day-review.ts and it
// reads the kind and the half-day mark and nothing else. A comment never clears a flag by itself.

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { dayActivityLabel, dayActivityRank, isDayActivity } from "@/lib/phoenix-crm/day-activities.ts";

import { compactDeductionsHrId } from "./candidate-key.ts";
import { isFieldDayReviewRow } from "./types.ts";

/** One Phoenix CRM day activity, as the Deductions screen prints it under a flagged day. */
export type FieldDayEntry = {
  /** YYYY-MM-DD — the day it was recorded for. */
  date: string;
  /** The kind as Phoenix CRM names it on the person's own screen: "Admin work", "Meeting" … */
  activity: string;
  /** Whether it was recorded for the whole day or half of it. */
  recordedFor: "Whole day" | "Half day";
  /** The comment typed on it, or null when none was typed. */
  comment: string | null;
};

/** A Phoenix CRM day activity row, as this file reads it. */
export type FieldDayEntryRow = {
  id?: unknown;
  activity_date: string | null;
  activity_type: string | null;
  rep_hr_id: string | null;
  half_day: boolean | null;
  note: string | null;
};

/** What this file needs of a deduction row to find its day. */
export type FieldDayEntryCandidate = {
  id: string;
  sourceSystem?: string | null;
  employeeHrIdCompact?: string | null;
  employeeHrId?: string | null;
  dates: readonly string[];
};

/**
 * The kind as words. A kind Phoenix CRM still lists reads by its own label; one it no longer lists
 * (a retired key on an old row) is spelled out from the key, so a raw code never reaches the screen.
 */
export function fieldDayEntryActivityLabel(value: string | null | undefined): string {
  const key = String(value ?? "").trim();
  if (isDayActivity(key)) return dayActivityLabel(key);
  const words = key.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : "Day activity";
}

function rankOf(value: string | null | undefined): number {
  const key = String(value ?? "").trim();
  return isDayActivity(key) ? dayActivityRank(key) : Number.MAX_SAFE_INTEGER;
}

function compactOf(candidate: FieldDayEntryCandidate): string {
  return String(candidate.employeeHrIdCompact ?? "").trim() || (compactDeductionsHrId(candidate.employeeHrId) ?? "");
}

/**
 * Each flagged day's entries, by deduction id. Pure.
 *
 * Only a field-day-review row is answered — every other deduction has its own evidence and no day
 * activity behind it. A person is matched by the compact HR id (`CN-0013` and `cn0013` are one
 * person), a day by its date. A day holding several kinds reads them in the order Phoenix CRM lists
 * them. A row with nothing recorded on its day (fewer than three PM visits, a rejected leave) is
 * simply absent from the map.
 */
export function groupFieldDayEntries(
  candidates: readonly FieldDayEntryCandidate[],
  rows: readonly FieldDayEntryRow[],
): Map<string, FieldDayEntry[]> {
  const byPersonDay = new Map<string, Array<{ entry: FieldDayEntry; rank: number }>>();
  for (const row of rows) {
    const compact = compactDeductionsHrId(row.rep_hr_id ?? "");
    const date = String(row.activity_date ?? "").slice(0, 10);
    const type = String(row.activity_type ?? "").trim();
    if (!compact || !date || !type) continue;
    const key = `${compact}:${date}`;
    const list = byPersonDay.get(key) ?? [];
    const comment = String(row.note ?? "").trim();
    list.push({
      entry: {
        activity: fieldDayEntryActivityLabel(type),
        comment: comment || null,
        date,
        recordedFor: row.half_day === true ? "Half day" : "Whole day",
      },
      rank: rankOf(type),
    });
    byPersonDay.set(key, list);
  }

  const result = new Map<string, FieldDayEntry[]>();
  for (const candidate of candidates) {
    if (!isFieldDayReviewRow(candidate)) continue;
    const compact = compactOf(candidate);
    if (!compact) continue;
    const found: Array<{ entry: FieldDayEntry; rank: number }> = [];
    for (const date of [...new Set(candidate.dates.map((value) => String(value).slice(0, 10)))].sort()) {
      found.push(...[...(byPersonDay.get(`${compact}:${date}`) ?? [])].sort((left, right) => left.rank - right.rank));
    }
    if (found.length > 0) result.set(candidate.id, found.map((item) => item.entry));
  }
  return result;
}

/**
 * Reads the day activities behind the flagged days in a list of deductions.
 *
 * No flagged day in the list → no read at all, so the six tabs that hold none pay nothing. Real
 * entries only (`is_test` false), walked by keyset on the id. THROWS on a failed read: the caller says
 * so on the screen, because an entry that could not be read must never look like "no comment".
 */
export async function loadFieldDayEntries(candidates: readonly FieldDayEntryCandidate[]): Promise<Map<string, FieldDayEntry[]>> {
  const flagged = candidates.filter((candidate) => isFieldDayReviewRow(candidate));
  const dates = [...new Set(flagged.flatMap((candidate) => candidate.dates.map((value) => String(value).slice(0, 10))))]
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  if (flagged.length === 0 || dates.length === 0) return new Map();

  const supabase = getSupabaseAdmin();
  const rows = await fetchAllRowsKeyset<FieldDayEntryRow>(
    () =>
      supabase
        .from("phoenix_crm_day_activities")
        .select("id, activity_date, activity_type, rep_hr_id, half_day, note")
        .eq("is_test", false)
        .in("activity_date", dates),
    {
      cursorColumn: "id",
      cursorOf: (row) => {
        if (typeof row.id === "string" && row.id) return row.id;
        throw new Error("a day activity came back without its id, so the walk cannot continue past it");
      },
    },
  );
  return groupFieldDayEntries(flagged, rows);
}
