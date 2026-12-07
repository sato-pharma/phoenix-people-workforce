import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { getNavigationSections } from "../src/config/system-navigation.ts";
import {
  isRolePermissionWithinHardBoundary,
  permissionMatrix,
  phoenixRoles,
  type PhoenixRole,
} from "../src/lib/auth/permissions.ts";
import {
  buildPerformanceRecord,
  changeLabel,
  dateList,
  joinAnd,
  kpiMiddle,
  kpiRank,
  numberWord,
  ordinal,
  printedTotal,
  sharePhrase,
} from "../src/lib/performance-record/build.ts";
import { buildPerformanceRecordDocument } from "../src/lib/performance-record/document.ts";
import { PERFORMANCE_RECORD_MAX_DAYS, resolveRecordPeriod } from "../src/lib/performance-record/period.ts";
import { recordPronouns } from "../src/lib/performance-record/pronouns.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { SYNTHETIC_SUBJECT_HR_ID, syntheticPerformanceRecordInputs } from "./fixtures/performance-record-inputs.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Performance Record (owner, 6 December 2026): "a separate module in the system that I choose the
 * duration and I choose the district manager or the national sales manager, and it extract the same
 * PDF exactly 100% like this."
 *
 * The paper is about a named person and is read beside that person's file, so what this test holds
 * is what would make it unfair or wrong: a total that does not add up from its own rows, a word like
 * "fell" printed over a figure that rose, a section the system could not read printing as a zero, a
 * pronoun the employee record never gave, and anybody but the Super Admin reaching it.
 *
 * EVERY PERSON AND FIGURE HERE IS INVENTED (`tests/fixtures/performance-record-inputs.ts`). A real
 * manager's record never belongs in a repository.
 */
export function runPerformanceRecordTests() {
  runPronouns();
  runPeriod();
  runSmallRules();
  runTheRecord();
  runWhatWasNotRead();
  runBothLevels();
  runThePaper();
  runReach();
}

/** The whole-pound figure a printed cell holds, read back as a number. */
const pounds = (cell: string) => Number(cell.replace(/,/g, ""));

function runPronouns() {
  assert.deepEqual(recordPronouns("male"), { independent: "his", object: "him", plural: false, possessive: "his", subject: "he" });
  assert.deepEqual(recordPronouns(" Female "), { independent: "hers", object: "her", plural: false, possessive: "her", subject: "she" });
  for (const blank of [null, undefined, "", "unknown"]) {
    assert.deepEqual(
      recordPronouns(blank),
      { independent: "theirs", object: "them", plural: true, possessive: "their", subject: "they" },
      "a record with no gender on file reads neutrally — a pronoun is read from the employee record, never guessed from a name",
    );
  }

  const inputs = syntheticPerformanceRecordInputs();
  const her = buildPerformanceRecord(inputs);
  assert.match(her.lead, /covers her work from her first day, 10 March 2031, to 5 June 2031\./);
  assert.equal(her.sales?.total.label, "Since she started");
  assert.equal(her.sales?.rows[0].tag, "before she started");

  const his = buildPerformanceRecord({ ...inputs, subject: { ...inputs.subject, gender: "male" } });
  assert.match(his.lead, /covers his work from his first day/);
  assert.equal(his.doubleVisits?.shareHead, "Share of all his double visits");

  const theirs = buildPerformanceRecord({ ...inputs, subject: { ...inputs.subject, gender: null } });
  assert.match(theirs.lead, /covers their work from their first day/);
  assert.equal(theirs.sales?.total.label, "Since they started");
  assert.match(theirs.kpis?.note ?? "", /They are now the lowest of the two\.$/, "\"they\" takes the plural verb");
  assert.match(her.kpis?.note ?? "", /She is now the lowest of the two\.$/);
  assert.equal(theirs.fairness[0], "March is a part month for them. They started on the 10th and the closing counts the whole month for the district.");
  for (const text of [theirs.lead, ...theirs.fairness, ...theirs.inShort.map((row) => row.text), ...(theirs.records?.rows ?? []).map((row) => row.text)]) {
    assert.doesNotMatch(text, /\b(?:he|she|his|him)\b/i, `a neutral record names no gender: ${text}`);
  }
}

function runPeriod() {
  const TODAY = "2032-06-01";
  assert.deepEqual(resolveRecordPeriod("2031-03-10", "2031-06-05", TODAY), { days: 88, fromIso: "2031-03-10", ok: true, toIso: "2031-06-05" });
  assert.deepEqual(resolveRecordPeriod(" 2031-03-10 ", "2031-03-10", TODAY), { days: 1, fromIso: "2031-03-10", ok: true, toIso: "2031-03-10" });

  const refused = (from: string | null, to: string | null) => {
    const result = resolveRecordPeriod(from, to, TODAY);
    assert.equal(result.ok, false, `${from} to ${to} must be refused`);
    return result.ok ? "" : result.reason;
  };
  assert.equal(refused(null, "2031-06-05"), "Both dates are required, as YYYY-MM-DD.");
  assert.equal(refused("10/03/2031", "2031-06-05"), "Both dates are required, as YYYY-MM-DD.");
  assert.equal(refused("2031-02-31", "2031-03-05"), "That is not a real date.", "31 February is not rolled forward into March");
  assert.equal(refused("2031-06-05", "2031-03-10"), "The end of the period is before its start.");
  assert.equal(refused("2032-06-02", "2032-06-30"), "The period has not started yet.");

  assert.equal(PERFORMANCE_RECORD_MAX_DAYS, 366);
  assert.equal(resolveRecordPeriod("2031-01-01", "2032-01-01", TODAY).ok, true, "a whole year and its last day is the widest record");
  assert.equal(
    refused("2031-01-01", "2032-01-02"),
    "A record may cover at most 366 days; this one covers 367.",
    "a period over the cap is refused with the cap named, never narrowed in silence: the heading says which days the paper covers",
  );
}

function runSmallRules() {
  assert.equal(printedTotal([300_000.6, 250_000.6, 200_000.6]), 750_003, "the total of whole-pound figures is the sum of the figures as printed");
  assert.equal(Math.round(300_000.6 + 250_000.6 + 200_000.6), 750_002, "rounding once would leave the total a pound off its own rows");

  assert.equal(changeLabel(250_000, 100_000), "−60%");
  assert.equal(changeLabel(100, 169), "+69%");
  assert.equal(changeLabel(0, 500), "", "nothing to measure from is blank, never an infinite rise");

  assert.equal(sharePhrase(92), "Nearly all");
  assert.equal(sharePhrase(75), "Three in every four");
  assert.equal(sharePhrase(66), "Two in every three");
  assert.equal(sharePhrase(50), "About half");
  assert.equal(sharePhrase(44), null, "below about half no phrase is honest, and the figure is given instead");

  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  assert.equal(numberWord(3), "three");
  assert.equal(numberWord(20), "twenty");
  assert.equal(numberWord(21), "21");
  assert.equal(joinAnd(["a"]), "a");
  assert.equal(joinAnd(["a", "b", "c"]), "a, b and c");
  assert.equal(dateList(["2031-04-06", "2031-03-30", "2031-03-16", "2031-04-04"]), "16 and 30 March, 4 and 6 April");

  // A place on the board is shared by everyone level with it, and nobody unmeasured is counted.
  const peers = syntheticPerformanceRecordInputs().kpiMonths?.[0].peers ?? [];
  assert.deepEqual(kpiRank(peers, SYNTHETIC_SUBJECT_HR_ID, "overallPct"), { of: 4, rank: 3, value: 45 });
  assert.deepEqual(
    kpiRank(peers, SYNTHETIC_SUBJECT_HR_ID.toLowerCase(), "pmAttainmentPct"),
    { of: 4, rank: 2, value: 52 },
    "two managers on 52% share second place: the rank is one more than the number strictly above",
  );
  const unmeasured = peers.map((peer) => (peer.hrId === "ZZ-0002" ? { ...peer, overallPct: null } : peer));
  assert.deepEqual(kpiRank(unmeasured, SYNTHETIC_SUBJECT_HR_ID, "overallPct"), { of: 3, rank: 2, value: 45 });
  assert.equal(kpiRank(peers, "ZZ-9999", "overallPct"), null, "a manager the board holds no row for has no rank");
  assert.equal(kpiMiddle(peers, "overallPct"), 52.5);
  assert.equal(kpiMiddle([], "overallPct"), null);
}

function runTheRecord() {
  const view = buildPerformanceRecord(syntheticPerformanceRecordInputs());

  assert.equal(view.title, "Performance Record — Laila Mansour — 10 March to 5 June 2031");
  assert.equal(view.fileName, "Performance Record - Laila Mansour - 10 Mar to 5 Jun 2031.pdf");
  assert.equal(view.mastheadSubtitle, "Human Resources · Head Office · June 2031");
  assert.equal(view.eyebrow, "Probation period · First thirteen weeks");
  assert.equal(
    view.lead,
    "District Sales Manager for the Orion line in North Coast. This record covers her work from her first day, 10 March 2031, to 5 June 2031. Every figure is the one the system holds today.",
  );
  assert.deepEqual(view.facts, [
    { label: "Full name", value: "Laila Hassan Mansour" },
    { label: "Position", value: "District Sales Manager, Orion" },
    { label: "District", value: "North Coast" },
    { label: "Reports to", value: "Karim Zaki, Regional Sales Manager" },
    { label: "Team", value: "Two reps, two territories" },
    { label: "Hired", value: "10 March 2031" },
    { label: "Probation ends", value: "9 June 2031" },
  ]);
  assert.deepEqual(view.stats, [
    { figure: "41.7%", label: "Of her sales target reached, March to May", small: null },
    { figure: "0", label: "Months on target", small: "of 3" },
    { figure: "−50%", label: "District sales, February to May", small: null },
    { figure: "3", label: "District managers, May KPI score", small: "of 4" },
  ]);
  assert.deepEqual(view.inShort, [
    { label: "Sales", text: "EGP 750,003 sold against a target of EGP 1,800,000. Each month was lower than the month before it." },
    { label: "KPIs", text: "Her team ranked 3 of 4 district managers in May, and 3 of 4 in April." },
    { label: "Customers", text: "80 of the 200 customers her reps planned for May were not visited once." },
    { label: "Double visits", text: "Two in every three were with one rep, Nadia Fawzy, whose territory lost 60% of its sales." },
  ]);

  // ── Sales: the column adds up on the sheet, and a month with a holed comparison is left out ──────
  const sales = view.sales;
  assert.ok(sales, "the sales section is on the paper");
  assert.equal(sales.monthHead, "Month, 2031", "one year on the sheet is said once, in the column head");
  assert.deepEqual(
    sales.rows.map((row) => [row.month, row.tag, row.sales, row.target, row.reached, row.compare]),
    [
      ["February", "before she started", "400,000", "500,000", "80.0%", "64.0%"],
      ["March", "started on the 10th", "300,001", "600,000", "50.0%", "60.0%"],
      ["April", "", "250,001", "600,000", "41.7%", "56.0%"],
      ["May", "", "200,001", "600,000", "33.3%", "left out"],
    ],
  );
  const printed = sales.rows.filter((row) => !row.before);
  assert.equal(
    pounds(sales.total.sales),
    printed.reduce((total, row) => total + pounds(row.sales), 0),
    "the period's total is the sum of its own printed rows, to the pound",
  );
  assert.equal(pounds(sales.total.target), printed.reduce((total, row) => total + pounds(row.target), 0));
  assert.deepEqual(sales.total, { label: "Since she started", reached: "41.7%", sales: "750,003", target: "1,800,000" });
  assert.equal(sales.note, "The district was below the Orion line in **March** and in **April**, and its share of target fell in each of her three months.");
  assert.equal(
    sales.fine,
    "The line figure for May is left out because Delta North carries no May target in the closing.",
    "a month whose line target is incomplete is never compared against the smaller target",
  );
  assert.doesNotMatch(sales.note ?? "", /May/, "and that month is in no sentence about the line either");

  assert.deepEqual(view.products, {
    cells: [
      { detail: "EGP 600,000 of 1,500,000", figure: "40.0%", label: "Alpha Syrup", small: null },
      { detail: "EGP 150,002 of 300,000", figure: "50.0%", label: "Beta Drops", small: null },
    ],
    heading: "By product · share of target reached, March to May",
  });

  // ── Territories: worst movement first, every column adding up to the district row ────────────────
  const units = view.units;
  assert.ok(units);
  assert.equal(units.heading, "Where the sales fell · by territory, EGP");
  assert.deepEqual([units.firstHead, units.footLabel, units.monthHeads, units.ofTargetHead, units.changeHead], ["Territory and rep", "Territories", ["Feb", "Mar", "Apr", "May"], "Of May target", "Feb to May"]);
  assert.deepEqual(units.rows, [
    { change: "−60%", holder: "Nadia Fawzy", name: "Harbour", ofTarget: "28.6%", values: ["250,000", "200,000", "150,000", "100,000"] },
    { change: "−33%", holder: "Tarek Soliman, from 1 April", name: "Old Town", ofTarget: "40.0%", values: ["150,000", "100,001", "100,001", "100,001"] },
  ]);
  assert.deepEqual(units.total, { change: "−50%", label: "District", ofTarget: "33.3%", values: ["400,000", "300,001", "250,001", "200,001"] });
  units.total.values.forEach((total, column) => {
    assert.equal(pounds(total), units.rows.reduce((sum, row) => sum + pounds(row.values[column]), 0), `the ${units.monthHeads[column]} column adds up to the district row`);
  });
  assert.equal(units.note, "Every territory sold less in May than in February.");

  // ── KPIs and customer counts ─────────────────────────────────────────────────────────────────────
  const kpis = view.kpis;
  assert.ok(kpis);
  assert.equal(kpis.heading, "KPIs · her team on the KPI board, ranked among all district managers");
  assert.deepEqual([kpis.monthHeads, kpis.middleHead], [["April", "May"], "Middle district, May"]);
  assert.deepEqual(kpis.rows[0], { cells: [{ rank: "3 of 4", value: "45" }, { rank: "3 of 4", value: "50" }], measure: "Overall KPI score", middle: "57" });
  assert.deepEqual(kpis.rows[4], { cells: [{ rank: "2 of 4", value: "52%" }, { rank: "3 of 4", value: "55%" }], measure: "Evening calls against target", middle: "58%" });
  assert.equal(kpis.rows.length, 7);
  assert.equal(
    kpis.note,
    "Two district managers started on 10 March. Overall score, April to May: Mariam Sabry **60 to 64**, Laila Mansour **45 to 50**. She is now the lowest of the two.",
  );

  const customers = view.customers;
  assert.ok(customers);
  assert.equal(customers.heading, "Customer counts · planned customers against customers visited, May");
  assert.deepEqual(customers.rows, [
    { name: "Nadia Fawzy", notVisited: "30", note: "Harbour", pct: "75%", planned: "120", visited: "90" },
    { name: "Tarek Soliman", notVisited: "50", note: "Old Town", pct: "38%", planned: "80", visited: "30" },
  ]);
  assert.deepEqual(customers.total, { label: "District", notVisited: "80", pct: "60%", planned: "200", visited: "120" });
  assert.equal(
    customers.note,
    "Across the Orion line, 900 of 1,200 planned customers were visited, **75%**. In April her district visited **90 of 150**, 60%, against 70% for the line.",
  );
  assert.equal(
    customers.fine,
    "The KPI board's 54% is the average of the two reps' rates. Counted customer by customer it is 120 of 200.",
    "where the board's average and the customer count differ, the paper says which is which",
  );

  // ── Double visits and the other records ──────────────────────────────────────────────────────────
  const visits = view.doubleVisits;
  assert.ok(visits);
  assert.equal(visits.heading, "Double visits · 10 March to 5 June");
  assert.deepEqual(visits.stats.map((stat) => [stat.figure, stat.small, stat.label]), [
    ["100", null, "Double visits"],
    ["20", "of 50", "Working days with one"],
    ["10", null, "In the morning"],
    ["80", null, "In the evening"],
    ["0", null, "At a pharmacy"],
  ]);
  assert.deepEqual(
    visits.rows.map((row) => [row.name, row.named, row.count, row.share, row.lead, Math.round(row.bar)]),
    [
      ["Nadia Fawzy", true, "70", "70%", true, 70],
      ["Tarek Soliman", true, "30", "30%", false, 30],
    ],
  );
  assert.deepEqual(visits.total, { count: "100", label: "All double visits" });
  assert.equal(
    visits.note,
    "Two in every three double visits were with **Nadia Fawzy**. Her territory, Harbour, sold **EGP 250,000** in February and **EGP 100,000** in May. The newest rep, Tarek Soliman, had **30**.",
  );
  assert.equal(visits.fine, "Morning and evening are counted on the 90 double visits already validated. 10 more still wait for validation.");

  assert.deepEqual(view.records, {
    heading: "Other records on file",
    rows: [
      { label: "Morning work", text: "The system marked two days as worked in the afternoon only: 18 March, 22 April. None has been decided and nothing was deducted." },
      { label: "Expense claims", text: "3 claims. One was rejected (2 April), one was approved in full and one is still pending." },
      { label: "Her own visits", text: "12 visits of her own on four days: 3 in the morning, 9 in the evening." },
      { label: "Probation", text: "Ends on 9 June 2031. No feedback from her manager is recorded on the case yet, and no decision has been taken." },
    ],
  });

  // ── "Read with these facts" is part of the record, stated beside the figures it qualifies ────────
  assert.deepEqual(view.fairness, [
    "March is a part month for her. She started on the 10th and the closing counts the whole month for the district.",
    "Orion sales fell across the whole line in May. Read the sales value and the share of target together.",
    "The number of her double visits and the share of her own weekly plan that she kept (40%) are level with the other Orion district managers. Neither is counted against her here.",
  ]);
  assert.deepEqual(view.notRead, []);
  assert.equal(
    view.sources,
    "Sources: the published Monthly Closing for February to May 2031, the KPI board for April and May, Phoenix CRM visits and plans, expense claims and the probation case. Read on 5 June 2031.",
  );

  // ── A word that says something FELL is used only when it fell ────────────────────────────────────
  const grew = syntheticPerformanceRecordInputs();
  const rising: Record<string, number> = { "2031-02": 100_000, "2031-03": 150_000, "2031-04": 200_000, "2031-05": 260_000 };
  for (const month of [...(grew.sales?.baseline ?? []), ...(grew.sales?.months ?? [])]) month.sales = rising[month.period] * 2;
  for (const unit of grew.sales?.units ?? []) {
    for (const period of Object.keys(unit.byPeriod)) unit.byPeriod[period].sales = rising[period];
  }
  const up = buildPerformanceRecord(grew);
  assert.equal(up.units?.heading, "Sales by territory · EGP", "a district that grew is never headed \"Where the sales fell\"");
  assert.equal(up.units?.note, "No territory sold less in May than in February.");
  assert.match(up.sales?.note ?? "", /its share of target rose in each of her three months\.$/);
  assert.match(up.inShort[0].text, /Each month was higher than the month before it\.$/);
  assert.doesNotMatch(up.inShort[3].text, /lost/, "and a territory that grew is not said to have lost sales");
  assert.equal(up.stats[2].figure, "+160%");

  // A period that does not open on the hiring date is a period, not "since she started".
  const later = syntheticPerformanceRecordInputs();
  later.fromIso = "2031-04-01";
  const mid = buildPerformanceRecord(later);
  assert.equal(mid.eyebrow, "Period under review · Nine weeks");
  assert.equal(mid.sales?.total.label, "In the period");
  assert.equal(mid.sales?.rows[0].tag, "before the period");
  assert.equal(mid.kpis?.note, null, "the same-day comparison is only made on a record that opens on that day");
  assert.equal(mid.fairness.some((line) => /part month/.test(line)), false);
}

function runWhatWasNotRead() {
  const inputs = syntheticPerformanceRecordInputs();
  const view = buildPerformanceRecord({ ...inputs, claims: null, doubleVisits: null, kpiMonths: null, morningFlags: null, planKept: null, sales: null });

  assert.deepEqual(
    view.notRead,
    [
      "Sales: the Monthly Closing could not be read.",
      "KPIs and customer counts: the KPI board could not be read.",
      "Double visits: Phoenix CRM visits could not be read.",
      "Morning work: the half-day review could not be read.",
      "Expense claims could not be read.",
      "The share of her own weekly plan kept could not be read.",
    ],
    "every section the system could not read is NAMED on the paper",
  );
  assert.deepEqual([view.sales, view.products, view.units, view.kpis, view.customers, view.doubleVisits], [null, null, null, null, null, null], "and none of them prints as an empty table");
  assert.deepEqual(view.stats, [], "no headline figure is made out of a failed read");
  assert.deepEqual(view.inShort, []);
  assert.deepEqual(view.records?.rows.map((row) => row.label), ["Her own visits", "Probation"], "a record that was not read has no row — it is never \"No expense claim in the period\"");
  assert.equal(view.sources, "Sources: Phoenix CRM visits and plans, the probation case. Read on 5 June 2031.");

  const html = buildPerformanceRecordDocument(view);
  assert.match(html, /Not read for this record/);
  assert.match(html, /<li>Sales: the Monthly Closing could not be read\.<\/li>/);
  assert.doesNotMatch(html, /Sales against target/, "the section itself is absent from the sheet");

  // A period with no published month, and one with no complete month, each say so in their own words.
  const unpublished = buildPerformanceRecord({ ...inputs, kpiMonths: [], sales: { ...inputs.sales!, months: [] } });
  assert.deepEqual(unpublished.notRead, [
    "Sales: no month of the period has a published closing yet.",
    "KPIs and customer counts: the period holds no complete month, so the KPI board is not read.",
  ]);
  assert.equal(unpublished.sales, null);
  assert.equal(unpublished.units, null, "the month before the period alone is not the period's breakdown");

  // A manager the board holds no row for is named as that, and is given no rank.
  const offBoard = syntheticPerformanceRecordInputs();
  for (const month of offBoard.kpiMonths ?? []) month.peers = month.peers.filter((peer) => peer.hrId !== SYNTHETIC_SUBJECT_HR_ID);
  const absent = buildPerformanceRecord(offBoard);
  assert.equal(absent.kpis, null);
  assert.deepEqual(absent.notRead, ["KPIs: the KPI board holds no row for Laila Mansour in May."]);
  assert.equal(absent.stats.some((stat) => /KPI score/.test(stat.label)), false);
}

function runBothLevels() {
  const inputs = syntheticPerformanceRecordInputs();
  const national = buildPerformanceRecord({
    ...inputs,
    compareLabel: "all lines",
    subject: { ...inputs.subject, districtName: null, jobTitle: "National Sales Manager", level: "national" },
  });
  assert.match(national.lead, /^National Sales Manager for the Orion line\. /);
  assert.equal(national.facts.some((fact) => fact.label === "District"), false, "a line has no district to name");
  assert.deepEqual(national.facts.find((fact) => fact.label === "Team"), { label: "Team", value: "Two districts, 2 reps" });
  assert.equal(national.units?.heading, "Where the sales fell · by district, EGP");
  assert.deepEqual([national.units?.firstHead, national.units?.footLabel, national.units?.total.label], ["District and manager", "Districts", "Line"]);
  assert.equal(national.kpis?.heading, "KPIs · her team on the KPI board, ranked among all national sales managers");
  assert.equal(national.kpis?.middleHead, "Middle line, May");
  assert.equal(national.customers?.firstHead, "District manager");
  assert.match(national.sales?.note ?? "", /^The line was below all lines together in \*\*March\*\* and in \*\*April\*\*/);
  assert.match(national.fairness[national.fairness.length - 1], /level with the other national sales managers\./);

  // A line's "Others" sales print so the column adds up, and no sentence counts them as a district.
  const withBucket = syntheticPerformanceRecordInputs();
  withBucket.subject = { ...withBucket.subject, districtName: null, jobTitle: "National Sales Manager", level: "national" };
  withBucket.sales?.units.push({
    bucket: true,
    byPeriod: { "2031-02": { sales: 10, target: 0 }, "2031-05": { sales: 900, target: 0 } },
    holderGender: null,
    holderHrId: null,
    holderName: null,
    holderSince: null,
    key: "others",
    name: "Others",
    vacantSince: null,
  });
  const bucket = buildPerformanceRecord(withBucket);
  assert.equal(bucket.units?.rows.find((row) => row.name === "Others")?.holder, "Outside the districts");
  assert.equal(bucket.units?.note, "Every district sold less in May than in February.", "the bucket rose and is still not one of the districts");
}

function runThePaper() {
  const inputs = syntheticPerformanceRecordInputs();
  const html = buildPerformanceRecordDocument(buildPerformanceRecord(inputs));

  // The sections number themselves over the sections that are present.
  const numbers = (source: string) => [...source.matchAll(/<span class="k">(\d\d)<\/span>([^<]+)/g)].map((match) => `${match[1]} ${match[2].split(" · ")[0]}`);
  assert.deepEqual(numbers(html), ["01 Sales against target", "02 Where the sales fell", "03 KPIs", "04 Customer counts", "05 Double visits", "06 Other records on file"]);
  const withoutBoard = buildPerformanceRecordDocument(buildPerformanceRecord({ ...inputs, kpiMonths: null }));
  assert.deepEqual(
    numbers(withoutBoard),
    ["01 Sales against target", "02 Where the sales fell", "03 Double visits", "04 Other records on file"],
    "a section that was not read leaves no gap in the numbering",
  );

  // `**strong**` runs print bold; nothing else in a sentence is markup.
  assert.match(html, /in <b>March<\/b> and in <b>April<\/b>, and its share of target fell/);
  assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, ""), /\*\*/, "no asterisk reaches the sheet");
  const hostile = syntheticPerformanceRecordInputs();
  hostile.subject.name = "Laila <script>alert(1)</script> & Co";
  hostile.sales!.units[0].name = "Harbour <b>East</b>";
  const escaped = buildPerformanceRecordDocument(buildPerformanceRecord(hostile));
  assert.match(escaped, /Laila &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; Co/);
  assert.match(escaped, /Harbour &lt;b&gt;East&lt;\/b&gt;/);
  assert.doesNotMatch(escaped, /<script>alert/, "a name is text on the sheet, never markup");
  assert.equal(buildPerformanceRecord(hostile).fileName, "Performance Record - Laila script alert 1 script Co - 10 Mar to 5 Jun 2031.pdf", "and the file name keeps letters, figures and spaces only");

  // The sheet: A4 with no margin, square, the identity's code in the foot, sections poured by the page.
  assert.match(html, /@page \{ size: A4; margin: 0; \}/);
  assert.match(html, /border-radius: 0 !important/);
  assert.match(html, /<template id="pr-chrome">/);
  assert.match(html, /<template id="pr-source">/);
  assert.match(html, /window\.__prPaginate = function/);
  assert.match(html, /Sato Pharma · Human Resources · SATO-DIS-2026-01 v1\.0/);
  assert.match(html, /data-foot="Territories"/);
  assert.match(html, /<title>Performance Record — Laila Mansour — 10 March to 5 June 2031<\/title>/);
  assert.doesNotMatch(html, /overflow-x|text-overflow|ellipsis/, "nothing on the sheet is cut short or scrolls");

  // THE INK RULE: rules and type only. The bars are two hairlines, never a filled box.
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
  assert.deepEqual(
    [...css.matchAll(/background(?:-color)?:\s*([^;]+);/g)].map((match) => match[1].trim()),
    ["#fff"],
    "the paper's own white is the only ground on the sheet",
  );
  assert.doesNotMatch(css, /box-shadow|gradient/);
}

function runReach() {
  for (const role of phoenixRoles as readonly PhoenixRole[]) {
    const held = permissionMatrix[role].performance_record ?? [];
    if (role === "Super Admin") {
      assert.deepEqual(held, ["read", "export"], "the Super Admin reads and downloads, and there is nothing to write");
      assert.equal(isRolePermissionWithinHardBoundary(role, "performance_record", "update"), false);
      continue;
    }
    assert.equal(held.length, 0, `${role} must not hold the Performance Record`);
    for (const action of ["read", "export"] as const) {
      assert.equal(
        isRolePermissionWithinHardBoundary(role, "performance_record", action),
        false,
        `the hard boundary must refuse performance_record:${action} to ${role}, so an override cannot hand out a paper about a named person`,
      );
    }
  }

  // The sidebar row is where the Super Admin finds it — in the admin shell, and in no portal.
  const rowsIn = (mode: "admin" | "employee-portal") =>
    getNavigationSections(mode)
      .flatMap((section) => section.items)
      .filter((item) => item.href.endsWith("/performance-record"));
  const [row] = rowsIn("admin");
  assert.equal(rowsIn("admin").length, 1);
  assert.equal(row.label, "Performance Record");
  assert.deepEqual(row.roles, ["Super Admin"]);
  assert.deepEqual(row.permissions, [{ action: "read", resource: "performance_record" }]);
  assert.equal(rowsIn("employee-portal").length, 0);

  // The route is the boundary: an audited export, registered under the same permission it asserts.
  const entry = findAccessRegistryEntry("/api/admin/performance-record/pdf", "GET");
  assert.ok(entry, "the PDF route is in the access registry");
  assert.equal(entry.pattern, "/api/admin/performance-record/pdf");
  assert.deepEqual(entry.permission, { action: "export", resource: "performance_record" });
  assert.deepEqual(entry.audit, { classification: "export", required: true });
  assert.equal(findAccessRegistryEntry("/api/admin/performance-record/pdf", "POST")?.pattern === "/api/admin/performance-record/pdf", false, "the module reads and never writes");

  const route = stripComments(readFileSync("app/api/admin/performance-record/pdf/route.ts", "utf8"));
  const at = (needle: string) => {
    const index = route.indexOf(needle);
    assert.ok(index >= 0, `the route must hold: ${needle}`);
    return index;
  };
  assert.ok(
    at('await assertPermission(access, "performance_record", "export")') < at("loadPerformanceRecordInputs("),
    "the permission is asserted before a single figure is read",
  );
  assert.ok(at("resolveRecordPeriod(") < at("loadPerformanceRecordInputs("), "and a bad period is refused before the reads start");
  assert.ok(at("withChromiumPage(") < at('entityType: "performance_record_export"'), "the audit row is written for a record that was actually made");
  assert.match(route, /entityId: inputs\.subject\.hrId/);
  assert.match(route, /"Cache-Control": "no-store"/);
  assert.match(route, /status: 403/);
  assert.match(route, /export const maxDuration = 180/);

  const page = stripComments(readFileSync("app/(admin)/performance-record/page.tsx", "utf8"));
  assert.ok(
    page.indexOf('await assertPermission(access, "performance_record", "read")') < page.indexOf("listPerformanceRecordSubjects()"),
    "the page turns a reader away before it reads the list of managers",
  );

  // The screen: the one form design, three fields and a button, and no figure of its own.
  const screen = stripComments(readFileSync("src/components/performance-record/performance-record-view.tsx", "utf8"));
  assert.match(screen, /from "@\/components\/ui\/form-kit"/);
  assert.match(screen, /from "@\/components\/ui\/form-tokens"/);
  assert.match(screen, /grid grid-cols-1 gap-4 md:grid-cols-4/, "one column on a phone, four on a desk");
  assert.doesNotMatch(screen, /rounded|truncate|overflow-x|min-w-\[/, "square, never cut short, never scrolling sideways");
  assert.match(screen, /resolveRecordPeriod\(fromIso, toIso, todayIso\)/, "the screen and the route refuse a period by the same rule");
}
