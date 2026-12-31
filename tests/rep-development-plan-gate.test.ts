import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  coachingSecondLineHrId,
  fieldCoachingChainStatus,
  isCoachingSecondLine,
  isTrainingManagerCoachingReport,
  maySecondLineAcknowledge,
  mayTrainingManagerAcknowledge,
  mayWriteTrainingManagerActions,
  TRAINING_MANAGER_COACH_ROLE,
  trainingManagerSignedByRepAcknowledgement,
  type CoachingChainFacts,
} from "../src/lib/coaching/rep-development/coaching-chain.ts";
import {
  FIELD_COACHING_OTHER_MIN,
  FIELD_COACHING_REASONS,
  FIELD_COACHING_REQUIRED_FROM,
  fieldCoachingGateBinds,
  fieldCoachingGateMessage,
  owedDayLabel,
  owedFieldCoachingDays,
  owedKindLabel,
  parseFieldCoachingReason,
  type ConfirmedRepDay,
  type FiledReport,
  type PlannedRepDay,
} from "../src/lib/coaching/rep-development/plan-gate.ts";
import { stripComments } from "./support/comment-strip.ts";

// THE FIELD COACHING REPORT IS OWED FOR EVERY DAY A DISTRICT MANAGER WAS CONFIRMED IN THE FIELD WITH A
// REP, AND HIS NEXT WEEKLY PLAN WAITS FOR IT (owner, 13 Dec 2026, OF-0006's voice note; and 14 Dec
// 2026: "this plan is confirmed that it is done when the rep submit a double visit with the manager").
// He chose: from the first week of 2027; one report per rep per day; District Managers only; a report for
// each rep he went out with, a picked reason for each planned rep he did not ("short + other but remove
// rep sick"), and for a confirmed day he had not planned, the report AND why he changed the plan. Then the
// paper's chain: the District Manager submits → the rep acknowledges → the Training Manager → the second line.

const DM = "DM-0100";
const REP_A = "CN-0901";
const REP_B = "CN-0902";
const names: Record<string, string> = { [REP_A]: "Abdelazim Abdelhady", [REP_B]: "Basma Bakr" };
const nameOf = (hrId: string) => names[hrId.toUpperCase()] ?? "Unknown";
/** A visit day well after every planned day below, so an unconfirmed planned day is asked for its reason. */
const LATER = "2027-02-01";

function owed(input: {
  planned?: PlannedRepDay[];
  confirmed?: ConfirmedRepDay[];
  filed?: Array<Partial<FiledReport> & Pick<FiledReport, "coachHrId" | "repHrId" | "visitDate">>;
  visitDay?: string;
  mayWriteFor?: (hrId: string) => boolean;
}) {
  return owedFieldCoachingDays({
    confirmed: input.confirmed ?? [],
    filed: (input.filed ?? []).map((report) => ({ notHeld: false, offPlanAnswered: false, submitted: true, ...report })),
    managerHrId: DM,
    mayWriteFor: input.mayWriteFor ?? (() => true),
    nameOf,
    planned: input.planned ?? [],
    visitDay: input.visitDay ?? LATER,
  });
}
const brief = (list: ReturnType<typeof owed>) => list.map((day) => `${day.date} ${day.repName} ${day.kind}${day.offPlan ? " offPlan" : ""}`);

function facts(overrides: Partial<CoachingChainFacts> = {}): CoachingChainFacts {
  return { notHeld: false, repAcknowledged: false, secondLineAcknowledged: false, shared: false, trainingManagerAcknowledged: false, ...overrides };
}

function runOwedDays() {
  assert.equal(FIELD_COACHING_REQUIRED_FROM, "2027-01-02", "the first plan week of 2027 is the first that owes anything");

  // A planned AND confirmed day owes the report; one per rep per day, whatever the halves or the visits.
  assert.deepEqual(
    brief(owed({ confirmed: [{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-03", repHrId: REP_A }], planned: [{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-03", repHrId: REP_A }] })),
    ["2027-01-03 Abdelazim Abdelhady report"],
    "two halves and two visits with one rep on one day owe one report",
  );
  // A planned day the rep did NOT confirm owes the reason he did not go, never a report.
  assert.deepEqual(brief(owed({ planned: [{ date: "2027-01-03", repHrId: REP_A }] })), ["2027-01-03 Abdelazim Abdelhady reason"], "planned, not confirmed: a reason");
  // ...but only once the day's visits are closed: on the visit day itself, or before it, the rep may still record it.
  assert.deepEqual(owed({ planned: [{ date: "2027-01-03", repHrId: REP_A }], visitDay: "2027-01-03" }), [], "today's planned day is not asked yet");
  assert.deepEqual(owed({ planned: [{ date: "2027-01-05", repHrId: REP_A }], visitDay: "2027-01-03" }), [], "a day to come is not asked");
  // A confirmed day he did NOT plan owes the report, marked off plan.
  assert.deepEqual(brief(owed({ confirmed: [{ date: "2027-01-04", repHrId: REP_B }] })), ["2027-01-04 Basma Bakr report offPlan"], "unplanned but confirmed: the report, marked");
  // Ordered by date, then name; both kinds in one list.
  assert.deepEqual(
    brief(owed({ confirmed: [{ date: "2027-01-03", repHrId: REP_B }, { date: "2027-01-04", repHrId: REP_A }], planned: [{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-04", repHrId: REP_A }] })),
    ["2027-01-03 Abdelazim Abdelhady reason", "2027-01-03 Basma Bakr report offPlan", "2027-01-04 Abdelazim Abdelhady report"],
    "he planned Abdelazim on the 3rd but went with Basma: Basma's report (off plan) and Abdelazim's reason",
  );
  // Nothing before the first week of 2027.
  assert.deepEqual(owed({ confirmed: [{ date: "2027-01-01", repHrId: REP_A }], planned: [{ date: "2026-12-20", repHrId: REP_B }] }), [], "days before 2 Jan 2027 owe nothing");

  // A submitted report by this District Manager answers a confirmed planned day; a draft does not; another coach's does not.
  const day = { date: "2027-01-03", repHrId: REP_A };
  const both = { confirmed: [day], planned: [day] };
  assert.deepEqual(owed({ ...both, filed: [{ coachHrId: DM.toLowerCase(), repHrId: REP_A.toLowerCase(), visitDate: "2027-01-03" }] }), [], "his submitted report answers the day, whatever the HR id's case");
  assert.equal(owed({ ...both, filed: [{ coachHrId: DM, repHrId: REP_A, submitted: false, visitDate: "2027-01-03" }] }).length, 1, "a draft is still owed");
  assert.equal(owed({ ...both, filed: [{ coachHrId: "DM-0999", repHrId: REP_A, visitDate: "2027-01-03" }] }).length, 1, "another manager's report answers nothing of his");
  assert.equal(owed({ ...both, filed: [{ coachHrId: DM, repHrId: REP_A, visitDate: "2027-01-04" }] }).length, 1, "a report for another day answers nothing");

  // A reason he gave answers an unconfirmed planned day, but never a confirmed one: that still owes the report.
  const notHeld = { coachHrId: DM, notHeld: true, repHrId: REP_A, visitDate: "2027-01-03" };
  assert.deepEqual(owed({ filed: [notHeld], planned: [day] }), [], "the reason answers the planned day");
  assert.deepEqual(brief(owed({ ...both, filed: [notHeld] })), ["2027-01-03 Abdelazim Abdelhady report"], "a reason never stands in for the report of a confirmed day");

  // Off plan: the shared report still owes why he changed the plan, until he gives it.
  const offPlan = { confirmed: [day] };
  assert.deepEqual(brief(owed({ ...offPlan, filed: [{ coachHrId: DM, repHrId: REP_A, visitDate: "2027-01-03" }] })), ["2027-01-03 Abdelazim Abdelhady offPlanReason offPlan"], "the report alone is not enough off plan");
  assert.deepEqual(owed({ ...offPlan, filed: [{ coachHrId: DM, offPlanAnswered: true, repHrId: REP_A, visitDate: "2027-01-03" }] }), [], "the report and its reason answer it");
  assert.deepEqual(owed({ ...both, filed: [{ coachHrId: DM, repHrId: REP_A, visitDate: "2027-01-03" }] }), [], "a planned day never asks why the plan changed");

  // A rep he can no longer write for owes nothing.
  assert.deepEqual(owed({ ...both, mayWriteFor: () => false }), [], "a rep who left or moved team owes nothing");
  assert.deepEqual(owed({ mayWriteFor: () => false, planned: [day] }), [], "nor a reason");
}

function runTheReasons() {
  assert.deepEqual(
    FIELD_COACHING_REASONS.map((reason) => reason.code),
    ["rep_on_leave", "manager_leave_or_sick", "meeting_or_training", "changed_with_approval", "other"],
    "the owner's short list, with Other, and no 'rep sick'",
  );
  // The migration's checks name the same five codes.
  const migration = readFileSync(new URL("../supabase/migrations/20261214001302_rep_field_coaching_reason_codes.sql", import.meta.url), "utf8");
  for (const reason of FIELD_COACHING_REASONS) assert.ok(migration.includes(`'${reason.code}'`), `the database accepts ${reason.code}`);

  assert.deepEqual(parseFieldCoachingReason("rep_on_leave", ""), { code: "rep_on_leave", ok: true, text: "The rep was on leave" }, "a listed reason stores its label");
  assert.equal(parseFieldCoachingReason("rep_sick", "").ok, false, "a code off the list is refused");
  assert.equal(parseFieldCoachingReason("", "").ok, false, "nothing picked is refused");
  assert.equal(parseFieldCoachingReason("other", "short").ok, false, `Other needs at least ${FIELD_COACHING_OTHER_MIN} characters`);
  assert.deepEqual(parseFieldCoachingReason("other", "  The car broke   down on the way "), { code: "other", ok: true, text: "The car broke down on the way" }, "Other keeps his own words, tidied");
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
  const message = fieldCoachingGateMessage(
    owed({
      confirmed: [{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-05", repHrId: REP_B }],
      filed: [{ coachHrId: DM, repHrId: REP_B, visitDate: "2027-01-05" }],
      planned: [{ date: "2027-01-03", repHrId: REP_A }, { date: "2027-01-04", repHrId: REP_B }],
    }),
  );
  assert.match(message, /Write the Field Coaching Report for Abdelazim Abdelhady \(Sun 3 Jan\)\./, "every owed report by name and day");
  assert.match(message, /Choose why you changed your plan for Basma Bakr \(Tue 5 Jan\)\./, "the off-plan reason it still needs");
  assert.match(message, /Choose why you did not go out with Basma Bakr \(Mon 4 Jan\), who was in your plan\./, "the planned rep he did not go out with");
  assert.match(fieldCoachingGateMessage(owed({ confirmed: [{ date: "2027-01-03", repHrId: REP_A }] })), /Abdelazim Abdelhady \(Sun 3 Jan, not in your plan\)/);
  assert.equal(owedKindLabel({ kind: "reason", offPlan: false }), "Planned, but no double visit was recorded: choose why");
  assert.equal(owedKindLabel({ kind: "report", offPlan: true }), "Not in your plan: write the report and choose why");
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
  const report = { coachHrId: DM, secondLineHrId: "RM-0300" };
  assert.equal(isCoachingSecondLine({ hrId: "rm-0300", role: "Regional Manager" }, report), true, "his own manager, whatever the case");
  assert.equal(isCoachingSecondLine({ hrId: "RM-0999", role: "Regional Manager" }, report), false, "another region's manager is not his second line");
  assert.equal(isCoachingSecondLine({ hrId: DM, role: "District Manager" }, { coachHrId: DM, secondLineHrId: DM }), false, "never the writer himself");
  assert.equal(isCoachingSecondLine({ hrId: "B-10", role: "Super Admin" }, report), true);
  assert.equal(isCoachingSecondLine({ hrId: "RM-0300", role: "Regional Manager" }, { coachHrId: DM, secondLineHrId: null }), false, "a vacant seat is nobody");
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true }), true), false, "the Training Manager acknowledges first");
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), true), true);
  assert.equal(maySecondLineAcknowledge(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), false), false);
  assert.equal(
    maySecondLineAcknowledge(facts({ repAcknowledged: true, secondLineAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), true),
    false,
    "once",
  );
}

// A REPORT THE TRAINING MANAGER WROTE HERSELF (owner, 20 Dec 2026): she shares it, the rep
// acknowledges and that signs her step in her name, and the rep's own District Manager is the second
// line. Her report never answers a day the District Manager owes.
function runTheTrainingManagersOwnReport() {
  const own = (overrides: Partial<CoachingChainFacts> = {}) => facts({ writtenByTrainingManager: true, ...overrides });
  const tm = { role: "Training Manager" };
  assert.equal(isTrainingManagerCoachingReport("Training Manager"), true);
  assert.equal(isTrainingManagerCoachingReport("District Manager"), false);
  assert.equal(isTrainingManagerCoachingReport(null), false, "a report with no stored role is a District Manager's");
  assert.equal(TRAINING_MANAGER_COACH_ROLE, "Training Manager", "the stored role is the session's role name");

  assert.equal(mayWriteTrainingManagerActions(own({ shared: true }), tm), false, "her own report carries her actions in its action plan");
  assert.equal(mayWriteTrainingManagerActions(facts({ shared: true }), tm), true, "a District Manager's report still takes her actions");
  assert.equal(mayTrainingManagerAcknowledge(own({ repAcknowledged: true, shared: true }), tm), false, "she never acknowledges her own report");
  assert.equal(mayTrainingManagerAcknowledge(own({ repAcknowledged: true, shared: true }), { role: "Super Admin" }), false, "nor does anyone in her place");

  assert.equal(trainingManagerSignedByRepAcknowledgement({ coachHrId: "OF-0006", coachRole: "Training Manager" }), "OF-0006", "the rep's acknowledgement signs her step, in her name");
  assert.equal(trainingManagerSignedByRepAcknowledgement({ coachHrId: DM, coachRole: "District Manager" }), null, "a District Manager's report still waits for her");
  assert.equal(fieldCoachingChainStatus(own({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true })), "waitingForSecondLine");

  assert.equal(
    coachingSecondLineHrId({ coachManagerHrId: "AA", coachRole: "Training Manager", repManagerHrId: DM }),
    DM,
    "her report's second line is the rep's own District Manager, never her own manager",
  );
  assert.equal(coachingSecondLineHrId({ coachManagerHrId: "RM-0300", coachRole: "District Manager", repManagerHrId: DM }), "RM-0300", "his report's is his own manager");
  assert.equal(coachingSecondLineHrId({ coachManagerHrId: "AA", coachRole: "Training Manager", repManagerHrId: null }), null, "a vacant seat is nobody");
  const report = { coachHrId: "OF-0006", secondLineHrId: DM };
  assert.equal(isCoachingSecondLine({ hrId: DM, role: "District Manager" }, report), true, "the rep's District Manager acknowledges it");
  assert.equal(isCoachingSecondLine({ hrId: "OF-0006", role: "Training Manager" }, report), false, "never the writer herself");
  assert.equal(maySecondLineAcknowledge(own({ repAcknowledged: true, shared: true }), true), false, "the rep acknowledges first");
  assert.equal(maySecondLineAcknowledge(own({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), true), true);

  const day = { date: "2027-01-03", repHrId: REP_A };
  assert.equal(
    owed({ confirmed: [day], filed: [{ coachHrId: "OF-0006", repHrId: REP_A, visitDate: "2027-01-03" }], planned: [day] }).length,
    1,
    "her report on his day answers nothing he owes",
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
  // A day is confirmed by the manager report's own rule, on validated customers of real accounts.
  assert.match(reader, /\.from\("phoenix_crm_countable_visits_with_history"\)/);
  assert.match(reader, /\.eq\("customer_validated", true\)/);
  assert.match(reader, /\.is\("imported_from_ireports360_at", null\)/, "a visit copied from iReports360 never confirms a day");
  assert.match(reader, /countsAsManagersDoubleVisit\(/, "the same 'done' as the manager plan report");
  assert.match(reader, /readBy\("manager_hr_id"\), readBy\("senior_hr_id"\)/, "as the visit's manager and as a chain's senior");

  // A planned day that did not take place is no visit: never counted, averaged or dated.
  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.equal((service.match(/\.is\("not_held_reason", null\)/g) ?? []).length >= 3, true, "the list, the earlier visits and the awaiting list all leave a not-held day out");
  assert.match(service, /if \(loaded\.isRep && !REP_DEVELOPMENT_OPEN_TO_REPS && input\.form !== "coaching"\)/, "the coaching door never opens the survey or the appraisal to a rep's save");
}

export function runRepDevelopmentPlanGateTests() {
  runOwedDays();
  runTheReasons();
  runTheGateAndItsWords();
  runTheChain();
  runTheTrainingManagersOwnReport();
  runTheWiring();
}
