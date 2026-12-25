import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { createAccessContext, parseRoleStrict } from "../src/lib/auth/permissions.ts";
import { kpiBoardDiscovery } from "../src/lib/crm/kpi-board-agents.ts";
import { getKpisBoard } from "../src/lib/crm/kpis-board.ts";
import { PHOENIX_VISIT_DETAIL_COLUMNS } from "../src/lib/crm/phoenix-visit-detail.ts";
import { scanPlanEntries, type PlanChunkMemo } from "../src/lib/crm/rep-doctor-lists.ts";
import { getDoubleVisitPortalFocus, getLiveDoubleVisitRows } from "../src/lib/double-visit-analytics/service.ts";
import { CARDS_WAIT_FOR_FRAME_MS, createFrameGate, startAfter } from "../src/lib/employee-portal/frame-first.ts";
import { getPortalHomeSnapshot, timedCard } from "../src/lib/employee-portal/home-snapshot.ts";
import { invalidateEmployeeDirectoryCache } from "../src/lib/employees/employee-directory.ts";
import { drainTimings } from "../src/lib/observability/timings.ts";
import { managerPlanAdherence } from "../src/lib/phoenix-crm/server/manager-plan-readers.ts";
import { computeManagerReports } from "../src/lib/phoenix-crm/server/manager-plan-report.ts";
import { listMyUpcomingInterviewsFor } from "../src/lib/recruitment/interview-calendar.ts";
import { invalidateHolidayOverrideCache, listHolidayOverridesOverlappingRange } from "../src/lib/vacation/holiday-override-store.ts";
import { stripComments } from "./support/comment-strip.ts";

// 2 Nov 2026, "fix the portal home slow opens". 95 of the morning's 130 landing opens were medical reps,
// and the last thing on a rep's landing was his KPI tile: it read his month's plan rows SIX times, one
// after the other, because its discovery, its doctor lists and its Phoenix half each asked again and the
// Phoenix half only started once the rest had come back. The interview card waited on three more reads in
// turn to learn the calendar level of a rep with no interview. A manager's double-visit panel pulled 11 MB
// for the Phoenix field set it never prints. These run the REAL readers against a fake database that counts
// every request, so the count itself is what is pinned.

const FAKE_URL = "http://127.0.0.1:54397";
const PLANS = "crm_plan_entries_unified";
const VISITS = "crm_visits_unified";
const BOOKINGS = "ats_interview_bookings";
const MONTH = { from: "2026-11-01", to: "2026-11-30" };

/** An answer is the rows to send back, or a whole Response (an error the reader must meet). */
type Answer = (table: string, url: URL) => unknown;
/** `at` is when the request left, `doneAt` when its answer arrived (undefined while it is on its way). */
type Asked = { table: string; url: URL; at: number; doneAt?: number };
type Fake = { asked: Asked[]; count: (table: string) => number; mostAtOnce: () => number };

async function withFakeDatabase<T>(answer: Answer, run: (fake: Fake) => Promise<T>, delayOf: (table: string, url: URL) => number = () => 1): Promise<T> {
  const saved = { fetch: globalThis.fetch, key: process.env.SUPABASE_SERVICE_ROLE_KEY, url: process.env.NEXT_PUBLIC_SUPABASE_URL };
  process.env.NEXT_PUBLIC_SUPABASE_URL = FAKE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";
  const asked: Fake["asked"] = [];
  let inFlight = 0;
  let most = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.origin, FAKE_URL, "a read must only ever reach the fake database");
    const table = url.pathname.replace("/rest/v1/", "");
    const method = String(init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    assert.ok(method === "GET" || method === "HEAD" || table.startsWith("rpc/"), `a landing read must never write: ${method} ${table}`);
    const request: Asked = { at: performance.now(), table, url };
    asked.push(request);
    if (table === PLANS) {
      inFlight += 1;
      most = Math.max(most, inFlight);
    }
    await new Promise((resolve) => setTimeout(resolve, delayOf(table, url)));
    if (table === PLANS) inFlight -= 1;
    request.doneAt = performance.now();
    // These count the page walks a database without the one-statement people reads still runs; the functions
    // themselves are pinned in tests/kpi-line-in-one-read.test.ts.
    if (table.startsWith("rpc/phx_crm_people_")) return new Response(JSON.stringify({ code: "PGRST202", message: "Could not find the function" }), { status: 404 });
    const answered = answer(table, url);
    if (answered instanceof Response) return answered;
    return new Response(JSON.stringify(answered ?? []), { headers: { "content-type": "application/json" }, status: 200 });
  }) as typeof fetch;
  try {
    return await run({ asked, count: (table) => asked.filter((request) => request.table === table).length, mostAtOnce: () => most });
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.key;
  }
}

const planRow = (id: number, hrId: string | null, crmId: number | null) => ({
  agent_crm_id: crmId,
  agent_hr_id: hrId,
  crm_plan_entry_id: id,
  plan_date: "2026-11-03",
});

/** The CRM-id pass finds entries 2 and 5; the hr-id pass finds entries 1 and 5 (the one row both reach). */
const planAnswer: Answer = (table, url) => {
  if (table !== PLANS) return [];
  return url.searchParams.has("agent_crm_id")
    ? [planRow(5, "B-59", 7), planRow(2, null, 7)]
    : [planRow(1, "B-59", null), planRow(5, "B-59", 7)];
};

async function testAPlanChunkIsAskedOnce() {
  const memo: PlanChunkMemo = new Map();
  const both = { agentCrmIds: [7], agentHrIds: ["B-59"] };
  await withFakeDatabase(planAnswer, async ({ count }) => {
    const first = await scanPlanEntries(MONTH.from, MONTH.to, { ...both, memo });
    assert.equal(count(PLANS), 2, "one request per pass");
    const second = await scanPlanEntries(MONTH.from, MONTH.to, { ...both, memo });
    assert.equal(count(PLANS), 2, "the same pass of the same window is never asked for twice on one board");
    assert.deepEqual(second, first, "and it reads what the first scan read");

    // The memo is one board's: another window asks, and a scan with no memo always asks.
    await scanPlanEntries(MONTH.from, "2026-11-15", { ...both, memo });
    assert.equal(count(PLANS), 4, "another window is another read");
    await scanPlanEntries(MONTH.from, MONTH.to, both);
    assert.equal(count(PLANS), 6, "a caller with no memo reads live, every time");
  });
}

async function testThePassesRunSideBySideAndFoldInOrder() {
  // The first pass answers LAST, so a fold in order of arrival would put the hr-id rows first.
  const slowCrmPass = (table: string, url: URL) => (table === PLANS && url.searchParams.has("agent_crm_id") ? 40 : 1);
  await withFakeDatabase(
    planAnswer,
    async ({ mostAtOnce }) => {
      const rows = await scanPlanEntries(MONTH.from, MONTH.to, { agentCrmIds: [7], agentHrIds: ["B-59"] });
      assert.equal(mostAtOnce(), 2, "the two passes share nothing, so neither waits for the other");
      assert.deepEqual(
        rows.map((row) => (row as unknown as { crm_plan_entry_id: number }).crm_plan_entry_id),
        [2, 5, 1],
        "the union reads as it always did: the CRM pass in entry order, then what only the hr-id pass found, the shared row once",
      );
    },
    slowCrmPass,
  );
}

async function testABoardsDiscoveryIsAskedOnceAndFeedsTheMemo() {
  const memo: PlanChunkMemo = new Map();
  const discover = kpiBoardDiscovery(memo);
  const scope = { agentHrIds: ["B-59"], basis: "self", kind: "agents" } as Parameters<typeof discover>[0];
  await withFakeDatabase(planAnswer, async ({ count }) => {
    const agents = await discover(scope, MONTH);
    assert.deepEqual(agents?.hrIds, ["B-59"]);
    assert.equal(count(PLANS), 1, "discovery reads the rep's plan rows by hr id");
    const visitsAfterFirst = count(VISITS);
    assert.equal(await discover(scope, MONTH), agents, "the same window answers once");
    assert.equal(count(PLANS), 1);
    assert.equal(count(VISITS), visitsAfterFirst);

    // What the doctor lists and the Phoenix half then read: the hr-id pass is already held.
    await scanPlanEntries(MONTH.from, MONTH.to, { agentCrmIds: agents?.crmIds, agentHrIds: agents?.hrIds, memo });
    assert.equal(count(PLANS), 2, "only the CRM-id pass is new; the hr-id pass came from discovery");
  });
}

/** The whole tile, end to end: the regression this file exists for. */
/** A medical rep, B-59 (CRM id 7), whose team went live in October, so his tile loads the Phoenix half too. */
const repBoardAnswer: Answer = (table, url) => {
  if (table === "rpc/phoenix_crm_started_team_reps") return [{ agent_crm_id: 7, counted_from: "2026-10-01", counted_until: null, hr_id: "B-59" }];
  if (table === "employees") {
    return [{ employment_status: "Active", full_name: "A Rep", hr_id: "B-59", job_title: "Medical Rep", line_name: "Delta" }];
  }
  if (table === VISITS) return url.searchParams.get("select")?.trim() === "agent_crm_id" ? [{ agent_crm_id: 7 }] : [];
  return planAnswer(table, url);
};

async function testARepsBoardReadsHisPlanOnce() {
  await withFakeDatabase(repBoardAnswer, async ({ asked, count }) => {
    const access = createAccessContext({ hrId: "B-59", loginId: "B-59", role: parseRoleStrict("Medical Rep"), source: "dev-header", testPersona: null });
    const board = await getKpisBoard({ access, month: "2026-11", todayIso: "2026-11-15" });
    assert.notEqual(board.scopeLabel, "No reach", `the fake must give the rep his own reach: ${board.scopeReason ?? ""}`);
    assert.ok(count(PLANS) > 0, "the board reads the plan");
    const passes = asked
      .filter((request) => request.table === PLANS)
      .map((request) => `${request.url.searchParams.has("agent_crm_id") ? "crm" : "hr"} ${request.url.searchParams.getAll("plan_date").join(" ")}`);
    assert.equal(new Set(passes).size, passes.length, `a board never asks one pass of one window twice — it asked ${passes.join(" | ")}`);
    assert.ok(count(PLANS) <= 4, `a rep's tile reads his plan in at most two windows of two passes, never six in turn: ${count(PLANS)}`);
  });
}

// 25 Dec 2026, "Fix Coverage". The Coverage and Frequency reports read the whole company's plans and visits for
// every viewer, 71,130 rows for one rep's own page, so that a doctor off his plan could be named from somebody
// else's plan. Neither report lists such a doctor. Every read now names the viewer's own people.
async function testCoverageReadsOnlyItsOwnRepsAndListsHisWholePlan() {
  const mine = (id: number, contact: number, name: string) => ({ ...planRow(id, "B-59", 7), contact_crm_id: contact, contact_name: name, speciality: "IM" });
  const visit = (id: number, contact: number) => ({ agent_crm_id: 7, agent_hr_id: "B-59", contact_crm_id: contact, crm_visit_id: id, id, source: "phoenix", speciality: "IM", visit_date: "2026-11-03", visit_type: 0 });
  const answer: Answer = (table, url) => {
    if (table === PLANS) return [mine(1, 501, "Dr Planned And Seen"), mine(2, 502, "Dr Planned Not Seen")];
    if (table === VISITS) return url.searchParams.get("select")?.trim() === "agent_crm_id" ? [{ agent_crm_id: 7 }] : [visit(1, 501), visit(2, 503)];
    return repBoardAnswer(table, url);
  };
  invalidateEmployeeDirectoryCache();
  await withFakeDatabase(answer, async ({ asked }) => {
    const board = await getKpisBoard({ access: ME, month: "2026-11", todayIso: "2026-11-15", coverageDoctors: { rep: null }, includeReports: false });
    const doors = asked.filter((request) => request.table === PLANS || request.table === VISITS || request.table === "crm_checkins_unified");
    assert.ok(doors.length > 0);
    for (const { table, url } of doors) {
      const people = ["agent_crm_id", "agent_hr_id", "or"].map((name) => url.searchParams.getAll(name).join(" ")).join(" ");
      assert.match(people, /\b7\b|B-59/i, `Coverage reads only the viewer's own people, never the whole company: ${table} ${decodeURIComponent(url.search).slice(0, 200)}`);
    }
    const listed = board.coverageDetail;
    assert.ok(listed, `his own list is open: ${board.reps.length} reps, ${board.scopedReps} in reach, scope ${board.scopeLabel}`);
    const names = JSON.stringify(listed);
    assert.ok(names.includes("Dr Planned And Seen") && names.includes("Dr Planned Not Seen"), "every doctor on his plan is listed by name");
    assert.ok(!names.includes("503"), "a doctor off his plan is on neither report, so no name is ever looked for");
  });
}

const OVERRIDES = "attendance_holiday_overrides";

// 30 Nov 2026, "speed up the field KPIs card on the portal home". A rep's tile waited for the whole company
// directory, salaries and places included, before it asked for a single CRM row: the scope step built it
// only to find his own reach, and the Phoenix half took it as an argument. Its Phoenix rows also waited for
// the month's holidays, which only the fold reads, and the month's confirmed holidays were read three times
// at once. On production the directory is kept 90 seconds and the departed-rep list 15 minutes, so the
// usual open is exactly this one: the directory cold, the rest warm.
async function testARepsTileAsksItsRowsBeforeTheDirectoryAnswers() {
  const open = () => getKpisBoard({ access: ME, month: "2026-11", todayIso: "2026-11-15" });
  try {
    await withFakeDatabase(repBoardAnswer, open);
    invalidateEmployeeDirectoryCache();
    invalidateHolidayOverrideCache();
    const SLOW = 120;
    await withFakeDatabase(
      repBoardAnswer,
      async ({ asked, count }) => {
        const board = await open();
        assert.notEqual(board.scopeLabel, "No reach", `the fake must give the rep his own reach: ${board.scopeReason ?? ""}`);
        const firstAsk = (table: string) => Math.min(...asked.filter((request) => request.table === table).map((request) => request.at));
        const firstAnswer = (table: string) =>
          Math.min(...asked.filter((request) => request.table === table).map((request) => request.doneAt ?? Number.POSITIVE_INFINITY));
        const directory = firstAnswer("employees");
        assert.ok(Number.isFinite(directory), "the directory was dropped, so this open reads it again");
        assert.ok(firstAsk(PLANS) < directory, "a rep's own plan is asked before the company directory answers");
        // Its list periods are read by the Phoenix half alone (its open assignments come from the minute-old
        // shared copy by now), so this read is the half's own clock.
        // The holidays answer last, after the directory, so this check sees a half held back by them alone.
        const phoenixRows = firstAsk("crm_contact_assignments");
        assert.ok(
          phoenixRows < firstAnswer(OVERRIDES),
          "the Phoenix half asks its rows before the month's holidays come back",
        );
        assert.ok(phoenixRows < directory, "the Phoenix half asks its rows beside the directory read, never after it");
        assert.equal(count(OVERRIDES), 1, "the tile's three asks for the month's confirmed holidays share one read");
      },
      (table) => (table === "employees" ? SLOW : table === OVERRIDES ? 2 * SLOW : 1),
    );
  } finally {
    invalidateHolidayOverrideCache();
  }
}

// The read the tile's three asks share must never hand back a calendar from before an admin's save.
async function testConfirmedHolidaysAskedTogetherShareOneRead() {
  const override = (holidayName: string) => ({
    holiday_name: holidayName,
    id: 1,
    notes: null,
    observed_date: "2026-11-05",
    observed_end_date: "2026-11-05",
    official_date: "2026-11-04",
  });
  const names = (rows: Array<{ holidayName: string }>) => rows.map((row) => row.holidayName);
  const ask = () => listHolidayOverridesOverlappingRange(MONTH.from, MONTH.to);
  try {
    invalidateHolidayOverrideCache();
    await withFakeDatabase(
      (table) => (table === OVERRIDES ? [override("Shared")] : []),
      async ({ count }) => {
        const answers = await Promise.all([ask(), ask(), ask()]);
        assert.equal(count(OVERRIDES), 1, "three asks at the same moment send one request");
        assert.deepEqual(answers.map(names), [["Shared"], ["Shared"], ["Shared"]], "and each gets the same answer");
      },
      (table) => (table === OVERRIDES ? 20 : 1),
    );

    invalidateHolidayOverrideCache();
    const labelOf = new WeakMap<URL, string>();
    let sent = 0;
    await withFakeDatabase(
      (table, url) => (table === OVERRIDES ? [override(labelOf.get(url) ?? "unlabelled")] : []),
      async ({ count }) => {
        const before = ask();
        await new Promise((resolve) => setTimeout(resolve, 5));
        invalidateHolidayOverrideCache(); // what saving a confirmation does
        const after = ask();
        assert.deepEqual(names(await after), ["After the save"], "an ask after a save never joins the read from before it");
        assert.deepEqual(names(await before), ["Before the save"], "the ask from before it still gets its own answer");
        assert.equal(count(OVERRIDES), 2, "so the save costs one more read");
        assert.deepEqual(
          names(await ask()),
          ["After the save"],
          "and the read from before the save, landing last, kept nothing: the next ask is served the later copy",
        );
        assert.equal(count(OVERRIDES), 2, "from the copy, with no third read");
      },
      (table, url) => {
        if (table !== OVERRIDES) return 1;
        sent += 1;
        labelOf.set(url, sent === 1 ? "Before the save" : "After the save");
        return sent === 1 ? 60 : 5;
      },
    );
  } finally {
    invalidateHolidayOverrideCache();
  }
}

const ME = createAccessContext({ hrId: "B-59", loginId: "B-59", role: parseRoleStrict("Medical Rep"), source: "dev-header", testPersona: null });

const booking = (id: string, interviewer: string) => ({
  candidate_id: null,
  created_at: "2026-11-01T08:00:00.000Z",
  created_by_hr_id: "B-10",
  duration_minutes: 30,
  id,
  interviewer_hr_id: interviewer,
  outcome: null,
  panelist_hr_ids: [],
  platform: "Teams",
  requested_by_hr_id: "B-10",
  session_id: null,
  shared_with_hr_ids: [],
  starts_at: "2026-11-04T08:00:00.000Z",
});

async function testTheInterviewCardAsksOnlyWhenThereIsAnInterview() {
  const now = new Date("2026-11-02T08:00:00.000Z");
  await withFakeDatabase(
    (table) => (table === BOOKINGS ? [booking("someone-elses", "B-77")] : []),
    async ({ asked }) => {
      assert.deepEqual(await listMyUpcomingInterviewsFor(ME, now), []);
      assert.deepEqual(
        asked.map((request) => request.table),
        [BOOKINGS],
        "a person with no interview costs one read — never their shares, their selection and their record, in turn",
      );
    },
  );
  await withFakeDatabase(
    (table) => (table === BOOKINGS ? [booking("mine", "B-59"), booking("someone-elses", "B-77")] : []),
    async ({ count }) => {
      const rows = await listMyUpcomingInterviewsFor(ME, now);
      assert.deepEqual(rows.map((row) => row.id), ["mine"], "a person with one sees exactly their own, dressed");
      assert.ok(count("ats_interview_calendar_shares") >= 1, "and their calendar level is read to dress it, as it always was");
    },
  );
}

async function testTheFocusPanelLeavesTheFieldSetBehind() {
  const detail = PHOENIX_VISIT_DETAIL_COLUMNS.split(",").map((column) => column.trim());
  assert.ok(detail.length > 0, "the field set names columns");
  const visit = {
    agent_crm_id: 7,
    agent_hr_id: "B-59",
    ampm: "AM",
    double_crm_id: 9,
    double_hr_id: "B-116",
    id: "00000000-0000-0000-0000-000000000001",
    visit_date: "2026-11-03",
    visit_type: 0,
  };
  const selects = (asked: Fake["asked"]) => asked.filter((request) => request.table === VISITS).map((request) => request.url.searchParams.get("select") ?? "");
  const answer: Answer = (table) => (table === VISITS ? [visit] : []);

  await withFakeDatabase(answer, async ({ asked }) => {
    const rows = await getLiveDoubleVisitRows("2026-11-01", "2026-11-07", [], { withoutVisitDetail: true });
    assert.ok(selects(asked).length > 0, "the read reached the door");
    for (const select of selects(asked)) {
      for (const column of detail) assert.ok(!select.split(",").includes(column), `the focus read must not ask for ${column}`);
    }
    assert.equal(rows.length, 1, "and the row it counts still arrives");
  });
  await withFakeDatabase(answer, async ({ asked }) => {
    await getLiveDoubleVisitRows("2026-11-01", "2026-11-07", []);
    for (const select of selects(asked)) {
      for (const column of detail) assert.ok(select.split(",").includes(column), `every other reader keeps ${column} — the report prints it`);
    }
  });

  // Only the panel: the report prints these columns, and it reads this same loader.
  const service = stripComments(readFileSync("src/lib/double-visit-analytics/service.ts", "utf8"));
  assert.equal(service.split("withoutVisitDetail: true").length - 1, 1, "one read shape leaves the field set out");
  assert.equal(service.split("...FOCUS_READ_SHAPE").length - 1, 2, "used by the panel's two reads: the recent days it starts early, and its listed days");
  assert.ok(
    /function readRecentFocusRows\([^{]*\{ end: string; start: string \}\)[^{]*\{[^}]*\.\.\.FOCUS_READ_SHAPE/.test(service),
    "the panel's recent days",
  );
  const focus = service.slice(service.indexOf("async function getDoubleVisitPortalFocus("));
  assert.ok(
    focus.indexOf("...FOCUS_READ_SHAPE") >= 0 && focus.indexOf("...FOCUS_READ_SHAPE") < focus.indexOf("doubleVisitFocusTallies("),
    "and the read its tallies count",
  );
  const tallies = service.slice(service.indexOf("function doubleVisitFocusTallies("));
  assert.ok(!tallies.slice(0, tallies.indexOf("\n}\n")).includes("phoenix_detail"), "the tallies never read what the panel left out");
}

// ── 30 Nov 2026, "make the employee portal home page open fast" ──────────────────────────────────────
// Production, 29 Nov 06:36 → 30 Nov 11:01 Cairo: the double-visit panel's p50 was 6.3 s (max 32 s) and the
// plan card's max 27.8 s. The panel's first four reads waited for each other, and its visits read waited for
// a progress read only Block 3 uses; the plan card re-read each week's plan row, named every person and
// unplanned customer for four numbers, and read the same companion list once per week.

const PROBE_MS = 60;
const PROGRESS_MS = 180;
const ROSTER_MS = 120;
const isProbe = (table: string, url: URL) => table === VISITS && url.searchParams.get("select") === "id" && url.searchParams.get("limit") === "1";
/** The progress read's first request (`getActiveProbationDvProgressByEmployee`): the active cases, two columns. */
const isProgressRead = (table: string, url: URL) => table === "probation_cases" && url.searchParams.get("select") === "id,employee_hr_id";

async function testTheFocusPanelsFirstReadsStartTogether() {
  const manager = createAccessContext({ hrId: "B-9502", loginId: "B-9502", role: parseRoleStrict("District Manager"), source: "dev-header", testPersona: null });
  const delayOf = (table: string, url: URL) => (isProbe(table, url) ? PROBE_MS : isProgressRead(table, url) ? PROGRESS_MS : table === "employee_probation" ? ROSTER_MS : 1);
  await withFakeDatabase(
    () => [],
    async ({ asked }) => {
      const focus = await getDoubleVisitPortalFocus(manager);
      assert.ok(focus, "a ready schema answers the panel");
      const probe = asked.find((request) => isProbe(request.table, request.url));
      const progress = asked.find((request) => isProgressRead(request.table, request.url));
      assert.ok(probe?.doneAt !== undefined && progress?.doneAt !== undefined, "the panel probes the view and reads the probation progress");
      const directory = asked.find((request) => request.table === "employees");
      const roster = asked.find((request) => request.table === "employee_probation");
      assert.ok(directory && roster, "and reads the directory and the probation roster");
      for (const [name, request] of [["directory", directory], ["probation roster", roster], ["probation progress", progress]] as const) {
        assert.ok(request.at < probe.doneAt, `the ${name} read starts while the schema probe is still on its way — it needs nothing the probe answers`);
      }
      const visitReads = asked.filter((request) => request.table === VISITS && !isProbe(request.table, request.url));
      const focusRead = visitReads[0];
      assert.ok(focusRead, "the panel reads its people's double-visit days");
      // 25 Dec 2026, "fix the double visit card": the viewer's own days and the recent visits wait for nothing.
      const isDayQuestion = (request: Asked) => !(request.url.searchParams.get("select") ?? "").includes("agent_name");
      for (const [name, request] of [["viewer's own days", visitReads.find(isDayQuestion)], ["recent visits", visitReads.find((read) => !isDayQuestion(read))]] as const) {
        assert.ok(request && request.at < probe.doneAt, `the ${name} are asked for while the schema probe is still on its way`);
        assert.ok(roster.doneAt !== undefined && request.at < roster.doneAt, `and the ${name} never wait for the probation roster`);
      }
      assert.ok(focusRead.at < progress.doneAt, "the visits read never waits for the probation progress — only Block 3 reads it, after the visits");
    },
    delayOf,
  );
  // A view that is not there still answers no panel, and the reads started beside the probe go unread.
  const missing = () =>
    new Response(JSON.stringify({ code: "PGRST205", message: "Could not find the table in the schema cache" }), { headers: { "content-type": "application/json" }, status: 404 });
  await withFakeDatabase(
    (table, url) => (isProbe(table, url) ? missing() : []),
    async () => {
      assert.equal(await getDoubleVisitPortalFocus(manager), null, "a missing visits view answers null, as it always did");
    },
  );
}

const PLANNER = "B-9601";
const PLAN_DAY = { cairoToday: "2026-11-30", visitDay: "2026-11-30" };
const WEEKS = ["2026-11-14", "2026-11-21"];
const planOfWeek = (weekStart: string, index: number) => ({
  first_approver_hr_id: "B-9602",
  id: `plan-${index + 1}`,
  line_code: "PD",
  manager_hr_id: PLANNER,
  manager_seat_id: "seat-dm",
  planner_kind: "dm",
  status: index === 0 ? "approved" : "submitted",
  version: 1,
  week_start: weekStart,
});
const SLOTS = [
  { half: "AM", id: "slot-1", kind: "with_rep", plan_date: "2026-11-15", plan_id: "plan-1", rep_hr_id: "B-9701", rep_seat_id: "seat-1" },
  { area_name: "Area One", area_seat_id: "seat-2", half: "PM", id: "slot-2", kind: "single_visit", plan_date: "2026-11-16", plan_id: "plan-1" },
  { half: "AM", id: "slot-3", kind: "with_rep", plan_date: "2026-11-22", plan_id: "plan-2", rep_hr_id: "B-9701", rep_seat_id: "seat-1" },
];
const SLOT_CUSTOMERS = [
  { customer: { name: "Customer One", status: "active" }, customer_id: "cust-1", id: "pc-1", slot_id: "slot-1" },
  { customer: { name: "Customer Two", status: "active" }, customer_id: "cust-2", id: "pc-2", slot_id: "slot-1" },
  { id: "pc-3", manager_customer_id: "own-1", own: { name: "Own One", status: "active" }, slot_id: "slot-2" },
  { customer: { name: "Customer One", status: "active" }, customer_id: "cust-1", id: "pc-4", slot_id: "slot-3" },
];
const MANAGER_VISITS = [
  { id: "mv-1", is_unplanned: false, manager_customer_id: "own-1", manager_hr_id: PLANNER, plan_slot_id: "slot-2", visit_date: "2026-11-16" },
  { customer_id: "cust-9", id: "mv-2", is_unplanned: true, manager_hr_id: PLANNER, visit_date: "2026-11-17" },
];
/** The rep's double visit naming him: Customer One on his with-a-rep morning of the first week. */
const REP_VISITS = [
  { customer_id: "cust-1", id: "rv-1", kind: "double", manager_hr_id: PLANNER, product_manager_hr_id: null, seat_id: "seat-1", senior_hr_id: null, visit_date: "2026-11-15" },
];

const listed = (url: URL, column: string) =>
  (url.searchParams.get(column) ?? "")
    .replace(/^in\.\(|\)$/g, "")
    .split(",");
const inWindow = (url: URL, date: string) =>
  url.searchParams
    .getAll("visit_date")
    .every((filter) => (filter.startsWith("gte.") ? date >= filter.slice(4) : filter.startsWith("lte.") ? date <= filter.slice(4) : true));
const planAdherenceAnswer: Answer = (table, url) => {
  if (table === "phoenix_crm_manager_plans") {
    const week = url.searchParams.get("week_start");
    return WEEKS.map(planOfWeek).filter((plan) => !week?.startsWith("eq.") || plan.week_start === week.slice(3));
  }
  if (table === "phoenix_crm_manager_plan_slots") return SLOTS.filter((slot) => listed(url, "plan_id").includes(slot.plan_id));
  if (table === "phoenix_crm_manager_plan_customers") return SLOT_CUSTOMERS.filter((row) => listed(url, "slot_id").includes(row.slot_id));
  if (table === "phoenix_crm_manager_visits") return MANAGER_VISITS.filter((visit) => inWindow(url, visit.visit_date));
  if (table === "phoenix_crm_countable_visits_with_history") {
    return url.searchParams.has("manager_hr_id") ? REP_VISITS.filter((visit) => inWindow(url, visit.visit_date) && listed(url, "seat_id").includes(visit.seat_id)) : [];
  }
  if (table === "employees") return listed(url, "hr_id").map((hrId) => ({ full_name: `Person ${hrId}`, hr_id: hrId, nickname: null }));
  if (table === "phoenix_crm_customers" || table === "phoenix_crm_manager_customers") return listed(url, "id").map((id) => ({ id, name: `Named ${id}` }));
  return [];
};
const isCompanionList = (request: Asked) => request.table === "phoenix_crm_visit_companions" && request.url.searchParams.has("hr_id");

async function testThePlanCardReadsEachWeeksCountsOnly() {
  const SLOTS_MS = 40;
  const card = await withFakeDatabase(
    planAdherenceAnswer,
    async ({ asked, count }) => {
      const weeks = await managerPlanAdherence(PLANNER, PLAN_DAY, 4);
      assert.deepEqual(
        weeks.map((week) => week.weekStart),
        [...WEEKS].reverse(),
        "both sent weeks, newest first",
      );
      assert.equal(count("phoenix_crm_manager_plans"), 1, "his weeks are read once — no week reads its own plan row again");
      for (const table of ["employees", "phoenix_crm_customers", "phoenix_crm_manager_customers"]) {
        assert.equal(count(table), 0, `the card prints four numbers, so it never reads ${table} for a name`);
      }
      const companionLists = asked.filter(isCompanionList);
      assert.equal(companionLists.length, 1, "the visits naming him as a companion name no week, so his weeks share one read");
      const firstSlots = asked.find((request) => request.table === "phoenix_crm_manager_plan_slots");
      assert.ok(firstSlots?.doneAt !== undefined && companionLists[0].at < firstSlots.doneAt, "and that read starts beside the half-days, never after them");
      return weeks;
    },
    (table) => (table === "phoenix_crm_manager_plan_slots" ? SLOTS_MS : 1),
  );
  // The counts are the full report's own, week by week.
  await withFakeDatabase(planAdherenceAnswer, async ({ count }) => {
    for (const week of card) {
      const full = (await computeManagerReports(PLAN_DAY, [PLANNER], week.weekStart, false, new Map())).get(PLANNER)?.summary;
      assert.ok(full, `the full report has the week of ${week.weekStart}`);
      assert.deepEqual(
        { checkable: week.checkable, kept: week.kept },
        { checkable: full.done + full.notDone, kept: full.done },
        `the card's week of ${week.weekStart} counts what the report counts`,
      );
    }
    assert.ok(count("phoenix_crm_customers") > 0, "the full report names the unplanned customer — the read the card leaves out is a real one");
  });
  const first = card.find((week) => week.weekStart === WEEKS[0]);
  assert.deepEqual(
    first && { checkable: first.checkable, kept: first.kept, scorePct: first.scorePct },
    { checkable: 3, kept: 2, scorePct: 67 },
    "Customer One met by the rep's double visit, Customer Two not, his own single visit met",
  );
}

async function testEachCardIsTimed() {
  drainTimings();
  assert.equal(await timedCard("test_ok", Promise.resolve("value")), "value", "a timer hands the answer on");
  const refused = new Error("refused");
  await assert.rejects(timedCard("test_refused", Promise.reject(refused)), refused, "and a failure, as it came");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const timings = drainTimings();
  assert.equal(timings["home.card.test_ok"]?.count, 1, "the process-health line names the card");
  assert.equal(timings["home.card.test_refused"]?.count, 1, "a failed read is timed too");

  const snapshot = stripComments(readFileSync("src/lib/employee-portal/home-snapshot.ts", "utf8"));
  for (const card of ["field_kpis", "double_visit_focus", "plan_adherence", "my_interviews", "sales", "rank", "role_extras"]) {
    assert.ok(snapshot.includes(`timedCard("${card}", `), `the landing times its ${card} card`);
  }
}

// 25 Dec 2026, "fix the portal home page": the cards' reads stood in the frame's way, so nothing reached the
// phone for 2.3 s where the frame alone took 0.8 s. A streamed card now starts once the frame has its data.
const LANDING = { landing: true, streamDvFocus: true, streamLandingCards: true, streamRepCards: true, streamRoleExtras: true };

/** The answer, or null once ten seconds have passed: a page waiting for a frame that never comes must fail, not hang. */
const withinTenSeconds = async <T>(read: Promise<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), 10_000);
  });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
};

async function testTheCardsStartAfterTheFrame() {
  for (const role of ["Medical Rep", "District Manager"]) {
    const access = createAccessContext({ hrId: "B-9701", role: parseRoleStrict(role), source: "session" });
    invalidateEmployeeDirectoryCache();
    drainTimings();
    await withFakeDatabase(
      () => [],
      async ({ asked }) => {
        let frameIsReady: () => void = () => undefined;
        const cardsAfter = new Promise<void>((resolve) => {
          frameIsReady = resolve;
        });
        // The page body arrives while the frame is still being read: a wait here would hold back both.
        const snapshot = await withinTenSeconds(getPortalHomeSnapshot(access, { ...LANDING, cardsAfter }));
        assert.ok(snapshot, `${role}: the page's own body never waits for the frame`);
        const beforeFrame = asked.length;
        assert.ok(beforeFrame > 0, `${role}: the page's own light reads start at once`);
        await new Promise((resolve) => setTimeout(resolve, 25));
        assert.equal(asked.length, beforeFrame, `${role}: no streamed card reads anything until the frame is ready`);
        // A rep has no role extras, so that empty answer is the page's own and may come at once.
        const streamed = role === "Medical Rep" ? ["sales", "rank", "field_kpis", "leave_left"] : ["role_extras", "double_visit_focus", "cv_folders"];
        const cards = [...streamed, "plan_adherence", "my_interviews"].map((name) => `home.card.${name}`);
        const early = drainTimings();
        assert.deepEqual(cards.filter((name) => early[name]), [], `${role}: and none has run`);

        frameIsReady();
        await Promise.all([
          snapshot.planAdherence,
          snapshot.myInterviews,
          snapshot.earlyBirdStars,
          snapshot.cvFolders,
          snapshot.roleCards,
          snapshot.dvFocusCard,
          ...Object.values(snapshot.repCards ?? {}),
        ]);
        assert.ok(asked.length > beforeFrame, `${role}: the cards read once it is`);
        const ran = drainTimings();
        assert.deepEqual(cards.filter((name) => !ran[name]), [], `${role}: every one of them ran after the frame`);
      },
    );
  }

  // The JSON home route streams nothing and awaits every card, so a frame that never comes must not hold it.
  const rep = createAccessContext({ hrId: "B-9701", role: parseRoleStrict("Medical Rep"), source: "session" });
  await withFakeDatabase(
    () => [],
    async () => {
      const never = new Promise<void>(() => undefined);
      const whole = await withinTenSeconds(getPortalHomeSnapshot(rep, { cardsAfter: never }));
      assert.ok(whole, "a card the caller itself waits for never waits for the frame");
    },
  );
}

async function testTheFrameGate() {
  const order: string[] = [];
  const gate = createFrameGate(10_000);
  const card = startAfter(gate.ready, async () => order.push("card"));
  await new Promise((resolve) => setTimeout(resolve, 5));
  order.push("frame");
  gate.release();
  await card;
  assert.deepEqual(order, ["frame", "card"], "the frame's data first, then the card");

  const startedAt = performance.now();
  // The gate's own timer never keeps a process alive, so the test holds one that does.
  await withinTenSeconds(createFrameGate(20).ready);
  assert.ok(performance.now() - startedAt < 5_000, "a frame that never answers lets the cards go by itself");
  assert.ok(CARDS_WAIT_FOR_FRAME_MS <= 2_000, "and never holds them past two seconds");

  let started = false;
  void startAfter(null, async () => {
    started = true;
  });
  assert.ok(started, "with no frame to wait for, a card starts in the same breath");

  const answered = spawnSync(
    process.execPath,
    ["--conditions=react-server", "--experimental-strip-types", "--no-warnings", "tests/support/portal-frame-render.mjs"],
    { encoding: "utf8", timeout: 60_000 },
  );
  assert.equal(answered.status, 0, `the renderer ran: ${answered.stderr}`);
  const seen = JSON.parse(answered.stdout.trim().split("\n").at(-1) ?? "{}") as Record<string, string[]>;
  const fullLoad = ["frame reads", "page waits", "frame ready", "cards start"];
  assert.deepEqual(seen.full, fullLoad, "a full load: the page finds the layout's gate and its cards wait for it");
  assert.deepEqual(seen.other, fullLoad, "another load at the same moment has a gate of its own");
  assert.deepEqual(seen.tap, ["page does not wait", "cards start"], "a tap from another portal page draws no frame, so nothing waits");

  // The wiring: the gate is made before the layout awaits anything, and the frame opens it.
  const layout = stripComments(readFileSync("app/employee-portals/layout.tsx", "utf8"));
  const body = layout.slice(layout.indexOf("export default async function EmployeePortalLayout"));
  assert.ok(body.indexOf("portalFrameStarts()") > 0 && body.indexOf("portalFrameStarts()") < body.indexOf("await "), "the gate exists before the first await");
  assert.ok(body.includes("onFrameReady={frameIsReady}"), "the shell is handed the way to open it");
  const shell = stripComments(readFileSync("src/components/employee-portal/employee-portal-server-shell.tsx", "utf8"));
  const opens = shell.indexOf("if (onFrameReady) void locksPromise.then(onFrameReady);");
  assert.ok(opens > shell.indexOf("await Promise.all([") && opens < shell.indexOf("if (!data) {"), "and opens it once its reads have settled, answered or not");
  const page = stripComments(readFileSync("app/employee-portals/page.tsx", "utf8"));
  assert.ok(page.indexOf("portalFrameReady()") > page.indexOf("await resolveAuthenticatedPageAccess()"), "the page looks for the gate after its own first await");
  assert.ok(/landing: true,\s*cardsAfter,/.test(page), "and hands it to the cards");
}

export async function runPortalHomeCardReadsTests() {
  await testAPlanChunkIsAskedOnce();
  await testThePassesRunSideBySideAndFoldInOrder();
  await testABoardsDiscoveryIsAskedOnceAndFeedsTheMemo();
  await testARepsBoardReadsHisPlanOnce();
  await testCoverageReadsOnlyItsOwnRepsAndListsHisWholePlan();
  await testARepsTileAsksItsRowsBeforeTheDirectoryAnswers();
  await testConfirmedHolidaysAskedTogetherShareOneRead();
  await testTheInterviewCardAsksOnlyWhenThereIsAnInterview();
  await testTheFocusPanelLeavesTheFieldSetBehind();
  await testTheFocusPanelsFirstReadsStartTogether();
  await testThePlanCardReadsEachWeeksCountsOnly();
  await testEachCardIsTimed();
  await testTheCardsStartAfterTheFrame();
  await testTheFrameGate();
}
