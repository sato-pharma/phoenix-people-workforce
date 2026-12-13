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
import { canonicalHrIdKey, hrIdLookupKeys, hrIdsMatch } from "@/lib/hr-id";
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
  const byManager = await loadConfirmedRepDaysByManager({ from: input.from, managerHrIds: [input.managerHrId], to: input.to });
  return byManager.get(canonicalHrIdKey(input.managerHrId) ?? "") ?? [];
}

/**
 * The same, for many District Managers in the same two reads (the weekly list, the Field coaching board and
 * the morning reminder ask for every District Manager at once). Keyed by `canonicalHrIdKey` of each manager
 * asked for; a manager with no confirmed day has an empty list.
 */
export async function loadConfirmedRepDaysByManager(input: {
  managerHrIds: readonly string[];
  from: string;
  to: string;
}): Promise<Map<string, ConfirmedRepDay[]>> {
  const managerOf = new Map<string, string>();
  for (const hrId of input.managerHrIds) {
    const managerKey = canonicalHrIdKey(hrId);
    if (managerKey && !managerOf.has(managerKey)) managerOf.set(managerKey, hrId);
  }
  const result = new Map<string, ConfirmedRepDay[]>([...managerOf.keys()].map((managerKey) => [managerKey, []]));
  const keys = [...new Set([...managerOf.values()].flatMap((hrId) => hrIdLookupKeys(hrId)))];
  if (keys.length === 0 || input.to < input.from) return result;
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
  const days = new Map<string, Map<string, ConfirmedRepDay>>();
  for (const row of [...asManager, ...asSenior]) {
    const date = row.visit_date ? String(row.visit_date).slice(0, 10) : null;
    if (!row.rep_hr_id || !date) continue;
    // Only the managers this visit names can own it; each is asked the manager report's own rule.
    for (const named of new Set([canonicalHrIdKey(row.manager_hr_id), canonicalHrIdKey(row.senior_hr_id)])) {
      const managerHrId = named ? managerOf.get(named) : undefined;
      if (!named || !managerHrId) continue;
      if (!countsAsManagersDoubleVisit({ kind: row.kind, managerHrId: row.manager_hr_id, seniorHrId: row.senior_hr_id }, managerHrId)) continue;
      const mine = days.get(named) ?? new Map<string, ConfirmedRepDay>();
      mine.set(`${row.rep_hr_id.toUpperCase()}|${date}`, { date, repHrId: row.rep_hr_id });
      days.set(named, mine);
    }
  }
  for (const [managerKey, mine] of days) result.set(managerKey, [...mine.values()]);
  return result;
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
  const byManager = await loadOwedFieldCoachingDaysByManager({
    directory: input.directory,
    managerHrIds: [input.managerHrId],
    to: input.to,
    visitDay: input.visitDay,
  });
  return byManager.get(canonicalHrIdKey(input.managerHrId) ?? "") ?? [];
}

/**
 * The same, for many District Managers in ONE read of the plans, the same two of the visits and ONE of the
 * reports (the weekly list, the Field coaching board and the morning reminder ask for every District Manager
 * at once). Keyed by `canonicalHrIdKey` of each manager asked for; a manager who owes nothing has an empty list.
 */
export async function loadOwedFieldCoachingDaysByManager(input: {
  managerHrIds: readonly string[];
  to: string;
  directory?: readonly EmployeeDirectoryRow[];
  /** The Cairo visit day; read from the clock when not given. */
  visitDay?: string;
}): Promise<Map<string, OwedRepDay[]>> {
  const result = new Map<string, OwedRepDay[]>();
  const managers = [...new Set(input.managerHrIds.map((hrId) => canonicalHrIdKey(hrId)).filter((managerKey): managerKey is string => Boolean(managerKey)))];
  for (const managerKey of managers) result.set(managerKey, []);
  if (managers.length === 0 || input.to < FIELD_COACHING_REQUIRED_FROM) return result;
  const [halves, confirmedByManager] = await Promise.all([
    loadManagerPlanHalfDays({
      customerCounts: false,
      from: FIELD_COACHING_REQUIRED_FROM,
      isTest: false,
      managerHrIds: input.managerHrIds,
      plannerKinds: ["dm"],
      to: input.to,
    }),
    loadConfirmedRepDaysByManager({ from: FIELD_COACHING_REQUIRED_FROM, managerHrIds: input.managerHrIds, to: input.to }),
  ]);
  const plannedByManager = new Map<string, Array<{ date: string; repHrId: string }>>();
  for (const half of halves) {
    if (half.kind !== "with_rep" || !half.repHrId) continue;
    const managerKey = canonicalHrIdKey(half.managerHrId) ?? "";
    plannedByManager.set(managerKey, [...(plannedByManager.get(managerKey) ?? []), { date: half.date, repHrId: half.repHrId }]);
  }
  if (plannedByManager.size === 0 && [...confirmedByManager.values()].every((days) => days.length === 0)) return result;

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
  const visitDay = input.visitDay ?? cairoBusinessDay(new Date());
  for (const managerKey of managers) {
    const planned = plannedByManager.get(managerKey) ?? [];
    const confirmed = confirmedByManager.get(managerKey) ?? [];
    if (planned.length === 0 && confirmed.length === 0) continue;
    const manager = { hrId: find(managerKey)?.hrId ?? managerKey, role: "District Manager" as const };
    result.set(
      managerKey,
      owedFieldCoachingDays({
        confirmed,
        filed,
        managerHrId: manager.hrId,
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
        visitDay,
      }),
    );
  }
  return result;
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
