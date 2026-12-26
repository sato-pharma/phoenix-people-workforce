// HR-recorded training passes, each earning its employee the Open Badge "Training passed" (owner,
// 15 Dec 2026). The screen is /admin/training-passes; the route is /api/employees/training-passes, gated on
// employees:read to look and employees:update to record — the same grants that keep the employee record.
//
// A pass is (person, training, day): recording the same one twice is a no-op, never a second row or a
// second badge. A badge that could not be issued (no signing key yet, a failure) leaves the pass saved;
// saving again issues the missing badge and changes nothing else.
//
// A finished project is awarded the same way (owner, 26 Dec 2026: "Badges for projects"), by the Super Admin alone
// (the route refuses anybody else), into its own table, and earns "Project completed".
//
// The list also shows every pharmacovigilance badge a signed PV training sheet earned (owner, 15 Dec 2026:
// "show the PV badges on the Training Passes screen"), read-only: those come from the sheets, never from here.

import { hrIdForStorage, hrIdsMatch } from "@/lib/hr-id";
import { isActiveLifecycleStatus } from "@/lib/employees/employee-directory";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { issueBadge, type IssueBadgeOutcome } from "./issue";
import { trainingBadgeTitle } from "./open-badges";
import { mergeTrainingRows, pvSheetRows, type PvBadgeRow, type TrainingPassRow } from "./training-pass-list";
import type { AwardKind, TrainingPassDraft } from "./training-pass-rules";

export type { TrainingPassRow };

export type TrainingPassPerson = { hrId: string; name: string; jobTitle: string | null };

export type TrainingPassesView = { passes: TrainingPassRow[]; people: TrainingPassPerson[] };

/** Where each kind of award is kept, and the badge it earns. The two tables hold the same facts under their own names. */
const AWARDS = {
  project: { achievement: "project-completed", by: "awarded_by_hr_id", day: "completed_on", select: "id, hr_id, project_name, completed_on, awarded_by_hr_id", source: "project", sourceType: "project_award", table: "employee_project_awards", title: "project_name" },
  training: { achievement: "training-passed", by: "recorded_by_hr_id", day: "passed_on", select: "id, hr_id, training_title, passed_on, recorded_by_hr_id", source: "hr", sourceType: "training_pass", table: "employee_training_passes", title: "training_title" },
} as const;

type EmployeeRow = { hr_id: string | null; full_name: string | null; job_title: string | null; employment_status: string | null };

async function loadEmployees(): Promise<EmployeeRow[]> {
  const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id, full_name, job_title, employment_status");
  if (error) throw new Error(`The employee list could not be read: ${error.message}`);
  return (data ?? []) as EmployeeRow[];
}

function nameFor(employees: EmployeeRow[], hrId: string | null): EmployeeRow | null {
  if (!hrId) return null;
  return employees.find((row) => hrIdsMatch(row.hr_id, hrId)) ?? null;
}

async function loadAwards(kind: AwardKind, employees: EmployeeRow[]): Promise<TrainingPassRow[]> {
  const award = AWARDS[kind];
  const supabase = getSupabaseAdmin();
  const { data: rows, error: readError } = await supabase
    .from(award.table)
    .select(award.select)
    .order(award.day, { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (readError) throw new Error(`The ${kind} badges could not be read: ${readError.message}`);
  const passes = (rows ?? []) as unknown as Array<Record<string, string | null> & { hr_id: string; id: string }>;

  const badgeByPass = new Map<string, string>();
  if (passes.length > 0) {
    const { data, error } = await supabase
      .from("employee_open_badges")
      .select("id, source_id")
      .eq("source_type", award.sourceType)
      .is("revoked_at", null)
      .in("source_id", passes.map((pass) => pass.id));
    if (error) throw new Error(`The badges could not be read: ${error.message}`);
    for (const badge of (data ?? []) as Array<{ id: string; source_id: string }>) badgeByPass.set(badge.source_id, badge.id);
  }

  return passes.map((pass) => {
    const person = nameFor(employees, pass.hr_id);
    return {
      badgeId: badgeByPass.get(pass.id) ?? null,
      id: pass.id,
      jobTitle: person?.job_title?.trim() || null,
      passedOn: pass[award.day] ?? "",
      personName: person?.full_name?.trim() || "Not an employee",
      recordedByName: nameFor(employees, pass[award.by])?.full_name?.trim() || null,
      source: award.source,
      trainingTitle: pass[award.title] ?? "",
    };
  });
}

export async function loadTrainingPassesView(): Promise<TrainingPassesView> {
  const employees = await loadEmployees();
  const [pvBadges, trainings, projects] = await Promise.all([loadPvBadges(), loadAwards("training", employees), loadAwards("project", employees)]);
  const people = employees
    .filter((row) => row.hr_id && row.full_name?.trim() && isActiveLifecycleStatus(row.employment_status))
    .map((row) => ({ hrId: row.hr_id as string, jobTitle: row.job_title?.trim() || null, name: (row.full_name as string).trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { passes: mergeTrainingRows(trainings, projects, pvSheetRows(pvBadges, employees)), people };
}

async function loadPvBadges(): Promise<PvBadgeRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("employee_open_badges")
    .select("id, hr_id, source_id")
    .eq("achievement", "pv-training-completed")
    .eq("source_type", "pv_training_sheet")
    .is("revoked_at", null);
  if (error) throw new Error(`The pharmacovigilance training badges could not be read: ${error.message}`);
  return (data ?? []) as PvBadgeRow[];
}

export type RecordTrainingPassesResult = {
  recorded: number;
  alreadyRecorded: number;
  badgesIssued: number;
  /** True when no badge could be signed because the signing key is not set. */
  noSigningKey: boolean;
  badgeFailures: number;
};

export class TrainingPassError extends Error {}

/** Saves the passes or the project awards and issues each person's badge. Every named person must be an active employee. */
export async function recordTrainingPasses(draft: TrainingPassDraft, actorHrId: string | null): Promise<RecordTrainingPassesResult> {
  const employees = await loadEmployees();
  const people: string[] = [];
  for (const hrId of draft.hrIds) {
    const row = nameFor(employees, hrId);
    if (!row?.hr_id || !isActiveLifecycleStatus(row.employment_status)) throw new TrainingPassError("One of the people chosen is not an active employee. Reload the page and choose again.");
    people.push(hrIdForStorage(row.hr_id) as string);
  }

  const supabase = getSupabaseAdmin();
  const award = AWARDS[draft.kind];
  const rows = people.map((hrId) => ({ hr_id: hrId, [award.by]: hrIdForStorage(actorHrId), [award.day]: draft.passedOn, [award.title]: draft.trainingTitle }));
  const { data: inserted, error: insertError } = await supabase
    .from(award.table)
    .upsert(rows, { ignoreDuplicates: true, onConflict: `hr_id,${award.title},${award.day}` })
    .select("id");
  if (insertError) throw new Error(`The ${draft.kind} badges could not be saved: ${insertError.message}`);

  // Every pass of this save, new or already there, so a badge missing from an earlier save is issued now.
  const { data: all, error: readError } = await supabase
    .from(award.table)
    .select("id, hr_id")
    .eq(award.title, draft.trainingTitle)
    .eq(award.day, draft.passedOn)
    .in("hr_id", people);
  if (readError) throw new Error(`The saved ${draft.kind} badges could not be read back: ${readError.message}`);

  const title = trainingBadgeTitle(draft.trainingTitle, draft.passedOn);
  const outcomes: IssueBadgeOutcome[] = [];
  for (const pass of (all ?? []) as Array<{ id: string; hr_id: string }>) {
    outcomes.push(await issueBadge({ achievement: award.achievement, hrId: pass.hr_id, sourceId: pass.id, sourceType: award.sourceType, title }));
  }

  const recorded = inserted?.length ?? 0;
  return {
    alreadyRecorded: people.length - recorded,
    badgeFailures: outcomes.filter((outcome) => outcome === "failed" || outcome === "no_employee").length,
    badgesIssued: outcomes.filter((outcome) => outcome === "issued").length,
    noSigningKey: outcomes.includes("no_key"),
    recorded,
  };
}
