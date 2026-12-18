import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripSqlComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — a dropped doctor leaves his future plan days (owner, 17 Dec 2026: "remove dropped doctors
 * from their future plan days"). An approved week is never rewritten, so a doctor dropped mid-week stayed
 * booked on the rep's and his managers' boards. One trigger on the customer row covers every route that
 * drops him; today and the past are the record and stay.
 */

const MIGRATION = "supabase/migrations/20261217201738_phoenix_crm_drop_clears_future_plan_days.sql";
const sql = (path: string): string => stripSqlComments(readFileSync(path, "utf8")).replace(/\s+/g, " ");

export function runPhoenixCrmDropClearsFuturePlanDaysTests(): void {
  const migration = sql(MIGRATION);

  // Fires on the move INTO dropped, whatever wrote it — never on a row that was dropped already.
  assert.match(
    migration,
    /create trigger phoenix_crm_customers_drop_clears_future_plan_days after update of status on public\.phoenix_crm_customers for each row when \(new\.status = 'dropped' and old\.status is distinct from 'dropped'\)/,
    "the trigger fires when a customer becomes dropped",
  );

  // Removes his plan days AFTER today in Cairo — never today, never the past.
  const body = migration.match(/create or replace function public\.phoenix_crm_customers_drop_clears_future_plan_days\(\).*?\$\$(.*?)\$\$/)?.[1] ?? "";
  assert.match(body, /delete from public\.phoenix_crm_plan_items i where i\.customer_id = new\.id and i\.plan_date > \(now\(\) at time zone 'Africa\/Cairo'\)::date;/);
  assert.doesNotMatch(body, /plan_date >= /, "today's plan day is the record of what was planned and stays");
  assert.doesNotMatch(body, /security definer/i, "the writers (service_role, the definer functions) may already delete plan items");
  assert.match(migration, /revoke execute on function public\.phoenix_crm_customers_drop_clears_future_plan_days\(\) from public, anon, authenticated;/);

  // The plan days left behind before the trigger existed are cleared the same way, and only those.
  assert.match(
    migration,
    /delete from public\.phoenix_crm_plan_items i using public\.phoenix_crm_customers c where c\.id = i\.customer_id and c\.status = 'dropped' and i\.plan_date > \(now\(\) at time zone 'Africa\/Cairo'\)::date;/,
  );

  // Production carries it (the baseline is refreshed from production after the apply).
  const baseline = readFileSync("supabase/schema/production.sql", "utf8");
  assert.ok(
    baseline.includes("CREATE TRIGGER phoenix_crm_customers_drop_clears_future_plan_days AFTER UPDATE OF status ON public.phoenix_crm_customers"),
    "production holds the trigger",
  );
  // A rep's open screen cannot put the day back: the save refuses a customer who is not on the list.
  assert.ok(baseline.includes("phoenix_crm:customer_not_on_list"), "phoenix_crm_save_plan refuses a customer off the list");
}
