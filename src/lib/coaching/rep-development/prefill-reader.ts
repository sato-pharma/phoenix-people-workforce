// THE READS BEHIND THE FIELD COACHING REPORT'S SUGGESTIONS (owner, 13 Dec 2026, part B — the rule is
// ./prefill.ts). The rep's own visits that day, with everyone on them and each customer's specialty,
// from phoenix_crm_visits; the District Manager's next planned days, through the weekly plan's one
// door for screens outside Phoenix CRM. Test visits and archived visits are never read. A read that
// fails throws: the screen then simply suggests nothing.

import {
  buildDoubleVisitDays,
  buildFieldCoachingPrefill,
  DOUBLE_VISIT_DAYS_BACK,
  type DatedPrefillVisit,
  type FieldCoachingPrefill,
  type PrefillVisit,
} from "@/lib/coaching/rep-development/prefill";
import { addDaysIso } from "@/lib/crm/dates";
import { hrIdLookupKeys } from "@/lib/hr-id";
import { loadManagerPlanHalfDays } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** How far ahead the next planned day with the rep is looked for: six plan weeks. */
const NEXT_VISIT_LOOKAHEAD_DAYS = 42;

type VisitRow = {
  list_type: string | null;
  manager_hr_id: string | null;
  senior_hr_id: string | null;
  product_manager_hr_id: string | null;
  companions: Array<{ hr_id: string | null }> | null;
  customer: { speciality: string | null } | Array<{ speciality: string | null }> | null;
};

function specialityOf(customer: VisitRow["customer"]): string | null {
  const row = Array.isArray(customer) ? customer[0] : customer;
  return row?.speciality ?? null;
}

type DatedVisitRow = Pick<VisitRow, "manager_hr_id" | "senior_hr_id" | "product_manager_hr_id" | "companions"> & { visit_date: string };

function partnersOf(row: Pick<VisitRow, "manager_hr_id" | "senior_hr_id" | "product_manager_hr_id" | "companions">): Array<string | null> {
  return [row.manager_hr_id, row.senior_hr_id, row.product_manager_hr_id, ...(row.companions ?? []).map((companion) => companion.hr_id)];
}

export async function readFieldCoachingPrefill(input: {
  coachHrId: string;
  repHrId: string;
  visitDate: string;
  /** Cairo's today: the double-visit days are the DOUBLE_VISIT_DAYS_BACK days up to it. */
  today: string;
}): Promise<FieldCoachingPrefill> {
  const windowFrom = addDaysIso(input.today, -DOUBLE_VISIT_DAYS_BACK);
  const [visitRead, planHalves, windowRead, reportRead] = await Promise.all([
    getSupabaseAdmin()
      .from("phoenix_crm_visits")
      .select("id,list_type,manager_hr_id,senior_hr_id,product_manager_hr_id,companions:phoenix_crm_visit_companions(hr_id),customer:phoenix_crm_customers(speciality)")
      .in("rep_hr_id", hrIdLookupKeys(input.repHrId))
      .eq("visit_date", input.visitDate)
      .eq("is_test", false)
      .is("archived_at", null)
      // A visit copied from iReports360 is history, never a call he observed with the rep.
      .is("imported_from_ireports360_at", null)
      .limit(200),
    loadManagerPlanHalfDays({
      customerCounts: false,
      from: addDaysIso(input.visitDate, 1),
      isTest: false,
      managerHrIds: [input.coachHrId],
      plannerKinds: ["dm"],
      // A week he has drafted and not yet sent is still his plan with the rep.
      sentOnly: false,
      to: addDaysIso(input.visitDate, NEXT_VISIT_LOOKAHEAD_DAYS),
    }),
    // THE DAYS HE WAS ON THE REP'S VISITS, the same visits as above over the window (owner, 20 Dec 2026).
    // About a month of one rep's visits is a few hundred rows, well under the 1,000 a read returns.
    getSupabaseAdmin()
      .from("phoenix_crm_visits")
      .select("visit_date,manager_hr_id,senior_hr_id,product_manager_hr_id,companions:phoenix_crm_visit_companions(hr_id)")
      .in("rep_hr_id", hrIdLookupKeys(input.repHrId))
      .gte("visit_date", windowFrom)
      .lte("visit_date", input.today)
      .eq("is_test", false)
      .is("archived_at", null)
      .is("imported_from_ireports360_at", null)
      .order("visit_date", { ascending: false })
      .limit(1000),
    // The days he already holds a report for, the same test as the owed list: a "not held" one is not a report.
    getSupabaseAdmin()
      .from("rep_field_coaching_reports")
      .select("visit_date,not_held_reason")
      .in("rep_hr_id", hrIdLookupKeys(input.repHrId))
      .in("coach_hr_id", hrIdLookupKeys(input.coachHrId))
      .gte("visit_date", windowFrom)
      .lte("visit_date", input.today)
      .limit(200),
  ]);
  if (visitRead.error) throw visitRead.error;
  if (windowRead.error) throw windowRead.error;
  if (reportRead.error) throw reportRead.error;
  const datedVisits: DatedPrefillVisit[] = ((windowRead.data ?? []) as unknown as DatedVisitRow[]).map((row) => ({
    date: row.visit_date,
    partnerHrIds: partnersOf(row),
  }));
  const reportedDates = ((reportRead.data ?? []) as Array<{ visit_date: string; not_held_reason: string | null }>)
    .filter((row) => !row.not_held_reason)
    .map((row) => row.visit_date);
  const visits: PrefillVisit[] = ((visitRead.data ?? []) as unknown as VisitRow[]).map((row) => ({
    listType: row.list_type,
    partnerHrIds: partnersOf(row),
    speciality: specialityOf(row.customer),
  }));
  return buildFieldCoachingPrefill({
    coachHrId: input.coachHrId,
    doubleVisitDays: buildDoubleVisitDays({ coachHrId: input.coachHrId, reportedDates, visits: datedVisits }),
    planHalves: planHalves.map((half) => ({ date: half.date, kind: half.kind, repHrId: half.repHrId })),
    repHrId: input.repHrId,
    visitDate: input.visitDate,
    visits,
  });
}
