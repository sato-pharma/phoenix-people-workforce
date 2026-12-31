import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createAccessContext, parseRoleStrict } from "../src/lib/auth/permissions.ts";
import { _resetSharedReadCache } from "../src/lib/cache/shared-read.ts";
import type { DoctorCoverageScope } from "../src/lib/crm/doctor-coverage-roles.ts";
import { kpiBoardDiscovery, resolveKpiBoardAgents, URL_MAX_PEOPLE } from "../src/lib/crm/kpi-board-agents.ts";
import { getKpisBoard } from "../src/lib/crm/kpis-board.ts";
import { PEOPLE_CHECKIN_TUPLE_COLUMNS, PEOPLE_PLAN_TUPLE_COLUMNS, PEOPLE_VISIT_TUPLE_COLUMNS, tuplePlacesOf } from "../src/lib/crm/people-rows.ts";
import { fitsOneCompanyVisitStatement, fitsOneStatement, queryCheckins, queryVisits } from "../src/lib/crm/reads.ts";
import { scanPlanEntries, type PlanChunkMemo } from "../src/lib/crm/rep-doctor-lists.ts";
import { invalidateEmployeeDirectoryCache } from "../src/lib/employees/employee-directory.ts";

// 25 Dec 2026, "Fix KPIs". A national sales manager's KPIs page took 17 to 23 s: his line was more people than a
// request address can safely name, so the board read the whole company's month, a day per request (186 requests,
// 108,645 rows for 28 reps). The people are a parameter now and each kind of row is one request. These run the REAL
// doors against a fake database that records every request.
// 31 Dec 2026, "fix the slow team visit frequency answer in Fino": a viewer of EVERY line has nobody to name, so his board
// still read the company a day per request (175 requests, 13.3 s). The company's month is one request a read too.

const FAKE_URL = "http://127.0.0.1:54393";
const VISITS = "crm_visits_unified";
const CHECKINS = "crm_checkins_unified";
const PLANS = "crm_plan_entries_unified";
const IDS_RPC = "rpc/phx_crm_people_ids";
const VISITS_RPC = "rpc/phx_crm_people_visits";
const CHECKINS_RPC = "rpc/phx_crm_people_checkins";
const PLANS_RPC = "rpc/phx_crm_people_plans";
const COMPANY_VISITS_RPC = "rpc/phx_crm_company_visits";
const COMPANY_PLANS_RPC = "rpc/phx_crm_company_plans";
const WINDOW = { from: "2026-12-01", to: "2026-12-31" };
const DAYS = { dateFrom: "2026-12-01", dateTo: "2026-12-24" };

type Asked = { table: string; url: URL; body: Record<string, unknown>; at: number; doneAt?: number };
type Answer = (table: string, body: Record<string, unknown>, url: URL) => unknown;

const missing = (name: string) =>
  new Response(JSON.stringify({ code: "PGRST202", message: `Could not find the function public.${name}` }), { status: 404 });

async function withFakeDatabase<T>(answer: Answer, run: (asked: Asked[]) => Promise<T>, delayOf: (table: string) => number = () => 0): Promise<T> {
  const saved = { fetch: globalThis.fetch, key: process.env.SUPABASE_SERVICE_ROLE_KEY, url: process.env.NEXT_PUBLIC_SUPABASE_URL };
  process.env.NEXT_PUBLIC_SUPABASE_URL = FAKE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";
  const asked: Asked[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.origin, FAKE_URL, "a read must only ever reach the fake database");
    const table = url.pathname.replace("/rest/v1/", "");
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const request: Asked = { at: performance.now(), body, table, url };
    asked.push(request);
    await new Promise((resolve) => setTimeout(resolve, delayOf(table)));
    request.doneAt = performance.now();
    const answered = answer(table, body, url);
    if (answered instanceof Response) return answered;
    return new Response(JSON.stringify(answered ?? []), { headers: { "content-type": "application/json" }, status: 200 });
  }) as typeof fetch;
  try {
    return await run(asked);
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.key;
  }
}

const tuple = (columns: readonly string[], row: Record<string, unknown>) => columns.map((column) => row[column] ?? null);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const visitRow = (n: number, extra: Record<string, unknown> = {}) => ({
  agent_crm_id: 7,
  agent_hr_id: "B-59",
  ampm: "PM",
  contact_crm_id: 501,
  crm_save_date: "2026-12-03T10:00:00",
  crm_visit_id: -n,
  id: uuid(n),
  source: "phoenix",
  speciality: "IM",
  visit_date: "2026-12-03",
  visit_type: 0,
  visit_type_description: "Regular Visit",
  ...extra,
});
const planRow = (id: number, extra: Record<string, unknown> = {}) => ({
  agent_crm_id: 7,
  agent_hr_id: "B-59",
  contact_crm_id: 501,
  contact_name: "Dr Planned And Seen",
  crm_plan_entry_id: id,
  plan_date: "2026-12-03",
  plan_status: 1,
  speciality: "IM",
  ...extra,
});

const LINE = Array.from({ length: 28 }, (_, index) => `B-${200 + index}`);
type PeopleScope = Extract<DoctorCoverageScope, { kind: "agents" }>;
const lineScope: PeopleScope = { kind: "agents", basis: "team", agentHrIds: LINE, label: "Line" };
const of = (asked: readonly Asked[], ...tables: string[]) => asked.filter((request) => tables.includes(request.table));

async function testALineIsNamedInOneRequest() {
  await withFakeDatabase(
    (table) => (table === IDS_RPC ? [101, 205] : []),
    async (asked) => {
      const agents = await kpiBoardDiscovery(new Map())(lineScope, WINDOW);
      assert.deepEqual(agents, { crmIds: [101, 205], hrIds: LINE }, "a whole line is narrowed, never read as the company");
      assert.equal(of(asked, IDS_RPC).length, 1);
      assert.equal(of(asked, VISITS, PLANS).length, 0, "its ids come from one request, never from page walks");
      const { body, url } = of(asked, IDS_RPC)[0];
      assert.deepEqual([body.p_from, body.p_to], [WINDOW.from, WINDOW.to]);
      for (const hrId of LINE) assert.ok((body.p_hr_ids as string[]).includes(hrId) && (body.p_hr_ids as string[]).includes(hrId.toLowerCase()), `${hrId} in every stored spelling`);
      assert.ok((body.p_excluded_crm_ids as number[]).length > 0, "departed agents are left out, as in every visits read");
      assert.equal(url.search, "", "nobody is named in the address, where a long list comes back empty");
    },
  );
}

async function testADatabaseWithoutTheFunctionNamesOnlyATeamInTheAddress() {
  const old: Answer = (table) => (table.startsWith("rpc/phx_crm_people_") ? missing(table) : table === VISITS ? [{ agent_crm_id: 101, id: uuid(1) }] : []);
  await withFakeDatabase(old, async (asked) => {
    assert.equal(await resolveKpiBoardAgents(lineScope, WINDOW), null, "a line reads company-wide there: slower, never an empty answer");
    assert.equal(of(asked, VISITS, PLANS).length, 0, "and its 28 people never go into an address");
  });
  await withFakeDatabase(old, async () => {
    const team: PeopleScope = { ...lineScope, agentHrIds: LINE.slice(0, URL_MAX_PEOPLE) };
    assert.deepEqual(await resolveKpiBoardAgents(team, WINDOW), { crmIds: [101], hrIds: team.agentHrIds }, "a team is still narrowed by the page walks");
  });
  await withFakeDatabase(
    (table) => (table === IDS_RPC ? Array.from({ length: 301 }, (_, i) => i + 1) : []),
    async () => assert.equal(await resolveKpiBoardAgents(lineScope, WINDOW), null, "too many accounts reads company-wide"),
  );
}

async function testTheVisitsDoorAsksOnce() {
  const people = { crmIds: [7, 7], hrIds: ["B-59", " "] };
  const rows = [visitRow(1), visitRow(2, { crm_save_date: "2026-12-03T11:00:00" }), visitRow(3, { contact_crm_id: 502 })];
  await withFakeDatabase(
    (table) => (table === VISITS_RPC ? rows.map((row) => tuple(PEOPLE_VISIT_TUPLE_COLUMNS, row)) : []),
    async (asked) => {
      const read = await queryVisits<Record<string, unknown>>({ ...DAYS, agentCrmOrHrIds: people, collapseDoubleVisits: true, columns: "agent_hr_id, contact_crm_id", inOneStatement: true, visitTypes: [0, -8] });
      assert.deepEqual(read.map((row) => row.id), [uuid(1), uuid(3)], "the same stop saved twice is still one visit, the earliest save");
      assert.ok(!("comment" in read[0]) && !("source" in read[0]), "a caller gets the columns it asked for, as the page walk gave them");
      await queryVisits({ ...DAYS, agentCrmOrHrIds: people, columns: "comment", inOneStatement: true, kpiOnly: true, keepAwaitingValidation: true, reuseRecentWindow: true });
      const calls = of(asked, VISITS_RPC);
      assert.equal(calls.length, 2, "one request a read, however many rows");
      assert.equal(of(asked, VISITS).length, 0);
      const [first, second] = calls.map((request) => request.body);
      assert.deepEqual([first.p_from, first.p_to, first.p_crm_ids], [DAYS.dateFrom, DAYS.dateTo, [7]]);
      assert.ok((first.p_hr_ids as string[]).includes("b-59") && !(first.p_hr_ids as string[]).some((id) => !id.trim()), "every spelling, never a blank one");
      assert.ok((first.p_excluded_crm_ids as number[]).length > 0, "departed agents are left out");
      assert.deepEqual([first.p_visit_types, first.p_kpi_only, first.p_keep_awaiting], [[0, -8], false, false]);
      assert.deepEqual([second.p_visit_types, second.p_kpi_only, second.p_keep_awaiting], [null, true, true], "each reader's own rule on what counts travels with it");
    },
  );

  // What the function cannot answer goes back to the page walk; what it answers wrongly is an error, never "no work".
  const read = (extra: Record<string, unknown>) => queryVisits({ ...DAYS, agentCrmOrHrIds: people, columns: "comment", inOneStatement: true, ...extra });
  await withFakeDatabase(() => [], async (asked) => {
    await read({ doubleOnly: true });
    await read({ includeResignedAgents: true });
    await read({ columns: "raw_payload" });
    await read({ inOneStatement: undefined });
    assert.equal(of(asked, VISITS_RPC).length, 0, "a filter or a column the function does not carry is never dropped in silence");
    assert.equal(of(asked, VISITS).length, 4);
  });
  await withFakeDatabase((table) => (table === VISITS_RPC ? missing(table) : table === VISITS ? [visitRow(1)] : []), async () => assert.equal((await read({})).length, 1, "a database without the function walks its pages"));
  await withFakeDatabase((table) => (table === VISITS_RPC ? { nothing: true } : []), async () => assert.rejects(() => read({}), /not a list/));
  await withFakeDatabase(
    (table) => (table === VISITS_RPC ? new Response(JSON.stringify({ code: "57014", message: "canceling statement" }), { status: 500 }) : []),
    async () => assert.rejects(() => read({}), /canceling statement/),
  );
  assert.equal(fitsOneStatement({ ...DAYS, agentCrmOrHrIds: people, bounds: {}, inOneStatement: true }, "checkins"), false);
  assert.equal(fitsOneStatement({ dateFrom: DAYS.dateFrom, agentCrmOrHrIds: people, inOneStatement: true }, "visits"), false, "an open-ended read is not a window");
}

async function testCheckinsAndPlansAskOnce() {
  const checkin = { agent_crm_id: 7, agent_hr_id: null, check_date: "2026-12-03T08:00:00+00:00", contact_crm_id: 501, id: uuid(9) };
  // Entry 5 is credited to two reps: its id alone is not its key.
  const plans = [planRow(2), planRow(5), planRow(5, { agent_crm_id: null, agent_hr_id: "B-60" })];
  await withFakeDatabase(
    (table) => (table === CHECKINS_RPC ? [tuple(PEOPLE_CHECKIN_TUPLE_COLUMNS, checkin)] : table === PLANS_RPC ? plans.map((row) => tuple(PEOPLE_PLAN_TUPLE_COLUMNS, row)) : []),
    async (asked) => {
      const people = { crmIds: [7], hrIds: ["B-59"] };
      const read = await queryCheckins({ ...DAYS, agentCrmOrHrIds: people, columns: "agent_crm_id, agent_hr_id, contact_crm_id, check_date", inOneStatement: true });
      assert.deepEqual(read, [checkin]);
      const { body } = of(asked, CHECKINS_RPC)[0];
      assert.deepEqual([body.p_from, body.p_to], [`${DAYS.dateFrom}T00:00:00Z`, `${DAYS.dateTo}T23:59:59Z`], "the last day whole, on the stored clock");

      const memo: PlanChunkMemo = new Map();
      const ask = () => scanPlanEntries(WINDOW.from, WINDOW.to, { agentCrmIds: [7], agentHrIds: ["B-59"], inOneStatement: true, memo });
      const first = await ask();
      assert.deepEqual(first.map((row) => [(row as { crm_plan_entry_id?: number }).crm_plan_entry_id, row.agent_hr_id]), [[2, "B-59"], [5, "B-59"], [5, "B-60"]]);
      assert.deepEqual(await ask(), first);
      assert.equal(of(asked, PLANS_RPC).length, 1, "one board reads its plans once");
      assert.equal(of(asked, CHECKINS, PLANS).length, 0);
      assert.deepEqual(await scanPlanEntries(WINDOW.from, WINDOW.to, { agentCrmIds: [], agentHrIds: [" "], inOneStatement: true }), [], "nobody named reads nobody, never everybody");
      assert.equal(of(asked, PLANS_RPC, PLANS).length, 1);
    },
  );
}

/** The board end to end: no page walk of any door, and the reports' visits asked beside the rest. */
async function testABoardOfNamedPeopleNeverWalksADoor() {
  const answer: Answer = (table) => {
    if (table === "rpc/phoenix_crm_started_team_reps") return [{ agent_crm_id: 7, counted_from: "2026-10-01", counted_until: null, hr_id: "B-59" }];
    if (table === "employees") return [{ employment_status: "Active", full_name: "A Rep", hr_id: "B-59", job_title: "Medical Rep", line_name: "Delta" }];
    if (table === IDS_RPC) return [7];
    if (table === VISITS_RPC) return [tuple(PEOPLE_VISIT_TUPLE_COLUMNS, visitRow(1))];
    if (table === PLANS_RPC) return [tuple(PEOPLE_PLAN_TUPLE_COLUMNS, planRow(1))];
    return [];
  };
  invalidateEmployeeDirectoryCache();
  await withFakeDatabase(
    answer,
    async (asked) => {
      const access = createAccessContext({ hrId: "B-59", loginId: "B-59", role: parseRoleStrict("Medical Rep"), source: "dev-header", testPersona: null });
      const board = await getKpisBoard({ access, month: "2026-12", todayIso: "2026-12-25" });
      assert.equal(board.reps.length, 1, `the rep is on his board: ${board.scopeLabel}`);
      assert.equal(board.kpiReports.length, 1, "and his reports are built");
      assert.equal(of(asked, VISITS, CHECKINS, PLANS).length, 0, "no door is walked page by page or day by day");
      assert.equal(of(asked, PLANS_RPC).length, 1, "both halves share one read of the plans");
      const visits = of(asked, VISITS_RPC);
      assert.equal(visits.length, 4, "the doctor lists, the call rate, the Phoenix half and the reports");
      const firstBack = Math.min(...visits.map((request) => request.doneAt ?? Number.POSITIVE_INFINITY));
      const reports = visits.filter((request) => request.body.p_kpi_only === true && request.body.p_keep_awaiting === false);
      assert.equal(reports.length, 2);
      for (const request of reports) assert.ok(request.at < firstBack, "the reports' visits leave beside the others, never after they are counted");
    },
    (table) => (table === VISITS_RPC ? 60 : 0),
  );
}

async function testTheVisitsDoorAsksOnceForTheCompany() {
  const rows = [visitRow(1), visitRow(2, { crm_save_date: "2026-12-03T11:00:00" }), visitRow(3, { agent_crm_id: null, agent_hr_id: "B-60" })];
  const answer: Answer = (table) => (table === COMPANY_VISITS_RPC ? rows.map((row) => tuple(PEOPLE_VISIT_TUPLE_COLUMNS, row)) : []);
  const board = { ...DAYS, collapseDoubleVisits: true, columns: "agent_hr_id, contact_crm_id", inOneStatement: true };
  _resetSharedReadCache();
  await withFakeDatabase(answer, async (asked) => {
    const read = await queryVisits<Record<string, unknown>>({ ...board, kpiOnly: true, reuseRecentWindow: true });
    assert.deepEqual(read.map((row) => row.id), [uuid(1), uuid(3)], "the same stop saved twice is still one visit, the earliest save");
    assert.ok(!("comment" in read[0]) && !("source" in read[0]), "a caller gets the columns it asked for, as the day walk gave them");
    const [{ body }] = of(asked, COMPANY_VISITS_RPC);
    assert.deepEqual(
      [body.p_from, body.p_to, body.p_visit_types, body.p_kpi_only, body.p_keep_awaiting],
      [DAYS.dateFrom, DAYS.dateTo, null, true, false],
      "the reader's own rule on what counts travels with it",
    );
    assert.ok((body.p_excluded_crm_ids as number[]).length > 0, "departed agents are left out");

    read[0].agent_hr_id = "changed";
    const again = await queryVisits<Record<string, unknown>>({ ...board, kpiOnly: true, reuseRecentWindow: true });
    assert.deepEqual([of(asked, COMPANY_VISITS_RPC).length, again[0].agent_hr_id], [1, "B-59"], "a second display board inside the minute takes the copy, never another caller's changes");
    await queryVisits({ ...board, kpiOnly: true, keepAwaitingValidation: true, reuseRecentWindow: true });
    await queryVisits({ ...board, reuseRecentWindow: true, visitTypes: [0, -8] });
    await queryVisits({ ...board, kpiOnly: true });
    const calls = of(asked, COMPANY_VISITS_RPC).map((request) => request.body);
    assert.equal(calls.length, 4, "another rule is its own read, and a caller that did not opt in reads live");
    assert.equal(calls[1].p_keep_awaiting, true);
    assert.deepEqual(calls[2].p_visit_types, [0, -8]);
    assert.equal(of(asked, VISITS).length, 0, "no day is walked");
  });

  // What the function cannot answer goes back to the day walk; what it answers wrongly is an error, never "no work".
  const read = (extra: Record<string, unknown>) => queryVisits({ ...DAYS, columns: "comment", inOneStatement: true, ...extra });
  await withFakeDatabase(() => [], async (asked) => {
    for (const extra of [{ includeResignedAgents: true }, { visitDates: ["2026-12-03"] }, { doubleHrIds: ["B-59"] }, { columns: "raw_payload" }, { inOneStatement: undefined }, { dateFrom: "2026-10-01" }])
      await read(extra);
    assert.equal(of(asked, COMPANY_VISITS_RPC).length, 0, "a filter, a column or a long window the function should not carry is never sent to it");
    assert.ok(of(asked, VISITS).length >= 6);
  });
  await withFakeDatabase((table) => (table === COMPANY_VISITS_RPC ? missing(table) : table === VISITS ? [visitRow(1)] : []), async () => assert.equal((await read({})).length, 1, "a database without the function walks its days"));
  await withFakeDatabase((table) => (table === COMPANY_VISITS_RPC ? { nothing: true } : []), async () => assert.rejects(() => read({}), /not a list/));
  await withFakeDatabase(
    (table) => (table === COMPANY_VISITS_RPC ? new Response(JSON.stringify({ code: "57014", message: "canceling statement" }), { status: 500 }) : []),
    async () => assert.rejects(() => read({}), /canceling statement/),
  );
  assert.equal(fitsOneCompanyVisitStatement({ ...DAYS, inOneStatement: true, agentCrmOrHrIds: { crmIds: [7] } }), false, "named people have a function of their own");
  assert.equal(fitsOneCompanyVisitStatement({ dateFrom: DAYS.dateFrom, inOneStatement: true }), false, "an open-ended read is not a window");
  assert.equal(fitsOneCompanyVisitStatement({ dateFrom: "2026-10-31", dateTo: "2026-12-31", inOneStatement: true }), true, "two months come in one answer");
  assert.equal(fitsOneCompanyVisitStatement({ dateFrom: "2026-01-01", dateTo: "2026-12-31", inOneStatement: true }), false, "RED a year in one answer freezes the web server while it is taken apart");
}

async function testTheCompanysPlansAskOnce() {
  const plans = [planRow(2), planRow(5), planRow(5, { agent_crm_id: null, agent_hr_id: "B-60" })];
  const entries = (rows: readonly unknown[]) => rows.map((row) => [(row as { crm_plan_entry_id: number }).crm_plan_entry_id, (row as { agent_hr_id: string }).agent_hr_id]);
  const wanted = [[2, "B-59"], [5, "B-59"], [5, "B-60"]];
  _resetSharedReadCache();
  await withFakeDatabase(
    (table) => (table === COMPANY_PLANS_RPC ? plans.map((row) => tuple(PEOPLE_PLAN_TUPLE_COLUMNS, row)) : []),
    async (asked) => {
      const share = { inOneStatement: true, reuseRecentWindow: true };
      assert.deepEqual(entries(await scanPlanEntries(WINDOW.from, WINDOW.to, share)), wanted, "both reps of one entry");
      assert.deepEqual(entries(await scanPlanEntries(WINDOW.from, WINDOW.to, share)), wanted);
      assert.equal(of(asked, COMPANY_PLANS_RPC).length, 1, "one copy a minute");
      assert.deepEqual(of(asked, COMPANY_PLANS_RPC)[0].body, { p_from: WINDOW.from, p_to: WINDOW.to });
      await scanPlanEntries(WINDOW.from, WINDOW.to, { inOneStatement: true });
      assert.equal(of(asked, COMPANY_PLANS_RPC).length, 2, "a caller that did not opt in reads live");
      assert.equal(of(asked, PLANS).length, 0, "no day is walked");
      await scanPlanEntries("2026-01-01", WINDOW.to, { inOneStatement: true });
      await scanPlanEntries(WINDOW.from, WINDOW.to);
      assert.equal(of(asked, COMPANY_PLANS_RPC).length, 2, "a long window, or a caller that did not ask for one answer, walks its days");
      assert.ok(of(asked, PLANS).length >= 2);
    },
  );
  _resetSharedReadCache();
  await withFakeDatabase(
    (table) => (table === COMPANY_PLANS_RPC ? missing(table) : table === PLANS ? [planRow(2)] : []),
    async () => assert.deepEqual(entries(await scanPlanEntries(WINDOW.from, WINDOW.to, { inOneStatement: true })), [[2, "B-59"]], "a database without the function walks its days"),
  );
}

/** The board of somebody who sees every line, end to end: what the Marketing Manager's question in Fino stands on. */
async function testACompanyBoardNeverWalksADoorAndItsHalvesRunTogether() {
  const answer: Answer = (table) => {
    if (table === "rpc/phoenix_crm_started_team_reps") return [{ agent_crm_id: 7, counted_from: "2026-10-01", counted_until: null, hr_id: "B-59" }];
    if (table === "employees") return [{ employment_status: "Active", full_name: "A Rep", hr_id: "B-59", job_title: "Medical Rep", line_name: "Delta" }];
    if (table === COMPANY_VISITS_RPC) return [tuple(PEOPLE_VISIT_TUPLE_COLUMNS, visitRow(1))];
    if (table === COMPANY_PLANS_RPC) return [tuple(PEOPLE_PLAN_TUPLE_COLUMNS, planRow(1))];
    return [];
  };
  invalidateEmployeeDirectoryCache();
  _resetSharedReadCache();
  await withFakeDatabase(
    answer,
    async (asked) => {
      const access = createAccessContext({ hrId: "B-1", loginId: "B-1", role: parseRoleStrict("Super Admin"), source: "dev-header", testPersona: null });
      const board = await getKpisBoard({ access, month: "2026-12", todayIso: "2026-12-25" });
      assert.deepEqual([board.reps.length, board.kpiReports.length], [1, 1], `the rep is on the company's board with his reports: ${board.scopeLabel}`);
      assert.equal(of(asked, VISITS, PLANS).length, 0, "no door is walked day by day");
      assert.equal(of(asked, COMPANY_PLANS_RPC).length, 1, "both halves share one read of the plans");
      const visits = of(asked, COMPANY_VISITS_RPC);
      assert.equal(visits.length, 3, "the doctor lists, the call rate, and one read for the Phoenix half and the reports");
      const firstBack = Math.min(...visits.map((request) => request.doneAt ?? Number.POSITIVE_INFINITY));
      for (const request of visits) assert.ok(request.at < firstBack, "RED one visits read waits for another again");
      // The closed list periods are read by the Phoenix half alone, so this is that half's own clock.
      const phoenixHalf = of(asked, "crm_contact_assignments");
      assert.ok(phoenixHalf.length > 0 && phoenixHalf[0].at < firstBack, "RED THE PHOENIX HALF WAITS FOR THE FIRST HALF AGAIN: 13 s for the Marketing Manager's answer in Fino");
    },
    (table) => (table === COMPANY_VISITS_RPC ? 200 : 0),
  );
}

/** The tuple's order lives in two files, and the doors' filters in two languages. */
function testTheMigrationAndTheReaderAgree() {
  const sql = readFileSync("supabase/migrations/20261225133444_phx_crm_people_reads_in_one_statement.sql", "utf8");
  const columnsOf = (name: string) => {
    const body = sql.split(`function public.${name}(`)[1].split("$$;")[0];
    return body.split("jsonb_build_array(")[1].split(")")[0].split(",").map((part) => part.trim().replace(/^\w\./, ""));
  };
  assert.deepEqual(columnsOf("phx_crm_people_visits"), [...PEOPLE_VISIT_TUPLE_COLUMNS]);
  assert.deepEqual(columnsOf("phx_crm_people_checkins"), [...PEOPLE_CHECKIN_TUPLE_COLUMNS]);
  assert.deepEqual(columnsOf("phx_crm_people_plans"), [...PEOPLE_PLAN_TUPLE_COLUMNS]);
  const visits = sql.split("function public.phx_crm_people_visits(")[1].split("$$;")[0];
  assert.match(visits, /v\.raw_payload is not null and v\.agent_crm_id = any \(p_crm_ids\)/, "the CRM-id arm is split on raw_payload, as the door splits it");
  assert.match(visits, /v\.counts_in_kpi and \(p_keep_awaiting or v\.phoenix_customer_validated is not false\)/, "a visit waiting for validation counts in no KPI");
  assert.equal((sql.match(/not \(\w\.exclusion_crm_id = any \(p_excluded_crm_ids\)\)/g) ?? []).length, 3, "both visit reads and the check-ins leave departed agents out");
  assert.equal((sql.match(/revoke execute on function public\.phx_crm_people_\w+\([^)]*\) from public, anon, authenticated;/g) ?? []).length, 4);

  // The company's two answer the same tuples under the same rules, with nobody named.
  const company = readFileSync("supabase/migrations/20261231102849_phx_crm_company_reads_in_one_statement.sql", "utf8");
  const bodyOf = (text: string, name: string) => text.split(`function public.${name}(`)[1].split("$$;")[0].replace(/\s+/g, " ");
  const tupleOf = (text: string, name: string) => bodyOf(text, name).split("jsonb_build_array(")[1].split(")")[0].replace(/\b\w\./g, "").trim();
  assert.equal(tupleOf(company, "phx_crm_company_visits"), tupleOf(sql, "phx_crm_people_visits"));
  assert.equal(tupleOf(company, "phx_crm_company_plans"), tupleOf(sql, "phx_crm_people_plans"));
  const companyVisits = bodyOf(company, "phx_crm_company_visits");
  assert.match(companyVisits, /not \(v\.exclusion_crm_id = any \(p_excluded_crm_ids\)\)/, "departed agents are left out");
  assert.match(companyVisits, /not p_kpi_only or \(v\.counts_in_kpi and \(p_keep_awaiting or v\.phoenix_customer_validated is not false\)\)/, "a visit waiting for validation counts in no KPI");
  assert.match(companyVisits, /order by v\.id/, "in the door's order");
  assert.match(bodyOf(company, "phx_crm_company_plans"), /order by e\.crm_plan_entry_id, e\.plan_date, e\.agent_hr_id nulls last/, "in entry order");
  assert.equal((company.match(/revoke execute on function public\.phx_crm_company_\w+\([^)]*\) from public, anon, authenticated;/g) ?? []).length, 2);

  assert.deepEqual(tuplePlacesOf("agent_hr_id, id", PEOPLE_VISIT_TUPLE_COLUMNS), [["agent_hr_id", 2], ["id", 0]]);
  assert.equal(tuplePlacesOf("agent_hr_id, raw_payload", PEOPLE_VISIT_TUPLE_COLUMNS), null);
  assert.equal(tuplePlacesOf("*", PEOPLE_VISIT_TUPLE_COLUMNS), null);
}

export async function runKpiLineInOneReadTests() {
  testTheMigrationAndTheReaderAgree();
  await testALineIsNamedInOneRequest();
  await testADatabaseWithoutTheFunctionNamesOnlyATeamInTheAddress();
  await testTheVisitsDoorAsksOnce();
  await testCheckinsAndPlansAskOnce();
  await testABoardOfNamedPeopleNeverWalksADoor();
  await testTheVisitsDoorAsksOnceForTheCompany();
  await testTheCompanysPlansAskOnce();
  await testACompanyBoardNeverWalksADoorAndItsHalvesRunTogether();
  console.log("kpi line in one read: OK");
}
