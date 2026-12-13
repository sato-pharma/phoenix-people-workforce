// THE READS BEHIND THE FIELD COACHING REPORT GATE (owner, 13 and 14 Dec 2026 — the rule is ./plan-gate.ts).
// A District Manager's with-a-rep days come through the weekly plan's one door for screens outside
// Phoenix CRM (src/lib/phoenix-crm/server/manager-plan-readers.ts); the days a rep CONFIRMED with him from
// the countable visits, by the manager report's own rule (countsAsManagersDoubleVisit, validated customers
// — the same "done" his plan report shows); the reports from rep_field_coaching_reports. A read that fails THROWS: a gate that cannot count must never quietly let
// a week through, and a list that cannot be read must never show "nothing owed".

import { canFillForRep, isRepDevelopmentRep } from "@/lib/coaching/rep-development/access";
import {
  FIELD_COACHING_REQUIRED_FROM,
  fieldCoachingGateBinds,
  type ConfirmedRepDay,
  fieldCoachingGateMessage,
  owedFieldCoachingDays,
  type FiledReport,
  type OwedRepDay,
} from "@/lib/coaching/rep-development/plan-gate";
import { addDaysIso } from "@/lib/crm/dates";
import { getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { hrIdLookupKeys, hrIdsMatch } from "@/lib/hr-id";
import { validationError } from "@/lib/http/api-errors";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { countsAsManagersDoubleVisit } from "@/lib/phoenix-crm/double-visit-plan-rules";
import { loadManagerPlanHalfDays } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { fetchAllRows, fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

function isActive(person: EmployeeDirectoryRow): boolean {
  const status = String(person.employmentStatus ?? "active").toLowerCase();
  return status === "active" || status === "on_leave";
}

type VisitRow = { id: string; rep_hr_id: string | null; visit_date: string | null; kind: string | null; manager_hr_id: string | null; senior_hr_id: string | null };

/**
 * The days a rep recorded a double or chain visit naming this manager — as the manager of the visit, or the
 * senior of a chain — on a validated customer, from `from` to `to`. One read per place he stands on a
 * visit; `countsAsManagersDoubleVisit` keeps the visits that are his.
 */
export async function loadConfirmedRepDays(input: { managerHrId: string; from: string; to: string }): Promise<ConfirmedRepDay[]> {
  const keys = hrIdLookupKeys(input.managerHrId);
  if (keys.length === 0 || input.to < input.from) return [];
  const readBy = (column: "manager_hr_id" | "senior_hr_id") =>
    fetchAllRowsKeyset<VisitRow>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_countable_visits_with_history")
          .select("id, rep_hr_id, visit_date, kind, manager_hr_id, senior_hr_id")
          .eq("is_test", false)
          .eq("customer_validated", true)
          // A visit copied from iReports360 is history, never a day he can be held to.
          .is("imported_from_ireports360_at", null)
          .gte("visit_date", input.from)
          .lte("visit_date", input.to)
          .in(column, keys),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
  const [asManager, asSenior] = await Promise.all([readBy("manager_hr_id"), readBy("senior_hr_id")]);
  const days = new Map<string, ConfirmedRepDay>();
  for (const row of [...asManager, ...asSenior]) {
    const date = row.visit_date ? String(row.visit_date).slice(0, 10) : null;
    if (!row.rep_hr_id || !date) continue;
    if (!countsAsManagersDoubleVisit({ kind: row.kind, managerHrId: row.manager_hr_id, seniorHrId: row.senior_hr_id }, input.managerHrId)) continue;
    days.set(`${row.rep_hr_id.toUpperCase()}|${date}`, { date, repHrId: row.rep_hr_id });
  }
  return [...days.values()];
}

/**
 * Everything one District Manager still owes, from the first week of 2027 up to `to` (a day, inclusive):
 * a report for every day a rep confirmed with him, why he changed his plan for a confirmed day he had not
 * planned, and why he did not go for a planned day the rep did not confirm (./plan-gate.ts). `directory`
 * may be passed by a caller that already read it.
 */
export async function loadOwedFieldCoachingDays(input: {
  managerHrId: string;
  to: string;
  directory?: readonly EmployeeDirectoryRow[];
  /** The Cairo visit day; read from the clock when not given. */
  visitDay?: string;
}): Promise<OwedRepDay[]> {
  if (input.to < FIELD_COACHING_REQUIRED_FROM) return [];
  const halves = await loadManagerPlanHalfDays({
    customerCounts: false,
    from: FIELD_COACHING_REQUIRED_FROM,
    isTest: false,
    managerHrIds: [input.managerHrId],
    plannerKinds: ["dm"],
    to: input.to,
  });
  const planned = halves
    .filter((half) => half.kind === "with_rep" && half.repHrId)
    .map((half) => ({ date: half.date, repHrId: half.repHrId as string }));
  const confirmed = await loadConfirmedRepDays({ from: FIELD_COACHING_REQUIRED_FROM, managerHrId: input.managerHrId, to: input.to });
  if (planned.length === 0 && confirmed.length === 0) return [];

  const filedRows = await fetchAllRows<{
    rep_hr_id: string;
    coach_hr_id: string;
    visit_date: string;
    shared_at: string | null;
    not_held_reason: string | null;
    off_plan_reason: string | null;
  }>(
    () =>
      getSupabaseAdmin()
        .from("rep_field_coaching_reports")
        .select("id,rep_hr_id,coach_hr_id,visit_date,shared_at,not_held_reason,off_plan_reason")
        .gte("visit_date", FIELD_COACHING_REQUIRED_FROM)
        .lte("visit_date", input.to),
    "id",
  );
  const filed: FiledReport[] = filedRows.map((row) => ({
    coachHrId: row.coach_hr_id,
    notHeld: Boolean(row.not_held_reason),
    offPlanAnswered: Boolean(row.off_plan_reason),
    repHrId: row.rep_hr_id,
    submitted: Boolean(row.shared_at),
    visitDate: String(row.visit_date).slice(0, 10),
  }));

  const directory = input.directory ?? (await getEmployeeDirectoryRows({ includeInactive: true }));
  const find = (hrId: string) => directory.find((person) => hrIdsMatch(person.hrId, hrId)) ?? null;
  const manager = { hrId: find(input.managerHrId)?.hrId ?? input.managerHrId, role: "District Manager" as const };
  return owedFieldCoachingDays({
    confirmed,
    filed,
    managerHrId: input.managerHrId,
    // A rep he can no longer write for — gone, or moved to another team — owes nothing.
    mayWriteFor: (repHrId) => {
      const rep = find(repHrId);
      return Boolean(rep && isActive(rep) && isRepDevelopmentRep(rep) && canFillForRep(manager, rep));
    },
    nameOf: (repHrId) => {
      const rep = find(repHrId);
      return (rep && (rep.displayName || rep.fullName)) || "A Medical Representative";
    },
    planned,
    visitDay: input.visitDay ?? cairoBusinessDay(new Date()),
  });
}

/**
 * The weekly plan's send asks this (manager-plans.ts `transitionManagerPlan`): a District Manager sends
 * next week only once everything owed by the weeks before it is done. Refuses with every owed entry by
 * name and day.
 */
export async function assertFieldCoachingReportsFiled(input: {
  plannerKind: string;
  managerHrId: string;
  weekStart: string;
  isTest: boolean;
}): Promise<void> {
  if (!fieldCoachingGateBinds(input)) return;
  const owed = await loadOwedFieldCoachingDays({ managerHrId: input.managerHrId, to: addDaysIso(input.weekStart, -1) });
  if (owed.length > 0) throw validationError(fieldCoachingGateMessage(owed));
}
