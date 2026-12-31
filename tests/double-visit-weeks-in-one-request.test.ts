import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { createAccessContext, parseRoleStrict } from "../src/lib/auth/permissions.ts";
import { _resetSharedReadCache } from "../src/lib/cache/shared-read.ts";
import { cairoTodayIso } from "../src/lib/crm/dates.ts";
import { DOUBLE_VISIT_TUPLE_COLUMNS } from "../src/lib/crm/people-rows.ts";
import { fitsOneDoubleVisitStatement, getDoubleVisitRows } from "../src/lib/crm/reads.ts";
import { getDoubleVisitPortalFocus, getLiveDoubleVisitRows, settledWeekStretches } from "../src/lib/double-visit-analytics/service.ts";
import { getPortalHomeSnapshot } from "../src/lib/employee-portal/home-snapshot.ts";
import { invalidateEmployeeDirectoryCache } from "../src/lib/employees/employee-directory.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Training Manager". The page waited for its double-visit panel, and the panel asked the database for
// about 24 weeks of the year one request each, four at a time: 2.4 of its 3.1 s. The weeks come back together now, from
// one function, and the page draws without the panel. These run the REAL door, panel and snapshot.

const ROWS = "phx_crm_double_visit_rows";
const VISITS = "crm_visits_unified";
const FILE = "supabase/migrations/20261225165123_phx_crm_double_visit_rows_in_one_statement.sql";
const VIEWER = "T-0001";
const REP = "T-0002";

const dayBefore = (days: number) => new Date(Date.parse(`${cairoTodayIso()}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const visit = (n: number, day: string, extra: Row = {}): Row => ({
  agent_crm_id: 7,
  agent_hr_id: REP,
  agent_name: "Rep Two ( Area / Line )",
  ampm: "PM",
  companion_hr_ids: null,
  contact_crm_id: 500 + n,
  contact_name: null,
  counts_in_kpi: true,
  crm_save_date: `${day}T10:00:00+00:00`,
  crm_visit_id: n,
  customer_name: null,
  double_crm_id: 9,
  double_hr_id: VIEWER,
  double_name: "Viewer",
  double2_crm_id: null,
  double2_hr_id: null,
  double2_name: null,
  exclusion_crm_id: 7,
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  phoenix_customer_validated: null,
  source: "ireports360",
  speciality: "IM",
  visit_date: day,
  visit_type: 0,
  visit_type_description: "Regular",
  ...extra,
});
const tuple = (row: Row) => DOUBLE_VISIT_TUPLE_COLUMNS.map((column) => row[column] ?? null);

const database = (visits: Row[], answer?: () => unknown): StandIn => ({
  rpc: {
    [ROWS]: ({ p_from, p_to }) =>
      answer ? answer() : { body: visits.filter((row) => String(row.visit_date) >= String(p_from) && String(row.visit_date) <= String(p_to)).map(tuple), status: 200 },
  },
  tables: {
    [VISITS]: visits,
    employees: [
      { employment_status: "active", full_name: "Viewer One", hr_id: VIEWER, is_active: true, job_title: "Training Manager" },
      { employment_status: "active", full_name: "Rep Two", hr_id: REP, is_active: true, job_title: "Medical Representative" },
    ],
  },
  unknownRpc: () => ({ body: [], status: 200 }),
});
const pageReads = (seen: Seen[]) => seen.filter((entry) => entry.table === VISITS);

const WINDOW = { dateFrom: "2026-03-02", dateTo: "2026-05-31" };
const read = (extra: Row = {}) => getDoubleVisitRows<Row>({ ...WINDOW, columns: "id, visit_date, agent_hr_id", inOneStatement: true, kpiOnly: true, ...extra });

async function theDoorAsksOnce() {
  const rows = [visit(1, "2026-03-03"), visit(2, "2026-03-03", { contact_crm_id: 501, crm_save_date: "2026-03-03T10:05:00+00:00" }), visit(3, "2026-05-30")];
  await withPostgrestStandIn(database(rows), async (seen) => {
    const answered = await read();
    assert.deepEqual(answered.map((row) => row.id), [rows[0].id, rows[2].id], "RED the same stop saved twice is still one visit, the earliest save");
    assert.equal(rpcCalls(seen, ROWS).length, 1, "RED thirteen weeks are one request");
    assert.equal(pageReads(seen).length, 0, "RED and no page is walked");
    const body = rpcCalls(seen, ROWS)[0].body as Row;
    assert.deepEqual([body.p_from, body.p_to, body.p_visit_types, body.p_kpi_only], [WINDOW.dateFrom, WINDOW.dateTo, [0, -8], true]);
    assert.ok((body.p_excluded_crm_ids as number[]).length > 0, "RED departed agents are left out, as in every visits read");
    await read({ kpiOnly: undefined });
    assert.equal((rpcCalls(seen, ROWS)[1].body as Row).p_kpi_only, false, "a reader's own rule on what counts travels with it");
  });

  // What the function does not carry goes to the page walk, never dropped in silence.
  await withPostgrestStandIn(database(rows), async (seen) => {
    for (const extra of [{ includeResignedAgents: true }, { visitDates: ["2026-03-03"] }, { doubleHrIds: [VIEWER] }, { participantHrIds: [VIEWER] }, { columns: "id, objection" }, { inOneStatement: undefined }]) {
      const before = pageReads(seen).length;
      await read(extra);
      assert.ok(pageReads(seen).length > before, `RED ${JSON.stringify(extra)} reads the pages`);
    }
    assert.equal(rpcCalls(seen, ROWS).length, 0);
  });
  assert.equal(fitsOneDoubleVisitStatement({ ...WINDOW, inOneStatement: true, visitTypes: [0] }), false, "RED a read of every visit is not a read of double visits");
  assert.equal(fitsOneDoubleVisitStatement({ dateFrom: WINDOW.dateFrom, doubleOnly: true, inOneStatement: true, visitTypes: [0] }), false, "an open-ended read is not a window");

  // A database without the function walks its pages; a failed or broken answer is an error, never "nobody visited".
  await withPostgrestStandIn(database(rows, () => ({ body: { code: "PGRST202", message: `Could not find the function public.${ROWS}` }, status: 404 })), async () => {
    assert.equal((await read()).length, 2, "RED the pages answer where the function is missing");
  });
  await withPostgrestStandIn(database(rows, () => ({ body: { code: "57014", message: "canceling statement" }, status: 500 })), async () => assert.rejects(read(), /canceling statement/, "RED"));
  await withPostgrestStandIn(database(rows, () => ({ body: { nothing: true }, status: 200 })), async () => assert.rejects(read(), /not a list/, "RED"));
}

/**
 * One visit in every week since the panel's window opened, whatever today is. Forty weeks back from today stopped
 * reaching the first quarter on 29 Dec 2026: a quarter with no visit at all is never kept, so it was asked for again.
 */
const WINDOW_OPENS = "2026-01-01";
const WEEKS_OPEN = Math.ceil((Date.parse(`${cairoTodayIso()}T00:00:00Z`) - Date.parse(`${WINDOW_OPENS}T00:00:00Z`)) / (7 * 86_400_000));
const YEAR = Array.from({ length: WEEKS_OPEN }, (_, at) => visit(at + 1, dayBefore(at * 7 + 1))).filter((row) => String(row.visit_date) >= WINDOW_OPENS);
const viewer = createAccessContext({ hrId: VIEWER, loginId: VIEWER, role: parseRoleStrict("Training Manager"), source: "dev-header", testPersona: null });

async function thePanelReadsItsWeeksTogether() {
  const open = async (answer?: () => unknown) => {
    _resetSharedReadCache();
    invalidateEmployeeDirectoryCache();
    let opened = { again: -1, first: -1, focus: null as Awaited<ReturnType<typeof getDoubleVisitPortalFocus>> };
    await withPostgrestStandIn(database(YEAR, answer), async (seen) => {
      const focus = await getDoubleVisitPortalFocus(viewer);
      const first = rpcCalls(seen, ROWS).length;
      await getDoubleVisitPortalFocus(viewer);
      opened = { again: rpcCalls(seen, ROWS).length - first, first, focus };
    });
    return opened;
  };
  const together = await open();
  const mondays = [...new Set(YEAR.map((row) => String(row.visit_date)).filter((day) => day < dayBefore(14)))];
  assert.ok(together.first > 0 && together.first <= settledWeekStretches(mondays).length + 1, `RED ${YEAR.length} weeks are ${together.first} requests, a quarter each`);
  assert.equal(together.again, 0, "RED and the next open inside the hour asks for none of them");
  assert.equal(together.focus?.trend.reduce((sum, month) => sum + month.count, 0), YEAR.length, "RED every week's visit is counted once");
  const byPages = await open(() => ({ body: { code: "PGRST202", message: `Could not find the function public.${ROWS}` }, status: 404 }));
  assert.deepEqual(together.focus, byPages.focus, "RED the panel is the one the page walk gives");

  // Only the panel's shared weeks: the report, the calendars and the scoring engine read the door as they did.
  await withPostgrestStandIn(database(YEAR), async (seen) => {
    await getLiveDoubleVisitRows(dayBefore(90), dayBefore(30), []);
    assert.equal(rpcCalls(seen, ROWS).length, 0);
  });
}

async function thePageDoesNotWaitForThePanel() {
  _resetSharedReadCache();
  invalidateEmployeeDirectoryCache();
  await withPostgrestStandIn(database(YEAR), async (seen) => {
    const page = await getPortalHomeSnapshot(viewer, { streamDvFocus: true });
    assert.equal(page.dvFocus, null, "RED the page holds no finished panel");
    assert.ok(page.dvFocusCard, "RED the panel is handed over still running");
    assert.equal((await page.dvFocusCard)?.trend.reduce((sum, month) => sum + month.count, 0), YEAR.length, "and is the whole panel");
    const whole = await getPortalHomeSnapshot(viewer);
    assert.ok(whole.dvFocus && !whole.dvFocusCard, "the JSON home route still gets it whole");
    // The Training Manager's landing never draws it, so it is not read there.
    _resetSharedReadCache();
    const before = rpcCalls(seen, ROWS).length;
    const landing = await getPortalHomeSnapshot(viewer, { landing: true, streamDvFocus: true });
    assert.equal(await landing.dvFocusCard, null);
    assert.equal(rpcCalls(seen, ROWS).length, before, "RED the landing reads no panel it does not draw");
  });
}

/** The tuple's order lives in two files, and the door's filters in two languages. */
function theMigrationAndTheReaderAgree() {
  const sql = readFileSync(FILE, "utf8");
  const body = sql.split("$$")[1];
  assert.deepEqual(body.split("json_build_array(")[1].split(")")[0].split(",").map((part) => part.trim().replace(/^v\./, "")), [...DOUBLE_VISIT_TUPLE_COLUMNS], "RED the function sends its columns in the reader's order");
  for (const filter of [
    /v\.visit_date between p_from and p_to/,
    /v\.visit_type = any \(p_visit_types\)/,
    /not \(v\.exclusion_crm_id = any \(p_excluded_crm_ids\)\)/,
    /not p_kpi_only or \(v\.counts_in_kpi and v\.phoenix_customer_validated is not false\)/,
    /\(v\.source = 'phoenix' and v\.double_hr_id is not null\)\s+or \(v\.source <> 'phoenix' and v\.double_crm_id is not null and v\.double_crm_id <> 0\)/,
    /order by v\.id/,
  ]) assert.match(body, filter, `RED the door's own filter: ${filter}`);
  assert.match(sql, /revoke execute on function public\.phx_crm_double_visit_rows\([^)]*\) from public, anon, authenticated;/);
}

export async function runDoubleVisitWeeksInOneRequestTests() {
  theMigrationAndTheReaderAgree();
  await theDoorAsksOnce();
  await thePanelReadsItsWeeksTogether();
  await thePageDoesNotWaitForThePanel();
  _resetSharedReadCache();
  invalidateEmployeeDirectoryCache();
}
