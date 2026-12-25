import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { getNavigationSections } from "../src/config/system-navigation.ts";
import { HR_ROLE_BUNDLES, isSalaryBlindRole } from "../src/lib/auth/hr-functions.ts";
import { buildPermissionLookup, permissionMatrix } from "../src/lib/auth/permissions.ts";
import { isPageFencedForRole } from "../src/lib/auth/seat-page-fences.ts";
import {
  buildHrOperationsScoreboard,
  groupHrOperationsTiles,
  HR_OPERATIONS_TILE_GROUPS,
  joinerMarks,
  joinersDue,
  peopleLeaving,
} from "../src/lib/hr/hr-operations-overview-logic.ts";
import { getHrOperationsOverview } from "../src/lib/hr/hr-operations-overview.ts";
import { loadCalendar } from "../src/lib/hr/talent-acquisition-overview.ts";
import { loadHrOpsReportsQueue } from "../src/lib/hr-ops-reports/queue.ts";
import { getSections } from "../src/lib/navigation/active-path.ts";
import { isPrivateCalendarGlobalViewer } from "../src/lib/private-calendar/logic.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE HR OPERATIONS SPECIALIST'S LANDING PAGE AND SIDEBAR (owner, 2026-11-03): "design it to be
 * identical in design and identy to the talnt acqyuisition and godmode premium polish it and add hr
 * calen dars and interview calendar and add some relevent modules in her account and side bar".
 *
 * Four things must stay true however the page is reworked: it is the Talent Acquisition page's own
 * parts, she stays salary-blind, she only VIEWS the Interview Calendar, and what the new grants carry
 * in that she was not given stays fenced.
 */

const SEAT = "HR Administration";
const PAGE = "src/components/hr/hr-operations-overview.tsx";
const LOADER = "src/lib/hr/hr-operations-overview.ts";
const ROUTE = "app/(admin)/admin/hr-command-center/page.tsx";

const code = (file: string) => stripComments(readFileSync(file, "utf8"));

function railHrefs(role: string): string[] {
  return getSections(
    getNavigationSections("hr"),
    "hr",
    buildPermissionLookup(permissionMatrix, role as never),
    role as never,
  ).flatMap((section) => section.items.map((item) => item.href));
}

function testTheRouteGivesHerThisPageByHerBundle() {
  const route = code(ROUTE);
  assert.match(route, /hrBundleForRole\(access\.role\) === HR_OPERATIONS_SPECIALIST_SEAT/, "split on her bundle, never a second list");
  assert.match(route, /<HrOperationsOverview data=\{data\} identity=\{identity\} notices=\{<HomeNoticeCards \/>\} \/>/, "the route renders her page");
  assert.match(route, /getHrOperationsOverview\(access,/, "and only her loader runs for her");
}

function testThePageIsTheTalentAcquisitionPagesOwnParts() {
  const page = code(PAGE);
  for (const part of ["PhoenixIdentityStrip", "TaScoreboard", "TaCommandRail", "MetricTile", "TaTodayInterviews", "TaDatedPeople", "TalentAcquisitionCalendar", "HrOnVacationToday", "HrMyRecord"]) {
    assert.ok(page.includes(`<${part}`), `her page draws the shared ${part}`);
  }
  assert.ok(!/function MetricTile|function KpiCard/.test(page), "a card is imported, never copied, so the two pages cannot drift");
  assert.ok(!page.includes("HrCommandCharts"), "the generic page's charts stay off, as on the Talent Acquisition page");
  assert.match(page, /hiredWindow=\{null\}/, "no Hired window: nothing on this seat counts hires");
  assert.ok(!/\brounded-(?!none)/.test(page), "square edges");
  assert.ok(!page.includes("overflow-x-auto"), "never a horizontal scroll");
  assert.ok(!page.includes("truncate"), "never an ellipsis");
}

function testNothingOnHerPageCarriesMoneyOrAnOffer() {
  const loader = code(LOADER);
  assert.ok(!loader.includes("listOffers"), "listOffers selects the letter's money; her joiners come from getHiringJoiners");
  assert.match(loader, /getHiringJoiners\(\)/, "the narrow joiner read");

  const leaving = peopleLeaving(
    [
      { effectiveDate: "2026-11-05", employeeName: "Going Soon", id: "1", jobTitle: "Accountant", settlement: { net: 999 }, status: "approved" } as never,
      { effectiveDate: "2026-11-06", employeeName: "Was Refused", id: "2", jobTitle: null, status: "rejected" },
      { effectiveDate: "2026-11-06", employeeName: "Called It Off", id: "3", jobTitle: null, status: "cancelled" },
      { effectiveDate: "2026-11-06", employeeName: "Already Gone", id: "4", jobTitle: null, status: "completed" },
      { effectiveDate: "2027-03-01", employeeName: "Far Off", id: "5", jobTitle: null, status: "submitted" },
    ],
    "2026-11-03",
  );
  assert.deepEqual(
    leaving.rows,
    [{ dateKey: "2026-11-05", href: "/hr/resignations", id: "1", name: "Going Soon", title: "Accountant" }],
    "only an open resignation inside the fortnight, and only its name, title and date: the settlement stays on the server",
  );

  const marks = joinerMarks([
    { mobile: "010", name: "Soon", notes: "private", offerId: "a", startKey: "2026-11-10", title: null } as never,
    { name: "No Day Yet", offerId: "b", startKey: "", title: "Rep" },
  ]);
  assert.deepEqual(
    marks,
    [{ dateKey: "2026-11-10", href: "/hr/hiring-documents", id: "a", name: "Soon", title: "" }],
    "a joiner reaches the page as name, title and day; one with no day yet has no place on a calendar",
  );
  assert.equal(isSalaryBlindRole(SEAT), true, "she is still the salary-blind seat");
}

function testAFailedReadIsNeverDrawnAsNobodyOrAsAZero() {
  assert.equal(joinersDue(null, "2026-11-03").loaded, false, "a failed joiner read is said on the panel");
  assert.equal(peopleLeaving(null, "2026-11-03").loaded, false, "and a failed resignations read");
  assert.equal(joinersDue([], "2026-11-03").loaded, true, "an empty list is a real answer");

  const all = buildHrOperationsScoreboard({
    joiners: { confirmed: 0, total: 0 },
    records: { active: 0, incomplete: 0 },
    reports: { reviewed: 0, toReview: 0 },
  });
  assert.equal(all.length, 3);
  for (const card of all) {
    assert.equal(card.rate, null, `${card.key}: nothing to divide by is a sentence, never 0%`);
    assert.ok(card.emptyLabel.length > 0);
  }
  assert.deepEqual(
    buildHrOperationsScoreboard({ joiners: null, records: null, reports: { reviewed: 3, toReview: 1 } }).map((card) => [card.key, card.rate]),
    [["reports-answered", 0.75]],
    "a source that did not load leaves its card out",
  );
  assert.equal(
    buildHrOperationsScoreboard({ joiners: null, records: { active: 10, incomplete: 4 }, reports: null })[0].numerator,
    6,
    "complete records are the active ones minus the incomplete",
  );
}

function testTheSixFiguresStandInThreeGroups() {
  const keys = HR_OPERATIONS_TILE_GROUPS.flatMap((group) => [...group.tileKeys]) as string[];
  assert.equal(keys.length, 6, "six figures across, as on the Talent Acquisition page");
  const tiles = [...keys, "no-manager", "contracts-hr", "hr-reports-submitted"].map((key) => ({ key }));
  const groups = groupHrOperationsTiles(tiles);
  assert.deepEqual(groups.map((group) => group.label), ["Review", "People", "Follow-ups"]);
  assert.equal(groups.flatMap((group) => group.tiles).length, 6, "a builder's other figures stay off this page");
  assert.deepEqual(
    groupHrOperationsTiles([{ key: "headcount" }]).map((group) => group.key),
    ["people"],
    "a group whose source did not load is left out, never a row of zeroes",
  );
}

function testSheOnlyViewsTheInterviewCalendar() {
  const page = code(PAGE);
  assert.match(page, /<TaTodayInterviews readOnly/, "today's panel never tells her to book");
  assert.match(
    code("src/lib/recruitment/interview-calendar.ts"),
    /if \(access\.role === "HR Administration"\) return false;\s+if \(isInterviewCalendarOwner\(access\)\) return true;/,
    "the request gate refuses her seat first: every page and the request route ask mayRequestInterviews",
  );
  assert.ok(!/press a free time|ask for an interview|Book on/i.test(page), "and no word on her page does");
  assert.match(
    code("src/components/hr/talent-acquisition/today-interviews.tsx"),
    /readOnly \? "Open the calendar" : "Book on the calendar"/,
    "the panel's quiet link follows the prop",
  );
}

function testHerSidebarHoldsTheCalendarsAndTheModules() {
  const rail = railHrefs(SEAT);
  for (const href of [
    "/hr/admin/hr-command-center",
    "/hr/hr-calendar",
    "/hr/admin/company-calendar",
    "/hr/recruitment/interview-calendar",
    "/hr/admin/private-calendars",
    "/hr/admin/weekly-plans/calendar",
    "/hr/reports/vacancies",
    "/hr/admin/vacation-report",
    "/hr/workspace/fingerprint-report",
  ]) {
    assert.ok(rail.includes(href), `${href} is on her sidebar`);
    assert.equal(isPageFencedForRole(SEAT as never, href), false, `${href} opens for her: a row must never bounce`);
  }
  assert.equal(
    rail.filter((href) => href === "/hr/recruitment/interview-calendar").length,
    1,
    "the Interview Calendar is one row",
  );
  // Every door on her page is a page on her sidebar.
  const doors = [...code(PAGE).matchAll(/\{ href: "([^"]+)", icon:/g)].map((match) => match[1]);
  assert.equal(doors.length, 5, "the five calendar doors");
  for (const door of doors) assert.ok(rail.includes(door), `${door} is a door she can walk through`);

  for (const href of ["/hr/spotlight", "/hr/admin/early-birds", "/hr/workspace"]) {
    assert.ok(!rail.includes(href), `${href} is not on her sidebar`);
  }
  // Opened to her 2026-11-04 (owner: the Office Coordinator selects employees and prints cards).
  assert.equal(rail.filter((href) => href === "/hr/business-cards").length, 1, "Business Cards is one row on her sidebar");
  assert.equal(isPageFencedForRole(SEAT as never, "/hr/business-cards"), false, "and it opens for her: a row must never bounce");
}

// The owner's "Open it for her" (2026-11-03). The row alone would land her on her own calendar, so the
// page's own rule must admit her, and it must not spread to the two seats that were never offered it.
function testPrivateCalendarsOpensForHerAndNoOtherNewSeat() {
  const viewer = (role: string) =>
    isPrivateCalendarGlobalViewer({ hrId: "TEST-1", loginId: "TEST-1", role, scope: "company" } as never, []);
  assert.equal(viewer(SEAT), true, "the page's own rule admits her, or the row bounces");
  assert.equal(viewer("HR Operations"), false, "HR Operations was not offered it");
  assert.equal(viewer("HR Advisory"), false, "HR Advisory was not offered it");
  assert.doesNotMatch(
    code("src/lib/private-calendar/export.ts"),
    /EGP|salary/i,
    "the calendar she can now export for anyone carries no pay",
  );
}

function testWhatTheNewGrantsCarryInStaysFenced() {
  const matrix = (permissionMatrix as unknown as Record<string, Record<string, readonly string[]>>)[SEAT];
  assert.deepEqual([...(matrix.hr_calendar ?? [])], ["read"], "the Company Calendar, to read");
  assert.deepEqual([...(matrix.weekly_plans ?? [])], ["read"], "the Planning Calendar, to read");
  assert.deepEqual([...(matrix.vacancies ?? [])], ["read"], "the Vacancies Report, to read");
  assert.equal(matrix.milestones, undefined, "Milestones widens only on his words naming it (2026-09-23)");
  assert.equal(matrix.spotlight, undefined, "Spotlight prints sales in EGP and stays shut");
  assert.ok(([...HR_ROLE_BUNDLES[SEAT]] as string[]).includes("hr_calendars"), "a seat grant, through a function");
  assert.ok(!([...HR_ROLE_BUNDLES[SEAT]] as string[]).includes("recognition"), "not the function that carries Spotlight");

  for (const path of [
    "/admin/field-workforce-compliance",
    "/admin/field-workforce-compliance/visits/B-1/2026-11-03",
    "/admin/crm-tools",
    "/admin/weekly-plans",
    "/admin/approvals/plan",
    "/admin/approvals/plan/1",
    "/admin/pm-products",
  ]) {
    assert.equal(isPageFencedForRole(SEAT as never, path), true, `${path} stays closed to her`);
  }
  assert.equal(isPageFencedForRole(SEAT as never, "/admin/weekly-plans/calendar"), false, "the Planning Calendar itself is hers");
}

const HER = { hrId: "OF-1", loginId: "OF-1", role: SEAT, scope: "company", source: "session" } as const;
const NOW = new Date("2026-12-25T02:30:00Z");

function reportsDatabase(): StandIn {
  const report = (id: string, kind: string, periodKey: string, status: string) => ({
    built_at: "2026-12-20T03:00:00Z", field_from: null, field_to: null, id, incomplete_sections: [], kind, office_from: null, office_to: null,
    period_key: periodKey, status, submitted_at: null,
  });
  const line = (id: number, reportId: string, workDate: string, facts: Record<string, unknown> = {}) => ({
    carried_from_line_id: null, decision: null, flags: [], hr_key: "t1", id: `00000000-0000-4000-8000-00000000000${id}`, report_id: reportId, review_action: null,
    section: "office", work_date: workDate, ...facts,
  });
  return {
    tables: {
      ats_interview_bookings: [],
      ats_interview_calendar_shares: [],
      ats_interview_sessions: [],
      company_calendar_events: [],
      employees: [],
      hr_ops_report_lines: [
        line(1, "weekly", "2026-12-13", { flags: ["late"] }),
        line(2, "weekly", "2026-12-14", { flags: ["no_punch"], review_action: "confirm" }),
        // No flag, and she raised it herself.
        line(3, "weekly", "2026-12-15", { review_action: "reject" }),
        // Flagged, and its day is already decided in the daily report: carried, so nobody answers it again.
        line(4, "weekly", "2026-12-16", { flags: ["late"] }),
        line(5, "daily", "2026-12-16", { decision: "approved", flags: ["late"], review_action: "confirm" }),
        line(6, "weekly", "2026-12-17"),
      ],
      hr_ops_reports: [report("weekly", "weekly", "weekly:2026-12-12", "in_review"), report("daily", "daily", "daily:2026-12-16", "decided")],
    },
  };
}

/**
 * HER PAGE WAITS FOR NOTHING IT DOES NOT NEED (25 Dec 2026, "Fix that page"). It read all 8,539 rows of her reports to
 * count about one in ten, ten requests one after another, and her calendar began only when they were in: 5 s, now 2.
 */
async function testHerReportsAreCountedFromTheRowsThatCount() {
  await withPostgrestStandIn(reportsDatabase(), async (seen) => {
    const queue = await loadHrOpsReportsQueue();
    assert.deepEqual(queue.summary, { inReview: 1, rowsToAnswer: 1, rowsToDecide: 0, submitted: 0 });
    assert.deepEqual(
      queue.reports.map((report) => [report.kind, report.progress]),
      [
        ["weekly", { decided: 0, flagged: 3, reviewed: 2, toDecide: 3, toReview: 1 }],
        ["daily", { decided: 1, flagged: 1, reviewed: 1, toDecide: 0, toReview: 0 }],
      ],
      "the day decided in the daily report is carried, and no total is given, because not every row is read",
    );
    const reads = seen.filter((entry) => entry.table === "hr_ops_report_lines" && entry.params.has("report_id"));
    assert.equal(reads.length, 1);
    assert.equal(reads[0]?.params.get("or"), "(flags.neq.{},review_action.not.is.null)", "only the rows with a flag or a review");
  });
}

async function testHerCalendarStartsWithThePage() {
  await withPostgrestStandIn(reportsDatabase(), async (seen) => {
    const data = await getHrOperationsOverview(HER, { now: NOW });
    assert.ok(data);
    const first = (table: string) => seen.findIndex((entry) => entry.table === table);
    assert.ok(first("hr_ops_report_lines") > 0 && first("ats_interview_bookings") > 0, "both were read");
    assert.ok(first("ats_interview_calendar_shares") < first("hr_ops_report_lines"), "the calendar does not wait for her reports");
  });

  // The month's interviews go out beside the company calendar, and the joining days are waited for at the end.
  await withPostgrestStandIn(reportsDatabase(), async (seen) => {
    let give: (joiners: { dateKey: string; href: string; id: string; name: string; title: string }[]) => void = () => undefined;
    const joiners = new Promise<Parameters<typeof give>[0]>((resolve) => { give = resolve; });
    const loading = loadCalendar(HER, { joiners, now: NOW });
    const weeksAsked = () => new Set(seen.filter((entry) => entry.table === "ats_interview_bookings").map((entry) => entry.params.getAll("starts_at").join())).size;
    for (let turn = 0; turn < 400 && weeksAsked() < 7; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(weeksAsked() >= 7, `every week of the month is asked before the joiners are known, saw ${weeksAsked()}`);
    const company = seen.findIndex((entry) => entry.table === "company_calendar_events");
    const bookingsBefore = seen.slice(0, company).filter((entry) => entry.table === "ats_interview_bookings").length;
    assert.ok(company > 0 && bookingsBefore >= 7, `and beside the company calendar, not after it, saw ${bookingsBefore}`);
    give([{ dateKey: "2026-12-28", href: "/hr", id: "1", name: "New Person", title: "Accountant" }]);
    const { calendar } = await loading;
    assert.deepEqual(calendar.month.marksByDay["2026-12-28"], [{ kind: "joining", title: "New Person joins" }]);
    assert.equal(calendar.month.weeks.length, 6);
  });
}

export async function runHrOperationsOverviewTests() {
  testTheRouteGivesHerThisPageByHerBundle();
  testThePageIsTheTalentAcquisitionPagesOwnParts();
  testNothingOnHerPageCarriesMoneyOrAnOffer();
  testAFailedReadIsNeverDrawnAsNobodyOrAsAZero();
  testTheSixFiguresStandInThreeGroups();
  testSheOnlyViewsTheInterviewCalendar();
  testHerSidebarHoldsTheCalendarsAndTheModules();
  testPrivateCalendarsOpensForHerAndNoOtherNewSeat();
  testWhatTheNewGrantsCarryInStaysFenced();
  await testHerReportsAreCountedFromTheRowsThatCount();
  await testHerCalendarStartsWithThePage();
}
