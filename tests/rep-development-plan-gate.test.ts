import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  fieldCoachingChainStatus,
  isCoachingSecondLine,
  maySecondLineAcknowledge,
  mayTrainingManagerAcknowledge,
  type CoachingChainFacts,
} from "../src/lib/coaching/rep-development/coaching-chain.ts";
import {
  FIELD_COACHING_REQUIRED_FROM,
  fieldCoachingGateBinds,
  fieldCoachingGateMessage,
  owedDayLabel,
  owedFieldCoachingDays,
  type FiledReport,
  type PlannedRepDay,
} from "../src/lib/coaching/rep-development/plan-gate.ts";
import { stripComments } from "./support/comment-strip.ts";

// THE FIELD COACHING REPORT IS OWED FOR EVERY DAY A DISTRICT MANAGER PLANS WITH A REP, AND HIS NEXT
// WEEKLY PLAN WAITS FOR IT (owner, 13 Dec 2026, Salma Labib's voice note). He chose: from the first
// week of 2027; one report per rep per day; District Managers only; and "he can't put next week's
// plan until he finishes all the reports of the reps in the current plan". Then the paper's chain:
// the District Manager submits → the rep acknowledges → the Training Manager → the second line.

const DM = "DM-0100";
const REP_A = "CN-0901";
const REP_B = "CN-0902";
const names: Record<string, string> = { [REP_A]: "Adel Ali", [REP_B]: "Basma Bakr" };
const nameOf = (hrId: string) => names[hrId.toUpperCase()] ?? "Unknown";

function owed(planned: PlannedRepDay[], filed: FiledReport[] = [], mayWriteFor: (hrId: string) => boolean = () => true) {
  return owedFieldCoachingDays({ filed, managerHrId: DM, mayWriteFor, nameOf, planned });
}

function facts(overrides: Partial<CoachingChainFacts> = {}): CoachingChainFacts {
  return { notHeld: false, repAcknowledged: false, secondLineAcknowledged: false, shared: false, trainingManagerAcknowledged: false, ...overrides };
}

function runOwedDays() {
  assert.equal(FIELD_COACHING_REQUIRED_FROM, "2027-01-02", "the first plan week of 2027 is the first that owes a report");

  // One report per rep per day: a morning and an afternoon with the same rep owe one.
  assert.deepEqual(
    owed([
      { date: "2027-01-03", repHrId: REP_A },
      { date: "2027-01-03", repHrId: REP_A },
    ]).map((day) => `${day.date} ${day.repName}`),
    ["2027-01-03 Adel Ali"],
    "two halves with one rep on one day owe one report",
  );
  // Two reps on one day owe two; ordered by date, then name.
  assert.deepEqual(
    owed([
      { date: "2027-01-04", repHrId: REP_A },
      { date: "2027-01-03", repHrId: REP_B },
      { date: "2027-01-03", repHrId: REP_A },
    ]).map((day) => `${day.date} ${day.repName}`),
    ["2027-01-03 Adel Ali", "2027-01-03 Basma Bakr", "2027-01-04 Adel Ali"],
  );
  // Nothing before the first week of 2027.
  assert.deepEqual(owed([{ date: "2027-01-01", repHrId: REP_A }, { date: "2026-12-20", repHrId: REP_B }]), [], "days before 2 Jan 2027 owe nothing");
  assert.equal(owed([{ date: "2027-01-02", repHrId: REP_A }]).length, 1, "2 Jan 2027 itself owes one");

  // A submitted report by this District Manager answers the day; a draft does not; another coach's does not.
  const planned = [{ date: "2027-01-03", repHrId: REP_A }];
  assert.deepEqual(owed(planned, [{ coachHrId: DM.toLowerCase(), repHrId: REP_A.toLowerCase(), submitted: true, visitDate: "2027-01-03" }]), [], "his submitted report answers the day, whatever the HR id's case");
  assert.equal(owed(planned, [{ coachHrId: DM, repHrId: REP_A, submitted: false, visitDate: "2027-01-03" }]).length, 1, "a draft is still owed");
  assert.equal(owed(planned, [{ coachHrId: "DM-0999", repHrId: REP_A, submitted: true, visitDate: "2027-01-03" }]).length, 1, "another manager's report answers nothing of his");
  assert.equal(owed(planned, [{ coachHrId: DM, repHrId: REP_A, submitted: true, visitDate: "2027-01-04" }]).length, 1, "a report for another day answers nothing");

  // A rep he can no longer write for owes nothing.
  assert.deepEqual(owed(planned, [], () => false), [], "a rep who left or moved team owes nothing");
}

function runTheGateAndItsWords() {
  assert.equal(fieldCoachingGateBinds({ isTest: false, plannerKind: "dm", weekStart: "2027-01-09" }), true, "the second week of 2027 waits for the first week's reports");
  assert.equal(fieldCoachingGateBinds({ isTest: false, plannerKind: "dm", weekStart: "2027-01-02" }), false, "the first week of 2027 has nothing before it to owe");
  assert.equal(fieldCoachingGateBinds({ isTest: false, plannerKind: "dm", weekStart: "2026-12-26" }), false);
  assert.equal(fieldCoachingGateBinds({ isTest: true, plannerKind: "dm", weekStart: "2027-01-09" }), false, "a test account is never blocked");
  for (const kind of ["rm", "nsm", "pm", "am", "single"]) {
    assert.equal(fieldCoachingGateBinds({ isTest: false, plannerKind: kind, weekStart: "2027-01-09" }), false, `${kind}: District Managers only`);
  }

  assert.equal(owedDayLabel("2027-01-02"), "Sat 2 Jan");
  assert.equal(owedDayLabel("2027-01-07"), "Thu 7 Jan");
  const message = fieldCoachingGateMessage(owed([{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-04", repHrId: REP_B }]));
  assert.match(message, /2 Field Coaching Reports/);
  assert.match(message, /Adel Ali \(Sun 3 Jan\), Basma Bakr \(Mon 4 Jan\)/, "every owed report by name and day");
  assert.match(message, /did not take place/, "and the way out for a visit that did not happen");
}

function runTheChain() {
  assert.equal(fieldCoachingChainStatus(facts()), "draft");
  assert.equal(fieldCoachingChainStatus(facts({ shared: true })), "shared");
  assert.equal(fieldCoachingChainStatus(facts({ repAcknowledged: true, shared: true })), "waitingForTrainingManager");
  assert.equal(fieldCoachingChainStatus(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true })), "waitingForSecondLine");
  assert.equal(
    fieldCoachingChainStatus(facts({ repAcknowledged: true, secondLineAcknowledged: true, shared: true, trainingManagerAcknowledged: true })),
    "completed",
  );
  assert.equal(fieldCoachingChainStatus(facts({ notHeld: true, shared: true })), "notHeld", "a day that did not take place is its own state");

  // Step 3 waits for the rep; only the Training Manager (or the Super Admin) takes it, once.
  const tm = { role: "Training Manager" };
  assert.equal(mayTrainingManagerAcknowledge(facts({ shared: true }), tm), false, "the rep acknowledges first");
  assert.equal(mayTrainingManagerAcknowledge(facts({ repAcknowledged: true, shared: true }), tm), true);
  assert.equal(mayTrainingManagerAcknowledge(facts({ repAcknowledged: true, shared: true }), { role: "Super Admin" }), true);
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager", "Medical Rep", "CEO"]) {
    assert.equal(mayTrainingManagerAcknowledge(facts({ repAcknowledged: true, shared: true }), { role }), false, `${role} is not the Training Manager`);
  }
  assert.equal(mayTrainingManagerAcknowledge(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), tm), false, "once");
  assert.equal(mayTrainingManagerAcknowledge(facts({ notHeld: true, repAcknowledged: true, shared: true }), tm), false, "never on a day that did not take place");

  // Step 4: the District Manager's own manager on the directory today, or the Super Admin; never the writer.
  const report = { coachHrId: DM, coachManagerHrId: "RM-0300" };
  assert.equal(isCoachingSecondLine({ hrId: "rm-0300", role: "Regional Manager" }, report), true, "his own manager, whatever the case");
  assert.equal(isCoachingSecondLine({ hrId: "RM-0999", role: "Regional Manager" }, report), false, "another region's manager is not his second line");
  assert.equal(isCoachingSecondLine({ hrId: DM, role: "District Manager" }, { coachHrId: DM, coachManagerHrId: DM }), false, "never the writer himself");
  assert.equal(isCoachingSecondLine({ hrId: "B-10", role: "Super Admin" }, report), true);
  assert.equal(isCoachingSecondLine({ hrId: "RM-0300", role: "Regional Manager" }, { coachHrId: DM, coachManagerHrId: null }), false, "a vacant seat is nobody");
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true }), true), false, "the Training Manager acknowledges first");
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), true), true);
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), false), false);
  assert.equal(
    maySecondLineAcknowledge(facts({ repAcknowledged: true, secondLineAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), true),
    false,
    "once",
  );
}

function runTheWiring() {
  const source = (path: string) => stripComments(readFileSync(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  // The weekly plan's send asks the gate, after the admin-work check and before the send is written.
  const plans = source("../src/lib/phoenix-crm/server/manager-plans.ts");
  const adminWork = plans.indexOf("await assertAdminWorkWeekSends(");
  const gate = plans.indexOf(
    "await assertFieldCoachingReportsFiled({ plannerKind: writer.kind, managerHrId: viewer.hrId, weekStart: plan.weekStart, isTest });",
  );
  const send = plans.indexOf('action: "submit"');
  assert.ok(adminWork >= 0 && gate > adminWork && send > gate, "the send of a weekly plan asks for the owed Field Coaching Reports before it is written");

  // The gate reads sent District Manager weeks only, never a test account's.
  const reader = source("../src/lib/coaching/rep-development/plan-gate-reader.ts");
  assert.match(reader, /plannerKinds: \["dm"\]/);
  assert.match(reader, /isTest: false/);
  assert.match(reader, /if \(!fieldCoachingGateBinds\(input\)\) return;/, "the gate binds only where fieldCoachingGateBinds says");

  // A planned day that did not take place is no visit: never counted, averaged or dated.
  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.equal((service.match(/\.is\("not_held_reason", null\)/g) ?? []).length >= 3, true, "the list, the earlier visits and the awaiting list all leave a not-held day out");
  assert.match(service, /if \(loaded\.isRep && !REP_DEVELOPMENT_OPEN_TO_REPS && input\.form !== "coaching"\)/, "the coaching door never opens the survey or the appraisal to a rep's save");
}

export function runRepDevelopmentPlanGateTests() {
  runOwedDays();
  runTheGateAndItsWords();
  runTheChain();
  runTheWiring();
}
