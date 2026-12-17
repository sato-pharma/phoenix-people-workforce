import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { repRateCell } from "../src/lib/business-review/pack/kpi-sections.ts";
import { crmMonthFromBoardRow } from "../src/lib/coaching/rep-development/focus-share.ts";
import { computeCallRate, type VisitForCallRate } from "../src/lib/crm/call-rate.ts";
import { kpiIndexOf } from "../src/lib/crm/kpi-index.ts";
import {
  buildKpiPodium,
  joinKpiRows,
  kpiTeamFigures,
  stampKpiAmNotAsked,
  sumKpiTeamTotals,
  type KpiRepRow,
} from "../src/lib/crm/kpis-board.ts";
import { pmOnlyRepKeys } from "../src/lib/crm/pm-only-reps.ts";
import type { WeeklySheetRep } from "../src/lib/crm/weekly-sheet.ts";
import { filterWeeklySheetDistricts, weeklySheetRepVerdicts, weeklySheetShowCounts, weeklySheetTotals } from "../src/lib/crm/weekly-sheet-summary.ts";
import { buildExceptions, type TerritoryFacts } from "../src/lib/phoenix-crm/exceptions.ts";
import { factsForWindow, type RankRawData, type RankRosterRep } from "../src/lib/rep-ranks/rank-facts.ts";
import { pillarScores, scoredPillarCount, totalOf } from "../src/lib/rep-ranks/scoring.ts";
import { ownVisitsOf } from "../src/lib/sales/dm-assessment/compute.ts";

// OWNER, 2026-12-17: "leave Ahmed Farag and Mohamed Gamal out of the morning visit KPI". Both are part
// time, afternoons only (`employees.work_half` = `pm_only`), had never logged a morning visit, and read a
// red 0% against 2 a day. The rule is the contract's, never a list of names: the AM rate is ABSENT, his
// days and his AM visits leave the team's AM figure together, and every other measure keeps scoring him.

// 2026-08-01 is a Saturday, so 1-5 August is five working days.
const WINDOW = { dateFrom: "2026-08-01", dateTo: "2026-08-05" };
const COMPANY = { kind: "company", basis: "company", label: "test" } as const;
const range = (from: number, count: number) => Array.from({ length: count }, (_, index) => from + index);

function visit(crmId: number, contact: number, ampm: "AM" | "PM"): VisitForCallRate {
  return {
    agent_crm_id: crmId,
    agent_hr_id: `AI-000${crmId}`,
    agent_name: `Rep ${crmId}`,
    ampm,
    comment: null,
    contact_crm_id: contact,
    crm_save_date: "2026-08-02T11:00:00",
    speciality: null,
    visit_date: "2026-08-02",
    visit_type: 0,
    visit_type_description: "Regular Visit",
  };
}

// Rep 1 works the whole day: 10 AM visits (2 a day, 100%) and 25 PM.
// Rep 2 works afternoons only: 25 PM, and one AM visit he made anyway.
const VISITS = [
  ...range(101, 10).map((contact) => visit(1, contact, "AM")),
  ...range(201, 25).map((contact) => visit(1, contact, "PM")),
  ...range(301, 25).map((contact) => visit(2, contact, "PM")),
  visit(2, 401, "AM"),
];

function reportOf() {
  // Every visit is proved by a check-in of its own, so the board's proved counts are the visits above.
  const checkins = VISITS.map((row) => ({ agent_crm_id: row.agent_crm_id, check_date: "2026-08-02T10:55:00", contact_crm_id: row.contact_crm_id }));
  return computeCallRate(VISITS, checkins, { ...WINDOW, basis: "verified" });
}

function rows(): KpiRepRow[] {
  const report = reportOf();
  return joinKpiRows({
    amTarget: 2,
    basis: report.basis,
    callRates: report.reps,
    docLists: [],
    pmTarget: 10,
    scope: COMPANY,
    workingDays: report.workingDays,
  });
}

const rowOf = (all: readonly KpiRepRow[], crmId: number): KpiRepRow => {
  const found = all.find((row) => row.agentCrmId === crmId);
  assert.ok(found, `rep ${crmId} is on the board`);
  return found;
};

function facts(over: Partial<TerritoryFacts>): TerritoryFacts {
  return {
    hasRep: true,
    lastWorkingDayVisits: 5,
    leaveCoversWholeWeek: false,
    leaveFullDaysInWindow: 0,
    leaveOnLastWorkingDay: false,
    lineName: "CNS",
    lineOpenedOn: null,
    noVisitStreak: null,
    planItems: 40,
    planReturnedDay: null,
    planStatus: "approved",
    readiness: null,
    repName: "Rep",
    seatId: "seat",
    territoryName: "Giza",
    windowAmVisits: 0,
    windowPmVisits: 60,
    windowWorkingDays: 6,
    ...over,
  };
}

function sheetRep(over: Partial<WeeklySheetRep>): WeeklySheetRep {
  return {
    accounts: [],
    accountsMet: 0,
    am: 10,
    amTarget: 10,
    leaveDays: 0,
    person: "Rep",
    pharmacies: 0,
    pm: 50,
    pmTarget: 50,
    seatId: "seat",
    territory: "Giza",
    vacant: false,
    waiting: 0,
    workingDays: 5,
    ...over,
  };
}

/** One week of Phoenix Ranks data for two reps of the same seat pattern, neither with an AM visit. */
function ranksData(): RankRawData {
  const rep = (hrIdKey: string, amNotAsked: boolean): RankRosterRep => ({
    amNotAsked,
    areaName: "Giza",
    hrIdKey,
    lineName: "CNS",
    regionName: null,
    repName: hrIdKey,
    seatIds: [`seat-${hrIdKey}`],
    startDay: "2026-10-03",
  });
  return {
    callRateTargets: { am: 2, pm: 10 },
    customers: [],
    gradeTargets: { AM: {}, PM: {} },
    holidays: new Set<string>(),
    leave: new Set<string>(),
    placeCases: [],
    planDays: [],
    roster: [rep("cn0017", true), rep("cn0001", false)],
    saves: [],
    starts: new Map(),
    visits: [],
  };
}

export function runKpisAmNotAskedTests() {
  // ── 1. Who it is: the contract on the employee record ──────────────────────────────────────────
  const pmOnly = pmOnlyRepKeys([
    { hr_id: "AI-0002", work_half: "pm_only" },
    { hr_id: "AI-0001", work_half: "full_day" },
    { hr_id: "AI-0009", work_half: "am_only" },
    { hr_id: null, work_half: "pm_only" },
  ]);
  assert.equal(pmOnly.size, 1, "afternoons only, and nobody else: not a full day, not a morning contract");

  // ── 2. The board row ───────────────────────────────────────────────────────────────────────────
  const before = rows();
  assert.equal(rowOf(before, 2).amAttainmentPct, 10, "without the rule his one visit reads a red 10%");
  const board = rows();
  stampKpiAmNotAsked(board, pmOnly);
  const him = rowOf(board, 2);
  assert.equal(him.amNotAsked, true);
  assert.equal(him.amRate, null, "absent, never 0.00");
  assert.equal(him.amAttainmentPct, null, "absent, never 0%");
  assert.equal(him.pmRate, 5, "PM scores him exactly as before");
  assert.equal(him.pmAttainmentPct, 50);
  assert.equal(rowOf(board, 1).amNotAsked, undefined, "a whole-day rep is untouched");
  assert.equal(rowOf(board, 1).amAttainmentPct, 100);

  // ── 3. The overall averages what is left, and says why AM is out ───────────────────────────────
  const index = kpiIndexOf({ ...him });
  assert.equal(index.components.find((part) => part.key === "am")?.excludedBecause, "part time, PM only");
  assert.equal(index.overallPct, 50, "PM alone — not 25, the average with a morning nobody asked for");

  // ── 4. The team: his days and his AM visit leave the morning TOGETHER, and nothing else ────────
  const totals = sumKpiTeamTotals(board);
  assert.equal(totals.amVerified, 10, "his one AM visit is not in the team's morning");
  assert.equal(totals.amRepWorkingDays, 5, "and neither are his five days");
  assert.equal(totals.repWorkingDays, 10, "the afternoon still divides by both reps' days");
  const figures = kpiTeamFigures(totals, "phoenix");
  assert.equal(figures.amAttainmentPct, 100);
  assert.equal(figures.pmAttainmentPct, 50);
  assert.ok(!buildKpiPodium(board).amCallRate.some((entry) => entry.repName === "Rep 2"), "no AM place for him");
  assert.ok(buildKpiPodium(board).pmCallRate.some((entry) => entry.repName === "Rep 2"), "his PM place stays");

  // ── 5. The other places that hold a rep to two mornings a day ──────────────────────────────────
  assert.equal(repRateCell(him, "am"), "Not asked", "Business Review");
  assert.notEqual(repRateCell(him, "pm"), "Not asked");

  const month = crmMonthFromBoardRow(
    { ...him, pharmacyAttainmentPct: null },
    { amTarget: 2, pharmacyTarget: null, pmTarget: 10 },
  );
  assert.equal(month.amVerified, null, "the appraisal leaves the AM half unscored");
  assert.equal(month.pmVerified, 25);

  const rules = { cairoToday: "2026-08-06", callRateAmTarget: 2, callRatePmTarget: 10 };
  assert.deepEqual(
    buildExceptions([facts({})], rules).rows.map((row) => row.kind),
    ["below_am_rate"],
    "a whole-day rep with no morning visit is on the exceptions board",
  );
  assert.equal(buildExceptions([facts({ amNotAsked: true })], rules).rows.length, 0, "an afternoon-only rep is not");
  assert.deepEqual(
    buildExceptions([facts({ amNotAsked: true, windowPmVisits: 12 })], rules).rows.map((row) => row.kind),
    ["below_pm_rate"],
    "his afternoons are still judged",
  );

  const partTimer = sheetRep({ am: 1, amNotAsked: true, amTarget: 0 });
  assert.deepEqual(weeklySheetRepVerdicts(partTimer, "past"), { am: "Not asked", pm: "Met" });
  const week = weeklySheetTotals([sheetRep({}), partTimer], "past");
  assert.equal(week.am, 10, "the Weekly Sheet's AM total is read against the AM target, so he is in neither");
  assert.equal(week.amTarget, 10);
  assert.equal(week.amMeasured, 1);
  assert.equal(week.measured, 2);
  assert.equal(week.bothMet, 2, "he met every target asked of him");

  // The "met both" list and its tile are one test: the tile counted him, so the list shows him.
  const sheet = {
    cairoToday: "2026-11-20",
    districts: [{ districtName: "Giza", managerName: "DM", regionName: "Cairo", reps: [sheetRep({ am: 0 }), partTimer], vacantSeats: 0 }],
    weekEnd: "2026-11-11",
    weekStart: "2026-11-07",
  };
  const met = filterWeeklySheetDistricts(sheet, "met").flatMap((district) => district.reps);
  assert.deepEqual(met, [partTimer], "a whole-day rep short of AM is not in the list; he is");
  assert.equal(weeklySheetShowCounts(sheet).met, weeklySheetTotals(sheet.districts[0].reps, "past").bothMet);
  assert.equal(weeklySheetShowCounts(sheet).below, 1);

  // Phoenix Ranks (owner, the same day: "Yes, leave them out"): no AM score, and the mean is over the rest.
  const [partTime, wholeDay] = factsForWindow(ranksData(), { from: "2026-10-03", to: "2026-10-07" }).map((entry) => pillarScores(entry));
  assert.equal(partTime.amCallRate, null, "not scored, never 0");
  assert.equal(wholeDay.amCallRate, 0, "a whole-day rep with no AM visit still scores 0");
  assert.equal(partTime.pmCallRate, wholeDay.pmCallRate, "PM is scored the same");
  assert.equal(scoredPillarCount(partTime), scoredPillarCount(wholeDay) - 1, "one measure fewer, nothing else moves");
  const marks = { ...wholeDay, pmCallRate: 80 };
  assert.ok((totalOf({ ...marks, amCallRate: null }) ?? 0) > (totalOf(marks) ?? 0), "the average is over what was asked");

  const callRows = reportOf().reps;
  const own = { countRows: callRows, from: WINDOW.dateFrom, hrId: "AI-0002", rateRows: callRows, rateTo: WINDOW.dateTo, to: WINDOW.dateTo, workingDays: 5 };
  const asked = ownVisitsOf(own);
  assert.equal(asked?.am.attainmentPct, 10);
  const notAsked = ownVisitsOf({ ...own, amNotAsked: true });
  assert.equal(notAsked?.am.visits, 1, "a visit he made is still counted as made");
  assert.equal(notAsked?.am.attainmentPct, null);
  assert.equal(notAsked?.am.notAsked, true);
  assert.equal(notAsked?.pm.attainmentPct, 50);

  // ── 6. The wiring, and the rep's own tile ──────────────────────────────────────────────────────
  const boardSource = readFileSync("src/lib/crm/kpis-board.ts", "utf8");
  assert.ok(
    boardSource.indexOf("stampKpiAmNotAsked(scopedReps, pmOnly);") > boardSource.lastIndexOf("applyPhoenixKpis("),
    "stamped after the Phoenix restamp, which writes the AM figures again",
  );
  const ranks = readFileSync("src/lib/rep-ranks/server/compute.ts", "utf8");
  assert.ok(ranks.includes('.select("hr_id, hire_date, work_half")'), "Ranks reads the contract with the hire day");
  assert.ok(ranks.includes("amNotAsked: employment.pmOnly.has(key),"), "and the roster carries it");
  assert.ok(!ranks.includes("loadPmOnlyRepKeys"), "never through the read that answers nobody when it fails");
  const tile = readFileSync("src/components/employee-portal/portal-command-center.tsx", "utf8");
  assert.ok(tile.includes('kpis.amNotAsked ? null : <RepCallHalf code="AM"'), "his own home draws no morning row");
  for (const file of ["src/lib/crm/weekly-sheet.ts", "src/lib/phoenix-crm/server/exceptions.ts", "src/lib/sales/dm-assessment/service.ts"]) {
    assert.ok(readFileSync(file, "utf8").includes("loadPmOnlyRepKeys()"), `${file} reads the contract`);
  }
}
