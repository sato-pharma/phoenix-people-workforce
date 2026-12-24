import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CONFLICT_ANSWER_LABEL,
  conflictAnswerChoices,
  conflictPriority,
  conflictPriorityLine,
  halfDayPeopleSeats,
  halfWords,
  isConflictAnswer,
  isSalesPlannerKind,
  isSharedPlannerKind,
  isWithAPersonKind,
  MANAGER_SHARED_PLANS_PATH,
  overlapLines,
  PLAN_BROWSE_MAX_WEEKS,
  planBrowseCascade,
  planBrowseHref,
  planBrowseReach,
  planBrowseTerritories,
  planBrowseWeeks,
  browsedManagerWeek,
  browsedManagerWeekShown,
  repWeekShown,
  sameDaySamePerson,
  SHARED_PLANNER_KINDS,
  sharedDayHeading,
  sharedPlansAccess,
  sharedPlansTotals,
  sharedWeekPosition,
  withAreaText,
  type SharedHalfDayPeople,
} from "../src/lib/phoenix-crm/manager-plan-sharing-rules.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";

/**
 * Managers' plans (owner, 2026-12-13: "implement this", on A-9's email "Plan alignment"): the senior
 * managers see one another's APPROVED weeks and send a Conflict Request when they have the same person on the same
 * day; the sales manager's plan comes first. Pure rules first, then the source pins that keep the doors shut.
 */

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function half(overrides: Partial<SharedHalfDayPeople> & Pick<SharedHalfDayPeople, "slotId" | "managerHrId">): SharedHalfDayPeople {
  return { date: "2026-12-19", half: "AM", kind: "with_rep", repSeatId: null, scopeDmSeatId: null, areaSeatIds: [], ...overrides };
}

/** A hand-built organogram: two lines, a regional manager over one district, a district straight under the NSM, an Others bucket. */
function browseOrg(): Map<string, OrgSeat> {
  const seat = (seatId: string, tier: string, path: string[], occupantHrId: string | null, extra: Partial<OrgSeat> = {}): OrgSeat => ({
    seatId,
    parentSeatId: path.length > 1 ? path[path.length - 2] : null,
    tier,
    path,
    occupantHrId,
    lineCode: "P",
    lineName: "Pedia",
    areaName: null,
    regionName: null,
    seatLabel: null,
    ...extra,
  });
  const seats = [
    seat("ceo", "CEO", ["ceo"], "AA", { lineCode: null, lineName: null }),
    seat("nsm-p", "NSM", ["ceo", "nsm-p"], "N-1"),
    seat("rsm-p", "RSM", ["ceo", "nsm-p", "rsm-p"], "R-1", { regionName: "Delta" }),
    seat("dm-p1", "DM", ["ceo", "nsm-p", "rsm-p", "dm-p1"], "D-1", { areaName: "Tanta" }),
    seat("t1", "REP", ["ceo", "nsm-p", "rsm-p", "dm-p1", "t1"], "M-1", { areaName: "Tanta 1" }),
    seat("t2", "REP", ["ceo", "nsm-p", "rsm-p", "dm-p1", "t2"], null, { areaName: "Tanta 2" }),
    seat("dm-p2", "DM", ["ceo", "nsm-p", "dm-p2"], "D-2", { areaName: "Giza" }),
    seat("t3", "REP", ["ceo", "nsm-p", "dm-p2", "t3"], "M-3", { areaName: "Giza 1" }),
    seat("oth-p", "DM", ["ceo", "nsm-p", "oth-p"], "X-9", { isOtherPseudoDm: true }),
    seat("t9", "REP", ["ceo", "nsm-p", "oth-p", "t9"], "X-8"),
    seat("nsm-c", "NSM", ["ceo", "nsm-c"], "N-2", { lineCode: "C", lineName: "CNS" }),
    seat("dm-c1", "DM", ["ceo", "nsm-c", "dm-c1"], "D-3", { lineCode: "C", lineName: "CNS", areaName: "Alex" }),
    seat("t4", "REP", ["ceo", "nsm-c", "dm-c1", "t4"], "M-4", { lineCode: "C", lineName: "CNS", areaName: "Alex 1" }),
  ];
  return new Map(seats.map((entry) => [entry.seatId, entry]));
}

export async function runPhoenixCrmManagerPlanSharingTests(): Promise<void> {
  // ── 0. The company browser (owner, 13 Dec 2026: any week, line → managers → rep, the doctors in full) ──
  assert.deepEqual(planBrowseReach({ role: "Marketing Manager", isSuperAdmin: false, writerKind: null, writerLineCodes: [] }), { kind: "company" }, "the Marketing Manager reads the whole company");
  assert.deepEqual(planBrowseReach({ role: "Training Manager", isSuperAdmin: false, writerKind: "tm", writerLineCodes: [] }), { kind: "company" }, "so does the Training Manager");
  assert.deepEqual(planBrowseReach({ role: "CEO", isSuperAdmin: false, writerKind: null, writerLineCodes: [] }), { kind: "company" });
  assert.deepEqual(planBrowseReach({ role: "Employee", isSuperAdmin: true, writerKind: null, writerLineCodes: [] }), { kind: "company" });
  assert.deepEqual(planBrowseReach({ role: "Product Manager", isSuperAdmin: false, writerKind: "pm", writerLineCodes: ["P", "P", ""] }), { kind: "lines", lineCodes: ["P"] }, "a product manager reads his line");
  assert.deepEqual(planBrowseReach({ role: "National Sales Manager", isSuperAdmin: false, writerKind: "nsm", writerLineCodes: ["C"] }), { kind: "lines", lineCodes: ["C"] }, "a national sales manager reads his line");
  assert.deepEqual(planBrowseReach({ role: "Regional Sales Manager", isSuperAdmin: false, writerKind: "rsm", writerLineCodes: ["P"] }), { kind: "tree" }, "a regional manager reads his own team");
  assert.equal(planBrowseReach({ role: "District Manager", isSuperAdmin: false, writerKind: "dm", writerLineCodes: ["P"] }), null, "never a district manager");

  const org = browseOrg();
  const names: Record<string, string> = { "R-1": "Rami", "D-1": "Dina", "D-2": "Dalia", "D-3": "Doaa", "M-1": "Mona", "M-3": "Maged", "M-4": "Marwa", "X-9": "Others" };
  const nameOf = (hrId: string) => names[hrId] ?? hrId;
  const territories = [...org.values()].filter((entry) => entry.tier === "REP");
  assert.deepEqual(planBrowseTerritories({ kind: "lines", lineCodes: ["C"] }, territories, []).map((entry) => entry.seatId), ["t4"], "a line reach keeps that line's territories only");
  assert.deepEqual(planBrowseTerritories({ kind: "tree" }, territories, [org.get("t3")!]).map((entry) => entry.seatId), ["t3"], "a tree reach is the viewer's own");

  const none = planBrowseCascade({ seats: org, territories, asked: { line: null, rsm: "rsm-p", dm: "dm-p1", rep: "t1" }, nameOf });
  assert.deepEqual(none.lines, [{ value: "C", label: "CNS" }, { value: "P", label: "Pedia" }], "the lines first");
  assert.deepEqual(none.choice, { line: null, rsm: null, dm: null, rep: null }, "no line, no lower pick survives");
  assert.deepEqual([none.rsms, none.dms, none.reps], [[], [], []]);

  const line = planBrowseCascade({ seats: org, territories, asked: { line: "P", rsm: null, dm: null, rep: null }, nameOf });
  assert.deepEqual(line.rsms, [{ value: "rsm-p", label: "Rami · Delta" }], "the line's regional managers");
  assert.deepEqual(line.dms.map((option) => option.value), ["dm-p2", "dm-p1"], "every district manager of the line, the Others bucket never");
  assert.deepEqual(line.reps, [], "no rep list before a district manager is picked");

  const underRsm = planBrowseCascade({ seats: org, territories, asked: { line: "P", rsm: "rsm-p", dm: "dm-p2", rep: null }, nameOf });
  assert.deepEqual(underRsm.dms.map((option) => option.value), ["dm-p1"], "a picked regional manager narrows the district managers to his");
  assert.equal(underRsm.choice.dm, null, "a district manager not under the regional manager is dropped");

  const rep = planBrowseCascade({ seats: org, territories, asked: { line: "P", rsm: "rsm-p", dm: "dm-p1", rep: "t1" }, nameOf });
  assert.deepEqual(rep.reps, [{ value: "t1", label: "Mona · Tanta 1" }], "the district manager's reps, a vacant territory left out");
  assert.deepEqual(rep.choice, { line: "P", rsm: "rsm-p", dm: "dm-p1", rep: "t1" });
  const wrongRep = planBrowseCascade({ seats: org, territories, asked: { line: "P", rsm: null, dm: "dm-p2", rep: "t1" }, nameOf });
  assert.equal(wrongRep.choice.rep, null, "a rep from another district manager is dropped");
  const otherLine = planBrowseCascade({ seats: org, territories: territories.filter((entry) => entry.lineCode === "C"), asked: { line: "P", rsm: null, dm: null, rep: null }, nameOf });
  assert.equal(otherLine.choice.line, null, "a line outside the reach is never opened from the address");

  assert.equal(planBrowseHref("2026-12-12", { line: null, rsm: "rsm-p", dm: "dm-p1", rep: "t1" }), "?week=2026-12-12", "no line, no lower pick in the address");
  assert.equal(planBrowseHref("2026-12-12", { line: "P", rsm: null, dm: "dm-p2", rep: "t3" }), "?week=2026-12-12&line=P&dm=dm-p2&rep=t3");
  assert.equal(planBrowseHref("2026-12-12", { line: "P", rsm: "rsm-p", dm: null, rep: "t1" }), "?week=2026-12-12&line=P&rsm=rsm-p", "a rep never stands without his district manager");

  const weeks = planBrowseWeeks("2026-10-05", "2026-12-13");
  assert.equal(weeks[0], "2026-12-19", "the drop list opens on the coming week");
  assert.equal(weeks.at(-1), "2026-10-03", "and reaches back to the week of the first plan — never only four weeks");
  assert.equal(weeks.length, 12);
  assert.deepEqual(planBrowseWeeks(null, "2026-12-13"), ["2026-12-19", "2026-12-12"], "no plan read: this week and the coming one");
  assert.equal(planBrowseWeeks("2020-01-04", "2026-12-13").length, PLAN_BROWSE_MAX_WEEKS, "two years at most");

  assert.equal(repWeekShown("submitted"), true);
  assert.equal(repWeekShown("approved"), true);
  assert.equal(repWeekShown("returned"), true);
  assert.equal(repWeekShown("draft"), false, "a rep's draft is still his own");
  assert.equal(repWeekShown("not_sent"), false);
  assert.equal(browsedManagerWeekShown("dm", "submitted"), true, "a district manager's week shows once sent");
  assert.equal(browsedManagerWeekShown("dm", "draft"), false);
  assert.equal(browsedManagerWeekShown("rsm", "submitted"), false, "a regional manager's, like the circle's, once approved");
  assert.equal(browsedManagerWeekShown("rsm", "approved"), true);
  // A test account reads two worlds, real first (code review, 23 Dec 2026).
  const realDraft = { status: "draft" as const, world: "real" };
  const testApproved = { status: "approved" as const, world: "test" };
  assert.equal(browsedManagerWeek("dm", [realDraft, testApproved]), testApproved, "a real draft never hides an approved test week");
  assert.equal(browsedManagerWeek("dm", [{ status: "submitted" as const, world: "real" }, testApproved])?.world, "real", "the real week first, once it may be shown");
  assert.equal(browsedManagerWeek("rsm", [realDraft]), realDraft, "with none to show, the week there is says why");
  assert.equal(browsedManagerWeek("rsm", []), undefined);

  // ── 1. The circle ────────────────────────────────────────────────────────────────────────────────
  assert.deepEqual([...SHARED_PLANNER_KINDS], ["rsm", "nsm", "pm", "tm"], "regional and national sales managers, product managers, the Training Manager");
  assert.equal(isSharedPlannerKind("dm"), false, "a district manager is not in the circle");
  assert.equal(isSharedPlannerKind("nsm"), true);
  assert.equal(isSharedPlannerKind("anything"), false);
  assert.equal(isSalesPlannerKind("rsm"), true);
  assert.equal(isSalesPlannerKind("nsm"), true);
  assert.equal(isSalesPlannerKind("pm"), false);
  assert.equal(isSalesPlannerKind("tm"), false);

  assert.equal(sharedPlansAccess({ writerKind: "nsm", role: "National Sales Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: "pm", role: "Product Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: "tm", role: "Training Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "Marketing Manager", isSuperAdmin: false }), "reader", "the Marketing Manager asked for it and reads it");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "CEO", isSuperAdmin: false }), "reader");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "HR Manager", isSuperAdmin: true }), "reader");
  assert.equal(sharedPlansAccess({ writerKind: "dm", role: "District Manager", isSuperAdmin: false }), null, "a district manager never opens it");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "Medical Rep", isSuperAdmin: false }), null, "a rep never sees any of it");

  // ── 2. Who a half-day is with ──────────────────────────────────────────────────────────────────
  assert.equal(isWithAPersonKind("with_rep"), true);
  assert.equal(isWithAPersonKind("with_dm"), true);
  assert.equal(isWithAPersonKind("with_area"), true);
  assert.equal(isWithAPersonKind("admin"), false);
  assert.equal(isWithAPersonKind("single_visit"), false);
  assert.equal(isWithAPersonKind("with_senior"), false);
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_rep", repSeatId: "REP-1", scopeDmSeatId: "DM-1", areaSeatIds: ["A-1"] }), ["REP-1"], "With a rep is the rep alone");
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_dm", repSeatId: null, scopeDmSeatId: "DM-1", areaSeatIds: ["A-1", "A-2", "A-1"] }), ["DM-1", "A-1", "A-2"]);
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_area", repSeatId: null, scopeDmSeatId: null, areaSeatIds: ["A-3"] }), ["A-3"]);
  assert.deepEqual(halfDayPeopleSeats({ kind: "admin", repSeatId: "REP-1", scopeDmSeatId: "DM-1", areaSeatIds: ["A-1"] }), [], "Admin is with nobody of the field");

  // ── 3. The same day, the same person ───────────────────────────────────────────────────────────
  const overlaps = sameDaySamePerson([
    half({ slotId: "s1", managerHrId: "A-12", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s2", managerHrId: "B-155", half: "PM", kind: "with_area", areaSeatIds: ["REP-1"] }),
    half({ slotId: "s3", managerHrId: "A-12", half: "PM", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s4", managerHrId: "B-122", date: "2026-12-20", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s5", managerHrId: "AI-0037", kind: "with_rep", repSeatId: "REP-9" }),
    half({ slotId: "s6", managerHrId: "OF-0006", kind: "admin", repSeatId: "REP-1" }),
  ]);
  assert.deepEqual(
    overlaps.get("s1")?.map((entry) => entry.slotId),
    ["s2"],
    "the other half of the same DATE counts ('the same day'); his own other half, another date, another rep and Admin never do",
  );
  assert.deepEqual(overlaps.get("s2")?.map((entry) => entry.slotId), ["s1", "s3"]);
  assert.equal(overlaps.has("s4"), false);
  assert.equal(overlaps.has("s5"), false);
  assert.equal(overlaps.has("s6"), false);
  assert.equal(
    sameDaySamePerson([half({ slotId: "x1", managerHrId: "a-12", repSeatId: "REP-1" }), half({ slotId: "x2", managerHrId: "A-12", repSeatId: "REP-1" })]).size,
    0,
    "one manager's halves never meet each other, however his HR ID is spelled",
  );

  // Preview of PR 1090 (2026-12-13): OF-0006's morning read "Same person that day: Adly Mohamed" twice, once per
  // half of his — one line per manager and plan, naming both halves.
  assert.deepEqual(
    overlapLines([
      { name: "Adly Mohamed", half: "AM", text: "With Osama Mahmoud (district manager) · Assuit 2" },
      { name: "Adly Mohamed", half: "PM", text: "With Osama Mahmoud (district manager) · Assuit 2" },
      { name: "Hafez Shehata", half: "PM", text: "With Yasmeen Yacob · Dakahlia 3" },
    ]),
    [
      { name: "Adly Mohamed", halves: "AM and PM", text: "With Osama Mahmoud (district manager) · Assuit 2" },
      { name: "Hafez Shehata", halves: "PM", text: "With Yasmeen Yacob · Dakahlia 3" },
    ],
    "one manager's two halves with the same person are ONE line naming both, never the same line twice",
  );

  // ── 4. The sales manager's plan comes first ─────────────────────────────────────────────────────
  assert.equal(conflictPriority("nsm", "pm"), "sender");
  assert.equal(conflictPriority("tm", "rsm"), "recipient");
  assert.equal(conflictPriority("nsm", "rsm"), null, "two sales managers: neither comes first");
  assert.equal(conflictPriority("pm", "tm"), null);
  assert.deepEqual(conflictAnswerChoices("pm", "nsm"), ["i_change", "together"], "a product manager cannot keep his plan against a sales manager's request");
  assert.deepEqual(conflictAnswerChoices("tm", "rsm"), ["i_change", "together"]);
  assert.deepEqual(conflictAnswerChoices("nsm", "pm"), ["i_change", "together", "mine_stays"], "the sales manager may keep his");
  assert.deepEqual(conflictAnswerChoices("nsm", "nsm"), ["i_change", "together", "mine_stays"]);
  assert.match(conflictPriorityLine("nsm", "pm") ?? "", /sales manager's plan comes first/);
  assert.equal(conflictPriorityLine("pm", "tm"), null);
  assert.equal(isConflictAnswer("mine_stays"), true);
  assert.equal(isConflictAnswer("refuse"), false);
  assert.deepEqual(Object.keys(CONFLICT_ANSWER_LABEL).sort(), ["i_change", "mine_stays", "together"]);

  // ── 5. Words ───────────────────────────────────────────────────────────────────────────────────
  assert.equal(halfWords("AM"), "morning");
  assert.equal(halfWords("PM"), "afternoon");
  assert.equal(sharedDayHeading("2026-12-19"), "Saturday 19 Dec", "built from digits, the same bytes on the server and in the browser");
  assert.equal(sharedDayHeading("not-a-day"), "not-a-day");

  // ── 6. Source pins ─────────────────────────────────────────────────────────────────────────────
  const service = source("src/lib/phoenix-crm/server/manager-plan-sharing.ts");
  assert.doesNotMatch(service.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /phoenix_crm_manager_visits/, "the view never reads or writes a visit");
  assert.match(service, /if \(owner === me \? plan\.isTest !== isTest : plan\.status !== "approved"\) return false;/, "others are shown only once approved; his own week, of his own world, in any state");
  assert.match(service, /if \(access !== "planner" \|\| !kind \|\| !isSharedPlannerKind\(kind\)\)/, "only a planner of the circle sends a request");
  assert.match(service, /plan\.status !== "approved"/, "a request is only about an approved week");
  assert.match(service, /conflictAnswerChoices\(row\.toKind, row\.fromKind\)\.includes\(raw\.answer\)/, "the server refuses \"My plan stays\" against a sales manager");
  assert.doesNotMatch(service, /sendEmail|resend|@\/emails\//i, "never email from Phoenix CRM");

  const page = source("app/employee-portals/plans/managers/page.tsx");
  assert.match(page, /!mayOpenSharedPlans\(viewer\)\) redirect/, "the page shuts its door on anyone outside the circle");
  assert.equal(MANAGER_SHARED_PLANS_PATH, "/employee-portals/plans/managers");

  const board = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(board, /view\.writer && isSharedPlannerKind\(view\.writer\.kind\) \?/, "the week step offers the button to the circle's planners only — never a district manager");
  const calendar = source("app/employee-portals/plans/calendar/page.tsx");
  assert.match(calendar, /mayOpenSharedPlans/, "the Planning Calendar shows the button to the circle only");

  assert.match(service, /withoutUnsentDays/, "a browsed rep's unsent day shows its state, never its doctors");
  assert.match(service, /planBrowseTerritories\(reach, openTerritories, viewer\.scopeTerritories\)/, "the browser reads only the territories its reach allows");
  const report = source("src/lib/phoenix-crm/server/daily-plan-report.ts");
  assert.match(report, /directionsHref: item\.placeId \? directionsUrl\(/, "each planned doctor carries the way to his validated place, clickable");

  const screen = source("src/components/phoenix-crm/manager-shared-plans.tsx");
  assert.match(screen, /id="plan-browse-week"/, "a week drop list, any week");
  assert.match(screen, /DailyPlanSection/, "a rep's week shows every doctor in full, as the daily plan report does");
  assert.match(screen, /showIntro=\{false\}/, "no how-to-read paragraph above a rep's week on Managers' Plans (owner, 13 Dec 2026: \"remove this irrelevant text\")");
  assert.match(screen, /text-sky-800/, "the same person, the same day is a sky line");
  assert.doesNotMatch(screen, /rose-|red-|amber-|AlertTriangle|rounded/, "never a warning colour, never a round corner");

  // An area half-day names the rep on that area (owner, 13 Dec 2026: "show the rep name, not an area … رنا عادل أسيوط 2").
  assert.equal(withAreaText("Assuit 2", ["Rabo Abdelazim"]), "With Rabo Abdelazim · Assuit 2");
  assert.equal(withAreaText("Gharbia 1 (Tanta)", ["Rabo Abdelazim", "Omar Ali"]), "With Rabo Abdelazim and Omar Ali · Gharbia 1 (Tanta)");
  assert.equal(withAreaText("Assuit 2", []), "An area · Assuit 2", "a vacant area keeps \"An area\"");
  assert.match(service, /seat\?\.tier === TERRITORY_TIER \? seatOccupants\(seat\) : \[\]/, "only a rep's own area names its rep");
  assert.match(service, /slot\.areaSeatId \? seatOccupants\(/, "the area's rep is in the one names read");

  // The tiles count what the page shows; the week knows where it stands against Cairo's today.
  const totals = sharedPlansTotals({
    people: [
      { status: "approved", halves: [{ kind: "with_rep", alsoThere: [] }, { kind: "with_area", alsoThere: ["x"] }] },
      { status: "submitted", halves: [{ kind: "admin", alsoThere: [] }] },
    ],
    notApproved: [{}, {}],
  } as never);
  assert.equal(totals.planners, 4);
  assert.equal(totals.approved, 1);
  assert.equal(totals.notApproved, 3, "the viewer's own unapproved week counts as not approved");
  assert.equal(totals.halves, 3);
  assert.equal(totals.samePerson, 1);
  assert.equal(totals.byKind.with_area, 1);
  assert.equal(sharedWeekPosition("2026-12-12", "2026-12-13"), "current");
  assert.equal(sharedWeekPosition("2026-12-05", "2026-12-13"), "past");
  assert.equal(sharedWeekPosition("2026-12-19", "2026-12-13"), "ahead");

  const migration = source("supabase/migrations/20261213160611_phoenix_crm_manager_plan_conflicts.sql");
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on (table )?public\.phoenix_crm_manager_plan_conflicts from anon, authenticated/i);

  // A test account reads the real managers' approved weeks and keeps its own week test (owner, 2026-11-09, "Real data
  // everywhere", then "Own screens stay test"). Read in the test world alone, the circle listed test weeks only.
  assert.match(
    service,
    /regionalReportWorlds\(viewer\)\.map\(\(world\) =>\s*loadManagerPlansInRange\(\{ from: weekStart, to: addDaysIso\(weekStart, 6\), isTest: world, plannerKinds: \[\.\.\.SHARED_PLANNER_KINDS\] \}\),/,
    "the circle reads the real world, and the test one beside it for a test account",
  );
  assert.match(service, /canRequest: access === "planner" && !isViewer && plan\.isTest === isTest && plan\.status === "approved"/, "a Conflict Request is offered only on a week of his own world");
  assert.match(service, /const worlds = personKey\(viewer\.hrId\) === hrId \? \[viewer\.isTestPersona\] : regionalReportWorlds\(viewer\);/, "the browser reads a manager's real week too");
}
