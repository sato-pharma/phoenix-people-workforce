// HR-recorded training passes, each earning its employee the Open Badge "Training passed" (owner,
// 15 Dec 2026). The screen is /admin/training-passes; the route is /api/employees/training-passes, gated on
// employees:read to look and employees:update to record — the same grants that keep the employee record.
//
// A pass is (person, training, day): recording the same one twice is a no-op, never a second row or a
// second badge. A badge that could not be issued (no signing key yet, a failure) leaves the pass saved;
// saving again issues the missing badge and changes nothing else.
//
// The list also shows every pharmacovigilance badge a signed PV training sheet earned (owner, 15 Dec 2026:
// "show the PV badges on the Training Passes screen"), read-only: those come from the sheets, never from here.

import { hrIdForStorage, hrIdsMatch } from "@/lib/hr-id";
import { isActiveLifecycleStatus } from "@/lib/employees/employee-directory";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { issueBadge, type IssueBadgeOutcome } from "./issue";
import { trainingBadgeTitle } from "./open-badges";
import { mergeTrainingRows, pvSheetRows, type PvBadgeRow, type TrainingPassRow } from "./training-pass-list";
import type { TrainingPassDraft } from "./training-pass-rules";

export type { TrainingPassRow };

export type TrainingPassPerson = { hrId: string; name: string; jobTitle: string | null };

export type TrainingPassesView = { passes: TrainingPassRow[]; people: TrainingPassPerson[] };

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

export async function loadTrainingPassesView(): Promise<TrainingPassesView> {
  const supabase = getSupabaseAdmin();
  const [employees, pvBadges, passesResult] = await Promise.all([
    loadEmployees(),
    loadPvBadges(),
    supabase
      .from("employee_training_passes")
      .select("id, hr_id, training_title, passed_on, recorded_by_hr_id")
      .order("passed_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
  ]);
  if (passesResult.error) throw new Error(`The training passes could not be read: ${passesResult.error.message}`);
  const passes = (passesResult.data ?? []) as Array<{ id: string; hr_id: string; training_title: string; passed_on: string; recorded_by_hr_id: string | null }>;

  const badgeByPass = new Map<string, string>();
  if (passes.length > 0) {
    const { data, error } = await supabase
      .from("employee_open_badges")
      .select("id, source_id")
      .eq("source_type", "training_pass")
      .is("revoked_at", null)
      .in("source_id", passes.map((pass) => pass.id));
    if (error) throw new Error(`The badges could not be read: ${error.message}`);
    for (const badge of (data ?? []) as Array<{ id: string; source_id: string }>) badgeByPass.set(badge.source_id, badge.id);
  }

  const people = employees
    .filter((row) => row.hr_id && row.full_name?.trim() && isActiveLifecycleStatus(row.employment_status))
    .map((row) => ({ hrId: row.hr_id as string, jobTitle: row.job_title?.trim() || null, name: (row.full_name as string).trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const hrRows: TrainingPassRow[] = passes.map((pass) => {
    const person = nameFor(employees, pass.hr_id);
    return {
      badgeId: badgeByPass.get(pass.id) ?? null,
      id: pass.id,
      jobTitle: person?.job_title?.trim() || null,
      passedOn: pass.passed_on,
      personName: person?.full_name?.trim() || "Not an employee",
      recordedByName: nameFor(employees, pass.recorded_by_hr_id)?.full_name?.trim() || null,
      source: "hr",
      trainingTitle: pass.training_title,
    };
  });

  return { passes: mergeTrainingRows(hrRows, pvSheetRows(pvBadges, employees)), people };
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

/** Saves the passes and issues each person's badge. Every named person must be an active employee. */
export async function recordTrainingPasses(draft: TrainingPassDraft, actorHrId: string | null): Promise<RecordTrainingPassesResult> {
  const employees = await loadEmployees();
  const people: string[] = [];
  for (const hrId of draft.hrIds) {
    const row = nameFor(employees, hrId);
    if (!row?.hr_id || !isActiveLifecycleStatus(row.employment_status)) throw new TrainingPassError("One of the people chosen is not an active employee. Reload the page and choose again.");
    people.push(hrIdForStorage(row.hr_id) as string);
  }

  const supabase = getSupabaseAdmin();
  const rows = people.map((hrId) => ({ hr_id: hrId, passed_on: draft.passedOn, recorded_by_hr_id: hrIdForStorage(actorHrId), training_title: draft.trainingTitle }));
  const { data: inserted, error: insertError } = await supabase
    .from("employee_training_passes")
    .upsert(rows, { ignoreDuplicates: true, onConflict: "hr_id,training_title,passed_on" })
    .select("id");
  if (insertError) throw new Error(`The training passes could not be saved: ${insertError.message}`);

  // Every pass of this save, new or already there, so a badge missing from an earlier save is issued now.
  const { data: all, error: readError } = await supabase
    .from("employee_training_passes")
    .select("id, hr_id")
    .eq("training_title", draft.trainingTitle)
    .eq("passed_on", draft.passedOn)
    .in("hr_id", people);
  if (readError) throw new Error(`The saved training passes could not be read back: ${readError.message}`);

  const title = trainingBadgeTitle(draft.trainingTitle, draft.passedOn);
  const outcomes: IssueBadgeOutcome[] = [];
  for (const pass of (all ?? []) as Array<{ id: string; hr_id: string }>) {
    outcomes.push(await issueBadge({ achievement: "training-passed", hrId: pass.hr_id, sourceId: pass.id, sourceType: "training_pass", title }));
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
