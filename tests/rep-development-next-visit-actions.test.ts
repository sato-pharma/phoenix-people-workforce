import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { normalizeNextVisitActions } from "../src/lib/coaching/rep-development/calculations.ts";
import { buildDoubleVisitDays, doubleVisitDayLabel, suggestedVisitDate } from "../src/lib/coaching/rep-development/prefill.ts";
import { fieldCoachingPrintHtml, type FieldCoachingPrintInput } from "../src/lib/coaching/rep-development/print.ts";
import { saveRepDevelopment } from "../src/lib/coaching/rep-development/service.ts";
import { FIELD_COACHING_NEXT_VISIT_MAX, fieldCoachingNextVisitLabels } from "../src/lib/coaching/rep-development/vocabulary.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row } from "./support/postgrest-stand-in.ts";

// THE FIELD COACHING REPORT, 20 DEC 2026 (the owner, reading Dina Hamdy's report on Ahmed Farag):
//   1  after every item a box, "Action / support for the next visit": what the coach will work on with
//      the rep, or the support he needs from the coach or the marketing team. Optional; empty is fine.
//   2  the calls and specialties come from the double visits the coach was on with the rep, so a new
//      report opens on the coach's last double visit not yet reported, and a day with none offers them.
// The save runs the real service over the in-memory database.

const REP = "CN-0900";
const MANAGER = "DM-0100";

function theWords() {
  assert.equal(fieldCoachingNextVisitLabels.write, "Action / support for the next visit", "his words, as the label");
  assert.match(fieldCoachingNextVisitLabels.hint, /^Optional\./, "the box says it is optional");
  assert.match(fieldCoachingNextVisitLabels.hint, /marketing team/, "and names the support the marketing team may give");
  assert.deepEqual(
    normalizeNextVisitActions({
      active_listening: "  Role play the opening.  ",
      appearance: "   ",
      made_up: "x",
      medical_product_knowledge: "Ask the Product Manager for the new study",
      dramatize: 7,
    }),
    { active_listening: "Role play the opening.", medical_product_knowledge: "Ask the Product Manager for the new study" },
    "known skills only, trimmed, none empty; every skill takes one, product and medical knowledge included",
  );
  assert.equal(
    normalizeNextVisitActions({ appearance: "a".repeat(FIELD_COACHING_NEXT_VISIT_MAX + 40) }).appearance.length,
    FIELD_COACHING_NEXT_VISIT_MAX,
  );
  assert.deepEqual(normalizeNextVisitActions(null), {});
}

function theDoubleVisitDays() {
  const days = buildDoubleVisitDays({
    coachHrId: "dm-0100",
    reportedDates: ["2026-12-16"],
    visits: [
      { date: "2026-12-14", partnerHrIds: ["DM-0100"] },
      { date: "2026-12-14", partnerHrIds: [null, "DM-0100"] },
      { date: "2026-12-14", partnerHrIds: ["SM-0200"] },
      { date: "2026-12-16", partnerHrIds: ["DM-0100"] },
      { date: "2026-12-19", partnerHrIds: [] },
      { date: "2026-12-11", partnerHrIds: ["DM-0100"] },
      { date: "not a day", partnerHrIds: ["DM-0100"] },
    ],
  });
  assert.deepEqual(
    days,
    [
      { date: "2026-12-16", reported: true, visits: 1 },
      { date: "2026-12-14", reported: false, visits: 2 },
      { date: "2026-12-11", reported: false, visits: 1 },
    ],
    "newest first, counting only the visits the coach was on; a day he was on none is not a double visit",
  );
  assert.equal(suggestedVisitDate(days, "2026-12-20"), "2026-12-14", "a new report opens on the newest double visit not yet reported");
  assert.equal(suggestedVisitDate(days, "2026-12-14"), null, "a day that is already it stays");
  assert.equal(suggestedVisitDate(days, "2026-12-12"), "2026-12-11", "never a day after the one it opened on");
  assert.equal(suggestedVisitDate([], "2026-12-20"), null, "no double visit: the day it opened on");
  assert.equal(doubleVisitDayLabel({ date: "2026-12-14", visits: 6 }), "Mon 14 Dec · 6 visits");
  assert.equal(doubleVisitDayLabel({ date: "2027-01-01", visits: 1 }), "Fri 1 Jan · 1 visit");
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
    nextVisitActions: { active_listening: "Bring <two> leaflets from marketing" },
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
    tmActions: {},
    visitDate: "2026-12-10",
    visitType: "coaching",
  };
  const html = fieldCoachingPrintHtml(input);
  const heading = "Action / support for the next visit";
  assert.ok(html.includes(heading) && html.includes("Bring &lt;two&gt; leaflets from marketing"), "the printed copy carries them, escaped");
  assert.ok(!fieldCoachingPrintHtml({ ...input, nextVisitActions: {} }).includes(heading), "and no empty heading where there are none");
}

function theScreen() {
  const form = stripComments(readFileSync(new URL("../src/components/coaching/rep-development/field-coaching-report-form.tsx", import.meta.url), "utf8"));
  assert.match(form, /id=\{`fcr-next-visit-\$\{skill\.key\}`\}/, "a box under every skill");
  assert.match(form, /maxLength=\{FIELD_COACHING_NEXT_VISIT_MAX\}/);
  assert.match(form, /nextVisitText\.trim\(\) \? \(\s*<ActionNote label=\{fieldCoachingNextVisitLabels\.heading\} text=\{nextVisitText\} \/>/, "a reader sees what was written");
  assert.match(form, /const lastPlanned = shownPrevious\?\.nextVisitActions\[skill\.key\];/, "the next report shows it again beside the same skill");
  assert.match(form, /keyStrengths,\s*nextVisitActions,\s*nextVisitDate: nextVisitDate \|\| null,/, "the save sends them");
  assert.match(form, /lineName: report\?\.lineName \|\| record\.rep\.lineName \|\| "",\s*nextVisitActions,/, "the print carries them");
  assert.match(form, /const dateChosenRef = useRef\(Boolean\(report\) \|\| Boolean\(presetDate\)\);/, "only a new report, not opened from an owed day, moves its day");
  assert.match(form, /onChange=\{\(event\) => chooseVisitDate\(event\.target\.value\)\}/, "a day he picks himself is never moved");
  assert.match(form, /suggestedVisitDate\(data\.doubleVisitDays \?\? \[\], visitDate\)/);
  assert.match(form, /No double visit with you on this day in Phoenix CRM/);
}

const employee = (hrId: string, name: string, manager: string | null, jobTitle: string): Row => ({
  employment_status: "active", full_name: name, hr_id: hrId, job_title: jobTitle, manager_hr_id: manager, organogram_visible: true,
});

const draftRow = (overrides: Row = {}): Row => ({
  action_plan: [], coach_hr_id: MANAGER, coach_role: "District Manager", id: "report-1", next_visit_actions: { appearance: "Kept" }, not_held_reason: null,
  not_observed: [], observations: {}, previous_actions_review: [], rep_acknowledged_at: null, rep_hr_id: REP, scores: { active_listening: 3 },
  second_line_acknowledged_at: null, shared_at: null, tm_acknowledged_at: null, tm_actions: {}, tm_actions_at: null, tm_actions_by: null,
  visit_date: "2026-12-10", visit_type: "coaching", ...overrides,
});

async function theSave() {
  const manager = { hrId: MANAGER, role: "District Manager" } as AccessContext;
  const run = async (payload: Record<string, unknown>) => {
    const tables: Record<string, Row[]> = {
      employees: [employee(REP, "Rami Rep", MANAGER, "Medical Representative"), employee(MANAGER, "Mona Manager", null, "District Manager")],
      rep_competency_surveys: [],
      rep_development_settings: [],
      rep_field_coaching_reports: [draftRow()],
      rep_performance_appraisals: [],
    };
    let refusal: Error | null = null;
    const seen = await withPostgrestStandIn({ tables }, async () => {
      try {
        await saveRepDevelopment(manager, {
          action: "save",
          form: "coaching",
          payload: { reportId: "report-1", scores: { active_listening: 3 }, share: false, visitDate: "2026-12-10", ...payload },
          repHrId: REP,
          year: 2026,
        });
      } catch (error) {
        refusal = error as Error;
      }
    });
    return { refusal: refusal as Error | null, writes: writesTo(seen, "rep_field_coaching_reports") };
  };

  const sent = await run({ nextVisitActions: { active_listening: " Ask marketing for the new leaflet. ", made_up: "x" } });
  assert.equal(sent.refusal, null, `the District Manager saves his draft: ${(sent.refusal as Error | null)?.message}`);
  assert.equal(sent.writes.length, 1);
  assert.deepEqual(writtenRow(sent.writes[0]).next_visit_actions, { active_listening: "Ask marketing for the new leaflet." }, "the clean text is written");

  const older = await run({});
  assert.equal(older.refusal, null, `a screen without the box still saves: ${(older.refusal as Error | null)?.message}`);
  assert.equal(older.writes.length, 1);
  assert.ok(!("next_visit_actions" in writtenRow(older.writes[0])), "a tab opened before the box existed never erases what was written");
}

export async function runRepDevelopmentNextVisitActionsTests() {
  theWords();
  theDoubleVisitDays();
  thePaper();
  theScreen();
  await theSave();
}
