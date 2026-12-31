/**
 * Phoenix CRM — the visits a manager logged from his plan, kept with their half-days when the plan is saved again.
 *
 * The save writes a half-day afresh: the old slot row is deleted and a new one inserted, so every visit logged on it
 * is left with `plan_slot_id` null by the foreign key (`on delete set null`). The visit itself remembers what it was
 * logged on — `planned_kind` and `planned_with_hr_ids`, stamped by the database from the half-day when the visit takes
 * it (migration `*_phoenix_crm_manager_visit_planned_as`) — so nothing has to be read before the save, and a visit
 * logged while the save was running is settled like any other.
 *
 * 🔴 A VISIT LOGGED UNPLANNED IS NEVER TOUCHED: it carries no `planned_kind`, and is not read here.
 */

import { logWarning } from "@/lib/observability/log";
import { holdsPlannedDoctors, managerSeniorPeople, plannedVisitsAfterResave, type LoggedPlannedVisit } from "@/lib/phoenix-crm/manager-plan-rules";
import { textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadManagerSlotCustomers, loadManagerSlotRows } from "@/lib/phoenix-crm/server/manager-plan-rows";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function customerKeyOf(customerId: string | null, managerCustomerId: string | null): string | null {
  return customerId ? `c:${customerId}` : managerCustomerId ? `m:${managerCustomerId}` : null;
}

function visitOf(row: Row): LoggedPlannedVisit {
  return {
    id: String(row.id),
    customerKey: customerKeyOf(textOrNull(row.customer_id), textOrNull(row.manager_customer_id)),
    half: row.half === "AM" || row.half === "PM" ? row.half : null,
    slotId: textOrNull(row.plan_slot_id),
    isUnplanned: row.is_unplanned === true,
    plannedKind: textOrNull(row.planned_kind),
    plannedWithHrIds: Array.isArray(row.planned_with_hr_ids) ? row.planned_with_hr_ids.map(String) : [],
  };
}

/**
 * Settle one day's visits after a half-day of it was saved (`plannedVisitsAfterResave` decides each one). A failure is
 * logged and nothing more: the half-day is already saved, and the next save settles what this one could not.
 */
export async function settlePlannedVisitsOfDay(input: { managerHrId: string; planId: string | null; date: string; isTest: boolean }): Promise<void> {
  if (!input.planId) return;
  try {
    const visits = (
      await fetchAllRowsKeyset<Row>(
        () =>
          getSupabaseAdmin()
            .from("phoenix_crm_manager_visits")
            .select("id, customer_id, manager_customer_id, half, plan_slot_id, is_unplanned, planned_kind, planned_with_hr_ids")
            .eq("manager_hr_id", input.managerHrId)
            .eq("visit_date", input.date)
            .eq("is_test", input.isTest)
            .not("planned_kind", "is", null),
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      )
    ).map(visitOf);
    if (visits.every((visit) => visit.slotId)) return;

    const slots = (await loadManagerSlotRows([input.planId])).filter((slot) => slot.date === input.date && holdsPlannedDoctors(slot.kind));
    const customers = await loadManagerSlotCustomers(slots.map((slot) => slot.slotId));
    const { link, unplanned } = plannedVisitsAfterResave({
      visits,
      halves: slots.map((slot) => ({
        slotId: slot.slotId,
        half: slot.half,
        kind: slot.kind,
        withHrIds: managerSeniorPeople(slot.seniorVisit).map((person) => person.hrId),
        customerKeys: customers.flatMap((row) => (row.slotId === slot.slotId ? [customerKeyOf(row.customerId, row.managerCustomerId) ?? ""] : [])),
      })),
    });
    // Only a visit that is still on no half-day: the other half's own save may have settled it in the same moment.
    const settle = (patch: Row, visitIds: string[]) =>
      getSupabaseAdmin().from("phoenix_crm_manager_visits").update(patch).in("id", visitIds).eq("manager_hr_id", input.managerHrId).is("plan_slot_id", null);
    const results = await Promise.all([
      ...link.map((entry) => settle({ plan_slot_id: entry.slotId, half: entry.half, is_unplanned: false }, entry.visitIds)),
      ...(unplanned.length > 0 ? [settle({ is_unplanned: true }, unplanned)] : []),
    ]);
    const failed = results.find((result) => result.error);
    if (failed) throw failed.error;
  } catch (error) {
    logWarning("Phoenix CRM could not settle a manager's logged visits after a half-day was saved", {
      labels: { event: "phoenix_crm_manager_visit_relink_failed" },
      error,
      context: { managerHrId: input.managerHrId, date: input.date },
    });
  }
}
