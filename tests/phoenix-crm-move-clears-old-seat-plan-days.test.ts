import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripSqlComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — a moved doctor leaves the old rep's future plan days (owner, 17 Dec 2026: "clear moved
 * doctors from the old rep's future plan days"). An approved week is never rewritten, so a doctor moved
 * mid-week stayed booked on the seat he left. One trigger on the customer's seat covers every route that
 * moves him; today, the past and his days on the new seat stay.
 */

const MIGRATION = "supabase/migrations/20261217204659_phoenix_crm_move_clears_old_seat_plan_days.sql";
const sql = (path: string): string => stripSqlComments(readFileSync(path, "utf8")).replace(/\s+/g, " ");

export function runPhoenixCrmMoveClearsOldSeatPlanDaysTests(): void {
  const migration = sql(MIGRATION);

  // Fires when the customer's seat changes, whatever wrote it — never on an update that keeps the seat.
  assert.match(
    migration,
    /create trigger phoenix_crm_customers_move_clears_old_seat_plan_days after update of seat_id on public\.phoenix_crm_customers for each row when \(new\.seat_id is distinct from old\.seat_id\)/,
    "the trigger fires when a customer changes seat",
  );

  // Removes his plan days AFTER today in Cairo on plans of any OTHER seat — never today, never the past,
  // never a day on the seat he joined.
  const body = migration.match(/create or replace function public\.phoenix_crm_customers_move_clears_old_seat_plan_days\(\).*?\$\$(.*?)\$\$/)?.[1] ?? "";
  assert.match(
    body,
    /delete from public\.phoenix_crm_plan_items i using public\.phoenix_crm_plans p where p\.id = i\.plan_id and i\.customer_id = new\.id and p\.seat_id <> new\.seat_id and i\.plan_date > \(now\(\) at time zone 'Africa\/Cairo'\)::date;/,
  );
  assert.doesNotMatch(body, /plan_date >= /, "today's plan day is the record of what was planned and stays");
  assert.doesNotMatch(body, /security definer/i, "the writers (service_role, the definer functions) may already delete plan items");
  assert.match(migration, /revoke execute on function public\.phoenix_crm_customers_move_clears_old_seat_plan_days\(\) from public, anon, authenticated;/);

  // The days a move left behind before the trigger existed are cleared the same way, and only those.
  assert.match(
    migration,
    /delete from public\.phoenix_crm_plan_items i using public\.phoenix_crm_plans p, public\.phoenix_crm_customers c where p\.id = i\.plan_id and c\.id = i\.customer_id and p\.seat_id <> c\.seat_id and i\.plan_date > \(now\(\) at time zone 'Africa\/Cairo'\)::date;/,
  );

  // Production carries it (the baseline is refreshed from production after the apply).
  const baseline = readFileSync("supabase/schema/production.sql", "utf8");
  assert.ok(
    baseline.includes("CREATE TRIGGER phoenix_crm_customers_move_clears_old_seat_plan_days AFTER UPDATE OF seat_id ON public.phoenix_crm_customers"),
    "production holds the trigger",
  );
  // The old rep's open screen cannot put the day back: the save takes only his own seat's customers.
  assert.ok(baseline.includes("phoenix_crm:customer_not_on_list"), "phoenix_crm_save_plan refuses a customer off the list");
}
