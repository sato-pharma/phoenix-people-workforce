import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import {
  listTrainingManagerActions,
  normalizeTrainingManagerActions,
  sameTrainingManagerActions,
} from "../src/lib/coaching/rep-development/calculations.ts";
import { mayWriteTrainingManagerActions, type CoachingChainFacts } from "../src/lib/coaching/rep-development/coaching-chain.ts";
import { fieldCoachingPrintHtml, type FieldCoachingPrintInput } from "../src/lib/coaching/rep-development/print.ts";
import { saveRepDevelopment } from "../src/lib/coaching/rep-development/service.ts";
import {
  FIELD_COACHING_ACTION_MAX,
  fieldCoachingActionLabels,
  fieldCoachingActionSkillKeys,
  fieldCoachingSections,
} from "../src/lib/coaching/rep-development/vocabulary.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row } from "./support/postgrest-stand-in.ts";

// THE TRAINING MANAGER'S ACTION UNDER EACH SKILL (Salma Labib, 15 Dec 2026: "I don't only want to
// acknowledge, I want to tell him what to do with it at the next visit"). The Training Manager had only
// an Acknowledge button, after the rep's. The last part runs the real save over an in-memory database.

const REP = "CN-0900";
const MANAGER = "DM-0100";
const TRAINER = "OF-0900";

function facts(overrides: Partial<CoachingChainFacts> = {}): CoachingChainFacts {
  return { notHeld: false, repAcknowledged: false, secondLineAcknowledged: false, shared: false, trainingManagerAcknowledged: false, ...overrides };
}

function whoAndWhen() {
  const trainer = { role: "Training Manager" };
  assert.equal(mayWriteTrainingManagerActions(facts(), trainer), false, "a draft is the District Manager's alone");
  assert.equal(mayWriteTrainingManagerActions(facts({ shared: true }), trainer), true, "from the share, without waiting for the rep");
  assert.equal(mayWriteTrainingManagerActions(facts({ repAcknowledged: true, shared: true }), trainer), true);
  assert.equal(mayWriteTrainingManagerActions(facts({ shared: true }), { role: "Super Admin" }), true);
  assert.equal(
    mayWriteTrainingManagerActions(facts({ repAcknowledged: true, shared: true, trainingManagerAcknowledged: true }), trainer),
    false,
    "the Training Manager's acknowledgement closes the actions",
  );
  assert.equal(mayWriteTrainingManagerActions(facts({ notHeld: true, shared: true }), trainer), false, "never on a day that did not take place");
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager", "Medical Rep", "SFE Manager", "CEO"]) {
    assert.equal(mayWriteTrainingManagerActions(facts({ shared: true }), { role }), false, `${role} reads the actions and never writes them`);
  }
}

function theWords() {
  const everySkill = fieldCoachingSections.flatMap((section) => section.skills.map((skill) => skill.key));
  assert.deepEqual(
    everySkill.filter((key) => !fieldCoachingActionSkillKeys.has(key)),
    ["medical_product_knowledge"],
    "THE GOLDEN RULE: product and medical knowledge is the Product Manager's; every other skill takes an action",
  );
  assert.deepEqual(
    normalizeTrainingManagerActions({ active_listening: "  Let the doctor finish.  ", appearance: "   ", made_up: "x", medical_product_knowledge: "Study the dose", dramatize: 7 }),
    { active_listening: "Let the doctor finish." },
    "known skills only, trimmed, none empty, never the Product Manager's",
  );
  assert.equal(normalizeTrainingManagerActions({ appearance: "a".repeat(FIELD_COACHING_ACTION_MAX + 50) }).appearance.length, FIELD_COACHING_ACTION_MAX);
  assert.deepEqual(normalizeTrainingManagerActions(null), {});
  assert.equal(sameTrainingManagerActions({ appearance: "A", dramatize: "B" }, { dramatize: "B", appearance: "A" }), true, "whatever the order");
  assert.equal(sameTrainingManagerActions({ appearance: "A" }, { appearance: "A", dramatize: "B" }), false);
  assert.equal(sameTrainingManagerActions({ appearance: "A" }, {}), false, "taking an action back is a change");

  const last = everySkill[everySkill.length - 1];
  const first = everySkill.find((key) => fieldCoachingActionSkillKeys.has(key)) as string;
  assert.deepEqual(listTrainingManagerActions({ [last]: "Second", [first]: "First" }).map((entry) => entry.text), ["First", "Second"], "in the paper's order");
}

function thePaper() {
  const input: FieldCoachingPrintInput = {
    actionPlan: [],
    callsObserved: "6",
    coachName: "Mona Manager",
    followUp: [],
    followUpFocus: "",
    keyStrengths: "",
    lineName: "CNS",
    nextVisitDate: "2026-12-20",
    notObserved: [],
    observations: {},
    origin: "https://phoenix.example",
    priorityAreas: "",
    repComments: "",
    repName: "Rami Rep",
    scores: {},
    signatures: [],
    specialties: "",
    territory: "",
    tmActions: { active_listening: "Wait <two> seconds" },
    visitDate: "2026-12-10",
    visitType: "coaching",
  };
  const html = fieldCoachingPrintHtml(input);
  const heading = "Training Manager&#39;s actions for the next visit";
  assert.ok(html.includes(heading) && html.includes("Wait &lt;two&gt; seconds"), "the printed copy carries the actions, escaped");
  assert.ok(!fieldCoachingPrintHtml({ ...input, tmActions: {} }).includes(heading), "and no empty heading where there are none");
}

function theScreen() {
  const form = stripComments(readFileSync(new URL("../src/components/coaching/rep-development/field-coaching-report-form.tsx", import.meta.url), "utf8"));
  assert.match(form, /const lastAction = shownPrevious\?\.tmActions\[skill\.key\];/, "the next report shows the last visit's action beside the same skill");
  assert.match(form, /\{lastAction \? <ActionNote label=\{fieldCoachingActionLabels\.lastVisit\} text=\{lastAction\} \/> : null\}/);
  assert.match(form, /if \(canTmAcknowledge && tmActionsChanged && !\(await sendTmActions\(\)\)\) return;/, "acknowledging sends what is written and not sent, or stops");
  assert.equal(fieldCoachingActionLabels.write, "Action for the next visit");
}

const employee = (hrId: string, name: string, manager: string | null, jobTitle: string): Row => ({
  employment_status: "active", full_name: name, hr_id: hrId, job_title: jobTitle, manager_hr_id: manager, organogram_visible: true,
});

const reportRow = (overrides: Row = {}): Row => ({
  action_plan: [], coach_hr_id: MANAGER, id: "report-1", not_held_reason: null, not_observed: [], observations: {}, previous_actions_review: [],
  rep_acknowledged_at: null, rep_hr_id: REP, scores: { active_listening: 2 }, second_line_acknowledged_at: null, shared_at: "2026-12-10T10:00:00Z",
  tm_acknowledged_at: null, tm_actions: {}, tm_actions_at: null, tm_actions_by: null, visit_date: "2026-12-10", visit_type: "coaching", ...overrides,
});

async function theSave() {
  const access = (role: string, hrId: string) => ({ hrId, role }) as AccessContext;
  const trainer = access("Training Manager", TRAINER);
  const run = async (viewer: AccessContext, actions: Record<string, unknown>, report: Row = reportRow()) => {
    const tables: Record<string, Row[]> = {
      employees: [
        employee(REP, "Rami Rep", MANAGER, "Medical Representative"),
        employee(MANAGER, "Mona Manager", null, "District Manager"),
        employee(TRAINER, "Salma Trainer", null, "Training Manager"),
      ],
      rep_competency_surveys: [],
      rep_development_settings: [],
      rep_field_coaching_reports: [report],
      rep_performance_appraisals: [],
    };
    let outcome: Awaited<ReturnType<typeof saveRepDevelopment>> | null = null;
    let refusal: (Error & { status?: number }) | null = null;
    const seen = await withPostgrestStandIn({ tables }, async () => {
      try {
        outcome = await saveRepDevelopment(viewer, { action: "tm-actions", form: "coaching", payload: { actions, reportId: "report-1" }, repHrId: REP, year: 2026 });
      } catch (error) {
        refusal = error as Error & { status?: number };
      }
    });
    return {
      outcome: outcome as Awaited<ReturnType<typeof saveRepDevelopment>> | null,
      refusal: refusal as (Error & { status?: number }) | null,
      writes: writesTo(seen, "rep_field_coaching_reports"),
    };
  };

  const sent = await run(trainer, { active_listening: " Wait for the answer. ", medical_product_knowledge: "Study the dose" });
  assert.equal(sent.refusal, null, `the Training Manager writes before the rep acknowledges: ${sent.refusal?.message}`);
  assert.equal(sent.writes.length, 1);
  const written = writtenRow(sent.writes[0]);
  assert.deepEqual(written.tm_actions, { active_listening: "Wait for the answer." }, "the clean actions are written, never the Product Manager's skill");
  assert.equal(written.tm_actions_by, TRAINER);
  assert.ok(!("tm_acknowledged_at" in written), "sending the actions is not the acknowledgement");
  assert.equal(sent.outcome?.event?.kind, "coachingActionsSent");
  assert.equal(sent.outcome?.event?.managerHrId, MANAGER, "the District Manager who wrote the report is the one told");
  const view = sent.outcome?.record?.coaching.reports.find((entry) => entry.id === "report-1");
  assert.deepEqual([view?.tmActions, view?.tmActionsName, view?.canWriteTmActions], [{ active_listening: "Wait for the answer." }, "Salma Trainer", true]);

  for (const viewer of [access("District Manager", MANAGER), access("Medical Rep", REP), access("CEO", "AA-1")]) {
    const refused = await run(viewer, { active_listening: "Mine" });
    assert.equal(refused.writes.length, 0, `${viewer.role} writes nothing`);
    assert.equal(refused.refusal?.status, 403, `${viewer.role} is refused: ${refused.refusal?.message}`);
  }

  const closed = await run(trainer, { active_listening: "Late" }, reportRow({ rep_acknowledged_at: "2026-12-11T10:00:00Z", tm_acknowledged_at: "2026-12-12T10:00:00Z" }));
  assert.deepEqual([closed.writes.length, closed.refusal?.status], [0, 409], "closed by the acknowledgement");
  const draft = await run(trainer, { active_listening: "Early" }, reportRow({ shared_at: null }));
  assert.equal(draft.writes.length, 0, "never on a draft");
  assert.ok(draft.refusal, "a draft is refused");

  const same = await run(trainer, { active_listening: "Keep" }, reportRow({ tm_actions: { active_listening: "Keep" } }));
  assert.deepEqual([same.writes.length, same.outcome?.event ?? null], [0, null], "nothing changed: nothing written, nobody told twice");
  const takenBack = await run(trainer, {}, reportRow({ tm_actions: { active_listening: "Keep" } }));
  assert.deepEqual([takenBack.writes.length, takenBack.outcome?.event ?? null, takenBack.refusal], [1, null, null], "taking every action back is saved and tells nobody");
  const empty = await run(trainer, {});
  assert.match(empty.refusal?.message ?? "", /Write an action under at least one skill/);
}

export async function runRepDevelopmentTrainingManagerActionsTests() {
  whoAndWhen();
  theWords();
  thePaper();
  theScreen();
  await theSave();
}
