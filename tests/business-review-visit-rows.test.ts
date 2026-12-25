import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadVisitFacts } from "../src/lib/business-review/sources/visits.ts";
import { isDegraded } from "../src/lib/cache/serve-uncached.ts";
import { companyVisitFromTuple, readCompanyVisitRows, type CompanyVisitTuple } from "../src/lib/crm/company-visit-rows.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Business Review". The review read every visit of its window a day per request: 155 requests for July
// to November. It now asks one function once a month. These run the REAL count on the shared stand-in, both ways: the
// figures must be the very figures the day-by-day read gives.

const MIGRATION = "supabase/migrations/20261225131119_phx_crm_visit_rows_in_one_statement.sql";
const RPC = "phx_crm_visit_rows";
const VIEW = "crm_visits_unified";
const WINDOW = { from: "2026-07", label: "Jul – Sep 2026", periods: ["2026-07", "2026-08", "2026-09"], to: "2026-09" };
const COLUMNS = [
  "agent_crm_id", "agent_hr_id", "agent_name", "ampm", "contact_crm_id", "crm_save_date", "crm_visit_id", "double_crm_id", "double_hr_id",
  "double_name", "double2_hr_id", "double2_name", "is_unplanned", "speciality", "visit_date", "visit_type",
];

const readsOf = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table && entry.kind === "read");

let number = 0;
const visit = (day: string, fields: Row = {}): Row => {
  number += 1;
  return {
    agent_crm_id: 101, agent_hr_id: "T-1", agent_name: "Test Person 1", ampm: "PM", comment: "only a -30 may show this", contact_crm_id: 5000 + number,
    crm_save_date: `2026-${day}T10:00:00+00:00`, crm_visit_id: number, double_crm_id: null, double_hr_id: null, double_name: null, double2_hr_id: null,
    double2_name: null, exclusion_crm_id: 101, id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`, is_unplanned: null, source: "ireports360",
    speciality: "Cardiology", visit_date: `2026-${day}`, visit_type: 0, ...fields,
  };
};

const VISITS: Row[] = [
  visit("07-01"), visit("07-31", { ampm: "AM", speciality: "Surgery" }), visit("08-01", { speciality: "Pharmacy" }),
  // The same stop saved twice is one visit.
  visit("08-05", { contact_crm_id: 77 }), visit("08-05", { contact_crm_id: 77, crm_save_date: "2026-08-05T11:00:00+00:00" }),
  // A departed agent (one of the CRM's own list) still made his visits, and his manager still rode along.
  visit("08-09", { agent_crm_id: 832, agent_hr_id: null, agent_name: "Test Leaver", double_crm_id: 102, double_hr_id: "T-2", double_name: "Test Person 2", exclusion_crm_id: 832 }),
  visit("09-02", { double_crm_id: 102, double_hr_id: "T-2", double_name: "Test Person 2", double2_hr_id: "T-3", double2_name: "Test Person 3" }),
  visit("09-03", { is_unplanned: true }), visit("09-04", { contact_crm_id: null, visit_type: -4 }),
  // An unlabelled field visit names no customer: only its comment says it was a pharmacy.
  visit("09-30", { ampm: "AM", comment: "Pharmacy visit", contact_crm_id: null, speciality: null, visit_type: -30 }),
  // Outside the window on both sides.
  visit("06-30"), visit("10-01"),
];

const tupleOf = (row: Row) => [...COLUMNS.map((column) => row[column]), row.visit_type === -30 ? row.comment : null] as CompanyVisitTuple;
/** The function as the migration writes it: the view's rows of these days, in id order. */
const asTheFunction = (args: Record<string, unknown>) =>
  VISITS.filter((row) => String(row.visit_date) >= String(args.p_from) && String(row.visit_date) <= String(args.p_to)).map(tupleOf);
const database = (rpc: StandIn["rpc"]): StandIn => ({ rpc, tables: { [VIEW]: VISITS } });
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => (item instanceof Set ? [...item].sort() : item instanceof Map ? [...item].sort() : item)));

async function theFiguresAreTheDoorsOwn(): Promise<void> {
  let door: Awaited<ReturnType<typeof loadVisitFacts>> | null = null;
  await withPostgrestStandIn(database({}), async (seen) => {
    door = await loadVisitFacts(WINDOW);
    assert.ok(readsOf(seen, VIEW).length > 0, "a database without the function is still read through the door");
  });
  await withPostgrestStandIn(database({ [RPC]: asTheFunction }), async (seen) => {
    const facts = await loadVisitFacts(WINDOW);
    assert.deepEqual(plain(facts), plain(door), "every figure is the day-by-day read's own");
    assert.deepEqual(
      rpcCalls(seen, RPC).map((call) => call.body),
      [{ p_from: "2026-07-01", p_to: "2026-07-31" }, { p_from: "2026-08-01", p_to: "2026-08-31" }, { p_from: "2026-09-01", p_to: "2026-09-30" }],
      "one request a month, each month whole",
    );
    assert.deepEqual(readsOf(seen, VIEW), [], "and the visits are not read again");

    // The comparison above is not of empty figures.
    assert.deepEqual([facts.totalRows, facts.collapsedRows, facts.excludedAgentRows, facts.unattributableRows], [9, 1, 1, 1]);
    assert.deepEqual(facts.periodsWithData, WINDOW.periods);
    const september = facts.agents.find((agent) => agent.period === "2026-09" && agent.agentHrId === "T-1");
    assert.equal(september?.campaignVisits, 1, "an unplanned visit is known by its mark");
    assert.equal(september?.adminRows, 1, "a leave day is no visit");
    assert.deepEqual([september?.visitSplit.am, september?.visitSplit.pm, september?.visitSplit.pharmacies], [0, 2, 1], "the unlabelled visit's comment makes it a pharmacy");
    assert.deepEqual(facts.managers.map((manager) => `${manager.period} ${manager.managerHrId} ${manager.rides}`).sort(), ["2026-08 T-2 1", "2026-09 T-2 1", "2026-09 T-3 1"], "both partners, a leaver's visit included");
  });
}

async function aMonthThatFailsIsNeverLeftOut(): Promise<void> {
  const failing: Array<[string, NonNullable<StandIn["rpc"]>[string]]> = [
    ["an error", (args) => (args.p_from === "2026-08-01" ? { body: { code: "57014", details: null, hint: null, message: "statement timeout" }, status: 500 } : asTheFunction(args))],
    ["an answer that is no list", (args) => (args.p_from === "2026-08-01" ? { body: { rows: 0 }, status: 200 } : asTheFunction(args))],
  ];
  for (const [why, answer] of failing) {
    await withPostgrestStandIn(database({ [RPC]: answer }), async () => {
      await assert.rejects(readCompanyVisitRows(WINDOW.periods), /2026-08/, `${why}: the month is named`);
      const facts = await loadVisitFacts(WINDOW);
      assert.ok(isDegraded(facts) && facts.agents.length === 0, `${why}: the review says it has no visits, never two months out of three`);
    });
  }
}

function theFunctionHandsOverTheViewsRows(): void {
  const row = companyVisitFromTuple(tupleOf(VISITS[6])) as unknown as Row;
  assert.deepEqual(row, { ...Object.fromEntries(COLUMNS.map((column) => [column, VISITS[6][column]])), comment: null }, "every field lands under its own name");

  const sql = readFileSync(MIGRATION, "utf8").replace(/\r\n/g, "\n");
  const block = sql.slice(sql.indexOf(`create or replace function public.${RPC}(`), sql.indexOf("$$;"));
  const order = block.slice(block.indexOf("jsonb_build_array("), block.indexOf("case when")).match(/v\.\w+/g)?.map((name) => name.slice(2));
  assert.deepEqual(order, COLUMNS, "the function's order is the reader's order");
  assert.match(block, /case when v\.visit_type = -30 then v\.comment end\n\s*\)\n\s*order by v\.id/, "the one comment the count needs, and the door's order");
  assert.match(block, /from public\.crm_visits_unified v\n\s*where v\.visit_date between p_from and p_to;/, "the view's own rows, none decided out here");
  assert.match(block, /\nreturns jsonb\nlanguage sql\nstable\nsecurity definer\nset search_path to 'public'\n/);
  assert.ok(sql.includes(`revoke execute on function public.${RPC}(date, date) from public, anon, authenticated;`), "no browser role may call it");
  assert.ok(sql.includes(`grant execute on function public.${RPC}(date, date) to service_role;`));
}

export async function runBusinessReviewVisitRowsTests(): Promise<void> {
  await theFiguresAreTheDoorsOwn();
  await aMonthThatFailsIsNeverLeftOut();
  theFunctionHandsOverTheViewsRows();
}
