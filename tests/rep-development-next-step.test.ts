import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseRepDevelopmentFilters, repDevelopmentHref, repDevelopmentRowMatches } from "../src/lib/coaching/rep-development/links.ts";
import {
  isRepDevelopmentStepKey,
  repDevelopmentNextStep,
  repDevelopmentReportToOpen,
  repDevelopmentStepLine,
  repDevelopmentStepOrder,
  repDevelopmentSteps,
  type RepDevelopmentStepFacts,
  type RepDevelopmentStepViewer,
} from "../src/lib/coaching/rep-development/next-step.ts";
import { repDevelopmentTabOrder } from "../src/lib/coaching/rep-development/vocabulary.ts";

// THE NEXT STEP FOR A REP, AND THE LINK THAT OPENS EXACTLY THAT FORM (owner, 9 Dec 2026: "add the link
// to redirect me to the coaching report … make it a smart module"). The steps follow the forms' own
// order, each is something the screens already let that person do, none waits on the Medical Rep, and
// the rep himself is shown none. A link can only open a report the viewer was already sent.

const districtManager: RepDevelopmentStepViewer = { canFill: true, canHrSignOff: false, isRep: false };
const reader: RepDevelopmentStepViewer = { canFill: false, canHrSignOff: false, isRep: false };
const trainingManager: RepDevelopmentStepViewer = { canFill: false, canHrSignOff: true, isRep: false };
/** The Training Manager since 31 Dec 2026: the appraisal is closed to that seat (access.ts, canOpenRepAppraisal). */
const appraisalClosed: RepDevelopmentStepViewer = { appraisalClosed: true, canFill: false, canHrSignOff: false, isRep: false };
const theRep: RepDevelopmentStepViewer = { canFill: false, canHrSignOff: false, isRep: true };

type Overrides = {
  coaching?: Partial<RepDevelopmentStepFacts["coaching"]>;
  survey?: Partial<RepDevelopmentStepFacts["survey"]>;
  appraisal?: Partial<RepDevelopmentStepFacts["appraisal"]>;
};

function facts(overrides: Overrides = {}): RepDevelopmentStepFacts {
  return {
    appraisal: { hrSigned: false, repAcknowledged: false, shared: false, started: false, ...overrides.appraisal },
    coaching: { count: 0, drafts: 0, overdue: false, ownDrafts: 0, ...overrides.coaching },
    survey: { managerConfirmed: false, managerHandedIn: false, selfHandedIn: false, ...overrides.survey },
  };
}

const coached = { count: 2, drafts: 0, ownDrafts: 0 };
const surveyRated = { managerHandedIn: true };
const surveyAgreed = { managerConfirmed: true, managerHandedIn: true, selfHandedIn: true };

function runTheStepsInOrder() {
  assert.deepEqual(
    repDevelopmentStepOrder,
    ["shareCoaching", "firstCoaching", "coachAgain", "rateSurvey", "agreeSurvey", "writeAppraisal", "shareAppraisal", "hrSignAppraisal"],
    "the forms' own order: the coaching report, the survey, the appraisal",
  );
  for (const key of repDevelopmentStepOrder) {
    const step = repDevelopmentSteps[key];
    assert.ok(repDevelopmentTabOrder.includes(step.tab), `${key} opens a real form`);
    if ("report" in step) assert.equal(step.tab, "coaching", `${key} names a report, so it is on the coaching form`);
  }
  assert.equal(isRepDevelopmentStepKey("rateSurvey"), true);
  assert.equal(isRepDevelopmentStepKey("constructor"), false, "an inherited key is no step");
  assert.equal(isRepDevelopmentStepKey(null), false);

  const key = (input: RepDevelopmentStepFacts, viewer = districtManager) => repDevelopmentNextStep(input, viewer)?.key ?? null;

  assert.deepEqual(
    repDevelopmentNextStep(facts(), districtManager),
    { key: "firstCoaching", label: "Write the first coaching report", mine: true, owner: "manager", report: "new", tab: "coaching" },
    "a rep with no coaching report: the District Manager's step is to write the first, and the link opens a new one",
  );
  assert.deepEqual(
    repDevelopmentNextStep(facts({ coaching: { count: 2, drafts: 1, ownDrafts: 1 } }), districtManager),
    { key: "shareCoaching", label: "Share the coaching report", mine: true, owner: "manager", report: "draft", tab: "coaching" },
    "his own draft comes before anything else, and the link opens that draft",
  );
  assert.equal(
    key(facts({ coaching: { count: 1, drafts: 1, ownDrafts: 0 } })),
    "rateSurvey",
    "a draft another coach wrote is not his to finish, so it is never shown to him as his step",
  );
  assert.equal(key(facts({ coaching: { count: 1, drafts: 1, ownDrafts: 0 } }), reader), "shareCoaching", "a reader is told a draft is still unshared");

  assert.equal(key(facts({ coaching: coached })), "rateSurvey");

  // A VISIT OVERDUE BY THE DAYS SET IN SETTINGS (owner, 9 Dec 2026). It comes after his own draft and
  // the first report, before the survey — and it does not end when the appraisal is signed.
  const overdue = { ...coached, overdue: true };
  assert.deepEqual(
    repDevelopmentNextStep(facts({ coaching: overdue }), districtManager),
    { key: "coachAgain", label: "Write the next coaching report", mine: true, owner: "manager", report: "new", tab: "coaching" },
    "an overdue visit is the District Manager's step, and the link opens a new report",
  );
  assert.equal(key(facts({ coaching: { ...overdue, drafts: 1, ownDrafts: 1 } })), "shareCoaching", "his unshared draft still comes first");
  assert.equal(key(facts({ coaching: { count: 0, overdue: true } })), "firstCoaching", "a rep never coached is asked for the first report, not the next");
  assert.equal(
    key(facts({ appraisal: { hrSigned: true, shared: true, started: true }, coaching: overdue, survey: surveyAgreed })),
    "coachAgain",
    "a signed appraisal does not end the coaching visits",
  );
  const overdueAndShared = facts({ appraisal: { shared: true, started: true }, coaching: overdue, survey: surveyAgreed });
  assert.deepEqual(
    [repDevelopmentNextStep(overdueAndShared, trainingManager)?.key, repDevelopmentNextStep(overdueAndShared, trainingManager)?.mine],
    ["hrSignAppraisal", true],
    "the Training Manager's own signature still comes first for her",
  );
  assert.deepEqual(
    [repDevelopmentNextStep(overdueAndShared, reader)?.key, repDevelopmentNextStep(overdueAndShared, reader)?.mine],
    ["coachAgain", false],
    "a reader is told the visit is overdue, as the District Manager's step",
  );
  assert.equal(repDevelopmentNextStep(facts({ coaching: overdue }), theRep), null, "the Medical Rep is never told his own visit is overdue");
  assert.equal(key(facts({ coaching: coached, survey: surveyRated })), "writeAppraisal", "the rep's own half of the survey is never somebody else's step");
  assert.equal(key(facts({ coaching: coached, survey: { managerHandedIn: true, selfHandedIn: true } })), "agreeSurvey");
  assert.equal(key(facts({ coaching: coached, survey: { managerHandedIn: false, selfHandedIn: true } })), "rateSurvey", "nothing is agreed before he rates");
  assert.equal(key(facts({ coaching: coached, survey: surveyAgreed })), "writeAppraisal");
  assert.equal(key(facts({ appraisal: { started: true }, coaching: coached, survey: surveyAgreed })), "shareAppraisal");

  const shared = facts({ appraisal: { shared: true, started: true }, coaching: coached, survey: surveyAgreed });
  assert.deepEqual(
    repDevelopmentNextStep(shared, districtManager),
    { key: "hrSignAppraisal", label: "Sign the Performance Appraisal", mine: false, owner: "hr", tab: "appraisal" },
    "once he shared it the step is HR / L&D's, and he is told so",
  );
  assert.equal(repDevelopmentNextStep(shared, trainingManager)?.mine, true, "the shared appraisal is the Training Manager's own step");
  assert.equal(repDevelopmentNextStep(shared, reader)?.mine, false);

  // Where the appraisal is closed to the viewer no appraisal step is shown, his own or the District Manager's.
  assert.equal(repDevelopmentNextStep(shared, appraisalClosed), null, "a shared appraisal is no step for a viewer it is closed to");
  assert.equal(repDevelopmentNextStep(shared, { ...appraisalClosed, canHrSignOff: true }), null, "whatever else that viewer signs");
  for (const appraisal of [{}, { started: true }]) {
    assert.equal(repDevelopmentNextStep(facts({ appraisal, coaching: coached, survey: surveyAgreed }), appraisalClosed), null, "nor is writing or sharing it");
  }
  assert.equal(repDevelopmentNextStep(facts({ coaching: coached }), appraisalClosed)?.key, "rateSurvey", "the steps before it are shown as they were");

  const done = facts({ appraisal: { hrSigned: true, shared: true, started: true }, coaching: coached, survey: surveyAgreed });
  assert.equal(repDevelopmentNextStep(done, districtManager), null, "nothing waiting once HR / L&D signed");
  assert.equal(repDevelopmentNextStep(done, trainingManager), null);

  assert.equal(
    key(facts({ appraisal: { repAcknowledged: true, shared: true, started: true }, coaching: coached, survey: surveyAgreed })),
    "hrSignAppraisal",
    "the rep's acknowledgement closes the appraisal to the District Manager; HR / L&D still signs",
  );
  assert.equal(
    key(facts({ appraisal: { hrSigned: true, started: true }, coaching: coached, survey: surveyAgreed })),
    null,
    "an appraisal HR / L&D signed is closed to the District Manager: he is never asked to share it",
  );

  // Whose step a viewer is shown.
  assert.deepEqual(
    [repDevelopmentNextStep(facts(), trainingManager)?.key, repDevelopmentNextStep(facts(), trainingManager)?.mine],
    ["firstCoaching", false],
    "the Training Manager reads the District Manager's step as his, never as her own",
  );
  const sharedWithADraft = facts({ appraisal: { shared: true, started: true }, coaching: { count: 2, drafts: 1, ownDrafts: 0 }, survey: surveyAgreed });
  assert.deepEqual(
    [repDevelopmentNextStep(sharedWithADraft, trainingManager)?.key, repDevelopmentNextStep(sharedWithADraft, trainingManager)?.mine],
    ["hrSignAppraisal", true],
    "a viewer with a step of her own is shown that one first",
  );
  assert.equal(repDevelopmentNextStep(sharedWithADraft, reader)?.key, "shareCoaching", "a reader is shown the earliest step");
  assert.equal(repDevelopmentNextStep(facts(), theRep), null, "the Medical Rep is shown no step");
  assert.equal(repDevelopmentNextStep(shared, { ...trainingManager, isRep: true }), null, "the rule is the viewer being the subject, whatever else he holds");

  assert.equal(repDevelopmentStepLine({ label: "Write the first coaching report", mine: true, owner: "manager" }), "Write the first coaching report");
  assert.equal(
    repDevelopmentStepLine({ label: "Write the first coaching report", mine: false, owner: "manager" }),
    "District Manager: Write the first coaching report",
    "somebody else's step says whose it is",
  );
  assert.equal(repDevelopmentStepLine({ label: "Sign the Performance Appraisal", mine: false, owner: "hr" }), "HR / L&D: Sign the Performance Appraisal");
}

function runTheReportALinkOpens() {
  // Newest first, as the record sends them.
  const reports = [
    { canEdit: false, id: "r3", sharedAt: null },
    { canEdit: true, id: "r2", sharedAt: null },
    { canEdit: true, id: "r1", sharedAt: "2026-11-02T10:00:00Z" },
  ];
  assert.equal(repDevelopmentReportToOpen(null, reports, true), null, "no request, the list of reports");
  assert.equal(repDevelopmentReportToOpen("  ", reports, true), null);
  assert.equal(repDevelopmentReportToOpen("new", reports, true), "new");
  assert.equal(repDevelopmentReportToOpen("new", reports, false), null, "a reader, or the rep, is never handed a new report to write");
  assert.equal(repDevelopmentReportToOpen("latest", reports, false), "r3");
  assert.equal(repDevelopmentReportToOpen("latest", [], false), null, "no report, nothing to open");
  assert.equal(repDevelopmentReportToOpen("draft", reports, true), "r2", "his own draft first");
  assert.equal(repDevelopmentReportToOpen("draft", [reports[0], reports[2]], false), "r3", "else the newest report not shared yet");
  assert.equal(repDevelopmentReportToOpen("draft", [reports[2]], false), "r1", "else the newest report");
  assert.equal(repDevelopmentReportToOpen("r1", reports, false), "r1");
  assert.equal(repDevelopmentReportToOpen("r9", reports, true), null, "an id that is not among the reports he was sent opens nothing");

  assert.equal(repDevelopmentHref("/x/CN-1", { report: "latest" }), "/x/CN-1?report=latest");
  assert.equal(repDevelopmentHref("/x/CN-1", { report: "new", tab: "coaching", year: 2026 }), "/x/CN-1?year=2026&report=new");
  assert.equal(
    repDevelopmentHref("/x/CN-1", { report: "new", tab: "appraisal" }),
    "/x/CN-1?tab=appraisal",
    "only the coaching form has reports, so a report is never carried onto another form",
  );
}

function runTheNextStepFilter() {
  const row = (next: { key: string; mine: boolean } | null) => ({
    appraisal: { status: "notStarted" },
    coaching: { count: 0 },
    competency: "notStarted",
    districtName: "Cairo",
    lineName: "CNS",
    managerName: "Mona",
    next,
  });
  const mine = row({ key: "firstCoaching", mine: true });
  const theirs = row({ key: "rateSurvey", mine: false });
  const nothing = row(null);

  assert.deepEqual([mine, theirs, nothing].map((entry) => repDevelopmentRowMatches(entry, { action: "mine" })), [true, false, false]);
  assert.deepEqual([mine, theirs, nothing].map((entry) => repDevelopmentRowMatches(entry, { action: "none" })), [false, false, true]);
  assert.deepEqual([mine, theirs, nothing].map((entry) => repDevelopmentRowMatches(entry, { action: "rateSurvey" })), [false, true, false]);
  assert.deepEqual([mine, theirs, nothing].map((entry) => repDevelopmentRowMatches(entry, {})), [true, true, true]);
  assert.equal(repDevelopmentRowMatches(mine, { action: "mine", line: "Pedia" }), false, "it narrows together with the other filters");

  const read = (query: string) => parseRepDevelopmentFilters((name) => new URLSearchParams(query).get(name));
  assert.deepEqual(read("action=mine"), { action: "mine" });
  assert.deepEqual(read("action=none"), { action: "none" });
  assert.deepEqual(read("action=shareAppraisal"), { action: "shareAppraisal" });
  assert.deepEqual(read("action=everything"), {}, "an unknown next step is dropped, never guessed");
  assert.deepEqual(read("action=toString"), {}, "an inherited key is no step");
}

function runTheScreensUseTheRule() {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  const service = read("../src/lib/coaching/rep-development/service.ts");
  assert.match(
    service,
    /next: repDevelopmentNextStep\(stepFacts\(repReports, survey, appraisal, access\.hrId, overdue\.overdue\), \{\s+appraisalClosed: !canOpenAppraisal,\s+canFill,\s+canHrSignOff,\s+isRep: false,?\s+\}\),/,
    "the list's next step is the pure rule over that rep's own rows and whether his visit is overdue",
  );
  assert.match(
    service,
    /function overdueFor\([\s\S]*?if \(String\(year\) !== today\.slice\(0, 4\)\) return notOverdue;\s+return coachingOverdue\(/,
    "overdue is a fact about today: a year that is not this one carries no flag",
  );
  assert.match(
    service,
    /return \{ \.\.\.repDevelopmentSettingsDefaults, coachingOverdueDays: null \};/,
    "when the Settings row cannot be read nobody is flagged overdue by guess",
  );
  assert.match(service, /next:\s+isRep \|\| !isActive\(rep\)\s+\? null\s+: repDevelopmentNextStep\(/, "no step for the rep himself or for a rep who has left");
  assert.match(service, /\.select\("rep_hr_id,coach_hr_id,visit_date,scores,shared_at"\)/, "the list reads who wrote a report and whether it is shared");
  assert.match(service, /ownDrafts: drafts\.filter\(\(row\) => hrIdsMatch\(row\.coach_hr_id, viewerHrId\)\)\.length,/, "his own draft is the one he wrote");
  assert.match(service, /hrSigned: Boolean\(appraisal\?\.hr_acknowledged_at\),/);
  assert.match(service, /managerHandedIn: Boolean\(survey\?\.manager_submitted_at\),/);

  const finder = read("../src/components/coaching/rep-development/rep-development-finder.tsx");
  assert.match(finder, /href=\{repHref\(rep\.hrId, \{ report: rep\.next\.report, tab: rep\.next\.tab \}\)\}/, "the next-step button opens exactly that form");
  assert.match(finder, /if \(rep\.coaching\.count > 0\) return "latest";\s+return rep\.canWriteCoaching \? "new" : undefined;/, "the coaching cell opens the latest report, or a new one for whoever writes it");
  assert.match(finder, /<CoachingCell href=\{coachingHref\(rep\)\} rep=\{rep\} \/>/);
  // The table and the cards each draw the three cells, so each link is there twice.
  const twice = (pattern: RegExp, what: string) => assert.equal((finder.match(pattern) ?? []).length, 2, what);
  twice(/<CoachingCell href=\{coachingHref\(rep\)\} rep=\{rep\} \/>/g, "the coaching cell opens its report in the table and in the cards");
  twice(/<SurveyCell href=\{repHref\(rep\.hrId, \{ tab: "competency" \}\)\} rep=\{rep\} \/>/g, "the survey cell opens the survey in both");
  twice(/<AppraisalCell href=\{repHref\(rep\.hrId, \{ tab: "appraisal" \}\)\} rep=\{rep\} \/>/g, "the appraisal cell opens the appraisal in both");
  assert.match(finder, /aria-pressed=\{pressed\}/, "a quick filter says whether it is on");
  assert.match(finder, /onPress=\{\(\) => toggle\("coaching", "without"\)\}/, "the figure of reps without a report filters to them");
  assert.match(finder, /\{options\.mine \? <option value="mine">Waiting for you<\/option> : null\}/);
  assert.doesNotMatch(finder, /overflow-x-auto|min-w-\[\d/, "the list still fits its own width");

  const form = read("../src/components/coaching/rep-development/field-coaching-report-form.tsx");
  assert.equal(
    (form.match(/repDevelopmentReportToOpen\(requested, reports, record\.viewer\.canWriteCoaching\)/g) ?? []).length,
    2,
    "the form opens the report the address names, on arrival and when the address changes, through the pure rule",
  );
  assert.match(form, /setOpen\(null\);\s+setPresetDate\(null\);\s+clearReportRequest\(\);/, "closing a report takes it, and the owed day it was opened for, out of the address");

  assert.match(
    read("../src/components/coaching/rep-development/rep-development-record.tsx"),
    /href=\{repDevelopmentHref\(baseHref, \{ report: record\.next\.report, tab: record\.next\.tab, year \}\)\}/,
    "the record's next step opens exactly that form",
  );
  for (const page of ["../app/(admin)/coaching/rep-development/[hrId]/page.tsx", "../app/employee-portals/rep-development/[hrId]/page.tsx"]) {
    assert.match(read(page), /if \(report && tab === "coaching"\) carried\.set\("report", report\);/, `${page} carries the report onto its twin`);
  }
}

export function runRepDevelopmentNextStepTests() {
  runTheStepsInOrder();
  runTheReportALinkOpens();
  runTheNextStepFilter();
  runTheScreensUseTheRule();
}
