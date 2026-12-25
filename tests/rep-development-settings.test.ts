import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { crmMonthFromBoardRow, focusSharesByMonth, type AppraisalBoardRow } from "../src/lib/coaching/rep-development/focus-share.ts";
import {
  COACHING_OVERDUE_DAYS_MAX,
  COACHING_OVERDUE_DAYS_MIN,
  FOCUS_PRODUCTS_MAX,
  coachingOverdue,
  coachingOverdueCutoff,
  focusMeasureIsSet,
  normalizeProductCodes,
  normalizeRepDevelopmentSettings,
  repDevelopmentLineCode,
  repDevelopmentLines,
  repDevelopmentSettingsDefaults,
  repDevelopmentSettingsProblems,
} from "../src/lib/coaching/rep-development/settings.ts";
import { groupRepDevelopmentWaiting, type RepDevelopmentWaitingItem } from "../src/lib/coaching/rep-development/waiting.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { stripComments } from "./support/comment-strip.ts";

// REP DEVELOPMENT'S SETTINGS TAB (owner, 9 Dec 2026). Asked how many days make a coaching visit
// overdue he answered "make a settings tab to control such rules"; asked about the appraisal KPIs
// nobody had a measure for, "setting page for administrator and Salma". Four rules in one row: the
// overdue days, the reminder channels, each line's focus products with their target share, and the
// pharmacy visits a working day asks for. A measure that is empty leaves its KPI unscored — nothing
// here invents a number.

function runTheDefaults() {
  assert.deepEqual(
    normalizeRepDevelopmentSettings({}),
    repDevelopmentSettingsDefaults,
    "the seeded row is an empty object, so every rule starts at its default",
  );
  assert.deepEqual(normalizeRepDevelopmentSettings(null), repDevelopmentSettingsDefaults);
  assert.deepEqual(normalizeRepDevelopmentSettings(["not", "an", "object"]), repDevelopmentSettingsDefaults);
  assert.equal(repDevelopmentSettingsDefaults.coachingOverdueDays, 30, "overdue starts at 30 days, the figure put to the owner");
  assert.deepEqual(
    repDevelopmentSettingsDefaults.reminders,
    { bell: true, email: true, telegram: true, weeklyDigest: true },
    'reminders start on all three channels (his answer: "all three")',
  );
  assert.equal(repDevelopmentSettingsDefaults.pharmacyCallsPerDay, null, "nobody has given the pharmacy visits a day");
  assert.deepEqual(
    repDevelopmentLines.map((line) => [line.code, line.name]),
    [
      ["cns", "CNS"],
      ["anti_infective", "Anti Infective"],
      ["pedia", "Pedia"],
    ],
    "the three field lines; Head Office has no Medical Reps",
  );
  for (const line of repDevelopmentLines) {
    assert.deepEqual(
      repDevelopmentSettingsDefaults.focusProducts[line.code],
      { productCodes: [], targetSharePct: null },
      `${line.name}: no focus products until somebody chooses them`,
    );
  }
}

function runWhatIsKept() {
  // Absent takes the default; present and empty stays empty, so "no overdue flag" can be saved.
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: null }).coachingOverdueDays, null, "the flag can be switched off, and stays off");
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: "" }).coachingOverdueDays, null);
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: "45" }).coachingOverdueDays, 45, "a typed number is read");
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: 44.6 }).coachingOverdueDays, 45, "whole days");
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: COACHING_OVERDUE_DAYS_MIN - 1 }).coachingOverdueDays, null, "under a week is not kept");
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: COACHING_OVERDUE_DAYS_MAX + 1 }).coachingOverdueDays, null);
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: COACHING_OVERDUE_DAYS_MIN }).coachingOverdueDays, 7);
  assert.equal(normalizeRepDevelopmentSettings({ coachingOverdueDays: COACHING_OVERDUE_DAYS_MAX }).coachingOverdueDays, 365);

  assert.deepEqual(
    normalizeRepDevelopmentSettings({ reminders: { bell: false, email: "no", weeklyDigest: false } }).reminders,
    { bell: false, email: true, telegram: true, weeklyDigest: false },
    "a switch is a real true or false; anything else keeps its default",
  );
  assert.equal(normalizeRepDevelopmentSettings({ pharmacyCallsPerDay: "2.54" }).pharmacyCallsPerDay, 2.5, "one decimal");
  assert.equal(normalizeRepDevelopmentSettings({ pharmacyCallsPerDay: 0 }).pharmacyCallsPerDay, null, "zero visits a day is no measure");
  assert.equal(normalizeRepDevelopmentSettings({ pharmacyCallsPerDay: 21 }).pharmacyCallsPerDay, null);

  assert.deepEqual(
    normalizeProductCodes([" ab1 ", "AB1", "x-2", 7, "", "has space", "CD.3_4"]),
    ["AB1", "X-2", "CD.3_4"],
    "upper-case, trimmed, each once, in the order given; anything that is not a code is dropped",
  );
  assert.deepEqual(normalizeProductCodes("AB1"), [], "a list or nothing");
  assert.equal(
    normalizeProductCodes(Array.from({ length: FOCUS_PRODUCTS_MAX + 5 }, (_, index) => `P${index}`)).length,
    FOCUS_PRODUCTS_MAX,
    "a line's focus list has a ceiling",
  );
  const saved = normalizeRepDevelopmentSettings({
    focusProducts: { cns: { productCodes: ["ab1", "cd2"], targetSharePct: "40" }, head_office: { productCodes: ["zz9"], targetSharePct: 50 } },
  });
  assert.deepEqual(saved.focusProducts.cns, { productCodes: ["AB1", "CD2"], targetSharePct: 40 });
  assert.deepEqual(Object.keys(saved.focusProducts).sort(), ["anti_infective", "cns", "pedia"], "a line that is not a field line is never stored");
  assert.equal(normalizeRepDevelopmentSettings({ focusProducts: { cns: { productCodes: ["AB1"], targetSharePct: 101 } } }).focusProducts.cns.targetSharePct, null);
  assert.deepEqual(normalizeRepDevelopmentSettings(saved), saved, "what was saved reads back the same");

  assert.equal(focusMeasureIsSet({ productCodes: ["AB1"], targetSharePct: 40 }), true);
  assert.equal(focusMeasureIsSet({ productCodes: ["AB1"], targetSharePct: null }), false, "products with no target share score nothing");
  assert.equal(focusMeasureIsSet({ productCodes: [], targetSharePct: 40 }), false);
  assert.equal(focusMeasureIsSet(null), false);

  assert.equal(repDevelopmentLineCode("Anti Infective"), "anti_infective");
  assert.equal(repDevelopmentLineCode("anti-infective "), "anti_infective");
  assert.equal(repDevelopmentLineCode("CNS"), "cns");
  assert.equal(repDevelopmentLineCode("Pedia"), "pedia");
  assert.equal(repDevelopmentLineCode("Head Office"), null, "a rep's line that is no field line has no focus measure");
  assert.equal(repDevelopmentLineCode(null), null);
}

function runWhatASaveIsRefusedFor() {
  assert.deepEqual(repDevelopmentSettingsProblems({}), [], "nothing typed is nothing wrong");
  assert.deepEqual(
    repDevelopmentSettingsProblems({ coachingOverdueDays: "", focusProducts: { cns: { productCodes: ["AB1"], targetSharePct: 40 } }, pharmacyCallsPerDay: null }),
    [],
    "empty overdue days and empty pharmacy visits are both allowed: they switch the rule off",
  );
  assert.deepEqual(repDevelopmentSettingsProblems({ coachingOverdueDays: 3 }), [
    "Overdue days must be a whole number from 7 to 365, or empty for no flag.",
  ]);
  assert.deepEqual(repDevelopmentSettingsProblems({ coachingOverdueDays: "soon" }).length, 1, "a number typed wrong is refused, never read as empty");
  assert.deepEqual(
    repDevelopmentSettingsProblems({ coachingOverdueDays: 14.5 }),
    ["Overdue days must be a whole number from 7 to 365, or empty for no flag."],
    "a fraction of a day is refused, never rounded and saved as another number",
  );
  const tooMany = Array.from({ length: 41 }, (_, index) => `P${index + 1}`);
  assert.deepEqual(
    repDevelopmentSettingsProblems({ focusProducts: { cns: { productCodes: tooMany, targetSharePct: 40 } } }),
    ["CNS: choose at most 40 focus products."],
    "a 41st focus product is refused, never dropped without a word",
  );
  assert.deepEqual(
    repDevelopmentSettingsProblems({ focusProducts: { cns: { productCodes: [...tooMany.slice(0, 40), "p1", " P2 "], targetSharePct: 40 } } }),
    [],
    "the same product twice counts once",
  );
  assert.deepEqual(repDevelopmentSettingsProblems({ pharmacyCallsPerDay: 40 }), [
    "Pharmacy visits a day must be a number up to 20, or empty to leave the KPI unscored.",
  ]);
  assert.deepEqual(
    repDevelopmentSettingsProblems({
      focusProducts: {
        anti_infective: { productCodes: [], targetSharePct: 30 },
        cns: { productCodes: ["AB1"], targetSharePct: "" },
        pedia: { productCodes: ["CD2"], targetSharePct: 140 },
      },
    }),
    [
      "CNS: give the target share for its focus products.",
      "Anti Infective: choose the focus products for its target share.",
      "Pedia: the target share must be from 1 to 100.",
    ],
    "half a measure is refused: it would leave the KPI unscored while looking set",
  );
}

function runOverdue() {
  const ask = (lastVisitDate: string | null, hireDate: string | null, overdueDays: number | null = 30) =>
    coachingOverdue({ hireDate, lastVisitDate, overdueDays, todayIso: "2026-12-09" });

  assert.deepEqual(ask("2026-11-09", "2025-01-01"), { daysSinceVisit: 30, overdue: false }, "30 days after the visit is the last day in time");
  assert.deepEqual(ask("2026-11-08", "2025-01-01"), { daysSinceVisit: 31, overdue: true }, "the 31st day is overdue");
  assert.deepEqual(ask("2026-12-09", null), { daysSinceVisit: 0, overdue: false });
  assert.deepEqual(ask("2026-12-20", null), { daysSinceVisit: 0, overdue: false }, "a visit dated ahead is never a negative count");
  assert.deepEqual(ask("2026-11-08T22:30:00Z", null), { daysSinceVisit: 31, overdue: true }, "a date with a time reads as its day");

  // Never coached: late only once he has been in the company that long.
  assert.deepEqual(ask(null, "2026-12-01"), { daysSinceVisit: null, overdue: false }, "a rep hired last week is not late for a visit he could not have had");
  assert.deepEqual(ask(null, "2026-11-09"), { daysSinceVisit: null, overdue: false });
  assert.deepEqual(ask(null, "2026-11-08"), { daysSinceVisit: null, overdue: true }, "never coached and here longer than the days set");
  assert.deepEqual(ask(null, null), { daysSinceVisit: null, overdue: true }, "with no hire date on file he is overdue from the first day");

  // The flag switched off in Settings: nobody is overdue, and the count is still told.
  assert.deepEqual(ask("2026-01-01", "2020-01-01", null), { daysSinceVisit: 342, overdue: false });
  assert.deepEqual(ask(null, null, null), { daysSinceVisit: null, overdue: false });
  assert.deepEqual(ask("2026-11-20", null, 7), { daysSinceVisit: 19, overdue: true }, "the days are the setting's, not a constant");
  assert.deepEqual(
    coachingOverdue({ hireDate: null, lastVisitDate: "2026-11-01", overdueDays: 30, todayIso: "not a date" }),
    { daysSinceVisit: null, overdue: false },
    "with no readable today nobody is flagged",
  );

  assert.equal(coachingOverdueCutoff("2026-12-09", 30), "2026-11-09", "a visit on or after this day is in time");
  assert.equal(coachingOverdueCutoff("2026-01-05", 30), "2025-12-06", "the count crosses the year: a December visit still counts in January");
  assert.equal(ask(coachingOverdueCutoff("2026-12-09", 30), null).overdue, false, "the cutoff and the rule agree on the edge day");
}

function runTheFocusShare() {
  const measure = { productCodes: [" ab1", "CD2"], targetSharePct: 40 };
  const focus = focusSharesByMonth(
    [
      { month: 7, productCode: "AB1", salesValue: 100.005, year: 2026 },
      { month: 7, productCode: "cd2 ", salesValue: 50, year: 2026 },
      { month: 7, productCode: "ZZ9", salesValue: 350, year: 2026 },
      { month: 8, productCode: "ZZ9", salesValue: 80, year: 2026 },
      { month: 8, productCode: "AB1", salesValue: null, year: 2026 },
      { month: 7, productCode: "AB1", salesValue: 999, year: 2025 },
      { month: 13, productCode: "AB1", salesValue: 999, year: 2026 },
      { month: null, productCode: "AB1", salesValue: 999, year: 2026 },
    ],
    2026,
    measure,
  );
  assert.deepEqual(
    focus.months,
    [
      { focusValue: 150.01, month: "2026-07", totalValue: 500.01 },
      { focusValue: 0, month: "2026-08", totalValue: 80 },
    ],
    "per month of the review year: the focus products' value and the value of everything he sold; another year is never counted",
  );
  assert.deepEqual(
    [focus.productCodes, focus.targetSharePct],
    [["AB1", "CD2"], 40],
    "the measure is stored with the read, so changing Settings later never moves an appraisal already shared",
  );
  assert.deepEqual(focusSharesByMonth([], 2026, measure).months, [], "no published sales is no month, never a zero month");
}

function runACrmMonth() {
  const row: AppraisalBoardRow = {
    amAttainmentPct: 75,
    amVerified: 30,
    frequencyPct: 60,
    hasCallRate: true,
    onPlanDoctors: 60,
    pharmacyAttainmentPct: null,
    pharmacyVerified: 50,
    plannedDoctors: 100,
    pmAttainmentPct: 111.1,
    pmVerified: 200,
    visitedDoctors: 90,
    workingDays: 20,
  };
  const targets = { amTarget: 2, pharmacyTarget: 3, pmTarget: 9 };
  assert.deepEqual(crmMonthFromBoardRow(row, targets), {
    amAttainmentPct: 75,
    amTarget: 2,
    amVerified: 30,
    found: true,
    frequencyPct: 60,
    onPlanDoctors: 60,
    pharmacyAttainmentPct: null,
    pharmacyTarget: 3,
    pharmacyVerified: 50,
    plannedDoctors: 100,
    pmAttainmentPct: 111.1,
    pmTarget: 9,
    pmVerified: 200,
    visitedDoctors: 90,
    workingDays: 20,
  });

  // He logged nothing in the month: no call rate, so he is in neither half — not a zero in both.
  const silent = crmMonthFromBoardRow({ ...row, amVerified: 0, hasCallRate: false, pharmacyVerified: 0, pmVerified: 0 }, targets);
  assert.deepEqual([silent.amVerified, silent.pmVerified, silent.pharmacyVerified], [null, null, null]);
  // He worked the month and made no AM call: that zero counts.
  assert.equal(crmMonthFromBoardRow({ ...row, amVerified: 0 }, targets).amVerified, 0, "a real zero is kept");
  // No plan in the month: no frequency figure, never 0%.
  const noPlan = crmMonthFromBoardRow({ ...row, frequencyPct: 0, onPlanDoctors: 0, plannedDoctors: 0 }, targets);
  assert.deepEqual([noPlan.frequencyPct, noPlan.onPlanDoctors], [null, null]);
  assert.equal(crmMonthFromBoardRow(row, { ...targets, pharmacyTarget: null }).pharmacyTarget, null, "a pharmacy measure that is not set is stored as not set");
}

function runTheWaitingList() {
  const item = (repName: string): RepDevelopmentWaitingItem => ({
    detail: null,
    lineName: "CNS",
    repHrId: `R-${repName}`,
    repName,
    step: "Write the next coaching report",
    tab: "coaching",
  });
  const list = groupRepDevelopmentWaiting({
    hrSteps: [item("Zaki"), item("Amal")],
    managerSteps: [
      { item: item("Nour"), managerHrId: "DM-2", managerName: "Mona" },
      { item: item("Karim"), managerHrId: "dm-1 ", managerName: "Hany" },
      { item: item("Basma"), managerHrId: "DM-1", managerName: "Hany" },
      { item: item("Vacant seat rep"), managerHrId: null, managerName: null },
      { item: item("Blank seat rep"), managerHrId: "  ", managerName: "Nobody" },
    ],
    today: "2026-12-12",
    year: 2026,
  });
  assert.deepEqual(
    list.managers.map((group) => [group.managerName, group.items.map((entry) => entry.repName)]),
    [
      ["Hany", ["Basma", "Karim"]],
      ["Mona", ["Nour"]],
    ],
    "one list per District Manager, his own reps A to Z; a rep with no District Manager on the seat is in nobody's list",
  );
  assert.deepEqual(list.hr.map((entry) => entry.repName), ["Amal", "Zaki"], "the appraisals waiting for the HR / L&D signature, A to Z");
  assert.deepEqual([list.today, list.year], ["2026-12-12", 2026]);
  assert.deepEqual(
    groupRepDevelopmentWaiting({ hrSteps: [], managerSteps: [], today: "2026-12-12", year: 2026 }),
    { hr: [], managers: [], today: "2026-12-12", year: 2026 },
    "a week with nothing waiting makes no entry for anybody",
  );
}

function runTheScreensAndTheDoor() {
  const read = (path: string) => stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));

  for (const [method, action] of [
    ["GET", "read"],
    ["PUT", "update"],
  ] as const) {
    const entry = findAccessRegistryEntry("/api/coaching/rep-development/settings", method);
    assert.ok(entry, `the settings ${method} is in the access registry`);
    assert.equal(entry?.pattern, "/api/coaching/rep-development/settings", `${method}: its own row, not the coaching catch-all`);
    assert.deepEqual(entry?.permission, { action, resource: "rep_development" });
  }
  assert.equal(findAccessRegistryEntry("/api/coaching/rep-development/settings", "PUT")?.csrf.required, true, "the save is a same-origin mutation");

  const workspace = read("../src/components/coaching/rep-development/rep-development-workspace.tsx");
  assert.match(
    workspace,
    /return \(\s*<RepDevelopmentViews board=\{data\.viewer\.canOpenBoard\} settings=\{data\.viewer\.canChangeSettings\}>\s*\{list\}\s*<\/RepDevelopmentViews>\s*\);/,
    "everyone who opens the list has the tabs, and is told by the server which of the board and the settings are theirs",
  );
  const views = read("../src/components/coaching/rep-development/rep-development-settings.tsx");
  assert.match(
    views,
    /\{settings \? tab\("Settings", SETTINGS_HASH, view === "settings"\) : null\}/,
    "the Settings tab itself is drawn only when the server said so",
  );
  assert.match(views, /\{board \? tab\("Field coaching", BOARD_HASH, view === "board"\) : null\}/, "and so is the Field coaching tab");
  assert.match(
    views,
    /\n\s*\{tab\(APPROVAL_CHART_TAB\.coaching, APPROVALS_HASH, view === "approvals"\)\}/,
    "how a report is signed is there for everyone who opens the list",
  );
  assert.match(views, /const view = settings && hash === SETTINGS_HASH \? "settings"/, "and #settings opens nothing for anybody else");
  const service = read("../src/lib/coaching/rep-development/service.ts");
  assert.match(service, /canChangeSettings: canChangeRepDevelopmentSettings\(access\),/, "and the server says who that is");

  const panel = read("../src/components/coaching/rep-development/rep-development-settings.tsx");
  assert.match(panel, /^"use client";/);
  assert.match(panel, /<SearchableSelect/, "a focus product is picked from the house combo box, by name");
  assert.doesNotMatch(panel, /<select\b/, "never a bare select");
  assert.doesNotMatch(panel, /overflow-x-auto|min-w-\[\d/, "the tab fits its own width");
  assert.doesNotMatch(panel, /rounded(?!-none)/, "square edges");
  assert.match(panel, /method: "PUT"/, "one save of the whole set of rules");

  const figures = read("../src/lib/coaching/rep-development/appraisal-figures.ts");
  assert.match(
    figures,
    /if \(!focusMeasure \|\| focusMeasure\.productCodes\.length === 0 \|\| focusMeasure\.targetSharePct === null\) \{\s+return \{ focus: noMeasure, months, readAt, readable: true \};/,
    "with no focus measure set the sales are still read, and the focus share is stored as not set",
  );
  assert.match(figures, /pharmacyTarget: pharmacyCallsPerDay,/, "the pharmacy visits a day are the Settings tab's, stored with the month");
}

export function runRepDevelopmentSettingsTests() {
  runTheDefaults();
  runWhatIsKept();
  runWhatASaveIsRefusedFor();
  runOverdue();
  runTheFocusShare();
  runACrmMonth();
  runTheWaitingList();
  runTheScreensAndTheDoor();
}
