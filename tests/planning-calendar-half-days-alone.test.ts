import { strict as assert } from "node:assert";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { getCompanyCalendarWorkspace } from "../src/lib/calendar/service.ts";
import { loadManagerSlotRows } from "../src/lib/phoenix-crm/server/manager-plan-rows.ts";
import { getSharedPlanningCalendarWorkspace } from "../src/lib/weekly-planning/calendar-service.ts";
import { withPostgrestStandIn, type Row, type Seen } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Planning Calendar". The page took about four seconds, and most of that was reading the name of every
// customer planned that month, page after page, for a count no calendar shows. It now asks for the half-days alone.

const SLOTS = "phoenix_crm_manager_plan_slots";
const CUSTOMERS = "phoenix_crm_manager_plan_customers";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const slot = (n: number, plan: number, extra: Row = {}): Row => ({ area_name: "Test Area", half: "AM", id: id(n), kind: "single_visit", plan_date: "2026-12-14", plan_id: id(plan), ...extra });
const person = (hr_id: string, extra: Row = {}): Row => ({ base_role: "District Manager", employment_status: "Active", full_name: `Person ${hr_id}`, hr_id, is_active: true, job_title: "District Sales Manager", line_name: "CNS", manager_hr_id: null, ...extra });

const TABLES = {
  employees: [person("T-0001")],
  phoenix_crm_manager_plans: [{ id: id(1), is_test: false, manager_hr_id: "T-0001", planner_kind: "dm", status: "approved", week_start: "2026-12-12" }],
  [CUSTOMERS]: [{ customer_id: id(70), id: id(60), slot_id: id(10) }],
  [SLOTS]: [slot(10, 1)],
};
const reads = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table);
const signedIn = (role: "District Manager" | "Super Admin") => createAccessContext({ hrId: "T-0001", loginId: "T-0001", role, source: "session" });

async function noCalendarReadsTheCustomers(): Promise<void> {
  for (const [name, open] of [
    ["the Planning Calendar", () => getSharedPlanningCalendarWorkspace(signedIn("Super Admin"), 2026, 12)],
    ["his own calendar", () => getCompanyCalendarWorkspace(signedIn("District Manager"), 2026, 12)],
  ] as const) {
    await withPostgrestStandIn({ tables: TABLES }, async (seen) => {
      const { items } = await open();
      assert.deepEqual(items.filter((item) => item.id === `crm-plan-${id(10)}`).map((item) => item.startDate), ["2026-12-14"], `RED ${name} still draws the half-day`);
      assert.ok(reads(seen, SLOTS).length > 0, `RED ${name} read the half-days here, not a kept copy`);
      assert.equal(reads(seen, CUSTOMERS).length, 0, `RED ${name} shows no customer count, so it reads no planned customer`);
    });
  }
}

/** A hundred plans a read: the first group fills a page and needs a second, and the second group's ids sort first. */
async function theGroupsStartTogetherInThePlansOrder(): Promise<void> {
  const plans = Array.from({ length: 101 }, (_, n) => id(1000 + n));
  const first = Array.from({ length: 1001 }, (_, n) => slot(5000 + n, 1000 + (n % 100)));
  await withPostgrestStandIn({ tables: { [SLOTS]: [...first, slot(2, 1100)] } }, async (seen) => {
    const rows = await loadManagerSlotRows(plans);
    assert.equal(rows.length, 1002, "RED every page of every group");
    assert.deepEqual([rows[0].slotId, rows.at(-1)?.slotId], [id(5000), id(2)], "RED the half-days stay in the plans' own order");
    const lastPlanAsked = reads(seen, SLOTS).map((entry) => (entry.params.get("plan_id") ?? "").includes(id(1100)));
    assert.deepEqual(lastPlanAsked, [false, true, false], "RED the second group starts beside the first, not after its last page");
  });
}

export async function runPlanningCalendarHalfDaysAloneTests(): Promise<void> {
  await noCalendarReadsTheCustomers();
  await theGroupsStartTogetherInThePlansOrder();
}
