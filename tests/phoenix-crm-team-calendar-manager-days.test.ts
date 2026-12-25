import { strict as assert } from "node:assert";

import { loadManagerDays } from "../src/lib/phoenix-crm/server/team-calendar.ts";
import { loadPlanPrivateCalendarItems } from "../src/lib/private-calendar/plan-items.ts";
import { loadPrivateCalendarEntriesForPhoenixCrm } from "../src/lib/private-calendar/service.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix the calendar". On the whole-company Team Calendar two chains of reads finished last: the managers'
// own days, one step after another behind the product managers' lookup, and every planned customer read to print a count
// this calendar never shows. These run the REAL loaders on the shared stand-in: every visit a manager rode is still on
// his row, once; the reads start before the lookup answers; and nobody's customers are read to be counted.

const VISITS = "phoenix_crm_countable_visits_with_history";
const COMPANIONS = "phoenix_crm_visit_companions";
const OWN = "phoenix_crm_manager_visits";
const PLANNED = "phoenix_crm_manager_plan_customers";
const MONTH = { from: "2026-12-01", to: "2026-12-31" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type People = { manager?: string; senior?: string; product?: string };
const visit = (n: number, day: string, kind: string, people: People, patch: Row = {}): Row => ({
  customer_validated: true, id: id(n), is_test: false, kind, list_type: "PM", manager_hr_id: people.manager ?? null, pharmacy_name: null,
  product_manager_hr_id: people.product ?? null, seat_id: "REP-1", senior_hr_id: people.senior ?? null, visit_date: day, ...patch,
});
let companionId = 900;
const went = (n: number, day: string, ...people: string[]): Row[] =>
  people.map((hr_id, position) => ({ hr_id, id: id((companionId += 1)), manager_visit_id: null, position, visit: { visit_date: day }, visit_id: id(n) }));

function database(): StandIn {
  return {
    tables: {
      [VISITS]: [
        visit(1, "2026-12-01", "double", { manager: "T-1" }),
        // Three of them on one visit: once on each row.
        visit(2, "2026-12-02", "chain", { manager: "T-1", product: "T-9", senior: "T-2" }),
        // T-2 stands past the fixed places, so only the companion rows name him.
        visit(3, "2026-12-03", "chain", { manager: "T-7" }),
        visit(4, "2026-12-04", "product_manager", { product: "T-9" }, { list_type: "AM" }),
        // Not his: a single visit that only names him, another territory, and another month.
        visit(5, "2026-12-05", "single", { manager: "T-1" }),
        visit(6, "2026-12-06", "double", { manager: "T-1" }, { seat_id: "ELSEWHERE" }),
        visit(7, "2026-11-30", "chain", { manager: "T-7" }),
      ],
      [COMPANIONS]: [
        ...went(2, "2026-12-02", "T-1", "T-2", "T-9"),
        ...went(3, "2026-12-03", "T-7", "T-2"),
        ...went(7, "2026-11-30", "T-7", "T-2"),
      ],
      [OWN]: [{ created_at: "2026-12-08T08:00:00Z", customer_id: "C-1", half: "AM", id: id(701), is_test: false, manager_hr_id: "T-1", visit_date: "2026-12-08" }],
      phoenix_crm_customers: [{ id: "C-1", list_type: "Pharmacy" }],
    },
  };
}

const MANAGERS = [
  { hrId: "T-1", seat: { seatId: "DM-1" } },
  { hrId: "T-2", seat: { seatId: "RSM-1" } },
] as unknown as Parameters<typeof loadManagerDays>[0];
const PRODUCT_MANAGERS = [{ hrId: "T-9", lineCodes: ["x"], lineNames: ["X"], role: "Product Manager" }];
const TERRITORIES = new Set(["REP-1"]);
const reads = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table && entry.kind === "read");
const shown = (days: Awaited<ReturnType<typeof loadManagerDays>>) =>
  days.map((day) => `${day.seatId} ${day.day} ${day.counts.am}/${day.counts.pm}/${day.counts.pharmacies}`).sort();

async function everyVisitAManagerRodeIsOnHisRowOnce(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const days = await loadManagerDays(MANAGERS, Promise.resolve(PRODUCT_MANAGERS), TERRITORIES, false, MONTH);
    assert.deepEqual(
      shown(days),
      [
        "DM-1 2026-12-01 0/1/0",
        "DM-1 2026-12-02 0/1/0",
        "DM-1 2026-12-08 0/0/1",
        "RSM-1 2026-12-02 0/1/0",
        "RSM-1 2026-12-03 0/1/0",
        "product-manager:T-9 2026-12-02 0/1/0",
        "product-manager:T-9 2026-12-04 1/0/0",
      ],
      "a double, a chain counted once for each of the three, one he was only a companion on, a product manager's own, and his own pharmacy",
    );
    const lookups = reads(seen, COMPANIONS).filter((entry) => entry.params.has("hr_id"));
    assert.ok(lookups.length > 0 && lookups.every((entry) => entry.params.getAll("visit.visit_date").length === 2), "the companion rows are asked for this month alone");
    assert.ok(!reads(seen, VISITS).some((entry) => (entry.params.get("id") ?? "").includes(id(7))), "so last month's visit is never looked up");
  });
}

async function theManagersReadsNeverWaitForTheProductManagers(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    let answer: (value: typeof PRODUCT_MANAGERS) => void = () => {};
    const lookup = new Promise<typeof PRODUCT_MANAGERS>((resolve) => (answer = resolve));
    const days = loadManagerDays(MANAGERS, lookup, TERRITORIES, false, MONTH);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.ok(reads(seen, OWN).length > 0, "his own visits are asked for while the lookup is still out");
    assert.ok(reads(seen, VISITS).some((entry) => entry.params.has("manager_hr_id")), "the visits naming him too");
    assert.ok(reads(seen, VISITS).some((entry) => (entry.params.get("id") ?? "").startsWith("in.")), "and the ones he was a companion on");
    assert.ok(!reads(seen, VISITS).some((entry) => entry.params.has("product_manager_hr_id")), "nobody is asked for as a product manager before the lookup names one");
    answer(PRODUCT_MANAGERS);
    assert.equal((await days).length, 7, "and the answer is whole once it arrives");
  });
}

async function nobodyAndAFailure(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    assert.deepEqual(await loadManagerDays([], Promise.resolve([]), TERRITORIES, false, MONTH), []);
    assert.deepEqual(seen.filter((entry) => entry.kind === "read"), [], "no manager, no read");
    await assert.rejects(loadManagerDays(MANAGERS, Promise.reject(new Error("lookup failed")), TERRITORIES, false, MONTH), /lookup failed/);
  });
  for (const table of [VISITS, COMPANIONS, OWN]) {
    await withPostgrestStandIn({ ...database(), failReads: { [table]: { body: { code: "57014", message: "timed out" }, status: 500 } } }, async () => {
      await assert.rejects(loadManagerDays(MANAGERS, Promise.resolve([]), TERRITORIES, false, MONTH), undefined, `${table} failing is an error, never a manager's blank month`);
    });
  }
}

async function plannedCustomersAreReadOnlyWhereTheyAreShown(): Promise<void> {
  const world = database();
  world.tables.phoenix_crm_manager_plans = [{
    id: "P-1", is_test: false, line_code: "x", manager_hr_id: "T-1", manager_seat_id: "DM-1", planner_kind: "dm", status: "approved", week_start: "2026-12-05",
  }];
  world.tables.phoenix_crm_manager_plan_slots = [{ area_name: "Nasr City", half: "AM", id: "S-1", kind: "single_visit", plan_date: "2026-12-07", plan_id: "P-1" }];
  world.tables[PLANNED] = [1, 2].map((n) => ({ customer: { name: `Customer ${n}`, status: "active" }, customer_id: `C-${n}`, id: `PC-${n}`, slot_id: "S-1" }));
  await withPostgrestStandIn(world, async (seen) => {
    const own = await loadPlanPrivateCalendarItems(["T-1"], MONTH.from, MONTH.to);
    assert.ok(own.items.some((item) => item.detailLines?.includes("Customers planned: 2")), "his own private calendar still says how many");
    assert.ok(reads(seen, PLANNED).length > 0);

    seen.length = 0;
    const { entries } = await loadPrivateCalendarEntriesForPhoenixCrm(["T-1"], MONTH.from, MONTH.to);
    assert.deepEqual(entries.filter((entry) => entry.source === "plan").map((entry) => [entry.date, entry.title, entry.time]), [["2026-12-07", "Single visit · Nasr City", "AM"]], "the planned half-day is on Phoenix CRM's calendar");
    assert.deepEqual(reads(seen, PLANNED), [], "and no planned customer is read to count what is never shown");
  });
}

export async function runPhoenixCrmTeamCalendarManagerDaysTests(): Promise<void> {
  await everyVisitAManagerRodeIsOnHisRowOnce();
  await theManagersReadsNeverWaitForTheProductManagers();
  await nobodyAndAFailure();
  await plannedCustomersAreReadOnlyWhereTheyAreShown();
}
