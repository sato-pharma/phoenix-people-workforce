/**
 * Phoenix CRM — a district manager's admin work days: one a week, two a calendar month, each with its paragraph
 * (owner, 2026-12-09). The rules are `dmAdminWorkCapError`, `dmAdminWorkSendError` and `adminWorkParagraphError`
 * in manager-plan-rules.ts; this file only reads the admin work dates his weeks hold.
 *
 * The half-day save (`saveManagerPlanSlot`) and the week's send (`transitionManagerPlan`) both ask, so a week
 * filled before the rule, or a day saved on another screen, cannot be sent past it. Every one of his weeks
 * counts whatever its state — the plan has no cancelled or rejected state to leave out.
 *
 * A read that fails throws: a limit that cannot be counted must not quietly let a third day through.
 */

import { addDaysIso } from "@/lib/crm/dates";
import { validationError } from "@/lib/http/api-errors";
import {
  adminWorkLimitsBind,
  adminWorkParagraphError,
  dmAdminWorkCapError,
  dmAdminWorkSendError,
  isAdminWorkHalf,
  type AdminWorkDay,
  type ManagerHalf,
  type ManagerPlannerKind,
  type ManagerSlotKind,
} from "@/lib/phoenix-crm/manager-plan-rules";
import { loadManagerSlotRows, type ManagerSlotRow } from "@/lib/phoenix-crm/server/manager-plan-rows";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The first and last day of the calendar month a day falls in. */
function monthBounds(isoDay: string): { from: string; to: string } {
  const year = Number(isoDay.slice(0, 4));
  const month = Number(isoDay.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

/**
 * Every admin work half-day his weeks hold between two days, with the week each is planned in. A week starts on a
 * Saturday at most six days before its first day, so the weeks are read from six days before `from`.
 */
export async function loadAdminWorkHalves(input: { managerHrId: string; from: string; to: string; isTest: boolean }): Promise<Array<ManagerSlotRow & { weekStart: string }>> {
  const plans = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_manager_plans")
        .select("id, week_start")
        .eq("manager_hr_id", input.managerHrId)
        .eq("is_test", input.isTest)
        .gte("week_start", addDaysIso(input.from, -6))
        .lte("week_start", input.to),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  if (plans.length === 0) return [];
  const weekOf = new Map(plans.map((row) => [String(row.id), String(row.week_start ?? "").slice(0, 10)]));
  const slots = await loadManagerSlotRows([...weekOf.keys()]);
  return slots
    .filter((slot) => isAdminWorkHalf(slot) && slot.date >= input.from && slot.date <= input.to)
    .map((slot) => ({ ...slot, weekStart: weekOf.get(slot.planId) ?? "" }));
}

/**
 * Refuses an admin work half-day at the save: no proper paragraph, a second day in the week, or a third in the
 * month. The half-day being saved is left out of what he holds (the save replaces it).
 */
export async function assertAdminWorkHalfFits(input: {
  plannerKind: ManagerPlannerKind;
  managerHrId: string;
  weekStart: string;
  date: string;
  half: ManagerHalf;
  kind: ManagerSlotKind | null;
  activityType: string | null;
  note: string | null;
  isTest: boolean;
}): Promise<void> {
  if (!adminWorkLimitsBind(input.plannerKind) || !isAdminWorkHalf(input)) return;
  const paragraph = adminWorkParagraphError(input.note);
  if (paragraph) throw validationError(paragraph);
  const month = monthBounds(input.date);
  const from = input.weekStart < month.from ? input.weekStart : month.from;
  const to = addDaysIso(input.weekStart, 6) > month.to ? addDaysIso(input.weekStart, 6) : month.to;
  const held: AdminWorkDay[] = (await loadAdminWorkHalves({ managerHrId: input.managerHrId, from, to, isTest: input.isTest }))
    .filter((slot) => !(slot.date === input.date && slot.half === input.half))
    .map((slot) => ({ date: slot.date, weekStart: slot.weekStart }));
  const error = dmAdminWorkCapError({ date: input.date, weekStart: input.weekStart, held });
  if (error) throw validationError(error);
}

/** Refuses the week's send when its admin work half-days break any of the three rules. */
export async function assertAdminWorkWeekSends(input: { plannerKind: ManagerPlannerKind; managerHrId: string; planId: string; weekStart: string; isTest: boolean }): Promise<void> {
  if (!adminWorkLimitsBind(input.plannerKind)) return;
  const halves = await loadManagerSlotRows([input.planId]);
  const own = halves.filter(isAdminWorkHalf);
  if (own.length === 0) return;
  const months = [...new Set(own.map((slot) => slot.date.slice(0, 7)))].sort();
  const from = monthBounds(`${months[0]}-01`).from;
  const to = monthBounds(`${months[months.length - 1]}-01`).to;
  const otherWeeks: AdminWorkDay[] = (await loadAdminWorkHalves({ managerHrId: input.managerHrId, from, to, isTest: input.isTest }))
    .filter((slot) => slot.planId !== input.planId)
    .map((slot) => ({ date: slot.date, weekStart: slot.weekStart }));
  const error = dmAdminWorkSendError({ weekStart: input.weekStart, halves, otherWeeks });
  if (error) throw validationError(error);
}
