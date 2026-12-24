import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import {
  describePhoenixWorkEvidence,
  foldPhoenixWorkEvidence,
  indexPhoenixWorkEvidence,
  phoenixWorkEvidenceProvesWorkedDay,
} from "../src/lib/crm/phoenix-work-evidence.ts";
import { selectNoRecordsDrafts, thursdayIsAMorning } from "../src/lib/daily-deductions/no-records-select.ts";
import { aggregateClippedLines, clipDraftToRange } from "../src/lib/daily-deductions/compute.ts";
import { leaveAlsoWorkedNote, leaveDaysAlsoWorked } from "../src/lib/deductions/connectors/vacation.ts";
import { splitIntoSingles } from "../src/lib/daily-deductions/release-state.ts";
import { mergeCycleDrafts } from "../src/lib/deductions/cycle.ts";
import { dayNotesDiffer, reasonWithDayNotes } from "../src/lib/deductions/day-notes.ts";
import { phoenixWorkedDayKey, selectPhoenixWorkedDays } from "../src/lib/deductions/phoenix-worked-days.ts";
import { provenWorkedDayReason, selectProvenWorkedDays } from "../src/lib/deductions/proven-worked-days.ts";
import { canonicalHrIdKey } from "../src/lib/hr-id.ts";
import type { ManagerDayVisit } from "../src/lib/phoenix-crm/manager-visit-detail.ts";
import { foldManagerVisitCompanionDays } from "../src/lib/phoenix-crm/server/manager-plan-readers.ts";
import { privateCalendarItemKind } from "../src/lib/private-calendar/activity-kinds.ts";
import { privateCalendarDayTile } from "../src/lib/private-calendar/day-tile.ts";
import {
  buildNamedInNoteQuestions,
  parseDayQuestionAnswer,
  selectNoteMentions,
  type NotedPerson,
} from "../src/lib/private-calendar/day-record-question-rules.ts";
import { describeDayRecord, type DayRecord } from "../src/lib/private-calendar/day-records.ts";
import { privateCalendarHrIdKey } from "../src/lib/private-calendar/logic.ts";
import { nameSkeleton, peopleNamedInNote } from "../src/lib/private-calendar/named-in-note-rules.ts";
import { phoenixManagerVisitItem, withoutDoorCoveredPhoenixWork } from "../src/lib/private-calendar/phoenix-work-evidence-items.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE GAPS THAT CHARGED A MANAGER FOR DAYS HE WORKED (owner, 24 December 2026: "identify any other gap and fix it").
 *
 * A regional manager was proposed for five December days. The audit of every deduction since July found four causes,
 * and this suite pins each fix:
 *
 *   1. whoever a manager names on his OWN visit worked that day too, for every reader of work evidence — and it is
 *      never counted as that person's visit, and never read off the plan;
 *   2. an empty Thursday costs a field manager half a day, because Thursday is a morning for him, and a whole day for
 *      an office employee;
 *   3. an approved unpaid leave day that also holds work is marked for review, never charged with nothing said — and
 *      its days and its amount do not move;
 *   4. a colleague's day note that names a manager on a day he has no record is a QUESTION to the Super Admin.
 *
 * The regional manager recording his own day is pinned in tests/phoenix-crm-dm-records-his-day.test.ts.
 */

const RSM = "ZR-0001";
const DM = "ZD-0002";
const REP = "ZP-0003";

// ── 1. Named on another manager's own visit ─────────────────────────────────────────────────────

function companionDays() {
  return foldManagerVisitCompanionDays([
    { companions: [{ hr_id: "zr-0001" }], id: "v1", manager_hr_id: DM, visit_date: "2026-12-14" },
    { companions: [{ hr_id: RSM }, { hr_id: RSM }], id: "v2", manager_hr_id: DM, visit_date: "2026-12-14" },
    // The manager's own name among the companions credits nobody: his day is proved by his own visits.
    { companions: [{ hr_id: DM }], id: "v3", manager_hr_id: DM, visit_date: "2026-12-14" },
    { companions: [], id: "v4", manager_hr_id: DM, visit_date: "2026-12-15" },
  ]);
}

function whoeverWentWithAManagerWorkedThatDay(): void {
  const days = companionDays();
  assert.deepEqual(
    days,
    [{ date: "2026-12-14", hrId: RSM, loggedByHrIds: [DM], visitIds: ["v1", "v2"], visits: 2 }],
    "one entry a person a day, each visit once however often he is named, and never the manager who logged it",
  );

  const evidence = foldPhoenixWorkEvidence({ activities: [], managerVisitCompanions: days, starts: [], visits: [] });
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].visits, 0, "it is never counted as HIS visit");
  assert.equal(phoenixWorkEvidenceProvesWorkedDay(evidence[0]), true, "being named on another manager's visit proves the day");
  assert.equal(describePhoenixWorkEvidence(evidence[0]), "Phoenix CRM: 2 visits with another manager");

  // The one door every reader shares: the deductions' suppression map.
  const proven = selectProvenWorkedDays({ phoenix: selectPhoenixWorkedDays(evidence), trips: [] });
  const key = phoenixWorkedDayKey(RSM, "2026-12-14")!;
  assert.equal(proven.keys.has(key), true, "REGRESSION: a day beside another manager is charged again");
  assert.equal(provenWorkedDayReason(proven, key), "Phoenix CRM: 2 visits with another manager");
  assert.equal(proven.keys.has(phoenixWorkedDayKey(RSM, "2026-12-15")!), false, "a visit with nobody named on it proves nobody's day");

  const charged = (provenWorkedDayKeys: ReadonlySet<string>) =>
    selectNoRecordsDrafts({
      baseSalaryByCompact: new Map([["zr0001", 31_000]]),
      days: [{ date: "2026-12-14", description: null, employeeHrId: RSM, employeeName: "Test Manager" }],
      jobTitleByCanonicalKey: new Map([[canonicalHrIdKey(RSM)!, "Regional Sales Manager"]]),
      month: 12,
      outageDates: new Set<string>(),
      provenWorkedDayKeys,
      year: 2026,
    }).length;
  assert.equal(charged(new Set()), 1, "sanity: without the evidence the day is charged");
  assert.equal(charged(proven.keys), 0, "with it, it is not");

  // Two stored spellings of one person add up and lose neither manager.
  const merged = indexPhoenixWorkEvidence(
    [
      { date: "2026-12-14", dayActivities: [], dayStarts: 0, hrId: "zr-0001", visits: 1, withManager: { loggedByHrIds: [DM], visitIds: ["a"], visits: 1 } },
      { date: "2026-12-14", dayActivities: [], dayStarts: 0, hrId: RSM, visits: 0, withManager: { loggedByHrIds: ["ZD-0009"], visitIds: ["b"], visits: 2 } },
    ],
    (hrId) => hrId.toUpperCase(),
  ).get(`${RSM}|2026-12-14`);
  assert.deepEqual(merged?.withManager, { loggedByHrIds: [DM, "ZD-0009"], visitIds: ["a", "b"], visits: 3 });
  assert.equal(merged?.visits, 1);
}

function ownVisit(overrides: Partial<ManagerDayVisit> = {}): ManagerDayVisit {
  return {
    address: null,
    areaName: "Menoufia",
    awaitingValidation: false,
    brickName: "Shebin",
    bucket: "PM",
    comment: null,
    customerName: "Test Doctor",
    date: "2026-12-14",
    grade: "A",
    hasPin: true,
    id: "own:v1",
    inVacantTerritory: false,
    kind: "single",
    kindLabel: "Visit with a manager",
    listType: "PM",
    loggedAt: "2026-12-14T14:38:00.000Z",
    loggedHalf: "PM",
    managerHrId: DM,
    pharmacyName: null,
    placeLabel: null,
    placeSource: "saved_place",
    planned: true,
    products: [],
    source: "own",
    speciality: "Pediatrics",
    territoryName: null,
    withPeople: [
      { hrId: RSM, name: "Test Manager", role: "Manager" },
      { hrId: "ZN-0004", name: "Third Person", role: "Manager" },
    ],
    ...overrides,
  };
}

function theDayIsItsOwnEntryOnTheCalendar(): void {
  const names = { get: (hrId: string | null | undefined) => (hrId === DM ? "District Person" : null) };
  const input = { date: "2026-12-14", hrId: RSM, withManager: { loggedByHrIds: [DM], visitIds: ["v1", "v2"], visits: 2 } };
  const item = phoenixManagerVisitItem(input, names, [ownVisit()]);
  assert.equal(item.title, "2 visits with District Person", "it names the manager, never an HR ID");
  assert.equal(item.source, "field_visit", "the no-activity engine reads it as field work, so the day is covered");
  assert.equal(item.visitCounts, null, "and it carries no figure");
  assert.equal(privateCalendarItemKind(item), "other_crm", "it is not one of his own visits");
  assert.equal(privateCalendarDayTile(item), null, "so the month tile prints no AM or PM count for him");
  assert.equal(item.detailLines.length, 1);
  assert.match(item.detailLines[0], /Test Doctor/);
  assert.match(item.detailLines[0], /With Third Person \(Manager\) · Logged by District Person$/, "the others who went, and who logged it, never himself");
  assert.equal(phoenixManagerVisitItem(input).title, "2 visits with another manager", "the count-only pass reads no names");

  // The door never carries another manager's own visit, so a day it covers for him keeps this entry.
  const door = [{ employeeHrId: RSM, phoenixCrm: true, startDate: "2026-12-14", visitCounts: null, visitRecords: undefined }];
  assert.equal(withoutDoorCoveredPhoenixWork([item], door).length, 1, "a rep's visit the same day never hides it");
}

// ── 2. An empty Thursday ────────────────────────────────────────────────────────────────────────

function aFieldManagersThursdayIsHalfADay(): void {
  const drafts = (title: string, date: string) =>
    selectNoRecordsDrafts({
      baseSalaryByCompact: new Map([["zr0001", 31_000]]),
      days: [{ date, description: "No activity", employeeHrId: RSM, employeeName: "Test Manager" }],
      jobTitleByCanonicalKey: new Map([[canonicalHrIdKey(RSM)!, title]]),
      month: 12,
      outageDates: new Set<string>(),
      provenWorkedDayKeys: new Set<string>(),
      year: 2026,
    });
  for (const title of ["Regional Sales Manager", "National Sales Manager", "Product Manager", "Senior Product Manager", "Group Product Manager", "Training Manager"]) {
    assert.equal(thursdayIsAMorning(title), true, `${title} plans Thursday as a morning`);
    const [thursday] = drafts(title, "2026-12-17");
    assert.equal(thursday.rawValue, 0.5, `REGRESSION: an empty Thursday charges a ${title} a whole day`);
    assert.equal(thursday.estimatedAmount, 500);
    assert.equal(thursday.reason, "No activity — An empty Thursday is half a day, because Thursday is a morning");
    const [monday] = drafts(title, "2026-12-14");
    assert.equal(monday.rawValue, 1, "any other working day stays whole");
    assert.equal(monday.estimatedAmount, 1000);
    assert.equal(monday.reason, "No activity");
  }
  for (const title of ["Marketing Manager", "HR Manager", "Finance and Admin Manager", "Talent Acquisition Specialist"]) {
    assert.equal(thursdayIsAMorning(title), false, `${title} works a full Thursday in the office`);
    assert.equal(drafts(title, "2026-12-17")[0].rawValue, 1);
  }
  assert.equal(thursdayIsAMorning(null), false);

  // One line a person on Daily Deductions: the days add up, and the Thursday remark is printed once, after the reason.
  const lines = [...drafts("Regional Sales Manager", "2026-12-03"), ...drafts("Regional Sales Manager", "2026-12-14"), ...drafts("Regional Sales Manager", "2026-12-17")];
  const { lines: tally } = aggregateClippedLines(lines.map((draft) => clipDraftToRange(draft, "2026-12-01", "2026-12-31")!));
  assert.equal(tally.length, 1);
  assert.equal(tally[0].daysCount, 2);
  assert.equal(tally[0].amount, 2000);
  const thursday = "No activity — An empty Thursday is half a day, because Thursday is a morning";
  assert.equal(tally[0].reason, thursday);
  // The page and the release split it into one deduction a day: a Monday never says what a Thursday costs.
  assert.deepEqual(
    splitIntoSingles(tally).map((single) => [single.deductionDate, single.amount, single.reason]),
    [["2026-12-03", 500, thursday], ["2026-12-14", 1000, "No activity"], ["2026-12-17", 500, thursday]],
    "REGRESSION: a remark is printed on a day it is not about",
  );
}

// ── 3. Unpaid leave on a day that also holds work ───────────────────────────────────────────────

function unpaidLeaveOnAWorkedDayIsMarked(): void {
  const worked = selectProvenWorkedDays({
    phoenix: selectPhoenixWorkedDays([{ date: "2026-12-23", dayActivities: [], dayStarts: 0, hrId: REP, visits: 10 }]),
    trips: [],
  });
  const leave = { dates: ["2026-12-22", "2026-12-23"], employeeHrId: REP, worked };
  const found = leaveDaysAlsoWorked({ ...leave, dayPart: "full_day" });
  assert.deepEqual(found, [{ date: "2026-12-23", work: "Phoenix CRM: 10 visits" }], "only the leave day that holds work, with what the work was");
  assert.deepEqual(leaveDaysAlsoWorked({ ...leave, dayPart: null }), found, "a request with no day part is a whole-day request");
  assert.deepEqual(leaveDaysAlsoWorked({ ...leave, dayPart: "am_only" }), [], "on a half-day leave the other half is meant to be worked");
  assert.deepEqual(leaveDaysAlsoWorked({ ...leave, dayPart: "pm_only" }), []);
  assert.deepEqual(leaveDaysAlsoWorked({ ...leave, dayPart: "full_day", employeeHrId: "ZP-0099" }), [], "another person's work marks nothing");
  const remark = "Work is also recorded on Wednesday 23 Dec 2026 (Phoenix CRM: 10 visits), so that day is checked before it is deducted";
  assert.equal(leaveAlsoWorkedNote(found[0]), remark);

  // 🔴 TWO LEAVES IN ONE MONTH ARE ONE LINE ON DAILY DEDUCTIONS, and the line kept the first leave's reason alone: a
  // rep's second leave held ten visits and the row said nothing (24 Dec 2026).
  const leaveDraft = (date: string, note: string | null) => ({
    calculationStatus: "calculated" as const,
    category: "unpaid_vacation" as const,
    dates: [date],
    employeeHrId: REP,
    employeeName: "Rep One",
    estimatedAmount: 500,
    evidence: note ? { dayNotes: [{ date, note }] } : {},
    month: 12,
    monthKey: "2026-12",
    rawValue: 1,
    reason: reasonWithDayNotes("Approved vacation is unpaid", note ? [note] : []),
    sourceRecordId: date,
    sourceSystem: "vacation_balance" as const,
    unit: "days" as const,
    year: 2026,
  });
  const tallyOf = (from: string, to: string) =>
    aggregateClippedLines(
      [leaveDraft("2026-12-03", "Remark on the 3rd"), leaveDraft("2026-12-22", null), leaveDraft("2026-12-23", remark)].flatMap((draft) => clipDraftToRange(draft, from, to) ?? []),
    ).lines;
  const [whole] = tallyOf("2026-12-01", "2026-12-31");
  assert.equal(whole.daysCount, 3);
  assert.equal(whole.amount, 1500, "no day and no pound moves");
  assert.equal(whole.reason, `Approved vacation is unpaid — Remark on the 3rd — ${remark}`, "REGRESSION: the second leave's remark is lost");
  assert.equal(tallyOf("2026-12-10", "2026-12-22")[0].reason, "Approved vacation is unpaid", "a range without the day prints no remark about it");
  const singles = splitIntoSingles([whole]);
  assert.deepEqual(
    singles.map((single) => single.reason),
    ["Approved vacation is unpaid — Remark on the 3rd", "Approved vacation is unpaid", `Approved vacation is unpaid — ${remark}`],
    "REGRESSION: a leave day with no work carries another day's remark",
  );
  assert.ok(singles.every((single) => !("dayNotes" in single)), "a single carries its remark in its own reason");
  const held = splitIntoSingles([{ ...whole, amountUnknown: true, days: undefined }]);
  assert.deepEqual(held.map((single) => single.reason), singles.map((single) => single.reason), "a day with no price keeps its own remark too");

  // A Head Office cycle merges two calendar months into one row: the second month's remark was dropped.
  const half = (date: string, note: string | null) => ({ ...leaveDraft(date, note), calculationStatus: note ? ("requires_review" as const) : ("calculated" as const), sourceRecordId: "one-request" });
  const [merged] = mergeCycleDrafts([half("2026-11-30", null), half("2026-12-02", remark)]).drafts;
  assert.equal(merged.reason, `Approved vacation is unpaid — ${remark}`, "REGRESSION: the row is marked for review and never says why");
  assert.equal(merged.calculationStatus, "requires_review");
  assert.equal(merged.estimatedAmount, 1000);
  assert.deepEqual(merged.evidence?.dayNotes, [{ date: "2026-12-02", note: remark }], "and Daily Deductions still finds the day it is about");
  const [both] = mergeCycleDrafts([half("2026-11-30", "Remark on the 30th"), half("2026-12-02", remark)]).drafts;
  assert.equal(both.reason, `Approved vacation is unpaid — Remark on the 30th — ${remark}`);
  assert.equal(mergeCycleDrafts([half("2026-11-30", null), half("2026-12-02", null)]).drafts[0].reason, "Approved vacation is unpaid", "a merge with nothing to say reads as it did");

  // A row collected before the work was logged is skipped by its key, so its words are rewritten in place.
  const said = { dayNotes: [{ date: "2026-12-23", note: remark }, { date: "2026-12-03", note: "Remark on the 3rd" }] };
  assert.equal(dayNotesDiffer({}, said), true, "a new remark");
  assert.equal(dayNotesDiffer(said, {}), true, "a remark that no longer holds");
  assert.equal(dayNotesDiffer(said, { dayNotes: [...said.dayNotes].reverse() }), false, "the same remarks in another order rewrite nothing");
  assert.equal(dayNotesDiffer({ dayNotes: null }, { requestId: "r1" }), false, "a row with nothing to say is left alone");
  const service = stripComments(readFileSync("src/lib/deductions/service.ts", "utf8"));
  const restate = service.slice(service.indexOf("async function restateDayNotes"), service.indexOf("export async function insertCandidateDrafts"));
  assert.match(restate, /\.eq\("decision_status", "Pending"\)/, "a decided row keeps what the decision was taken on");
  assert.match(restate, /\.is\("locked_at", null\)\s*\.is\("superseded_at", null\)/, "a row a payroll holds is never touched");
  assert.ok(!/estimated_amount|raw_value|dates:/.test(restate), "🔴 the days and the amount are never rewritten");
  assert.match(service, /if \(!live\.locked_at && dayNotesDiffer\(\{ dayNotes: live\.day_notes \}, payload\.evidence\)\) restated\.push/);

  // The row is marked and nothing else moves: no day dropped, no amount changed.
  const code = stripComments(readFileSync("src/lib/deductions/connectors/vacation.ts", "utf8"));
  assert.match(code, /leaveDaysAlsoWorked\(\{ dates: afterLedger\.datesInMonth, dayPart: row\.day_part/, "the request path asks about every surviving day");
  assert.match(code, /calculationStatus: estimatedAmount != null && alsoWorked\.length === 0 \? "calculated" : "requires_review"/, "and marks the row for review");
  assert.match(code, /rawValue: afterLedger\.daysInMonth/, "the days it charges are untouched");
  assert.match(code, /unpaid_reason,vacation_type,day_part,/, "the read carries the day part the rule needs");
}

// ── 4. A name in a colleague's note ─────────────────────────────────────────────────────────────

const person = (hrId: string, nickname: string, jobTitle: string, lineId: string | null = "2", overrides: Partial<NotedPerson> = {}): NotedPerson => ({
  fullName: null,
  hireDate: "2025-01-01",
  hrId,
  jobTitle,
  lastWorkingDate: null,
  lineId,
  nickname,
  ...overrides,
});

function aNameInANoteIsRead(): void {
  for (const [left, right] of [["Fady", "فادي"], ["Fady", "فادى"], ["Mansour", "منصور"], ["Usama", "اسامه"], ["Samar", "سمر"], ["Ahmad", "Ahmed"], ["Salma", "سلمي"], ["Kareem", "karim"]]) {
    assert.equal(nameSkeleton(left), nameSkeleton(right), `${left} and ${right} are one name`);
  }
  const managers = [person(RSM, "Fady Mansour", "Regional Sales Manager"), person(DM, "Mahmoud El Banna", "District Sales Manager"), person("ZN-0004", "Ali Morsy", "National Sales Manager")];
  const named = (note: string) => peopleNamedInNote(note, managers);
  assert.deepEqual(named("Scientific event With Dr nadia Dr fady mansour"), [RSM], "first name and another of his names");
  assert.deepEqual(named("ميتنج مع د فادى منصور"), [RSM], "in Arabic, whatever the spelling");
  assert.deepEqual(named("Meeting the With Dr fady"), [RSM], "his first name alone, straight after Dr");
  assert.deepEqual(named("Meeting with dr. aly"), ["ZN-0004"], "a short name is compared whole");
  assert.deepEqual(named("fady pharmacy order"), [], "a first name on its own names nobody");
  assert.deepEqual(named("صيدليه فادي"), []);
  assert.deepEqual(named("Coaching meeting with dr Mahmoud"), [], "Mahmoud and Mohamed read alike, so that name alone is never enough");
  assert.deepEqual(named("weekly meeting with Mahmoud elbanna and dr fady"), [RSM], "a joined surname is not guessed at");
  assert.deepEqual(named("weekly meeting with Mahmoud el banna and dr fady"), [RSM, DM]);
  assert.deepEqual(peopleNamedInNote("Meeting with Dr fady", [...managers, person("ZD-0005", "Fadi Fathy", "District Sales Manager")]), [], "two managers answer to it, so it names neither");
  assert.deepEqual(named(""), []);
}

function aNamedDayIsAskedAboutAndNeverCovered(): void {
  const people = [
    person(RSM, "Fady Mansour", "Regional Sales Manager"),
    person(REP, "Rep One", "Medical Representative"),
    person("ZP-0006", "Rep Two", "Medical Representative"),
    person("ZP-0007", "Other Line", "Medical Representative", "3"),
    person("ZT-0008", "Salma Fekry", "Training Manager", null),
    person("ZD-0009", "Fady Leaver", "District Sales Manager", "2", { lastWorkingDate: "2026-11-30" }),
  ];
  const note = (rep: string, date: string, text: string | null, type = "group_meeting") => ({ activity_date: date, activity_type: type, note: text, rep_hr_id: rep });
  const mentions = selectNoteMentions(
    [
      note(REP, "2026-12-03", "Scientific event with Dr fady mansour"),
      { ...note("ZP-0006", "2026-12-03", "With dr fady", "health_day"), half_day: true },
      note(REP, "2026-12-10", "Meeting with dr fady", "meeting"),
      note(REP, "2026-12-14", "Meeting with dr fady", "meeting"),
      note(REP, "2026-12-10", null),
      note("ZP-0007", "2026-12-17", "Meeting with dr fady mansour"),
      note("ZP-0007", "2026-12-15", "Training with dr salma", "training"),
      note(RSM, "2026-12-16", "fady mansour own note"),
      note("ZX-0000", "2026-12-16", "Meeting with dr fady mansour"),
    ],
    people,
  );
  assert.deepEqual(
    mentions.map((mention) => `${mention.date} ${mention.hrId} by ${mention.byHrId} as ${mention.activityType}`),
    [
      `2026-12-03 ${RSM} by ${REP} as group_meeting`,
      `2026-12-03 ${RSM} by ZP-0006 as other`,
      `2026-12-10 ${RSM} by ${REP} as meeting`,
      `2026-12-14 ${RSM} by ${REP} as meeting`,
      `2026-12-15 ZT-0008 by ZP-0007 as training`,
    ],
    "his own line only, never himself, never someone who had left; the Training Manager from any line",
  );

  const k = privateCalendarHrIdKey;
  const nameOf = (hrId: string) => people.find((entry) => entry.hrId === hrId)?.nickname ?? "Not an employee";
  const questions = buildNamedInNoteQuestions({
    answered: new Set([`${k(RSM)}|2026-12-10`]),
    emptyDays: new Set([`${k(RSM)}|2026-12-03`, `${k(RSM)}|2026-12-10`]),
    mentions,
    nameOf,
  });
  assert.equal(questions.length, 1);
  const [question] = questions;
  assert.equal(question.kind, "named_in_note");
  assert.deepEqual(question.days.map((day) => day.date), ["2026-12-03"], "only an empty day nobody asked about yet: the 14th has a record, the 10th was answered");
  assert.equal(question.days[0].notes.length, 2, "every colleague who wrote his name");
  assert.match(question.days[0].notes[0], /^Rep One recorded Group meeting: “Scientific event with Dr fady mansour”$/);
  assert.match(question.days[0].notes[1], /^Rep Two recorded Health day, half the day: “With dr fady”$/, "half a day is said, because a tick covers the whole day");
  assert.equal(question.days[0].suggested, null, "no day is ever pre-ticked");
  assert.match(question.prompt, /^Fady Mansour has no record on Thu 3 Dec\. Colleagues' own notes for that day seem to name Fady Mansour\. Tick each day Fady Mansour was there; a ticked day counts as a whole day\.$/);
  assert.match(readFileSync("src/lib/private-calendar/day-record-questions.ts", "utf8"), /"id, activity_date, activity_type, half_day, rep_hr_id, note"/, "the half day is read");
  assert.ok(!/Z[A-Z]-\d{4}/.test(question.prompt + question.days[0].notes.join(" ")), "names, never HR IDs");

  assert.deepEqual(parseDayQuestionAnswer({ dates: ["2026-12-03", "bad"], hrId: RSM, kind: "named_in_note", ticked: ["2026-12-03", "2026-12-30"] }), {
    dates: ["2026-12-03"],
    hrId: RSM,
    kind: "named_in_note",
    ticked: ["2026-12-03"],
  });

  // The evidence line and the calendar say a note named him, and keep the Conference words for a Conference.
  const record: DayRecord = { activityType: "meeting", date: "2026-12-03", enteredByHrId: "B-10", hrId: RSM, id: "x", lineName: null, namedByHrId: REP, namedByName: "Rep One", note: null, origin: "rep_named", people: null };
  assert.equal(describeDayRecord(record), "Meeting — named by Rep One in the day's own note");
  assert.equal(describeDayRecord({ ...record, activityType: "conference" }), "Conference — named by Rep One on the Conference day");
}

function theAnswerIsReadAgainOnTheServer(): void {
  const code = stripComments(readFileSync("src/lib/private-calendar/day-record-questions.ts", "utf8"));
  const answer = code.slice(code.indexOf("export async function answerDayRecordQuestion"));
  assert.match(answer, /assertDayRecordActor\(access\)/, "the Super Admin alone answers");
  assert.match(answer, /loadNoteMentions\(/, "who wrote the name is read from the notes, never taken from the browser");
  assert.match(answer, /if \(answer\.kind === "named_in_note" && !mention\) return \[\];/, "a day no note names is not written");
  const finder = code.slice(code.indexOf("export async function findDayRecordQuestions"), code.indexOf("export async function answerDayRecordQuestion"));
  assert.ok(!finder.includes(".insert(") && !finder.includes(".update("), "asking writes nothing");
  const proven = stripComments(readFileSync("src/lib/deductions/proven-worked-days.ts", "utf8"));
  assert.ok(!proven.includes("selectNoteMentions") && !proven.includes("named-in-note"), "🔴 a name in a note never covers a day by itself");
}

export function runDeductionsWorkEvidenceGapsTests(): void {
  whoeverWentWithAManagerWorkedThatDay();
  theDayIsItsOwnEntryOnTheCalendar();
  aFieldManagersThursdayIsHalfADay();
  unpaidLeaveOnAWorkedDayIsMarked();
  aNameInANoteIsRead();
  aNamedDayIsAskedAboutAndNeverCovered();
  theAnswerIsReadAgainOnTheServer();
}
