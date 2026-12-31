// The rows of the Training Passes list that do not come from this screen's own table: one per
// pharmacovigilance badge a signed PV training sheet earned (owner, 15 Dec 2026: "show the PV badges on the
// Training Passes screen"). Pure — no database — so the tests read the same mapping the server uses.

import { hrIdsMatch } from "@/lib/hr-id";
import { PV_TRAINING_SESSIONS, type PvTrainingSession } from "@/lib/pv-training/training-sheets";

import { pvSheetIsoDay } from "./pv-training-badges";

export type TrainingPassRow = {
  id: string;
  /** "hr": recorded on this screen. "pv_sheet": a signed pharmacovigilance training sheet (PV-FM-008), read-only here. "project": a finished project the Super Admin awarded. */
  source: "hr" | "project" | "pv_sheet";
  trainingTitle: string;
  passedOn: string;
  personName: string;
  jobTitle: string | null;
  recordedByName: string | null;
  /** The badge's public page id, or null while none has been issued (e.g. no signing key yet). Revoked badges never show. */
  badgeId: string | null;
};

export type PvBadgeRow = { id: string; hr_id: string; source_id: string };

type Person = { hr_id: string | null; full_name: string | null; job_title: string | null };

/** One row per PV badge: the session's title and day come from the sheet its serial names. */
export function pvSheetRows(
  badges: readonly PvBadgeRow[],
  employees: readonly Person[],
  sessions: readonly PvTrainingSession[] = PV_TRAINING_SESSIONS,
): TrainingPassRow[] {
  const sheetBySerial = new Map(sessions.map((session) => [session.serial, session] as const));
  return badges.map((badge) => {
    const sheet = sheetBySerial.get(badge.source_id);
    const person = employees.find((row) => hrIdsMatch(row.hr_id, badge.hr_id)) ?? null;
    return {
      badgeId: badge.id,
      id: badge.id,
      jobTitle: person?.job_title?.trim() || null,
      passedOn: (sheet && pvSheetIsoDay(sheet.date)) || "",
      personName: person?.full_name?.trim() || "Not an employee",
      recordedByName: null,
      source: "pv_sheet",
      trainingTitle: sheet?.title.trim() || `Pharmacovigilance training ${badge.source_id}`,
    };
  });
}

/** Newest day first; on one day, the training, then the person. */
export function mergeTrainingRows(...lists: TrainingPassRow[][]): TrainingPassRow[] {
  return lists.flat().sort((a, b) =>
    b.passedOn.localeCompare(a.passedOn) || a.trainingTitle.localeCompare(b.trainingTitle) || a.personName.localeCompare(b.personName));
}
