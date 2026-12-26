import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";
import JSZip from "jszip";

import { getNavigationSections } from "../src/config/system-navigation.ts";
import { isPortalShellRole } from "../src/lib/auth/portal-shell-roles.ts";
import { FIELD_ACTIVITY_ROLES, YOUNIS_ROLES, isFieldActivityRole, isYounisRole, younisGrant } from "../src/lib/field-activity/access.ts";
import { permissionMatrix } from "../src/lib/auth/permissions.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { summarizeCoverage } from "../src/lib/phoenix-crm/coverage.ts";
import {
  CLOSE_REPEAT_DAYS,
  droppedByMonthEnd,
  gapsText,
  NO_BRICK_LABEL,
  resolveYounisQuery,
  shapeYounisRow,
  sortYounisRows,
  summarizeYounis,
  visitDaysText,
  visitsPerDay,
  younisDays,
  younisCallRateNote,
  younisDroppedLine,
  younisFileName,
  younisIdleDay,
  younisKeyCards,
  younisKeyText,
  younisRowForRep,
  younisSeatFor,
  younisSummaryLine,
  type YounisCallRate,
  younisResult,
  younisRowSignal,
  resolveYounisTeamQuery,
  younisSheetNames,
  younisTeamFileName,
  younisTeamTabs,
  YOUNIS_TEAM_MAX,
  younisVisitKind,
  younisVisitNote,
  younisVisitPrompt,
  YOUNIS_PROMPT_MAX,
  younisWhereToLook,
  type YounisVisitDetail,
  type YounisDoctorSource,
} from "../src/lib/younis/rules.ts";
import { HOUSE_XLSX_SIGNAL } from "../src/lib/export/house-xlsx-palette.ts";
import type { PhoenixCrmGrade, PhoenixCrmSettings } from "../src/lib/phoenix-crm/types.ts";
import type { YounisReport } from "../src/lib/younis/server.ts";
import { buildYounisTeamWorkbook, buildYounisWorkbook } from "../src/lib/younis/workbook.ts";
import { stripComments } from "./support/comment-strip.ts";

// Younis (owner, 18 Dec 2026) — one rep's month: every doctor against every day, the total, the frequency against
// the grade and the days between the visits, on screen and as Excel.

const RUNNING = { inProgress: true, through: "2026-12-18" };
const BLANK_VISIT: YounisVisitDetail = { comment: null, copied: false, day: "", kind: "single", nextStep: null, objection: null, objectionNote: null, products: [], time: null, voiceSeconds: null, withNames: [] };
const COPIED_VISIT: YounisVisitDetail = { ...BLANK_VISIT, copied: true, day: "2026-11-02" };
const DOUBLE_VISIT: YounisVisitDetail = {
  ...BLANK_VISIT,
  comment: "Asked for the data",
  day: "2026-11-03",
  kind: "double",
  nextStep: "Send the data",
  objection: "Price",
  objectionNote: "too dear",
  products: ["Ivyronc", "Guamusin"],
  time: "11:05 AM",
  voiceSeconds: 42,
  withNames: ["Mona Adel"],
};
const CLOSED = { inProgress: false, through: "2026-11-30" };

function doctor(overrides: Partial<YounisDoctorSource>): YounisDoctorSource {
  return {
    bricks: ["شبين الكوم"],
    customerId: "c1",
    grade: "A",
    list: "PM",
    name: "محمد ابو علي",
    speciality: "Internal Medicine",
    target: 3,
    visitDays: [],
    ...overrides,
  };
}

const CALL_RATE: YounisCallRate = {
  am: { attainmentPct: 110, notAsked: false, perDay: 2.2, target: 2 },
  justStarted: false,
  pm: { attainmentPct: 72, notAsked: false, perDay: 7.166, target: 10 },
  readable: true,
  repName: "Amir Magdy",
  through: "2026-11-30",
  workingDays: 21,
};

export async function runYounisTests() {
  // ── A dropped doctor is off the sheet (owner, 24 Dec 2026: "make sure the dropped drs are not appearing") ─────
  assert.equal(droppedByMonthEnd("dropped", "2026-12-03", "2026-12-31"), true, "dropped this month: off this month's sheet, visited or not");
  assert.equal(droppedByMonthEnd("dropped", "2026-11-30", "2026-11-30"), true, "dropped on the month's last day");
  assert.equal(droppedByMonthEnd("dropped", "2026-12-01", "2026-11-30"), false, "dropped after November ended: he was on the list all November");
  assert.equal(droppedByMonthEnd("active", "2026-12-03", "2026-12-31"), false, "an active doctor whose record changed this month stays");
  assert.equal(younisDroppedLine("PM", { doctors: 0, visitDays: [] }), null);
  assert.equal(younisDroppedLine("PM", { doctors: 35, visitDays: ["2026-12-02", "2026-12-06"] }), "Dropped from the list, so not on this sheet: 35 PM doctors (2 visits).");
  assert.equal(younisDroppedLine("AM", { doctors: 1, visitDays: ["2026-12-02"] }), "Dropped from the list, so not on this sheet: 1 AM account (1 visit).");
  assert.equal(younisDroppedLine("PM", { doctors: 2, visitDays: [] }), "Dropped from the list, so not on this sheet: 2 PM doctors.");
  // The red 0: a manager's, and never on a day the rep did work — his only visits then were to doctors dropped since.
  const sunday = { ahead: false, iso: "2026-12-06", working: true };
  const NONE_DROPPED = { doctors: 0, visitDays: [] };
  assert.equal(younisIdleDay(sunday, 0, NONE_DROPPED, false), true);
  assert.equal(younisIdleDay(sunday, 2, NONE_DROPPED, false), false);
  assert.equal(younisIdleDay(sunday, 0, { doctors: 1, visitDays: ["2026-12-06"] }, false), false, "a visit to a doctor dropped since is still a day worked");
  assert.equal(younisIdleDay(sunday, 0, NONE_DROPPED, true), false, "a rep's own sheet never marks his empty days");
  assert.equal(younisIdleDay({ ...sunday, ahead: true }, 0, NONE_DROPPED, false), false);
  assert.equal(younisIdleDay({ ...sunday, working: false }, 0, NONE_DROPPED, false), false);

  // ── A rep's own row: his visits and frequency, never the lines that judge how he spaced them (golden rule #1) ──
  const judged = shapeYounisRow(doctor({ visitDays: ["2026-12-01", "2026-12-02"] }), RUNNING);
  assert.ok(judged.note && judged.closeDays.length === 1 && judged.closeRepeats === 1, "the manager's row carries all three");
  const hisOwn = younisRowForRep(judged);
  assert.deepEqual([hisOwn.note, hisOwn.closeDays, hisOwn.closeRepeats], [null, [], 0]);
  assert.deepEqual([hisOwn.visits, hisOwn.resultLabel, hisOwn.gaps, hisOwn.byDay], [judged.visits, judged.resultLabel, judged.gaps, judged.byDay], "everything he did is unchanged");
  assert.ok(!younisWhereToLook([hisOwn], "PM", true).some((item) => item.key === "close"), "and no count of repeats");
  assert.ok(!/repeat inside/.test(younisSummaryLine("PM", summarizeYounis([hisOwn], "PM"), true)));
  assert.ok(!/amber|the rep/.test(younisKeyText(true)), "his key names no amber and speaks to him");
  assert.match(younisKeyText(), /amber is a visit back inside/);

  // ── Whose month a viewer reads: his team's as their manager, the seat he works himself as its rep (24 Dec 2026) ──
  const seatViewer = (me: string, team: string[], ownOnly = false) => ({ canOpen: (hrId: string) => hrId === me || team.includes(hrId), is: (hrId: string) => hrId === me, ownOnly });
  assert.deepEqual(younisSeatFor(["REP-1"], seatViewer("DM-1", ["REP-1"])), { own: false, people: ["REP-1"] }, "a manager reads his rep's month as the manager");
  assert.deepEqual(younisSeatFor(["DM-1"], seatViewer("DM-1", ["REP-1"])), { own: true, people: ["DM-1"] }, "the area an acting manager covers is his own month");
  assert.equal(younisSeatFor(["REP-9"], seatViewer("DM-1", ["REP-1"])), null, "somebody else's team is still not his to open");
  assert.equal(younisSeatFor([], seatViewer("DM-1", ["REP-1"])), null, "nor a vacant seat");
  assert.deepEqual(younisSeatFor(["DM-1", "REP-1"], seatViewer("DM-1", ["REP-1"])), { own: false, people: ["REP-1"] }, "a handover seat he shares with his rep is the rep's month");
  assert.deepEqual(younisSeatFor(["REP-1", "REP-2"], seatViewer("REP-1", [], true)), { own: true, people: ["REP-1"] }, "a rep reads his own seat, in his name alone");
  assert.equal(younisSeatFor(["REP-2"], seatViewer("REP-1", ["REP-2"], true)), null, "and no other rep's, whatever his scope says");

  // ── The query: a territory, and a month that has started ───────────────────────────────────────────
  assert.deepEqual(resolveYounisQuery({ month: "2026-12" }, "2026-12-18"), { ok: false, reason: "Choose a rep." });
  assert.equal(resolveYounisQuery({ month: "2026-13", seat: "SEAT-PED-REP-GZ4" }, "2026-12-18").ok, false, "a month 13 is refused");
  assert.equal(resolveYounisQuery({ month: "2027-01", seat: "SEAT-PED-REP-GZ4" }, "2026-12-18").ok, false, "a month that has not started is refused");
  assert.equal(resolveYounisQuery({ seat: "SEAT'; drop" }, "2026-12-18").ok, false, "a seat id is a code, never free text");
  assert.deepEqual(resolveYounisQuery({ seat: "SEAT-PED-REP-GZ4" }, "2026-12-18"), { ok: true, query: { month: "2026-12", seatId: "SEAT-PED-REP-GZ4" } }, "no month is this month");

  // ── The days: every day of the month, the field's working days, and the days nobody has lived ────────
  const december = younisDays("2026-12", "2026-12-18", new Set(["2026-12-25"]));
  assert.equal(december.length, 31);
  assert.equal(younisDays("2028-02", "2028-03-01").length, 29, "a leap February");
  const byIso = new Map(december.map((day) => [day.iso, day]));
  assert.equal(byIso.get("2026-12-03")?.weekday, "Thursday", "a day is named in full");
  assert.equal(byIso.get("2026-12-03")?.working, false, "Thursday is not a field day");
  assert.equal(byIso.get("2026-12-04")?.working, false, "Friday is not a field day");
  assert.equal(byIso.get("2026-12-05")?.working, true, "Saturday is");
  assert.equal(byIso.get("2026-12-25")?.holiday, true);
  assert.equal(byIso.get("2026-12-18")?.ahead, false, "today has been lived");
  assert.equal(byIso.get("2026-12-19")?.ahead, true, "tomorrow has not");

  // ── His own example: "visited on the 1st and back on the 4th", against "the 1st and the 15th" ─────
  const bunched = shapeYounisRow(doctor({ visitDays: ["2026-12-15", "2026-12-01", "2026-12-04"] }), RUNNING);
  assert.deepEqual(bunched.visitDays, ["2026-12-01", "2026-12-04", "2026-12-15"], "in the order they happened");
  assert.deepEqual(bunched.gaps, [3, 11]);
  assert.equal(bunched.closeRepeats, 1);
  assert.deepEqual(bunched.closeDays, ["2026-12-04"], "the visit that came back too soon is the one marked");
  assert.equal(bunched.shortestGap, 3);
  assert.equal(bunched.visits, 3);
  assert.equal(bunched.result, "exact");
  assert.equal(bunched.resultLabel, "Exact — 3 of 3");
  assert.equal(bunched.note, "Back after 3 days");
  assert.equal(gapsText(bunched.gaps), "3 · 11 days");
  assert.equal(visitDaysText(bunched), "1 Dec · 4 Dec · 15 Dec");

  const even = shapeYounisRow(doctor({ target: 2, visitDays: ["2026-12-01", "2026-12-15"] }), RUNNING);
  assert.equal(even.closeRepeats, 0, `fourteen days is a cycle, not a repeat inside ${CLOSE_REPEAT_DAYS}`);
  assert.equal(even.note, null, "an even month gets no note — a note on every row is a note nobody reads");

  // Two visits on one day are TWO (the frequency counts visits) and one square carrying the number.
  const twice = shapeYounisRow(doctor({ target: 2, visitDays: ["2026-12-06", "2026-12-06"] }), RUNNING);
  assert.deepEqual(twice.byDay, { "2026-12-06": 2 });
  assert.equal(twice.visits, 2);
  assert.deepEqual(twice.gaps, [0]);
  assert.equal(gapsText(twice.gaps), "Same day");
  assert.equal(visitDaysText(twice), "6 Dec ×2");
  assert.ok(twice.note?.startsWith("Twice on the 6th"), twice.note ?? "");

  // The tracking sheet's own sentence when the rep STOPPED, measured to today — never to the month's end.
  const stopped = shapeYounisRow(doctor({ visitDays: ["2026-12-01", "2026-12-02"] }), RUNNING);
  assert.equal(stopped.note, "Back after 1 day · Seen on the 1st and the 2nd, then not again.");
  const early = shapeYounisRow(doctor({ visitDays: ["2026-12-01", "2026-12-02"] }), { inProgress: true, through: "2026-12-03" });
  assert.equal(early.note, "Back after 1 day", "on the 3rd nobody has been silent for long");

  // ── Frequency in the KPIs board's words: Exact, Below, Above; a running month's Below is "so far" ──────
  assert.deepEqual(younisResult(0, 3, true), { label: "Not visited", result: "not-visited" });
  assert.deepEqual(younisResult(0, 3, false), { label: "Not visited", result: "not-visited" });
  assert.deepEqual(younisResult(1, 3, true), { label: "Below — 1 of 3 so far", result: "below" });
  assert.deepEqual(younisResult(1, 3, false), { label: "Below — 1 of 3", result: "below" });
  assert.deepEqual(younisResult(4, 3, false), { label: "Above — 4 of 3", result: "above" });
  assert.deepEqual(younisResult(2, null, false), { label: "Ungraded — 2 visits", result: "no-target" });

  // ── The order: brick by brick, no brick last; a doctor with two bricks names both ────────────────────
  const rows = sortYounisRows([
    shapeYounisRow(doctor({ bricks: [], customerId: "x", name: "Z" }), CLOSED),
    shapeYounisRow(doctor({ bricks: ["قويسنا"], customerId: "b", name: "B", visitDays: ["2026-11-02"], visitDetails: [{ ...BLANK_VISIT, comment: "word ".repeat(80).trim(), day: "2026-11-02" }] }), CLOSED),
    shapeYounisRow(doctor({ bricks: ["شبين الكوم"], customerId: "a", name: "A", visitDays: ["2026-11-02", "2026-11-20", "2026-11-28"] }), CLOSED),
    shapeYounisRow(
      doctor({
        bricks: ["قويسنا", "شبين الكوم", "قويسنا"],
        customerId: "m",
        grade: "A",
        list: "AM",
        name: "M",
        target: 1,
        visitDays: ["2026-11-02", "2026-11-03"],
        visitDetails: [COPIED_VISIT, DOUBLE_VISIT, { ...DOUBLE_VISIT, day: "2026-11-09", kind: "chain" }],
      }),
      CLOSED,
    ),
  ]);
  assert.deepEqual(rows.map((row) => row.customerId), ["a", "m", "b", "x"]);
  assert.equal(rows[1]?.brick, "شبين الكوم · قويسنا");
  assert.equal(rows[3]?.brick, NO_BRICK_LABEL);

  // ── AM and PM apart, on summarizeCoverage's own arithmetic ─────────────────────────────────────────
  const settings: Pick<PhoenixCrmSettings, "gradeTargets"> = { gradeTargets: { AM: { A: 1, B: null, C: null }, PM: { A: 3, B: 2, C: 1 } } };
  for (const list of ["AM", "PM"] as const) {
    const ours = summarizeYounis(rows, list);
    const theirs = summarizeCoverage(rows.map((row) => ({ grade: row.grade as PhoenixCrmGrade, listType: row.list, visits: row.visits })), list, settings);
    assert.equal(ours.doctors, theirs.customers, `${list}: the same list`);
    assert.equal(ours.covered, theirs.covered, `${list}: the same coverage`);
    assert.equal(ours.coveragePct, theirs.coveragePct);
    assert.equal(ours.visits, theirs.visits);
    assert.equal(ours.exact, theirs.onTarget, `${list}: the same frequency`);
    assert.equal(ours.below, theirs.under);
    assert.equal(ours.above, theirs.over);
    assert.equal(ours.frequencyPct, theirs.frequencyPct);
  }
  const pm = summarizeYounis(rows, "PM");
  assert.equal(pm.doctors, 3);
  assert.equal(pm.covered, 2);
  assert.equal(pm.visits, 4);
  const am = summarizeYounis(rows, "AM");
  assert.equal(am.visits, 2, "the AM account's visits are its own figure");
  assert.equal(am.above, 1);
  assert.equal(am.closeRepeatDoctors, 1);
  assert.deepEqual(visitsPerDay(rows, "PM"), { "2026-11-02": 2, "2026-11-20": 1, "2026-11-28": 1 });
  assert.deepEqual(visitsPerDay(rows, "AM"), { "2026-11-02": 1, "2026-11-03": 1 }, "never one row for both lists");

  assert.equal(younisFileName("Amir Magdy", "Giza 4 · Pedia", "2026-12"), "Younis - Amir Magdy - Giza 4 · Pedia - 2026-12.xlsx");

  // ── The key cards: three measures side by side, PM and AM apart; only the call rate has a target ───────
  const CLOSED_RATE: YounisCallRate = { am: { attainmentPct: 110, notAsked: false, perDay: 2.2, target: 2 }, justStarted: false, pm: { attainmentPct: 72, notAsked: false, perDay: 7.166, target: 10 }, readable: true, repName: "Amir Magdy", through: "2026-11-30", workingDays: 21 };
  const cards = younisKeyCards({ AM: am, PM: pm }, CLOSED_RATE, false);
  assert.deepEqual(cards.map((card) => card.label), ["PM coverage", "AM coverage", "PM frequency", "AM frequency", "PM call rate", "AM call rate"]);
  assert.deepEqual(cards.map((card) => card.value), ["66.7%", "100%", "33.3%", "0%", "7.2 a day", "2.2 a day"]);
  assert.equal(cards[2]?.caption, "1 of 3 exact");
  assert.deepEqual(cards.map((card) => card.meter), [66.7, 100, 33.3, 0, 72, 100], "each bar is its own share, and a call rate past its target fills the bar, never more");
  assert.equal(cards[4]?.tone, "bad", "a closed month under its call-rate target is red");
  assert.equal(cards[5]?.tone, "good");
  assert.equal(younisKeyCards({ AM: am, PM: pm }, CLOSED_RATE, true)[4]?.tone, "warn", "a running month's shortfall is amber, never red");
  assert.equal(younisKeyCards({ AM: am, PM: pm }, CLOSED_RATE, true)[2]?.caption, "1 of 3 exact so far");
  const notAsked = younisKeyCards({ AM: am, PM: pm }, { ...CLOSED_RATE, am: { attainmentPct: null, notAsked: true, perDay: null, target: 2 } }, false)[5];
  assert.equal(notAsked?.value, "Not asked", "an afternoons-only rep is never a red 0%");
  const unread = younisKeyCards({ AM: am, PM: pm }, { readable: false, reason: "The KPIs board could not be read just now." }, false);
  assert.deepEqual([unread[4]?.value, unread[5]?.value], ["Not read", "Not read"], "an unreadable board says so, never a zero");
  assert.equal(younisKeyCards({ AM: am, PM: pm }, { ...CLOSED_RATE, justStarted: true }, false)[4]?.tone, "muted", "just started is judged by nothing");
  assert.equal(younisCallRateNote(CLOSED_RATE), "Call rate to 30 Nov · 21 working days");

  // ── Where the eye goes: one signal per doctor for the sheet and the page; a running "so far" stays plain ─────
  assert.deepEqual(younisRowSignal({ result: "not-visited" }, true), { marked: true, tone: "bad" }, "nobody seen is red");
  assert.deepEqual(younisRowSignal({ result: "below" }, true), { marked: false, tone: "plain" }, "a running month's shortfall is not coloured — on the 10th nearly everyone is short");
  assert.deepEqual(younisRowSignal({ result: "below" }, false), { marked: true, tone: "warn" }, "short once closed is amber");
  assert.deepEqual(younisRowSignal({ result: "above" }, true), { marked: true, tone: "warn" }, "above is a deviation");
  assert.deepEqual(younisRowSignal({ result: "exact" }, true), { marked: true, tone: "good" });
  assert.deepEqual(younisRowSignal({ result: "no-target" }, false), { marked: false, tone: "plain" });
  const lookText = (items: ReturnType<typeof younisWhereToLook>) => items.map((item) => `${item.count} ${item.text}`);
  assert.deepEqual(lookText(younisWhereToLook(rows, "PM", false)), ["1 not visited", "1 below", "1 exact"], "worst first, zeros left out");
  assert.ok(younisWhereToLook(rows, "PM", false).every((look) => rows.some((row) => row.customerId === look.first && row.list === "PM")), "each count links to a doctor of its own list");
  assert.deepEqual(lookText(younisWhereToLook(rows, "AM", false)), [`1 visited again inside ${CLOSE_REPEAT_DAYS} days`, "1 above"]);
  assert.deepEqual(lookText(younisWhereToLook(rows, "PM", true)), ["1 not visited", "1 exact"], "a running month names no one short");

  // ── The tick's pop-up and its colour: what each visit was, as the rep recorded it ──────────────────────────
  assert.deepEqual(["double", "chain", "product_manager", "single", "anything", null].map(younisVisitKind), ["double", "chain", "product_manager", "single", "single", "single"]);
  const am_m = rows[1];
  assert.deepEqual(am_m?.dayKinds, { "2026-11-02": "single", "2026-11-03": "double" }, "a detail on a day the row does not count (the 9th) is dropped");
  assert.deepEqual(younisVisitNote(am_m?.dayVisits["2026-11-03"] ?? []), [
    { body: "Double visit with Mona Adel\nProducts: Ivyronc · Guamusin\nAsked for the data\nObjection: Price — too dear\nNext step: Send the data\nVoice note 0:42 — listen to it in Phoenix", title: "3 Nov · 11:05 AM" },
  ]);
  assert.deepEqual(younisVisitNote([COPIED_VISIT]), [{ body: "No comment written.", title: "2 Nov · time not recorded (copied from iReports360)" }], "a copied visit has no clock, and says so");
  assert.match(younisVisitNote([{ ...DOUBLE_VISIT, voiceSeconds: 59.6 }])[0].body, /Voice note 1:00 /, "a length with a fraction is rounded whole first: 1:00, never 0:60");
  assert.match(younisVisitNote([{ ...DOUBLE_VISIT, voiceSeconds: 119.5 }])[0].body, /Voice note 2:00 /, "and the same at every minute: never 1:60");
  const twoOnADay = shapeYounisRow(doctor({ visitDays: ["2026-11-05", "2026-11-05"], visitDetails: [{ ...BLANK_VISIT, day: "2026-11-05" }, { ...DOUBLE_VISIT, day: "2026-11-05", kind: "chain" }] }), CLOSED);
  assert.equal(twoOnADay.dayKinds["2026-11-05"], "chain", "two on one day wear the stronger kind");
  assert.deepEqual(younisVisitNote(twoOnADay.dayVisits["2026-11-05"] ?? []).map((block) => block.title), ["Visit 1 of 2 · 5 Nov · time not recorded", "Visit 2 of 2 · 5 Nov · 11:05 AM"]);
  // The box a SELECTED tick opens (a note opens only under a resting mouse — owner, 18 Dec: "no pop-up appeared").
  assert.deepEqual(younisVisitPrompt(am_m?.dayVisits["2026-11-03"] ?? []), {
    prompt: "Double visit with Mona Adel\nProducts: Ivyronc · Guamusin\nAsked for the data\nObjection: Price — too dear\nNext step: Send the data\nVoice note 0:42 — listen to it in Phoenix",
    title: "3 Nov · 11:05 AM",
    whole: true,
  });
  assert.equal(younisVisitPrompt(twoOnADay.dayVisits["2026-11-05"] ?? [])?.title, "5 Nov · 2 visits");
  assert.equal(younisVisitPrompt([]), null);
  const longVisit: YounisVisitDetail = { ...BLANK_VISIT, comment: "word ".repeat(80).trim() };
  const longPrompt = younisVisitPrompt([longVisit])?.prompt ?? "";
  assert.ok(longPrompt.length <= YOUNIS_PROMPT_MAX, `Excel repairs a box over ${YOUNIS_PROMPT_MAX} characters — ${longPrompt.length}`);
  assert.ok(longPrompt.endsWith("word\n(more when the mouse rests on the tick)"), "a long day is cut at a whole word and says where the rest is");
  assert.equal(younisVisitPrompt([longVisit])?.whole, false, "and is marked as cut, so the sheet adds the hover note that holds the rest");

  // ── The workbook: the same rows, a tick on each visit day, AM and PM each day apart ─────────────────
  const report: YounisReport = {
    cairoToday: "2026-12-18",
    days: younisDays("2026-11", "2026-12-18"),
    callRate: CALL_RATE,
    dropped: { AM: { doctors: 0, visitDays: [] }, PM: { doctors: 2, visitDays: ["2026-11-03"] } },
    holidaysUnread: false,
    month: { inProgress: false, month: "2026-11", monthEnd: "2026-11-30", monthStart: "2026-11-01" },
    query: { month: "2026-11", seatId: "SEAT-TEST" },
    repView: false,
    rows,
    summaries: { AM: am, PM: pm },
    territory: { areaName: "Menoufia", lineName: "Anti Infective", own: false, regionName: "Delta", repHrIds: ["PD-0001"], repNames: "Amir Magdy", seatId: "SEAT-TEST", territory: "Menoufia · Anti Infective" },
    waitingForValidation: { AM: 0, PM: 4 },
  };
  const book = new ExcelJS.Workbook();
  const buffer = await buildYounisWorkbook(report, "2026-12-18T10:00:00Z");
  await book.xlsx.load(buffer as unknown as Parameters<typeof book.xlsx.load>[0]);
  const sheet = book.getWorksheet("Amir Magdy");
  assert.ok(sheet, "one sheet, its tab named with the rep");
  assert.equal(book.worksheets.length, 1, "and only one");
  const values: string[][] = [];
  sheet.eachRow((row) => values.push((row.values as unknown[]).slice(1).map((value) => (value === null || value === undefined ? "" : String(value)))));
  const headerIndex = values.findIndex((row) => row[0] === "Doctor");
  assert.ok(headerIndex > 0, "the table has a header");
  const header = values[headerIndex] as string[];
  assert.equal(header[5], "1\nSu", "the 1st of November 2026 is a Sunday");
  assert.equal(header.filter((cell) => /^\d+\n/.test(cell)).length, 30, "thirty day columns for November");
  const doctorA = values[headerIndex + 1] as string[];
  assert.equal(doctorA[0], "A");
  assert.equal(doctorA[2], "شبين الكوم");
  assert.equal(doctorA[5 + 1], "✓", "a tick on the 2nd");
  assert.equal(doctorA[5 + 19], "✓", "a tick on the 20th");
  assert.equal(doctorA[5 + 30], "3", "the visits");
  assert.equal(doctorA[5 + 32], "Exact — 3 of 3");
  assert.equal(doctorA[5 + 33], "2 Nov · 20 Nov · 28 Nov");
  assert.equal(doctorA[5 + 34], "18 · 8 days");
  const flat = values.map((row) => row.join(" | ")).join("\n");
  assert.ok(flat.includes("PM doctors — 3 on the list · covered 2 (66.7%) · 4 visits"), "PM's own summary line");
  assert.ok(flat.includes("AM accounts — 1 on the list"), "AM's own summary line, apart");
  assert.ok(flat.includes("4 PM doctors are waiting for validation"), "the doctors not yet on the sheet are named as a number");
  assert.ok(flat.includes("Dropped from the list, so not on this sheet: 2 PM doctors (1 visit)."), "and so are the dropped ones");
  assert.ok(flat.includes("PM doctors — visits that day") && flat.includes("AM accounts — visits that day"), "two foot rows, never one");
  assert.ok(!flat.includes("Pharmacy |"), "no pharmacy row");

  // The frozen head is the house title and the column header and nothing more (owner, 18 Dec 2026: the figures
  // above the table took the page on a small laptop or a phone) — the figures and the key sit UNDER the table.
  let headerRow = 0;
  let pmLineRow = 0;
  let keyRow = 0;
  sheet.eachRow((row, number) => {
    const first = String(row.getCell(1).value ?? "");
    if (first === "Doctor") headerRow = number;
    if (first.startsWith("PM doctors — 3 on the list")) pmLineRow = number;
    if (first.startsWith("A tick is a counted visit")) keyRow = number;
  });
  assert.equal(headerRow, 5, "the column header sits under the three masthead rows and the one row of cards");
  assert.equal(sheet.views[0]?.state, "frozen");
  assert.equal((sheet.views[0] as { ySplit?: number }).ySplit, 5, "only the masthead, the cards and the header are frozen");
  assert.ok(pmLineRow > headerRow + rows.length && keyRow > pmLineRow, "the figures and the key come after the doctors");
  // The cards: ONE row, six blocks side by side — coverage, frequency, call rate, each PM then AM.
  const cardTexts: string[] = [];
  sheet.getRow(4).eachCell((cell) => {
    const value = cell.value as { richText?: Array<{ text: string }> } | null;
    const said = value?.richText ? value.richText.map((part) => part.text).join("") : "";
    if (said && !cardTexts.includes(said)) cardTexts.push(said);
  });
  assert.equal(cardTexts.length, 7, "the strip's label and six cards");
  assert.ok(cardTexts[0]?.startsWith("Key figures\nNovember 2026\nCall rate to 30 Nov · 21 working days"), cardTexts[0]);
  assert.deepEqual(
    cardTexts.slice(1).map((said) => said.split("\n")[0]),
    ["PM COVERAGE", "AM COVERAGE", "PM FREQUENCY", "AM FREQUENCY", "PM CALL RATE", "AM CALL RATE"],
  );
  assert.equal(cardTexts[1], "PM COVERAGE\n66.7%\n2 of 3 doctors covered");
  assert.equal(cardTexts[5], "PM CALL RATE\n7.2 a day\n72% of 10 a day");
  const merges = (sheet.model as { merges?: string[] }).merges ?? [];
  assert.ok(merges.some((range) => /^[A-Z]+4:[A-Z]+4$/.test(range)), "each card is one merged block on row 4");

  // Colour where the eye should go: "Where to look" on the frozen row 2, and each doctor in his signal's ink.
  const subtitle = sheet.getCell(2, 1).value as { richText?: Array<{ text: string }> } | null;
  assert.equal(
    subtitle?.richText?.map((part) => part.text).join(""),
    `WHERE TO LOOK   PM  1 not visited · 1 below · 1 exact      AM  1 visited again inside ${CLOSE_REPEAT_DAYS} days · 1 above      figures and key under the table`,
  );
  const ink = (rowNumber: number, column: number) => (sheet.getCell(rowNumber, column).font?.color as { argb?: string } | undefined)?.argb;
  const firstDoctorRow = headerRow + 1; // a (exact), m (AM, above, back after a day), b (below), x (not visited)
  assert.equal(ink(firstDoctorRow, 1), HOUSE_XLSX_SIGNAL.good.ink, "exact: a green name");
  assert.equal(ink(firstDoctorRow + 3, 1), HOUSE_XLSX_SIGNAL.bad.ink, "not visited: a red name");
  assert.equal(ink(firstDoctorRow + 3, 5 + 31), HOUSE_XLSX_SIGNAL.bad.ink, "and a red 0 visits");
  assert.equal(sheet.getCell(firstDoctorRow + 3, 1).border?.left?.style, "thick", "with a bar down the name's edge");
  assert.equal((sheet.getCell(firstDoctorRow + 3, 5 + 33).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb, HOUSE_XLSX_SIGNAL.bad.tint, "and its result on the red tint");
  // M's 3rd: a double visit (indigo) that came back after one day (an amber frame), with its pop-up.
  const doubleTick = sheet.getCell(firstDoctorRow + 1, 5 + 3);
  assert.equal((doubleTick.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb, "FF4338CA", "a double visit is indigo");
  assert.equal(doubleTick.border?.top?.style, "medium", "and back inside a week it carries the amber frame");
  assert.equal((doubleTick.border?.top?.color as { argb?: string } | undefined)?.argb, "FFF59E0B");
  const noteOf = (cell: ExcelJS.Cell) => ((cell.note as ExcelJS.Comment | undefined)?.texts ?? []).map((part) => part.text).join("");
  // ONE pop-up per tick (owner, 18 Dec 2026: "the excel note is doubled") — a day that fits the click box has no note.
  assert.equal(doubleTick.note, undefined, "a tick whose day fits the click box carries no second, hover pop-up");
  const singleTick = sheet.getCell(firstDoctorRow + 1, 5 + 2);
  assert.notEqual((singleTick.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb, "FF4338CA", "a visit made alone keeps the light ground");
  assert.equal(singleTick.note, undefined, "nor does a copied visit");
  assert.equal((singleTick.dataValidation as { prompt?: string } | undefined)?.prompt, "No comment written.", "its click box says what there is");
  // A day too long for the click box keeps its hover note, which holds the whole text.
  const longTick = sheet.getCell(firstDoctorRow + 2, 5 + 2);
  assert.ok(noteOf(longTick).endsWith("word ".repeat(80).trim()), "the long day's whole comment is in its hover note");
  assert.ok(String((longTick.dataValidation as { prompt?: string } | undefined)?.prompt).endsWith("(more when the mouse rests on the tick)"), "and its click box says where the rest is");
  assert.equal(sheet.getCell(firstDoctorRow, 5 + 2).note, undefined, "a row whose details were not read carries no empty pop-up");
  const promptOf = (cell: ExcelJS.Cell) => cell.dataValidation as { prompt?: string; promptTitle?: string; showInputMessage?: boolean } | undefined;
  assert.equal(promptOf(doubleTick)?.showInputMessage, true, "clicking the tick opens its visit too");
  assert.equal(promptOf(doubleTick)?.promptTitle, "3 Nov · 11:05 AM");
  assert.equal(promptOf(sheet.getCell(firstDoctorRow, 5 + 2)), undefined, "and an unread row opens no empty box");
  // The pop-up's box is eight day columns wide, so the comment is not cut off over the narrow day columns.
  const zip = await JSZip.loadAsync(buffer);
  const vmlName = Object.keys(zip.files).find((file) => /^xl\/drawings\/vmlDrawing\d+\.vml$/.test(file));
  assert.ok(vmlName, "the notes are in the file");
  const vml = await zip.file(vmlName)!.async("string");
  // In the file the box's line breaks are &#10; — written raw, an XML reader turns them into spaces.
  const sheetXml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  const doublePrompt = / prompt="(Double visit with Mona Adel[^"]*)"/.exec(sheetXml)?.[1] ?? "";
  assert.ok(doublePrompt.includes("Mona Adel&#10;Products"), doublePrompt);
  assert.ok(!/\n/.test(doublePrompt), "no raw line break left in the attribute");
  assert.equal(vml.match(/<v:shape\b/g)?.length, 1, "one note in the whole sheet — the long day's");
  const shape = vml.match(/<v:shape\b[\s\S]*?<\/v:shape>/g)?.find((one) => one.includes(`<x:Row>${firstDoctorRow + 1}</x:Row>`) && one.includes("<x:Column>6</x:Column>"));
  const anchor = /<x:Anchor>([^<]*)<\/x:Anchor>/.exec(shape ?? "")?.[1]?.split(",").map((part) => Number(part.trim()));
  assert.equal(anchor?.[0], 7, "the box starts one column right of the tick");
  assert.equal((anchor?.[4] ?? 0) - (anchor?.[0] ?? 0), 8, "and is eight columns wide");
  assert.ok((anchor?.[6] ?? 0) - (anchor?.[2] ?? 0) >= 5, "and tall enough for the comment");
  let pmFootRow = 0;
  sheet.eachRow((row, number) => {
    if (String(row.getCell(1).value ?? "").startsWith("PM doctors — visits that day")) pmFootRow = number;
  });
  assert.equal(sheet.getCell(pmFootRow, 5 + 1).value, 0, "Sunday 1 Nov, a field day with no PM visit, reads 0");
  assert.equal(ink(pmFootRow, 5 + 1), HOUSE_XLSX_SIGNAL.bad.ink, "in red");
  assert.equal(sheet.getCell(pmFootRow, 5 + 6).value, null, "Friday 6 Nov is no field day, so it says nothing");

  const noteOff = pmFootRow > 0 && sheet.getCell(pmFootRow, 5 + 3).value;
  assert.equal(noteOff, null, "Tuesday 3 Nov, when his only PM visit was to a doctor dropped since, is not a red 0");

  // ── The rep's own file: the same sheet with no Note column, no amber day and no red 0 ──────────────────────
  const ownRows = rows.map(younisRowForRep);
  const ownReport: YounisReport = { ...report, repView: true, rows: ownRows, summaries: { AM: summarizeYounis(ownRows, "AM"), PM: summarizeYounis(ownRows, "PM") } };
  const ownBook = new ExcelJS.Workbook();
  await ownBook.xlsx.load((await buildYounisWorkbook(ownReport, "2026-12-18T10:00:00Z")) as unknown as Parameters<typeof ownBook.xlsx.load>[0]);
  const ownSheet = ownBook.worksheets[0] as ExcelJS.Worksheet;
  const ownLines: string[] = [];
  let ownFoot = 0;
  ownSheet.eachRow((row, number) => {
    const cells = (row.values as unknown[]).slice(1).map((value) => String((value as { richText?: Array<{ text: string }> } | null)?.richText?.map((part) => part.text).join("") ?? value ?? ""));
    ownLines.push(cells.join(" | "));
    if (cells[0]?.startsWith("PM doctors — visits that day")) ownFoot = number;
  });
  const ownText = ownLines.join("\n");
  const ownHeader = ownLines.find((line) => line.startsWith("Doctor | ")) ?? "";
  assert.ok(ownHeader.endsWith("Visit days | Days between"), `the Note column is gone — ${ownHeader.slice(-40)}`);
  assert.ok(!/Back after|not again|repeat inside|visited again|amber/.test(ownText), "no line on his file judges how he spaced his visits");
  assert.ok(ownText.includes("Exact — 3 of 3") && ownText.includes("18 · 8 days"), "his frequency and the days between are there");
  assert.equal(ownSheet.getCell(ownFoot, 5 + 1).value, null, "a field day with no visit is blank on his file, never a red 0");

  // ── One reader: the reports' own list and visits, never a second query of the visit table ────────────
  const server = stripComments(readFileSync("src/lib/younis/server.ts", "utf8"));
  assert.match(server, /import \{ listedCustomers, visitDaysByCustomer \} from "@\/lib\/phoenix-crm\/server\/reports"/);
  assert.ok(!/from\("phoenix_crm_visits"\)|phoenix_crm_countable_visits/.test(server), "Younis counts through the reports' reader, never its own");
  assert.match(server, /getKpisBoard\(\{ access: repSeat, includeReports: false, month, todayIso: cairoToday \}\)/, "the call rate is the KPIs board's row, never a second sum");
  assert.match(server, /visitDaysByCustomer\(query\.seatId, false, month, \{ details: true \}\)/, "the pop-up rides on the counting read, so it describes only a counted visit");
  const reports = stripComments(readFileSync("src/lib/phoenix-crm/server/reports.ts", "utf8"));
  assert.match(reports, /\.select\("id, customer_id, visit_date, customer_validated" \+ \(options\.details \? `, \$\{VISIT_DETAIL_COLUMNS\}` : ""\)\)/, "on the same select as the days, its literal naming customer_validated");
  assert.ok(!/loadCallRateReport|computeCallRate/.test(server), "Younis computes no call rate of its own");
  assert.match(server, /canOpenSubject\(access, hrId\)/, "a territory is offered only through Field Activity's scope");
  assert.match(server, /const reading = younisSeatFor\(seatOccupants\(seat\), viewer\);/, "through the one rule above");
  // His own rows are stripped before they are counted — by the loader, not the screen — and the SEAT decides it, not the role.
  assert.match(server, /const repView = territory\.own;/, "an acting manager's own seat is read as its rep");
  assert.match(server, /repView \? younisRowForRep\(shaped\) : shaped/, "the judging lines leave a rep's rows in the loader");
  assert.match(server, /if \(droppedByMonthEnd\(text\(row\.status\)[^\n]*month\.monthEnd\)\) \{/, "and a dropped doctor becomes no row at all");

  // ── The team: hierarchy tabs, and one sheet per rep named with the rep (owner, 18 Dec 2026) ────────────
  const seat = (seatId: string, repNames: string, regionName: string | null, areaName: string | null, lineName = "Pedia") => ({
    areaName, lineName, regionName, repNames, seatId, territory: `${areaName} · ${lineName}`,
  });
  const scope = [
    seat("S1", "Amir Merna", "Alex-BHR", "Alex West", "Anti Infective"),
    seat("S2", "Bahaeldin Samy", "Alex-BHR", "Alex East", "Anti Infective"),
    seat("S3", "Mustafa Farag", "Alex-BHR", "Alex East"),
    seat("S4", "Amir Merna", "Upper Egypt 2", "Sohag2"),
    seat("S5", "Mossad Yasmina", "Upper Egypt 2", "Sohag2", "Anti Infective"),
  ];
  // A District Manager's tabs are his team, every rep of his region, with no area step.
  const dm = younisTeamTabs(scope.slice(0, 3), {}, { flatTeam: true });
  assert.deepEqual(dm.regions, [], "one region: no region tabs");
  assert.deepEqual(dm.areas, [], "and a District Manager never walks the areas");
  assert.deepEqual(dm.reps.map((tab) => tab.key), ["S2", "S3", "S1"], "his whole team, area by area");
  assert.equal(dm.reps.find((tab) => tab.key === "S3")?.label, "Mustafa Farag · Pedia", "the line shows when his team mixes lines");
  // A wider viewer walks line → region → area → rep: the regions are only the chosen line's (owner, 18 Dec 2026:
  // "make a line filter based on the chosen line. Cascadingly, you will show the regions of the line chosen").
  const wide = younisTeamTabs(scope, {}, { flatTeam: false });
  assert.deepEqual(wide.lines.map((tab) => [tab.label, tab.count, tab.selected]), [["Anti Infective", 3, true], ["Pedia", 2, false]]);
  assert.deepEqual(wide.regions.map((tab) => [tab.label, tab.count, tab.selected]), [["Alex-BHR", 2, true], ["Upper Egypt 2", 1, false]], "the first line's regions, counted in that line");
  assert.deepEqual(wide.areas.map((tab) => tab.label), ["Alex East", "Alex West"], "the first region's areas");
  assert.deepEqual(wide.reps.map((tab) => tab.key), ["S2"], "the first area's reps of that line — Mustafa Farag is Pedia");
  assert.deepEqual(wide.team.map((entry) => entry.seatId), ["S2", "S1"], "the Excel picker offers the whole region, that line only");
  const pedia = younisTeamTabs(scope, { line: "Pedia" }, { flatTeam: false });
  assert.deepEqual(pedia.regions.map((tab) => [tab.label, tab.count]), [["Alex-BHR", 1], ["Upper Egypt 2", 1]], "choosing a line redraws the regions as that line's");
  assert.deepEqual(pedia.reps.map((tab) => tab.key), ["S3"]);
  const picked = younisTeamTabs(scope, { area: "Alex East", line: "Anti Infective", region: "Alex-BHR", seat: "S4" }, { flatTeam: false });
  assert.equal(picked.line, "Pedia", "the rep on screen decides the line");
  assert.equal(picked.region, "Upper Egypt 2", "and the region");
  assert.deepEqual(picked.areas, [], "a region of one area draws no area tabs");
  assert.deepEqual(picked.reps.map((tab) => [tab.key, tab.selected]), [["S4", true]], "only that line's reps");
  assert.equal(younisTeamTabs(scope, { region: "Nowhere" }, { flatTeam: false }).region, "Alex-BHR", "a region outside the scope is never drawn");
  assert.equal(younisTeamTabs(scope, { line: "Nowhere" }, { flatTeam: false }).line, "Anti Infective", "nor a line outside it");
  const oneLine = younisTeamTabs(scope.filter((entry) => entry.lineName === "Pedia"), {}, { flatTeam: false });
  assert.deepEqual(oneLine.lines, [], "one line: no line tabs");
  // Each tab of the team file is named with the rep; two of one name take their area; Excel's limits hold.
  assert.deepEqual(younisSheetNames([
    { areaName: "Alex West", repNames: "Amir Merna" },
    { areaName: "Sohag2", repNames: "Amir Merna" },
    { areaName: "Qena 2", repNames: "Ghoneim Merna" },
    { areaName: "X", repNames: "A very long name: with [brackets] and a slash / here" },
  ]), ["Amir Merna (Alex West)", "Amir Merna (Sohag2)", "Ghoneim Merna", "A very long name with brackets"]);
  assert.deepEqual(younisSheetNames([{ areaName: null, repNames: "Same" }, { areaName: null, repNames: "same" }]), ["Same", "same 2"], "never two tabs alike");
  assert.equal(younisTeamFileName("Upper Egypt 2", 3, "2026-12"), "Younis - Upper Egypt 2 - 3 reps - 2026-12.xlsx");
  assert.deepEqual(resolveYounisTeamQuery({ month: "2026-12", seats: "S1, S2,S1" }, "2026-12-18"), { month: "2026-12", ok: true, seatIds: ["S1", "S2"] });
  assert.equal(resolveYounisTeamQuery({ month: "2026-12", seats: "" }, "2026-12-18").ok, false, "no rep, no file");
  assert.equal(resolveYounisTeamQuery({ month: "2027-01", seats: "S1" }, "2026-12-18").ok, false, "nor a month not started");
  assert.equal(resolveYounisTeamQuery({ seats: "S1,bad seat" }, "2026-12-18").ok, false, "every seat is checked");
  assert.equal(resolveYounisTeamQuery({ seats: Array.from({ length: YOUNIS_TEAM_MAX + 1 }, (_, n) => `S${n}`).join(",") }, "2026-12-18").ok, false, "a file too big is refused, never cut");
  // Her doctors in another order, so her long day sits on another row than the first sheet's.
  const second: YounisReport = { ...report, rows: [...report.rows].reverse(), territory: { ...report.territory, areaName: "Qena 2", repHrIds: ["AI-0001"], repNames: "Ghoneim Merna", seatId: "SEAT-TWO" } };
  const teamBuffer = await buildYounisTeamWorkbook([report, second], "2026-12-18T10:00:00Z");
  const teamBook = new ExcelJS.Workbook();
  await teamBook.xlsx.load(teamBuffer as unknown as Parameters<typeof teamBook.xlsx.load>[0]);
  assert.deepEqual(teamBook.worksheets.map((one) => one.name), ["Amir Magdy", "Ghoneim Merna"], "one tab per rep, in the order chosen, named with the rep");
  const titles = teamBook.worksheets.map((one) => {
    let found = "";
    one.eachRow((row) => row.eachCell((cell) => {
      if (!found && /— November 2026$/.test(String(cell.value ?? ""))) found = String(cell.value);
    }));
    return found;
  });
  assert.deepEqual(titles, ["Amir Magdy — November 2026", "Ghoneim Merna — November 2026"], "each tab carries its own rep's sheet");
  const teamZip = await JSZip.loadAsync(teamBuffer);
  for (const n of [1, 2]) {
    const teamVml = await teamZip.file(`xl/drawings/vmlDrawing${n}.vml`)?.async("string");
    const teamAnchor = /<x:Anchor>([^<]*)<\/x:Anchor>/.exec(teamVml ?? "")?.[1]?.split(",").map((part) => Number(part.trim()));
    assert.equal((teamAnchor?.[4] ?? 0) - (teamAnchor?.[0] ?? 0), 8, `sheet ${n}'s pop-up box is sized too, not only the first sheet's`);
  }
  const teamRoute = stripComments(readFileSync("app/api/admin/younis/export/route.ts", "utf8"));
  assert.match(teamRoute, /loadYounisReports\(resolved, team\.seatIds, team\.month\)/, "the team file reads through the viewer's own scope");
  assert.match(server, /if \(seatIds\.some\(\(seatId\) => !open\.has\(seatId\)\)\) return null;/, "one rep outside it refuses the whole file");

  // ── Reach: every Younis role gets a row in its own shell, the Medical Rep included since 24 Dec 2026 ─────────
  // Owner, 18 Dec 2026: "show younis to marketing, training, sfe, admin, ceo, dms, rms, nsms".
  for (const role of ["Super Admin", "CEO", "SFE Manager", "National Sales Manager", "Regional Manager", "District Manager", "Marketing Manager", "Training Manager"] as const) {
    assert.ok(isYounisRole(role), `${role} reaches Younis`);
  }
  // Marketing and Training read Younis's counts, never a person's whole day: Field Activity stays closed to them.
  assert.ok(!isFieldActivityRole("Marketing Manager") && !isFieldActivityRole("Training Manager"), "Younis opening to them does not open Field Activity");
  for (const role of FIELD_ACTIVITY_ROLES) assert.ok(isYounisRole(role), `every Field Activity seat keeps Younis — ${role}`);
  const offeredTo = (role: string, mode: "admin" | "employee-portal") =>
    getNavigationSections(mode)
      .flatMap((section) => section.items)
      .filter((item) => item.href.endsWith("/younis"))
      .filter((item) => (!item.roles || item.roles.includes(role as never)) && !(item.excludedRoles ?? []).includes(role as never));
  for (const role of YOUNIS_ROLES) {
    const mode = isPortalShellRole(role) ? "employee-portal" : "admin";
    const found = offeredTo(role, mode);
    assert.ok(found.length >= 1, `${role} has a Younis row in the ${mode} shell`);
    assert.ok(found.every((item) => item.href === (mode === "admin" ? "/admin/younis" : "/employee-portals/younis")), `${role}'s row points into its own shell`);
  }
  // The portal rail is built by hand off its own flag — the catalog row alone would leave it invisible there.
  for (const role of ["Marketing Manager", "Training Manager", "District Manager", "Medical Rep"]) {
    const rail = resolveEmployeePortalNavVisibility(role, role as never);
    assert.equal(rail.showYounisTab, true, `${role}'s portal rail shows Younis`);
  }
  assert.equal(resolveEmployeePortalNavVisibility("Marketing Manager", "Marketing Manager" as never).showFieldActivityTab, false, "and still not Field Activity");
  // The Medical Rep reads his OWN month (owner, 24 Dec 2026: "show Younis to reps") on the grant his KPIs stand on —
  // never on the double-visit grant, which would open the managers' boards to him.
  assert.ok(isYounisRole("Medical Rep") && !isFieldActivityRole("Medical Rep"), "Younis opens to the rep; Field Activity never does");
  assert.equal(younisGrant("Medical Rep"), "crm_visits");
  assert.ok((permissionMatrix["Medical Rep"].crm_visits ?? []).includes("read"), "and he holds it");
  assert.ok(!(permissionMatrix["Medical Rep"].double_visit_analytics ?? []).includes("read"), "and still not the double-visit boards");
  for (const role of YOUNIS_ROLES) if (role !== "Medical Rep") assert.equal(younisGrant(role), "double_visit_analytics", `${role}'s gate is unchanged`);
  assert.match(teamRoute, /await assertPermission\(access, younisGrant\(access\.role\), "read"\)/, "the export asks for the same grant as the page");
  assert.equal(offeredTo("Employee", "employee-portal").length, 0, "nobody outside the list gets the row");
}
