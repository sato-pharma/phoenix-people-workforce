// THE READS BEHIND THE FIELD COACHING REPORT'S SUGGESTIONS (owner, 13 Dec 2026, part B — the rule is
// ./prefill.ts). The rep's own visits that day, with everyone on them and each customer's specialty,
// from phoenix_crm_visits; the District Manager's next planned days, through the weekly plan's one
// door for screens outside Phoenix CRM. Test visits and archived visits are never read. A read that
// fails throws: the screen then simply suggests nothing.

import { buildFieldCoachingPrefill, type FieldCoachingPrefill, type PrefillVisit } from "@/lib/coaching/rep-development/prefill";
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

export async function readFieldCoachingPrefill(input: { coachHrId: string; repHrId: string; visitDate: string }): Promise<FieldCoachingPrefill> {
  const [visitRead, planHalves] = await Promise.all([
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
  ]);
  if (visitRead.error) throw visitRead.error;
  const visits: PrefillVisit[] = ((visitRead.data ?? []) as unknown as VisitRow[]).map((row) => ({
    listType: row.list_type,
    partnerHrIds: [row.manager_hr_id, row.senior_hr_id, row.product_manager_hr_id, ...(row.companions ?? []).map((companion) => companion.hr_id)],
    speciality: specialityOf(row.customer),
  }));
  return buildFieldCoachingPrefill({
    coachHrId: input.coachHrId,
    planHalves: planHalves.map((half) => ({ date: half.date, kind: half.kind, repHrId: half.repHrId })),
    repHrId: input.repHrId,
    visitDate: input.visitDate,
    visits,
  });
}
