// THE READS BEHIND THE FIELD COACHING REPORT GATE (owner, 13 Dec 2026 — the rule is ./plan-gate.ts).
// A District Manager's with-a-rep days come through the weekly plan's one door for screens outside
// Phoenix CRM (src/lib/phoenix-crm/server/manager-plan-readers.ts), the reports from
// rep_field_coaching_reports. A read that fails THROWS: a gate that cannot count must never quietly let
// a week through, and a list that cannot be read must never show "nothing owed".

import { canFillForRep, isRepDevelopmentRep } from "@/lib/coaching/rep-development/access";
import {
  FIELD_COACHING_REQUIRED_FROM,
  fieldCoachingGateBinds,
  fieldCoachingGateMessage,
  owedFieldCoachingDays,
  type FiledReport,
  type OwedRepDay,
} from "@/lib/coaching/rep-development/plan-gate";
import { addDaysIso } from "@/lib/crm/dates";
import { getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { hrIdsMatch } from "@/lib/hr-id";
import { validationError } from "@/lib/http/api-errors";
import { loadManagerPlanHalfDays } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

function isActive(person: EmployeeDirectoryRow): boolean {
  const status = String(person.employmentStatus ?? "active").toLowerCase();
  return status === "active" || status === "on_leave";
}

/**
 * The Field Coaching Reports one District Manager still owes for the with-a-rep days of his SENT weeks,
 * from the first week of 2027 up to `to` (a day, inclusive). `directory` may be passed by a caller that
 * already read it.
 */
export async function loadOwedFieldCoachingDays(input: {
  managerHrId: string;
  to: string;
  directory?: readonly EmployeeDirectoryRow[];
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
  if (planned.length === 0) return [];

  const filedRows = await fetchAllRows<{ rep_hr_id: string; coach_hr_id: string; visit_date: string; shared_at: string | null }>(
    () =>
      getSupabaseAdmin()
        .from("rep_field_coaching_reports")
        .select("id,rep_hr_id,coach_hr_id,visit_date,shared_at")
        .gte("visit_date", FIELD_COACHING_REQUIRED_FROM)
        .lte("visit_date", input.to),
    "id",
  );
  const filed: FiledReport[] = filedRows.map((row) => ({
    coachHrId: row.coach_hr_id,
    repHrId: row.rep_hr_id,
    submitted: Boolean(row.shared_at),
    visitDate: String(row.visit_date).slice(0, 10),
  }));

  const directory = input.directory ?? (await getEmployeeDirectoryRows({ includeInactive: true }));
  const find = (hrId: string) => directory.find((person) => hrIdsMatch(person.hrId, hrId)) ?? null;
  const manager = { hrId: find(input.managerHrId)?.hrId ?? input.managerHrId, role: "District Manager" as const };
  return owedFieldCoachingDays({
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
  });
}

/**
 * The weekly plan's send asks this (manager-plans.ts `transitionManagerPlan`): a District Manager sends
 * next week only once every report of the weeks before it is submitted. Refuses with every owed report
 * by name and day.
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
