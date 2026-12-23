import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildFieldCoachingBoard, boardMonths, monthBounds, parseBoardMonth, type BoardReport } from "../src/lib/coaching/rep-development/board.ts";
import {
  buildFollowUp,
  fieldCoachingTrend,
  normalizeFollowUpItems,
  normalizeNotObserved,
  previousFieldCoachingReport,
  priorityAreaLines,
  suggestFieldCoachingPriorities,
  unratedSkillsOfSection,
} from "../src/lib/coaching/rep-development/calculations.ts";
import { coachingReportShareProblems, PRIORITY_AREAS_MAX, type CoachingShareInput } from "../src/lib/coaching/rep-development/coaching-chain.ts";
import {
  fieldCoachingOwedNotices,
  isFieldCoachingReminderDay,
  REP_DEVELOPMENT_NOTIFICATION_MODULE,
  REP_DEVELOPMENT_OWED_EVENT_TYPE,
  sendFieldCoachingOwedReminders,
  type RepDevelopmentNotice,
  type RepDevelopmentNoticeChannel,
  type OwedFieldCoachingManager,
  type RepDevelopmentNotifyDeps,
} from "../src/lib/coaching/rep-development/notify.ts";
import { fieldCoachingGateMessage } from "../src/lib/coaching/rep-development/plan-gate.ts";
import { buildFieldCoachingPrefill } from "../src/lib/coaching/rep-development/prefill.ts";
import { repDevelopmentSettingsDefaults, type RepDevelopmentSettings } from "../src/lib/coaching/rep-development/settings.ts";
import { fieldCoachingPrintHtml, type FieldCoachingPrintInput } from "../src/lib/coaching/rep-development/print.ts";
import { fieldCoachingSections, fieldCoachingSkillOwner } from "../src/lib/coaching/rep-development/vocabulary.ts";
import { repDevelopmentOwedBlocksTelegramFallback } from "../src/lib/notifications/rep-development-owed-channel-guard.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { stripComments } from "./support/comment-strip.ts";

// THE FIELD COACHING REPORT, MADE TO BE FILLED IN PROPERLY (owner, 13 Dec 2026 — Salma Labib: the
// report is a coaching tool, never a form filled in to unblock a weekly plan; he picked all four parts):
//   A  it cannot be shared until it is whole (coachingReportShareProblems)
//   B  Phoenix CRM suggests the calls, the specialties and the next visit; the lowest scores suggest
//      the priorities
//   C  each report follows up the actions agreed at the last visit, and shows the last visit's scores
//   D  the Training Manager's board, the printable copy in the house identity, and the morning
//      reminder of the reports a District Manager owes (the bell and Telegram, never email)

const VISIT = "2027-01-05";
const allSkillKeys = fieldCoachingSections.flatMap((section) => section.skills.map((skill) => skill.key));

/** A report that may be shared: every skill rated 3, the plan written. */
function wholeReport(overrides: Partial<CoachingShareInput> = {}): CoachingShareInput {
  return {
    actionPlan: [{ action: "Open every call with one patient profile", area: "Specific patient profile", deadline: "2027-01-19", support: "Role play" }],
    followUp: [],
    keyStrengths: "Clear product messages.",
    nextVisitDate: "2027-01-19",
    notObserved: [],
    observations: {},
    priorityAreas: "Specific patient profile",
    scores: Object.fromEntries(allSkillKeys.map((key) => [key, 3])),
    visitDate: VISIT,
    ...overrides,
  };
}

function without(keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(allSkillKeys.filter((key) => !keys.includes(key)).map((key) => [key, 3]));
}

function runTheShareRule() {
  assert.deepEqual(coachingReportShareProblems(wholeReport()), [], "a whole report may be shared");

  // Every skill rated or marked N/O on purpose — a skill left empty is not a decision.
  const open = coachingReportShareProblems(wholeReport({ scores: without(["dramatize", "establish_unmet_need"]) }));
  assert.deepEqual(
    open,
    [{ message: "Opening the call: 2 skills are not rated. Rate each 1 to 4, or mark it N/O.", step: 2 }],
    "an unrated skill is named by its section, on the skills step",
  );
  assert.deepEqual(
    coachingReportShareProblems(wholeReport({ notObserved: ["dramatize", "establish_unmet_need"], scores: without(["dramatize", "establish_unmet_need"]) })),
    [],
    "N/O is a decision: the same two skills marked N/O let it be shared",
  );
  assert.ok(
    coachingReportShareProblems(wholeReport({ notObserved: allSkillKeys, scores: {} })).some((problem) => problem.message.startsWith("Rate at least one skill")),
    "a visit with every skill on N/O gives the rep nothing to work on",
  );

  // A 1 or 2 is explained in that section's comments.
  const low = { ...wholeReport().scores, active_listening: 2 };
  assert.deepEqual(
    coachingReportShareProblems(wholeReport({ scores: low })),
    [{ message: "Listen & drill down: a skill is rated 1 or 2. Write what you observed in this section's comments.", step: 2 }],
  );
  assert.deepEqual(coachingReportShareProblems(wholeReport({ observations: { listen_drill_down: "Interrupted the doctor twice." }, scores: low })), []);

  // The plan: strengths, 1 to 3 priorities, at least one whole action, the next visit after this one.
  const messages = (input: Partial<CoachingShareInput>) => coachingReportShareProblems(wholeReport(input)).map((problem) => `${problem.step}: ${problem.message}`);
  assert.deepEqual(messages({ keyStrengths: "  " }), ["3: Write the key strengths you observed."]);
  assert.deepEqual(messages({ priorityAreas: "" }), ["3: Write 1 to 3 priority development areas, one per line."]);
  assert.deepEqual(messages({ priorityAreas: "- One\n- Two\n- Three\n- Four" }), [
    `3: Keep the priority development areas to ${PRIORITY_AREAS_MAX}, one per line. There are 4.`,
  ]);
  assert.deepEqual(messages({ actionPlan: [] }), ["3: Agree at least one action: the development area, the agreed action and its deadline."]);
  assert.deepEqual(messages({ actionPlan: [{ action: "", area: "Dose", deadline: "", support: "" }] }), [
    "3: Action 1: write the agreed action and the deadline.",
  ]);
  assert.deepEqual(messages({ actionPlan: [{ action: "Ask for the dose", area: "Dose", deadline: "2027-01-04", support: "" }] }), [
    "3: Action 1: the deadline is before the visit. Choose a day on or after it.",
  ]);
  assert.deepEqual(
    messages({ actionPlan: [...wholeReport().actionPlan, { action: "", area: "", deadline: "", support: "" }] }),
    [],
    "an empty row the form added is not an action",
  );
  assert.deepEqual(messages({ nextVisitDate: null }), ["3: Set the next coaching visit."]);
  assert.deepEqual(messages({ nextVisitDate: VISIT }), ["3: The next coaching visit must come after this visit."]);

  // The follow-up of the last visit is marked before anything else.
  assert.deepEqual(messages({ followUp: [{ outcome: "done" }, { outcome: "" }] }), ["1: Agreed last visit: mark how 1 action went."]);

  // The checks come in the wizard's order, so the checklist reads top to bottom.
  const steps = coachingReportShareProblems(
    wholeReport({ followUp: [{ outcome: "" }], keyStrengths: "", scores: without(["appearance"]) }),
  ).map((problem) => problem.step);
  assert.deepEqual(steps, [...steps].sort(), "the problems are listed step by step");

  // The server asks the same rule on the first share, and only there.
  const service = stripComments(readFileSync(new URL("../src/lib/coaching/rep-development/service.ts", import.meta.url), "utf8"));
  assert.match(service, /if \(share && !alreadyShared\) \{\s+const problems = coachingReportShareProblems\(\{/, "the first share asks the whole rule");
  assert.match(service, /throw new RepDevelopmentError\(`Before you share the report: \$\{problems\.map\(\(problem\) => problem\.message\)\.join\(" "\)\}`\)/);
  assert.match(
    service,
    /const followUp = buildFollowUp\(previous \? normalizePlanRows\(previous\.entry\.action_plan, actionPlanFields, 6\) : \[\], payload\.followUp\);/,
    "the actions followed up come from the previous report itself, never from what a screen sends",
  );
}

function runTheMarks() {
  const scores = { appearance: 3, dramatize: 2 };
  assert.deepEqual(
    normalizeNotObserved(["appearance", "unknown_skill", "active_listening", "active_listening", 7], scores),
    ["active_listening"],
    "known keys only, once each, and a scored skill is never N/O",
  );
  assert.deepEqual(normalizeNotObserved("appearance", scores), []);
  assert.deepEqual(
    unratedSkillsOfSection("opening_the_call", { dramatize: 2 }, ["patient_centric"]),
    ["specific_patient_profile", "establish_unmet_need"],
    "the section's skills with neither a score nor an N/O",
  );
  assert.deepEqual(unratedSkillsOfSection("no_such_section", {}, []), []);
}

function runTheSuggestions() {
  const scores = { ache_model: 1, active_listening: 2, appearance: 4, dramatize: 2, feedback: 3, medical_product_knowledge: 2 };
  assert.deepEqual(
    suggestFieldCoachingPriorities(scores).map((entry) => [entry.key, entry.score]),
    [
      ["ache_model", 1],
      ["medical_product_knowledge", 2],
      ["dramatize", 2],
    ],
    "the lowest first, then the paper's order, at most three",
  );
  assert.ok(!suggestFieldCoachingPriorities({ appearance: 4 }).length, "a role model is never a priority");
  assert.deepEqual(
    suggestFieldCoachingPriorities(scores, "Apply the ACHE model\nDramatize").map((entry) => entry.key),
    ["medical_product_knowledge", "active_listening", "feedback"],
    "a skill already written into the priorities is not offered again",
  );
  assert.deepEqual(priorityAreaLines("- Dose\n\n2) Time\n• Appearance  \n  "), ["Dose", "Time", "Appearance"]);

  // Phoenix CRM: the calls he joined that day, their specialties, and his next planned day with the rep.
  const prefill = buildFieldCoachingPrefill({
    coachHrId: "dm-0100",
    planHalves: [
      { date: "2027-01-04", kind: "with_rep", repHrId: "CN-0901" },
      { date: "2027-01-12", kind: "with_rep", repHrId: "CN-0902" },
      { date: "2027-01-19", kind: "with_rep", repHrId: "CN-0901" },
      { date: "2027-01-14", kind: "with_rep", repHrId: "CN-0901" },
      { date: "2027-01-07", kind: "office", repHrId: "CN-0901" },
    ],
    repHrId: "CN-0901",
    visitDate: VISIT,
    visits: [
      { listType: "doctor", partnerHrIds: ["DM-0100"], speciality: "pediatrics" },
      { listType: "doctor", partnerHrIds: [null, "DM-0100"], speciality: "Pediatrics" },
      { listType: "pharmacy", partnerHrIds: ["DM-0100"], speciality: null },
      { listType: "doctor", partnerHrIds: ["SM-0200"], speciality: "Cardiology" },
    ],
  });
  assert.deepEqual(
    prefill,
    { callsObserved: 3, doubleVisitDays: [], nextVisitDate: "2027-01-14", specialties: "Pediatrics, Pharmacy" },
    "only the visits with him on them; most visited first; the next day with THIS rep after the visit",
  );
  assert.deepEqual(
    buildFieldCoachingPrefill({ coachHrId: "DM-0100", planHalves: [], repHrId: "CN-0901", visitDate: VISIT, visits: [] }),
    { callsObserved: null, doubleVisitDays: [], nextVisitDate: null, specialties: "" },
    "a day with no visit suggests nothing, never a zero",
  );
}

function runTheFollowUp() {
  const agreed = [
    { action: "Open with a patient profile", area: "Opening", deadline: "2027-01-12", support: "Role play" },
    { action: "Ask for a number of patients", area: "Commitment", deadline: "2027-01-19", support: "" },
  ];
  const followUp = buildFollowUp(agreed, [
    { action: "Ask for a number of patients", area: "Commitment", note: "Asked in 4 of 6 calls", outcome: "partly" },
    { action: "Something the screen made up", area: "Forged", outcome: "done" },
    { action: "Open with a patient profile", area: "Opening", outcome: "sometimes" },
  ]);
  assert.deepEqual(
    followUp.map((item) => [item.action, item.outcome, item.note, item.deadline]),
    [
      ["Open with a patient profile", "", "", "2027-01-12"],
      ["Ask for a number of patients", "partly", "Asked in 4 of 6 calls", "2027-01-19"],
    ],
    "the actions are the previous report's; a mark lands only on the action whose words it carries; an unknown outcome is no mark",
  );
  assert.deepEqual(buildFollowUp([], [{ action: "x", area: "y", outcome: "done" }]), [], "nothing agreed, nothing followed up");
  assert.equal(normalizeFollowUpItems(Array.from({ length: 9 }, (_, index) => ({ action: `A${index}`, outcome: "done" }))).length, 6);

  const reports = [
    { id: "r1", notHeld: false, shared: true, visitDate: "2026-12-01" },
    { id: "r2", notHeld: false, shared: true, visitDate: "2026-12-20" },
    { id: "r3", notHeld: true, shared: true, visitDate: "2026-12-28" },
    { id: "r4", notHeld: false, shared: false, visitDate: "2027-01-02" },
    { id: "r5", notHeld: false, shared: true, visitDate: VISIT },
  ];
  assert.equal(previousFieldCoachingReport(reports, { visitDate: VISIT })?.id, "r2", "the latest SHARED visit before this day; never a draft or a day that did not take place");
  assert.equal(previousFieldCoachingReport(reports, { excludeId: "r2", visitDate: VISIT })?.id, "r1", "never the report itself");
  assert.equal(previousFieldCoachingReport(reports, { visitDate: "2026-12-01" }), null, "a first report follows nothing up");

  assert.equal(fieldCoachingTrend(2.5, 2.25), "up");
  assert.equal(fieldCoachingTrend(2.25, 2.5), "down");
  assert.equal(fieldCoachingTrend(2.501, 2.499), "same", "to the second decimal");
  assert.equal(fieldCoachingTrend(null, 2), null);
}

function runTheBoard() {
  assert.deepEqual(monthBounds("2027-02"), { from: "2027-02-01", to: "2027-02-28" });
  assert.equal(parseBoardMonth("2027-13", "2027-01-20"), "2027-01", "a month that is not one opens on this month");
  assert.equal(parseBoardMonth("2026-12", "2027-01-20"), "2026-12");
  assert.equal(boardMonths("2027-01-20")[0], "2027-01", "the newest month first");

  const report = (overrides: Partial<BoardReport>): BoardReport => ({
    coachHrId: "DM-1",
    notHeld: false,
    notObserved: [],
    repAcknowledged: false,
    repHrId: "CN-1",
    scores: {},
    secondLineAcknowledged: false,
    shared: true,
    trainingManagerAcknowledged: false,
    visitDate: "2027-01-05",
    ...overrides,
  });
  const board = buildFieldCoachingBoard({
    managers: [
      { detail: "Pedia · Cairo", hrId: "DM-1", name: "Dina Mostafa" },
      { detail: "CNS · Giza", hrId: "DM-2", name: "Ahmed Kamal" },
      { detail: "CNS · Delta", hrId: "DM-3", name: "Nobody Planned" },
    ],
    mayWriteFor: () => true,
    nameOf: (hrId) => hrId,
    planned: [
      { date: "2027-01-05", managerHrId: "DM-1", repHrId: "CN-1" },
      { date: "2027-01-05", managerHrId: "DM-1", repHrId: "CN-1" },
      { date: "2027-01-06", managerHrId: "DM-1", repHrId: "CN-2" },
      { date: "2027-01-07", managerHrId: "DM-1", repHrId: "CN-3" },
      { date: "2027-01-25", managerHrId: "DM-1", repHrId: "CN-1" },
      { date: "2027-01-06", managerHrId: "DM-2", repHrId: "CN-9" },
    ],
    reports: [
      report({ repAcknowledged: true, scores: { active_listening: 2, appearance: 4, medical_product_knowledge: 1 } }),
      report({ notObserved: ["active_listening"], repHrId: "CN-2", scores: { appearance: 3 }, visitDate: "2027-01-06" }),
      report({ repHrId: "CN-3", shared: false, visitDate: "2027-01-07" }),
      report({
        coachHrId: "DM-2",
        repAcknowledged: true,
        repHrId: "CN-9",
        scores: { appearance: 2 },
        secondLineAcknowledged: true,
        trainingManagerAcknowledged: true,
        visitDate: "2027-01-06",
      }),
    ],
    today: "2027-01-20",
  });
  assert.deepEqual(
    board.rows.map((row) => [row.managerName, row.planned, row.filed, row.drafts, row.owed, row.waitingRep, row.waitingTrainingManager, row.completed]),
    [
      ["Dina Mostafa", 4, 2, 1, 1, 1, 1, 0],
      ["Ahmed Kamal", 1, 1, 0, 0, 0, 0, 1],
    ],
    "a planned rep-day counts once; a draft does not clear the day; the 25th is not owed yet; a manager with nothing is left off; the most owed first",
  );
  assert.equal(board.totals.owed, 1);
  assert.equal(board.reportCount, 3, "the drafts are in no average");
  const skill = (key: string) => board.skills.find((entry) => entry.key === key);
  assert.deepEqual([skill("appearance")?.average, skill("appearance")?.rated], [3, 3]);
  assert.deepEqual([skill("active_listening")?.average, skill("active_listening")?.notObserved], [2, 1], "N/O is counted apart, never as a score");
  assert.equal(skill("medical_product_knowledge")?.owner, "Product Manager", "THE GOLDEN RULE: product and medical knowledge is the Product Manager's");
  assert.equal(skill("active_listening")?.owner, "Training Manager");
  assert.equal(fieldCoachingSkillOwner("competitor_intelligence"), "Training Manager");
  assert.equal(board.skills.length, allSkillKeys.length, "every one of the twenty-five skills");

  const before = buildFieldCoachingBoard({
    managers: [{ detail: "", hrId: "DM-1", name: "Dina Mostafa" }],
    mayWriteFor: () => true,
    nameOf: (hrId) => hrId,
    planned: [{ date: "2026-12-20", managerHrId: "DM-1", repHrId: "CN-1" }],
    reports: [],
    today: "2026-12-31",
  });
  assert.equal(before.rows[0]?.owed, 0, "nothing planned before 2 Jan 2027 is ever owed");

  // The Training Manager's own reports (owner, 20 Dec 2026): a row of her own, after the District
  // Managers, never judged on a plan — a day in a plan or a confirmed day under her name owes nothing.
  const withTrainingManager = buildFieldCoachingBoard({
    confirmed: [{ date: "2027-01-08", managerHrId: "OF-6", repHrId: "CN-4" }],
    managers: [
      { detail: "Training Manager · her own reports", hrId: "OF-6", name: "Aya Training", trainingManager: true },
      { detail: "Pedia · Cairo", hrId: "DM-1", name: "Zeinab District" },
    ],
    mayWriteFor: () => true,
    nameOf: (hrId) => hrId,
    planned: [
      { date: "2027-01-08", managerHrId: "OF-6", repHrId: "CN-4" },
      { date: "2027-01-09", managerHrId: "DM-1", repHrId: "CN-1" },
    ],
    reports: [
      report({
        coachHrId: "OF-6",
        repAcknowledged: true,
        repHrId: "CN-5",
        scores: { appearance: 4 },
        trainingManagerAcknowledged: true,
        visitDate: "2027-01-10",
      }),
    ],
    today: "2027-01-20",
  });
  assert.deepEqual(
    withTrainingManager.rows.map((row) => [row.managerName, row.trainingManager, row.planned, row.owed, row.filed, row.waitingSecondLine, row.average]),
    [
      ["Zeinab District", false, 1, 1, 0, 0, null],
      ["Aya Training", true, 0, 0, 1, 1, 4],
    ],
    "her shared report is counted and waits for the second line; she plans and owes nothing; her row comes after the District Managers",
  );
  assert.deepEqual([withTrainingManager.totals.filed, withTrainingManager.totals.owed, withTrainingManager.reportCount], [1, 1, 1], "her report is in the totals and the skill averages; the owed day is the District Manager's");
}

function runThePaper() {
  const input: FieldCoachingPrintInput = {
    actionPlan: [{ action: "Open with a patient profile", area: "Opening", deadline: "2027-01-19", support: "Role play" }],
    callsObserved: "6",
    coachName: "Dina Mostafa",
    followUp: [{ action: "Ask for the dose", area: "Commitment", deadline: "2027-01-04", note: "Twice", outcome: "partly", support: "" }],
    followUpFocus: "Commitment",
    keyStrengths: "Clear messages",
    lineName: "Pedia",
    nextVisitDate: "2027-01-19",
    notObserved: ["appearance"],
    observations: { opening_the_call: "Strong opening" },
    origin: "https://phoenix.example",
    priorityAreas: "Opening",
    repComments: "",
    repName: "Adel <Ali>",
    scores: { dramatize: 2, specific_patient_profile: 3 },
    signatures: [
      { day: "5 Jan 2027", label: "District Manager", name: "Dina Mostafa" },
      { day: "", label: "Medical Representative", name: "" },
      { day: "", label: "Training Manager", name: "" },
      { day: "", label: "Second line", name: "" },
    ],
    specialties: "Pediatrics",
    territory: "Nasr City",
    tmActions: {},
    visitDate: VISIT,
    visitType: "coaching",
  };
  const html = fieldCoachingPrintHtml(input);
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.match(html, /@page \{ size: A4 portrait;/, "A4, Salma's paper");
  assert.ok(html.includes("Adel &lt;Ali&gt;") && !html.includes("Adel <Ali>"), "every typed word is escaped");
  assert.ok(html.includes("https://phoenix.example"), "the mark loads from the site that opened the window");
  for (const word of ["Agreed last visit", "Partly", "Twice", "Second line", "5 Jan 2027", "Strong opening"]) {
    assert.ok(html.includes(word), `the paper carries "${word}"`);
  }
  assert.doesNotMatch(html, /border-radius:\s*[1-9]/, "square edges");
  assert.equal((html.match(/page-break-before|break-before: page/g) ?? []).length >= 2, true, "three pages");
}

function runTheScreensAndTheDoors() {
  const read = (path: string) => stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));

  for (const [pattern, action] of [
    ["/api/coaching/rep-development/board", "read"],
    ["/api/coaching/rep-development/prefill", "update"],
  ] as const) {
    const entry = findAccessRegistryEntry(pattern, "GET");
    assert.equal(entry?.pattern, pattern, `${pattern} has its own row, not the coaching catch-all`);
    assert.deepEqual(entry?.permission, { action, resource: "rep_development" });
    assert.match(read(`../app/api/coaching/rep-development/${pattern.split("/").pop()}/route.ts`), new RegExp(`assertPermission\\(access, "rep_development", "${action}"\\)`));
  }
  const service = read("../src/lib/coaching/rep-development/service.ts");
  assert.match(service, /if \(!canOpenFieldCoachingBoard\(access\)\) forbidden\(/, "the board refuses a District Manager in the service");
  assert.match(
    service,
    /if \(!coach \|\| !isActive\(rep\) \|\| !canWriteCoachingReportForRep\(access, rep\)\) \{\s+forbidden\(/,
    "the suggestions answer only whoever writes the rep's reports: his own District Manager, or the Training Manager",
  );

  const form = read("../src/components/coaching/rep-development/field-coaching-report-form.tsx");
  assert.match(form, /coachingReportShareProblems\(\{/, "the screen shows the server's own rule before he shares");
  assert.match(form, /if \(share && problems\.length > 0\) \{\s+setStep\(STEPS\.length\);/, "sharing with something missing opens the checklist instead");
  assert.match(form, /notObserved,\s+observations,\s+offPlanReason:[^\n]+\s+offPlanReasonCode:[^\n]+\s+priorityAreas,\s+reportId:/, "the N/O marks are saved");
  assert.match(form, /followUp,\s+followUpFocus,/, "the follow-up marks are saved");
  assert.match(form, /newRow=\{\(\) => \(\{ deadline: nextVisitDate \}\)\}/, "a new action's deadline starts on the next visit");
  assert.match(form, /current\.trim\(\) === "" \|\| current === lastCalls/, "Phoenix CRM fills an empty box, or one still holding its own last suggestion");
  assert.doesNotMatch(form, /rounded(?!-none)|overflow-x-auto|min-w-\[\d|truncate|line-clamp/, "square, fits its width, never cut short");

  const board = read("../src/components/coaching/rep-development/field-coaching-board.tsx");
  assert.match(board, /@min-\[860px\]:table/, "the managers' table switches to cards on its own width");
  assert.doesNotMatch(board, /rounded(?!-none)|overflow-x-auto|min-w-\[\d|truncate|line-clamp/, "square, fits its width, never cut short");
  assert.match(service, /canOpenBoard: canOpenFieldCoachingBoard\(access\),/, "the server says who is sent the board tab");
}

async function runTheMorningReminder() {
  const mona = { date: "2027-01-05", kind: "report" as const, lineName: "CNS", offPlan: false, repHrId: "CN-0901", repName: "Mona Rep" };
  const karim = { date: "2027-01-04", kind: "reason" as const, lineName: "CNS", offPlan: false, repHrId: "CN-0902", repName: "Karim Rep" };
  const owed: OwedFieldCoachingManager[] = [
    { days: [mona, karim], managerHrId: "cn-0101" },
    { days: [], managerHrId: "CN-0102" },
    { days: [{ ...karim, repName: "Late Again" }], managerHrId: "CN-0101" },
  ];
  const notices = fieldCoachingOwedNotices(owed, "2027-01-06");
  assert.deepEqual(notices.map((notice) => notice.recipientHrId), ["CN-0101"], "one notice per District Manager who owes one, nobody else");
  const [notice] = notices;
  assert.equal(notice.eventType, "coaching_report_owed");
  assert.equal(notice.idempotencyKey, "rep-development-owed:2027-01-06:CN-0101", "once a morning per manager");
  assert.equal(notice.title, "Your Field Coaching Reports: 2 to finish before your next weekly plan");
  assert.equal(notice.message, fieldCoachingGateMessage([karim, mona]), "the weekly plan's own refusal, word for word");
  assert.match(notice.message, /Write the Field Coaching Report for Mona Rep \(Tue 5 Jan\)\./, "a report by name and day");
  assert.match(notice.message, /Choose why you did not go out with Karim Rep \(Mon 4 Jan\), who was in your plan\./, "a reason by name and day");
  assert.deepEqual(notice.rows, [
    ["Karim Rep", "CNS", "Planned, but no double visit was recorded: choose why", "Mon 4 Jan"],
    ["Mona Rep", "CNS", "Write the report", "Tue 5 Jan"],
  ], "oldest first, each with what it needs");
  assert.doesNotMatch(`${notice.title} ${notice.message}`, /CN-0|score|rating/i, "names and days, never an HR id or a score");

  assert.equal(isFieldCoachingReminderDay("2027-01-08"), false, "Friday: no reminder");
  for (const day of ["2027-01-09", "2027-01-10", "2027-01-14"]) assert.equal(isFieldCoachingReminderDay(day), true, `${day} is a working morning`);

  const settings = (reminders: Partial<RepDevelopmentSettings["reminders"]>): RepDevelopmentSettings => ({
    ...repDevelopmentSettingsDefaults,
    reminders: { bell: true, email: true, telegram: true, weeklyDigest: true, ...reminders },
  });
  const run = async (today: string, reminders: Partial<RepDevelopmentSettings["reminders"]>, managers: OwedFieldCoachingManager[] = owed) => {
    const sent: Array<{ notice: RepDevelopmentNotice; channels: RepDevelopmentNoticeChannel[] }> = [];
    const reads: string[] = [];
    const deps: Partial<RepDevelopmentNotifyDeps> = {
      medicalRepHrIds: async () => [],
      openToReps: false,
      readSettings: async () => {
        reads.push("settings");
        return settings(reminders);
      },
      // Never the real error log: a suite run can hold production credentials.
      reportFailure: () => undefined,
      send: async (notice, channels) => {
        sent.push({ channels, notice });
      },
      today: () => today,
    };
    return { reads, result: await sendFieldCoachingOwedReminders(managers, deps), sent };
  };

  const working = await run("2027-01-06", {});
  assert.equal(working.result.told, 1);
  assert.deepEqual(working.sent[0].channels, ["in_app", "telegram"], "the bell and Telegram: NEVER email, even with the email switch on");
  const friday = await run("2027-01-08", {});
  assert.deepEqual([friday.result.reason, friday.sent.length, friday.reads.length], ["not_a_working_day", 0, 0], "Friday reads and sends nothing");
  const emailOnly = await run("2027-01-06", { bell: false, telegram: false });
  assert.deepEqual([emailOnly.result.reason, emailOnly.sent.length], ["all_channels_off", 0], "the email switch alone sends nothing");
  const telegramOnly = await run("2027-01-06", { bell: false });
  assert.deepEqual(telegramOnly.sent[0].channels, ["telegram"], "the channels follow the Settings tab");
  const nothing = await run("2027-01-06", {}, [{ days: [], managerHrId: "CN-0102" }]);
  assert.deepEqual([nothing.result.reason, nothing.sent.length], ["nothing_waiting", 0], "nothing owed: nobody is told");

  // A manager who never linked Telegram: the Telegram-failure fallback re-sends as email, in-app and push.
  // The reminder must skip that re-send, or the "never email" above holds only for linked managers.
  assert.equal(repDevelopmentOwedBlocksTelegramFallback(REP_DEVELOPMENT_NOTIFICATION_MODULE, REP_DEVELOPMENT_OWED_EVENT_TYPE), true, "an unlinked manager is never emailed the reminder by the Telegram fallback");
  assert.equal(repDevelopmentOwedBlocksTelegramFallback(REP_DEVELOPMENT_NOTIFICATION_MODULE, "coaching_shared"), false, "only the reminder: the chain notices keep the Settings tab");
  assert.equal(repDevelopmentOwedBlocksTelegramFallback("phoenix_crm", REP_DEVELOPMENT_OWED_EVENT_TYPE), false);
  const system = stripComments(readFileSync(new URL("../src/lib/notifications/system.ts", import.meta.url), "utf8"));
  assert.equal((system.match(/repDevelopmentOwedBlocksTelegramFallback\(/g) ?? []).length, 3, "all three Telegram-fallback sites skip the re-send");

  const route = stripComments(readFileSync(new URL("../app/api/cron/phoenix-crm-daily-digest/route.ts", import.meta.url), "utf8"));
  assert.match(route, /sendFieldCoachingOwedReminders\(await getOwedFieldCoachingForReminders\(\)\)/, "the 06:55 morning job sends it");
  assert.match(route, /const owedFieldCoaching = runOwedFieldCoachingReminders\(\);\s+try \{\s+const result = await withDeadMansSwitch\(DIGEST_JOB_SLUG/, "beside the digest, so neither costs the other its morning");
  assert.match(route, /async function runOwedFieldCoachingReminders\(\) \{\s+try \{[\s\S]+?\} catch \(error\) \{\s+logError\(/, "its own failure is caught and logged");
}

export async function runRepDevelopmentCoachingPolishTests() {
  runTheShareRule();
  runTheMarks();
  runTheSuggestions();
  runTheFollowUp();
  runTheBoard();
  runThePaper();
  runTheScreensAndTheDoors();
  await runTheMorningReminder();
}
