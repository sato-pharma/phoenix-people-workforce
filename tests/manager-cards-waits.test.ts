// The managers' three slow home cards ask everything at once (26 Dec 2026, "speed up manager cards").
//
// Over forty opens that day the double-visit panel took 3.6 s at the middle, the Early Birds 2.7 s and the CV folders
// 1.7 s, for one reason: each asked its questions in turn, two to four of them, and every one waited for the answer
// before. Each asks once now. These run the REAL cards against a database held in memory, count the waits in a row,
// and hold every answer to the one the longer way gives.

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { createAccessContext, parseRoleStrict } from "../src/lib/auth/permissions.ts";
import { _resetSharedReadCache } from "../src/lib/cache/shared-read.ts";
import { cairoTodayIso } from "../src/lib/crm/dates.ts";
import { DOUBLE_VISIT_TUPLE_COLUMNS } from "../src/lib/crm/people-rows.ts";
import { getDoubleVisitPortalFocus, readFocusWeeksIntoMemory } from "../src/lib/double-visit-analytics/service.ts";
import { _resetDoubleVisitWeeksWarmUp, startDoubleVisitWeeksWarmUp } from "../src/lib/double-visit-analytics/warm-weeks.ts";
import { listRecentEarlyBirdsPeriods } from "../src/lib/early-birds/period.ts";
import { getLatestLineEarlyBirds } from "../src/lib/early-birds/service.ts";
import { getActiveProbationDvProgressByEmployee } from "../src/lib/probation/intelligence/dv-progress-lookup.ts";
import { listCandidateViews } from "../src/lib/recruitment/candidate-views.ts";
import { listDistrictBoardsForManager } from "../src/lib/recruitment/district-manager-folders-db.ts";
import { isSendUnseen, summarizeManagerFolders } from "../src/lib/recruitment/manager-cv-folders.ts";
import { loadManagerCvFolderSummary } from "../src/lib/recruitment/manager-cv-folders-summary.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";
import { tripsOf, waitsInARow, type Trip } from "./support/round-trips.ts";

const DOWN = { body: { code: "57014", message: "the database is away" }, status: 500 };
const dayBefore = (days: number) => new Date(Date.parse(`${cairoTodayIso()}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** One card's answer and the reads it took, over one stand-in database. */
async function opened<T>(standIn: StandIn, card: () => Promise<T>): Promise<{ answer: T; trips: Trip[] }> {
  let answer!: T;
  let trips: Trip[] = [];
  await withPostgrestStandIn(standIn, async () => {
    trips = await tripsOf(async () => {
      answer = await card();
    });
  }, { resets: [_resetSharedReadCache] });
  return { answer, trips };
}

// ── The CV folders ────────────────────────────────────────────────────────────────────────────────────────────────
const TREE = "au_v_org_tree";
const SENDS = "ats_candidate_manager_sends";
const VIEWS = "ats_candidate_views";
const CVS = "ats_candidates";

const seat = (fields: Row): Row => ({ area_name: null, is_other_pseudo_dm: false, is_vacant: false, line_name: "CNS", occupant_hr_id: null, parent_seat_id: null, ...fields });
const SEATS = [
  seat({ occupant_hr_id: "ZZ-N", seat_display_label: "CNS NSM", seat_id: "nsm", seat_tier: "NSM" }),
  seat({ occupant_hr_id: "ZZ-D", parent_seat_id: "nsm", region_name: "Cairo", seat_display_label: "CNS Cairo DM", seat_id: "dm", seat_tier: "DM" }),
  seat({ area_name: "Nasr City", parent_seat_id: "dm", seat_id: "rep-1", seat_tier: "REP" }),
  seat({ area_name: "Heliopolis", parent_seat_id: "dm", seat_id: "rep-2", seat_tier: "REP" }),
];
const sent = (candidate: string, manager: string, days: number, area: string | null): Row => ({
  candidate_id: candidate,
  id: `send-${candidate}-${manager}`,
  manager_hr_id: manager,
  sent_at: `${dayBefore(days)}T09:00:00+00:00`,
  sent_for_area: area,
});
const seen = (candidate: string, viewer: string, days: number): Row => ({ candidate_id: candidate, first_seen_at: `${dayBefore(days)}T10:00:00+00:00`, last_seen_at: `${dayBefore(days)}T10:00:00+00:00`, view_count: 1, viewer_hr_id: viewer });
const FOLDERS: StandIn = {
  tables: {
    [CVS]: ["a", "b", "c", "d", "e"].map((id) => ({ full_name: `Applicant ${id}`, id, status: "new" })),
    [SENDS]: [
      sent("a", "ZZ-D", 3, "Nasr City"),
      sent("b", "ZZ-D", 90, "Nasr City"), // past 45 days, which a folder holder is not held to
      sent("c", "ZZ-D", 2, "Tanta"), // an area that is not his: Other CVs
      sent("d", "zz-d", 5, null),
      sent("e", "ZZ-N", 1, "Heliopolis"), // somebody else's
      sent("a", "ZZ-X", 1, "Nasr City"), // a manager with no seat
    ],
    [TREE]: SEATS,
    [VIEWS]: [seen("a", "ZZ-D", 1), seen("b", "ZZ-D", 100), seen("c", "ZZ-N", 1)], // a: opened since; b: opened before it was sent
  },
};

/** The summary the folders page's own loader gives: the CVs read whole, one step after another. */
async function summaryTheLongWay(manager: string) {
  const boards = await listDistrictBoardsForManager(manager);
  if (boards.length === 0) return null;
  const views = await listCandidateViews(manager);
  const sentAt = new Map(boards.flatMap((board) => board.folders.flatMap((folder) => folder.candidates.map((cv) => [cv.id, cv.managerNotified?.sentAt] as const))));
  return summarizeManagerFolders(boards, (id) => isSendUnseen(sentAt.get(id), views[id]?.lastSeenAt));
}

async function testTheFolderRowAsksOnce() {
  for (const manager of ["ZZ-D", "zz-d", "ZZ-N", "ZZ-X", "ZZ-NOBODY"]) {
    const { answer, trips } = await opened(FOLDERS, () => loadManagerCvFolderSummary(manager));
    const longWay = await opened(FOLDERS, () => summaryTheLongWay(manager));
    assert.deepEqual(answer, longWay.answer, `RED ${manager}: the row counts what his folders page shows`);
    assert.equal(waitsInARow(trips), 1, `RED ${manager}: the organogram, his sends and his opens leave together`);
    assert.deepEqual(trips.map((trip) => trip.table).sort(), [SENDS, VIEWS, TREE].sort(), `RED ${manager}: and no CV is read to count it`);
  }
  const district = (await opened(FOLDERS, () => loadManagerCvFolderSummary("ZZ-D"))).answer;
  assert.deepEqual(
    { chips: district?.chips.map((chip) => [chip.count, chip.unseen]), empty: district?.emptyFolders, total: district?.totalCandidates, unseen: district?.unseenCandidates },
    { chips: [[2, 2], [2, 1]], empty: 1, total: 4, unseen: 3 },
    "RED four CVs of his in two folders, the 90-day-old one among them, three not opened since they were sent, Heliopolis empty",
  );
  assert.equal((await opened(FOLDERS, () => loadManagerCvFolderSummary("ZZ-X"))).answer, null, "RED a CV sent to somebody holding no seat makes him no folders");
  assert.deepEqual((await opened(FOLDERS, () => loadManagerCvFolderSummary("  "))).trips, [], "nobody asks nothing");

  // A read that turns out not to be needed may fail; one that is needed never becomes a zero.
  const failing = (table: string, tables: StandIn["tables"] = FOLDERS.tables) => opened({ failReads: { [table]: DOWN }, tables }, () => loadManagerCvFolderSummary("ZZ-D"));
  assert.equal((await failing(VIEWS, { ...FOLDERS.tables, [SENDS]: [] })).answer?.totalFolders, 3, "RED empty folders are counted without his opens");
  await assert.rejects(failing(VIEWS), "RED never every CV called unopened");
  await assert.rejects(failing(SENDS), "RED never folders called empty");
  const noSeat = await opened({ failReads: { [SENDS]: DOWN, [VIEWS]: DOWN }, tables: FOLDERS.tables }, () => loadManagerCvFolderSummary("ZZ-NOBODY"));
  assert.equal(noSeat.answer, null, "RED and somebody with no folders needs neither");
}

// ── The Early Birds ───────────────────────────────────────────────────────────────────────────────────────────────
const CROWNS = "early_birds_national_winners";
const WINNERS = "early_birds_winners";
const [running, lastClosed, before, older] = listRecentEarlyBirdsPeriods(cairoTodayIso(), 4).map((period) => period.periodKey);

const person = (hrId: string, nickname: string | null, area: number | null): Row => ({ area_id: area, full_name: `Full Name ${hrId}`, hr_id: hrId, nickname });
const winner = (id: string, period: string, line: string | null, score: number, employee: Row, fields: Row = {}): Row => ({
  area_name: null, confirmation_source: "auto", confirmed_at: null, employee, employee_hr_id: employee.hr_id, employee_name: "STORED SPELLING", headline_stats: { days: 9 },
  hire_date: "2026-02-01", id, line_name: line, manager_hr_id: "ZZ-D", period_key: period, rank_at_approval: 1, revoked_at: null, timeline: [{ day: 1 }], total_score: score, ...fields,
});
const crown = (id: string, period: string, fields: Row = {}): Row => ({ period_key: period, revoked_at: null, winner_id: id, ...fields });
const WINNER_ROWS = [
  winner("w1", lastClosed, "Pedia", 0.9, person("ZZ-1", "Nick One", 7)),
  winner("w2", lastClosed, "Pedia", 0.95, person("ZZ-2", null, 7), { revoked_at: "2026-12-01T00:00:00Z" }),
  winner("w3", lastClosed, "CNS", 0.8, person("ZZ-3", null, 8), { area_name: "Stored Area" }),
  winner("w4", before, "Pedia", 0.99, person("ZZ-4", "Nick Four", null)),
  winner("w5", older, "CNS", 0.7, person("ZZ-5", "Nick Five", 8)),
];
const stars = (crowns: Row[], fields: Partial<StandIn> = {}) =>
  opened({ tables: { areas: [{ id: 7, name: "Area Seven" }, { id: 8, name: "Area Eight" }], [CROWNS]: crowns, [WINNERS]: WINNER_ROWS }, ...fields }, getLatestLineEarlyBirds);
const shown = (list: Awaited<ReturnType<typeof getLatestLineEarlyBirds>>) => list.map((star) => [star.id, star.employeeName, star.areaName, star.isNational]);

async function testTheStarsComeInOneTrip() {
  const latest = await stars([crown("w4", before), crown("w1", lastClosed)]);
  assert.deepEqual(shown(latest.answer), [["w1", "Nick One", "Area Seven", true], ["w3", "Full Name ZZ-3", "Stored Area", false]], "RED the crowned fortnight's top of each line, by the name and area everyone knows");
  assert.equal(waitsInARow(latest.trips), 1, "RED the crown, the winners with their names, and the areas leave together");
  const read = latest.trips.find((trip) => trip.table === WINNERS);
  assert.ok(read && !/timeline|headline_stats/.test(read.asked.get("select") ?? ""), "RED the day-by-day record the card never prints stays behind");
  assert.ok(!(read.asked.get("period_key") ?? "").includes(running), "a fortnight still running has no crown to look for");

  assert.deepEqual(shown((await stars([crown("w4", before), crown("w1", lastClosed, { revoked_at: "2026-12-01T00:00:00Z" })])).answer), [["w4", "Nick Four", null, true]], "RED until the new crown is given, the one before is shown");
  const old = await stars([crown("w5", older)]);
  assert.deepEqual(shown(old.answer), [["w5", "Nick Five", "Area Eight", true]], "RED an older crown is still shown");
  assert.equal(waitsInARow(old.trips), 2, "for one more trip");
  assert.deepEqual((await stars([])).answer, [], "no crown yet, no card");
  assert.deepEqual((await stars([crown("w1", lastClosed)], { failReads: { [WINNERS]: DOWN } })).answer, [], "a failed read shows no card, as before");
  assert.deepEqual(shown((await stars([crown("w1", lastClosed)], { failReads: { areas: DOWN } })).answer), [["w1", "Nick One", null, true], ["w3", "Full Name ZZ-3", "Stored Area", false]], "RED without the areas the names still stand");
}

// ── The double visits ─────────────────────────────────────────────────────────────────────────────────────────────
const VISITS = "crm_visits_unified";
const WEEKS = "phx_crm_double_visit_rows";
const MANAGER = "ZZ-9001";
const REP = "ZZ-9002";
const visit = (n: number, day: string): Row => ({
  agent_crm_id: 7, agent_hr_id: REP, agent_name: "Rep Two ( Area / Line )", ampm: "PM", companion_hr_ids: null, contact_crm_id: 500 + n, contact_name: null, counts_in_kpi: true,
  crm_save_date: `${day}T10:00:00+00:00`, crm_visit_id: n, customer_name: null, double_crm_id: 9, double_hr_id: MANAGER, double_name: "Manager One", double2_crm_id: null, double2_hr_id: null,
  double2_name: null, exclusion_crm_id: 7, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, phoenix_customer_validated: null, source: "ireports360", speciality: "IM",
  visit_date: day, visit_type: 0, visit_type_description: "Regular",
});
/** One visit a week, back to the panel's first month. */
const YEAR: Row[] = [];
for (let day = dayBefore(1); day >= "2026-01-01"; day = dayBefore(YEAR.length * 7 + 1)) YEAR.push(visit(YEAR.length + 1, day));
const visits: StandIn = {
  rpc: { [WEEKS]: ({ p_from, p_to }) => ({ body: YEAR.filter((row) => String(row.visit_date) >= String(p_from) && String(row.visit_date) <= String(p_to)).map((row) => DOUBLE_VISIT_TUPLE_COLUMNS.map((column) => row[column] ?? null)), status: 200 }) },
  tables: {
    employees: [
      { employment_status: "active", full_name: "Manager One", hr_id: MANAGER, is_active: true, job_title: "District Manager" },
      { employment_status: "active", full_name: "Rep Two", hr_id: REP, is_active: true, job_title: "Medical Representative", manager_hr_id: MANAGER },
    ],
    [VISITS]: YEAR,
  },
  unknownRpc: () => ({ body: [], status: 200 }),
};
const manager = createAccessContext({ hrId: MANAGER, loginId: MANAGER, role: parseRoleStrict("District Manager"), source: "dev-header", testPersona: null });

async function testThePanelAsksOnce() {
  await withPostgrestStandIn(visits, async (asked) => {
    await readFocusWeeksIntoMemory();
    const warmed = rpcCalls(asked, WEEKS).length;
    assert.ok(warmed > 0, "the start-up read brings the weeks");
    const first = await getDoubleVisitPortalFocus(manager);
    assert.equal(first?.trend.reduce((sum, month) => sum + month.count, 0), YEAR.length, "every visit of the year is on the panel once");
    assert.equal(rpcCalls(asked, WEEKS).length, warmed, "RED and a new server's first open reads none of them again");

    // The directory and the weeks are in memory now, as they are on a working day.
    const trips = await tripsOf(async () => {
      assert.deepEqual(await getDoubleVisitPortalFocus(manager), first);
    });
    assert.equal(waitsInARow(trips), 1, "RED the visits, the roster, the overrides and the progress leave together");
    assert.deepEqual(trips.filter((trip) => trip.table === VISITS && trip.asked.has("or") && /ZZ-900/i.test(trip.asked.get("or") ?? "")), [], "RED and nobody searches the year for one person's days");
  }, { resets: [_resetSharedReadCache] });
}

async function testTheProgressCountsTheActiveCaseOnly() {
  const day = (caseId: string, status: string, active: string): Row => ({ active_case: { status: active }, case_id: caseId, dv_status: status, evaluator_role: "dm" });
  const standIn: StandIn = {
    tables: {
      probation_cases: [
        { employee_hr_id: "ZZ-1", id: "now", status: "active" },
        { employee_hr_id: "ZZ-1", id: "earlier", status: "closed" },
        { employee_hr_id: "ZZ-2", id: "new", status: "active" },
      ],
      probation_config: [],
      probation_dv_days: [day("now", "validated", "active"), day("earlier", "validated", "closed"), day("earlier", "validated", "closed")],
    },
  };
  const { answer, trips } = await opened(standIn, getActiveProbationDvProgressByEmployee);
  assert.deepEqual([...answer.keys()].sort(), ["zz-1", "zz-2"], "RED a case with no day yet still has its entry");
  const read = trips.find((trip) => trip.table === "probation_dv_days");
  assert.equal(read?.asked.get("active_case.status"), "eq.active", "RED the database cuts the days to the active cases");
  const alone = await opened({ tables: { ...standIn.tables, probation_dv_days: [day("now", "validated", "active")] } }, getActiveProbationDvProgressByEmployee);
  assert.deepEqual(answer, alone.answer, "RED a re-hired rep's earlier case counts for nothing");
  assert.equal(waitsInARow(trips), 1, "RED and it is one trip");
  for (const table of ["probation_cases", "probation_dv_days"]) await assert.rejects(opened({ ...standIn, failReads: { [table]: DOWN } }, getActiveProbationDvProgressByEmployee), `RED ${table} failing is never "no double visit"`);
}

/** The start-up read: the page server's alone, once, and never the server's problem. */
async function testTheWeeksAreReadAtStartUp() {
  const website = { NODE_ENV: "production", PHOENIX_PROCESS_ROLE: "web", RAILWAY_ENVIRONMENT_NAME: "production" };
  _resetDoubleVisitWeeksWarmUp();
  let reads = 0;
  let done!: () => void;
  const ran = new Promise<void>((resolve) => (done = resolve));
  const read = async () => {
    reads += 1;
    setImmediate(done);
    throw new Error("the database is away: the server must not care");
  };
  for (const env of [{ ...website, NODE_ENV: "development" }, { ...website, RAILWAY_ENVIRONMENT_NAME: "" }, { ...website, PHOENIX_PROCESS_ROLE: "worker" }]) {
    assert.equal(startDoubleVisitWeeksWarmUp(env, read, 0).started, false, `RED only the page server on Railway reads them: ${JSON.stringify(env)}`);
  }
  assert.deepEqual(startDoubleVisitWeeksWarmUp(website, read, 0), { started: true });
  assert.equal(startDoubleVisitWeeksWarmUp(website, read, 0).started, false, "once per server");
  const alive = setTimeout(() => {}, 2_000);
  await ran;
  clearTimeout(alive);
  assert.equal(reads, 1);
  _resetDoubleVisitWeeksWarmUp();

  const instrumentation = stripComments(readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8"));
  const at = instrumentation.indexOf('await import("@/lib/double-visit-analytics/warm-weeks")');
  assert.ok(at > instrumentation.indexOf('process.env.NODE_ENV === "production"') && at < instrumentation.indexOf("[schedulers] not started"), "RED started inside the production-build block");
  assert.ok(instrumentation.includes("startDoubleVisitWeeksWarmUp()"));
}

/** A joined read fails whole when its link is gone, so each link these cards join on is held to production's own schema. */
function testTheLinksTheCardsJoinOnExist() {
  const schema = readFileSync(new URL("../supabase/schema/production.sql", import.meta.url), "utf8").replace(/\s+/g, " ");
  for (const [file, join, link] of [
    ["src/lib/early-birds/service.ts", "employees!early_birds_winners_employee_hr_id_fkey(", "early_birds_winners_employee_hr_id_fkey"],
    ["src/lib/probation/intelligence/dv-progress-lookup.ts", "probation_cases!inner(", "probation_dv_days_case_id_fkey"],
  ]) {
    assert.ok(readFileSync(new URL(`../${file}`, import.meta.url), "utf8").includes(join), `${file} joins through ${link}`);
    assert.ok(schema.includes(`ADD CONSTRAINT ${link} FOREIGN KEY`), `RED ${link} is gone from the database, so ${file} reads nothing`);
  }
}

export async function runManagerCardsWaitsTests() {
  testTheLinksTheCardsJoinOnExist();
  await testTheFolderRowAsksOnce();
  await testTheStarsComeInOneTrip();
  await testThePanelAsksOnce();
  await testTheProgressCountsTheActiveCaseOnly();
  await testTheWeeksAreReadAtStartUp();
}
