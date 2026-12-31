import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { permissionMatrix, phoenixRoles, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import {
  appraisalClosedToManagerBy,
  buildRepDevelopmentChainIndex,
  canChangeRepDevelopmentSettings,
  canFillForRep,
  canFillRepDevelopment,
  canGiveHrSignOff,
  canOpenRepAppraisal,
  canOpenRepDevelopment,
  canOpenRepDevelopmentTeam,
  canReadRepAsManager,
  canWriteCoachingReportForRep,
  coachingReportLacksAScore,
  competencySummaryVisible,
  competencyVisibility,
  isRepDevelopmentFiller,
  isRepDevelopmentRep,
  isRepDevelopmentSubject,
  repMayAcknowledgeSurvey,
} from "../src/lib/coaching/rep-development/access.ts";
import {
  REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
  REP_DEVELOPMENT_COACHING_OPEN_TO_REPS,
  REP_DEVELOPMENT_OPEN_TO_REPS,
  REP_DEVELOPMENT_REP_DOOR_OPEN,
} from "../src/lib/coaching/rep-development/rollout.ts";
import { stripComments } from "./support/comment-strip.ts";

// WHO FILLS, READS AND SIGNS THE THREE REP DEVELOPMENT FORMS (owner, 9 Dec 2026, OF-0006's
// forms). The District Manager fills them for his own Medical Reps; the rep reads HIS OWN, because
// all three papers are discussed with him and carry his signature — a Field Coaching Report and an
// appraisal once they are shared, and the District Manager's half of the Competency Survey only once
// both halves are handed in. Since 9 Dec 2026 a save may be followed by a reminder; who is told is
// one file's business (notify.ts, tests/rep-development-notify.test.ts) and nothing else here sends.

type Person = {
  hrId: string;
  jobTitle: string | null;
  positionTitle: string | null;
  managerHrId: string | null;
  pendingManagerReplacementForHrId: string | null;
};

function person(hrId: string, jobTitle: string, managerHrId: string | null, extra: Partial<Person> = {}): Person {
  return { hrId, jobTitle, managerHrId, pendingManagerReplacementForHrId: null, positionTitle: null, ...extra };
}

// One chain: Rep -> District Manager -> Regional Manager -> National Sales Manager, plus a second
// District Manager's rep elsewhere in the company.
const nsm = person("N-1", "National Sales Manager", null);
const rm = person("RM-1", "Regional Manager", "N-1");
const dm = person("D-1", "District Sales Manager", "RM-1");
const rep = person("R-1", "Medical Representative", "D-1");
const otherNsm = person("N-2", "National Sales Manager", null);
const otherDm = person("D-2", "District Sales Manager", "N-2");
const otherRep = person("R-2", "Medical Representative", "D-2");
const directory = [nsm, rm, dm, rep, otherNsm, otherDm, otherRep];
const chain = buildRepDevelopmentChainIndex(directory);

function viewer(role: PhoenixRole, hrId: string | null) {
  return { hrId, role };
}

function source(path: string): string {
  return stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));
}

function functionBody(text: string, signature: string): string {
  const start = text.indexOf(signature);
  assert.ok(start >= 0, `${signature} must exist in the Rep Development service`);
  const end = text.indexOf("\n}\n", start);
  return text.slice(start, end < 0 ? undefined : end);
}

function runWhoFills() {
  assert.equal(canFillForRep(viewer("District Manager", "D-1"), rep), true, "a District Manager fills for his own rep");
  assert.equal(canFillForRep(viewer("District Manager", "D-2"), rep), false, "never for another team's rep");
  assert.equal(
    canFillForRep(viewer("District Manager", "D-1"), person("R-9", "Medical Representative", "N-1", {
      pendingManagerReplacementForHrId: "D-1",
    })),
    true,
    "a rep held by the seat while it is vacant still belongs to that seat",
  );
  assert.equal(
    canFillForRep(viewer("District Manager", "D-1"), person("D-9", "District Sales Manager", "D-1")),
    false,
    "the forms are about Medical Reps only",
  );
  assert.equal(
    canFillForRep(viewer("District Manager", "D-1"), person("D-1", "Medical Representative", "D-1")),
    false,
    "nobody fills the manager's side of his own form",
  );
  for (const role of ["National Sales Manager", "Regional Manager", "Training Manager", "CEO", "SFE Manager", "Super Admin"] as const) {
    assert.equal(canFillForRep(viewer(role, "D-1"), rep), false, `${role} reads the forms but does not fill them`);
  }
  assert.equal(canFillRepDevelopment(viewer("District Manager", null)), false, "a District Manager with no HR id fills nothing");
  assert.equal(canFillRepDevelopment(viewer("District Manager", "D-1")), true);

  assert.equal(isRepDevelopmentRep(rep), true);
  assert.equal(isRepDevelopmentRep(dm), false);
  assert.equal(
    isRepDevelopmentRep(person("R-8", "Field Force", null, { positionTitle: "Medical Rep" })),
    true,
    "the position title counts when the job title does not say it",
  );
}

// THE TRAINING MANAGER WRITES HER OWN FIELD COACHING REPORT FOR ANY MEDICAL REP (owner, 20 Dec 2026:
// "make salma able to do a coaching report her self to the reps"). The coaching report only: the
// survey and the appraisal stay the District Manager's, and nobody else gains a pen.
function runTheTrainingManagerWritesCoaching() {
  const tm = viewer("Training Manager", "OF-1");
  assert.equal(canWriteCoachingReportForRep(tm, rep), true, "the Training Manager writes a coaching report for a rep");
  assert.equal(canWriteCoachingReportForRep(tm, otherRep), true, "for any rep in the company, whichever team");
  assert.equal(canFillForRep(tm, rep), false, "she still fills neither the survey nor the appraisal");
  assert.equal(canWriteCoachingReportForRep(tm, dm), false, "the report is about Medical Reps only");
  assert.equal(canWriteCoachingReportForRep(viewer("Training Manager", null), rep), false, "a Training Manager with no HR id writes nothing");
  assert.equal(canWriteCoachingReportForRep(viewer("Training Manager", "R-1"), rep), false, "nobody writes a coaching report about himself");
  assert.equal(canWriteCoachingReportForRep(viewer("District Manager", "D-1"), rep), true, "his own District Manager still writes them");
  assert.equal(canWriteCoachingReportForRep(viewer("District Manager", "D-2"), rep), false, "never another team's District Manager");
  for (const role of ["National Sales Manager", "Regional Manager", "CEO", "SFE Manager", "Super Admin", "Medical Rep"] as const) {
    assert.equal(canWriteCoachingReportForRep(viewer(role, "X-1"), rep), false, `${role} gains no pen from the Training Manager's door`);
  }

  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.match(
    functionBody(service, "async function loadRep("),
    /canWriteCoaching: isActive\(rep\) && canWriteCoachingReportForRep\(access, rep\)/,
    "nobody writes a coaching report for a rep who has left",
  );
  assert.match(
    functionBody(service, "function requireCoachingWriter("),
    /if \(!loaded\.canWriteCoaching \|\| !loaded\.viewerPerson\) \{\s*forbidden\(/,
    "a coaching save is refused unless the viewer writes this rep's reports",
  );
  const coaching = functionBody(service, "async function saveCoaching(");
  assert.match(
    coaching,
    /if \(action !== "save"\) throw new RepDevelopmentError\("Unknown action\."\);\s+const coach = requireCoachingWriter\(loaded\);/,
    "the report itself is saved by whoever writes it",
  );
  assert.match(coaching, /if \(action === "not-held"\) \{\s+const coach = requireFiller\(loaded\);/, "a planned day's reason stays the District Manager's");
  assert.match(coaching, /if \(action === "off-plan-reason"\) \{\s+const coach = requireFiller\(loaded\);/, "the off-plan reason stays the District Manager's");
  assert.match(coaching, /trainingManagerSignedByRepAcknowledgement\(/, "the rep's acknowledgement signs her step on her own report");
  for (const name of ["saveCompetency", "saveAppraisal"]) {
    assert.doesNotMatch(functionBody(service, `async function ${name}(`), /canWriteCoaching|requireCoachingWriter/, `${name} stays the District Manager's`);
  }

  // Her own report names her as its writer, on the form, the tracker and the paper.
  const form = source("../src/components/coaching/rep-development/field-coaching-report-form.tsx");
  assert.match(form, /const byTrainingManager = report \? report\.writtenByTrainingManager : record\.viewer\.role === "Training Manager";/);
  assert.match(form, /<ChainTracker byTrainingManager=\{byTrainingManager\} points=\{chain\} \/>/, "the tracker says who shares and who acknowledges her report");
  assert.match(form, /coachLabel: writerLabel,/, "the printed copy names her as the Training Manager");
}

function runWhoReads() {
  assert.equal(canReadRepAsManager(viewer("District Manager", "D-1"), rep, chain), true, "his own team");
  assert.equal(canReadRepAsManager(viewer("Regional Manager", "RM-1"), rep, chain), true, "the Regional Manager's chain");
  assert.equal(canReadRepAsManager(viewer("National Sales Manager", "N-1"), rep, chain), true, "the National Sales Manager's chain");
  assert.equal(canReadRepAsManager(viewer("National Sales Manager", "N-2"), rep, chain), false, "never outside the chain");
  assert.equal(canReadRepAsManager(viewer("District Manager", "D-2"), rep, chain), false, "never another District Manager's rep");
  assert.equal(
    canReadRepAsManager(viewer("District Manager", "D-2"), rep, chain, true),
    true,
    "a District Manager keeps reading a form he filled after the rep moves team",
  );
  assert.equal(canReadRepAsManager(viewer("District Manager", null), rep, chain), false, "no HR id, no chain");
  for (const role of ["CEO", "SFE Manager", "Training Manager", "Super Admin"] as const) {
    assert.equal(canReadRepAsManager(viewer(role, "X-1"), otherRep, chain), true, `${role} reads the whole company`);
    assert.equal(canOpenRepDevelopmentTeam(viewer(role, "X-1")), true);
  }
  for (const role of ["Medical Rep", "Employee", "Marketing Manager", "Product Manager", "Manager", "HR Operations"] as const) {
    assert.equal(canOpenRepDevelopmentTeam(viewer(role, "R-2")), false, `${role} has no team view`);
    assert.equal(canReadRepAsManager(viewer(role, "R-2"), rep, chain), false, `${role} reads nobody else's forms`);
    assert.equal(
      canReadRepAsManager(viewer(role, "R-2"), rep, chain, true),
      false,
      `${role} reads nobody else's forms, whatever a row says he filled`,
    );
  }
  for (const role of ["Employee", "Marketing Manager", "Product Manager", "Manager", "HR Operations"] as const) {
    assert.equal(canOpenRepDevelopment(viewer(role, "X-1")), false, `${role} has no door into Rep Development`);
  }
}

function runTheRepReadsHisOwn() {
  // MANAGERS FIRST, REPS LATER (owner, 9 Dec 2026: asked who sees it at go-live, he chose "Managers
  // first, reps later"). One switch, and it is CLOSED. Opening it is his word, in the PR that flips it.
  assert.equal(
    REP_DEVELOPMENT_OPEN_TO_REPS,
    false,
    "Rep Development is closed to Medical Reps until the owner says to open it — never flip rollout.ts without his word",
  );
  // THE COACHING DOOR (owner, 13 Dec 2026: "the DM submits it, the rep acknowledges it"): the Field
  // Coaching Report alone is open to the rep while the survey and the appraisal stay closed. The door
  // is one derived constant, never a copy, and the service keeps the other two forms from him.
  assert.equal(REP_DEVELOPMENT_COACHING_OPEN_TO_REPS, true, "the Field Coaching Report is open to the Medical Rep");
  assert.equal(REP_DEVELOPMENT_REP_DOOR_OPEN, REP_DEVELOPMENT_OPEN_TO_REPS || REP_DEVELOPMENT_COACHING_OPEN_TO_REPS);
  assert.equal(
    canOpenRepDevelopment(viewer("Medical Rep", "R-1")),
    REP_DEVELOPMENT_REP_DOOR_OPEN,
    "a Medical Rep's door follows the one derived switch",
  );
  assert.equal(canOpenRepDevelopment(viewer("Medical Rep", "R-1"), false), false, "closed means closed for a Medical Rep");
  assert.equal(canOpenRepDevelopment(viewer("Medical Rep", "R-1"), true), true, "once opened, a Medical Rep opens his own forms");
  assert.equal(canOpenRepDevelopment(viewer("Medical Rep", null), true), false, "a Medical Rep with no HR id has no forms to open");
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager", "Training Manager", "SFE Manager", "CEO", "Super Admin"] as const) {
    assert.equal(canOpenRepDevelopment(viewer(role, "X-1"), false), true, `the switch closes nobody but the Medical Rep — ${role} still opens it`);
  }
  for (const role of ["Employee", "Marketing Manager", "Product Manager", "Manager", "HR Operations"] as const) {
    assert.equal(canOpenRepDevelopment(viewer(role, "X-1"), true), false, `opening it to the reps opens it to nobody else — ${role}`);
  }
  // The three readers of the switch: the matrix, the door, the portal row. None may hold its own copy.
  assert.ok(
    stripComments(source("../src/lib/auth/permissions.ts")).includes(
      'if (role === "Medical Rep") return REP_DEVELOPMENT_REP_DOOR_OPEN ? ["read", "update"] : [];',
    ),
    "the permission matrix empties the Medical Rep's rep_development grant while both doors are closed",
  );
  assert.deepEqual(
    [...(permissionMatrix["Medical Rep"].rep_development ?? [])],
    REP_DEVELOPMENT_REP_DOOR_OPEN ? ["read", "update"] : [],
    "a Medical Rep holds rep_development only through the door, so a closed door answers 403 before the service is asked",
  );
  assert.ok(
    stripComments(source("../src/lib/employee-portal/navigation.ts")).includes("isMedicalRep && REP_DEVELOPMENT_REP_DOOR_OPEN"),
    "the portal row is offered to a Medical Rep only through the switch",
  );
  assert.equal(
    stripComments(source("../src/lib/coaching/rep-development/rollout.ts")).includes("import "),
    false,
    "rollout.ts imports nothing: permissions.ts reads it, and a cycle there breaks every page",
  );
  assert.equal(isRepDevelopmentSubject(viewer("Medical Rep", "r-1"), "R-1"), true, "HR ids match whatever their case");
  assert.equal(isRepDevelopmentSubject(viewer("Medical Rep", "R-2"), "R-1"), false, "never another rep's forms");
  assert.equal(isRepDevelopmentSubject(viewer("CEO", null), "R-1"), false);
  for (const role of ["Medical Rep", "District Manager", "National Sales Manager", "CEO", "Training Manager", "Super Admin"] as const) {
    assert.equal(
      canReadRepAsManager(viewer(role, "R-1"), rep, chain, true),
      false,
      `the rep never reads his own forms as a manager, even as ${role} — his reading is the masked one`,
    );
  }

  // The blind rule: the two halves of the Competency Survey are rated apart.
  assert.deepEqual(
    competencyVisibility({ managerSubmitted: true, selfSubmitted: false, viewerIsRep: true }),
    { showManager: false, showSelf: true },
    "the rep does not see the District Manager's ratings before he hands in his own",
  );
  assert.deepEqual(
    competencyVisibility({ managerSubmitted: false, selfSubmitted: true, viewerIsRep: false }),
    { showManager: true, showSelf: false },
    "the District Manager rates before looking at the self-rating",
  );
  assert.deepEqual(
    competencyVisibility({ managerSubmitted: false, selfSubmitted: false, viewerIsRep: false }),
    { showManager: true, showSelf: false },
  );
  for (const viewerIsRep of [true, false]) {
    assert.deepEqual(
      competencyVisibility({ managerSubmitted: true, selfSubmitted: true, viewerIsRep }),
      { showManager: true, showSelf: true },
      "both sides read both columns once both are handed in",
    );
  }

  // The masking is done on the server, in the service — never by hiding a column in the browser.
  const service = source("../src/lib/coaching/rep-development/service.ts");
  const loadRep = functionBody(service, "async function loadRep(");
  const door = loadRep.indexOf("canOpenRepDevelopment(access)");
  const firstRead = loadRep.indexOf("await ");
  assert.ok(door >= 0 && door < firstRead, "loadRep asks whether the viewer may open Rep Development before it reads anything");
  assert.match(
    loadRep,
    /if \(!isRep\) \{[\s\S]*?canReadRepAsManager\(access, rep,[\s\S]*?forbidden\(/,
    "anyone but the rep himself must pass the manager's read gate",
  );
  assert.match(
    functionBody(service, "function toRecord("),
    /loaded\.reports\.filter\(\(row\) => !isRep \|\| \(Boolean\(row\.shared_at\) && !row\.not_held_reason\)\)/,
    "the rep is sent only the Field Coaching Reports shared with him, and never a planned day that did not take place",
  );
  assert.match(
    service,
    /const hidden = viewer\.isRep && !row\?\.shared_at;\s*const visible = hidden \? null : row;/,
    "an appraisal that is not shared is sent to the rep as nothing at all",
  );
  assert.match(
    service,
    /competencyVisibility\(\{ managerSubmitted, selfSubmitted, viewerIsRep: viewer\.isRep \}\)/,
    "the survey view applies the blind rule to what it returns",
  );
}

function runTheSavePathsAreGated() {
  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.match(
    functionBody(service, "function requireFiller("),
    /if \(!loaded\.canFill \|\| !loaded\.viewerPerson\) \{\s*forbidden\(/,
    "a manager-side save is refused unless the viewer may fill for this rep",
  );
  assert.match(
    functionBody(service, "function requireRep("),
    /if \(!loaded\.isRep\) forbidden\(/,
    "a rep-side save is refused unless the viewer is the rep himself",
  );
  assert.match(
    functionBody(service, "async function loadRep("),
    /canFill: isActive\(rep\) && canFillForRep\(access, rep\)/,
    "nobody fills for a rep who has left",
  );
  for (const name of ["saveCoaching", "saveCompetency", "saveAppraisal"]) {
    const body = functionBody(service, `async function ${name}(`);
    assert.match(body, /requireFiller\(loaded\)/, `${name} gates the District Manager's side`);
    assert.match(body, /requireRep\(loaded\)/, `${name} gates the rep's side`);
  }
  const appraisal = functionBody(service, "async function saveAppraisal(");
  assert.match(appraisal, /if \(!canGiveHrSignOff\(access\)\) forbidden\(/, "the third signature is gated");
  assert.match(
    appraisal,
    /if \(!existing\?\.shared_at\) forbidden\("this appraisal has not been shared with you\."\)/,
    "the rep signs only an appraisal that was shared with him",
  );

  const route = source("../app/api/coaching/rep-development/route.ts");
  assert.match(route, /assertPermission\(access, "rep_development", "read"\)/, "the read route asks the matrix");
  assert.match(route, /assertPermission\(access, "rep_development", "update"\)/, "the save route asks the matrix");
  assert.match(route, /assertSameOriginMutation\(/, "the save route refuses a cross-site post");
}

// ONE FILE TELLS PEOPLE (owner, 9 Dec 2026: reminders on "all three" channels). notify.ts decides who
// is told and on which channel; every other file of the module, the save route included, imports no
// sender, so a new path that reaches a person has to go through that one rule.
function runOnlyOneFileTells() {
  const imports = (path: string) =>
    source(path)
      .split("\n")
      .filter((line) => /^\s*import\b|from\s+["']/.test(line))
      .join("\n");
  const sender = /notification|email|mail|telegram|resend|outbox|bell/i;
  for (const path of [
    "../src/lib/coaching/rep-development/service.ts",
    "../src/lib/coaching/rep-development/access.ts",
    "../src/lib/coaching/rep-development/appraisal-figures.ts",
    "../src/lib/coaching/rep-development/calculations.ts",
    "../src/lib/coaching/rep-development/focus-share.ts",
    "../src/lib/coaching/rep-development/links.ts",
    "../src/lib/coaching/rep-development/next-step.ts",
    "../src/lib/coaching/rep-development/settings.ts",
    "../src/lib/coaching/rep-development/settings-store.ts",
    "../src/lib/coaching/rep-development/waiting.ts",
    "../app/api/coaching/rep-development/route.ts",
    "../app/api/coaching/rep-development/settings/route.ts",
  ]) {
    assert.doesNotMatch(imports(path), sender, `${path} must send nothing itself: who is told is notify.ts's rule`);
  }
  assert.match(imports("../src/lib/coaching/rep-development/notify.ts"), sender, "notify.ts is the one file that reaches a sender");

  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.doesNotMatch(service, /notifyRepDevelopmentEvent|sendRepDevelopmentWeeklyList/, "the service hands back a plain event and tells nobody");
  const route = source("../app/api/coaching/rep-development/route.ts");
  assert.match(
    route,
    /const \{ record, event \} = await saveRepDevelopment\(access, \{[\s\S]*?if \(event\) \{\s*await afterResponse\("rep-development-notice", \(\) => notifyRepDevelopmentEvent\(event\)\);\s*\}/,
    "a save is told about only after it succeeded, and after the reply has gone",
  );
  assert.match(route, /NextResponse\.json\(\{ data: record, /, "the reply carries the record, never the event");
  const save = functionBody(service, "export async function saveRepDevelopment(");
  assert.ok(
    save.indexOf("saveEvent(access, loaded") >= 0 && save.indexOf("saveEvent(access, loaded") < save.indexOf("getRepDevelopmentRecord("),
    "the event is built before the record is read back",
  );
  assert.match(save, /catch \(error\) \{[\s\S]*?return \{ event, record: null \};/, "a read-back that fails keeps the event, so the notice still goes");
  assert.match(
    route,
    /notifyRepDevelopmentEvent\(event\)\);\s*\}\s*if \(!record\) \{\s*return NextResponse\.json\(\{ error: [^}]*\}, \{ status: 500 \}\);/,
    "the notice is handed over first; then a save with no record says it went through and to reload",
  );
  const waiting = functionBody(service, "export async function getRepDevelopmentWaitingList(");
  assert.match(
    waiting,
    /\.from\("rep_performance_appraisals"\)[\s\S]*?\.lt\("review_year", year\)[\s\S]*?\.not\("shared_at", "is", null\)[\s\S]*?\.is\("hr_acknowledged_at", null\)/,
    "the weekly list also reads an earlier year's shared, unsigned appraisal, so 1 January never drops it",
  );
  assert.match(waiting, /detail: `Review year \$\{earlierYear\}`/, "and names the year it is for");
}

// WHO CHANGES THE SETTINGS, AND WHO IS A FILLER ON THE DIRECTORY (owner, 9 Dec 2026: "setting page for
// administrator and OF-0006").
function runSettingsAndTheWeeklyListsPeople() {
  for (const role of phoenixRoles) {
    assert.equal(
      canChangeRepDevelopmentSettings(viewer(role, "X-1")),
      role === "Super Admin" || role === "Training Manager",
      `${role}: only the Training Manager and the Super Admin change the settings`,
    );
  }
  assert.equal(isRepDevelopmentFiller(dm), true, "a District Manager by job title fills");
  assert.equal(isRepDevelopmentFiller(person("D-9", "Something else", null, { positionTitle: "District Sales Manager" })), true, "or by position title");
  for (const other of [rm, nsm, rep]) {
    assert.equal(isRepDevelopmentFiller(other), false, `${other.jobTitle} cannot fill, so the weekly list is never theirs`);
  }

  const service = source("../src/lib/coaching/rep-development/service.ts");
  assert.match(
    functionBody(service, "export async function getRepDevelopmentSettingsView("),
    /^[^\n]*\n\s*if \(!canChangeRepDevelopmentSettings\(access\)\) forbidden\(/,
    "reading the settings is refused first to anybody else",
  );
  const save = functionBody(service, "export async function saveRepDevelopmentSettings(");
  const order = ["assertTestAccountWriteIsDryRun(access)", "canChangeRepDevelopmentSettings(access)", "repDevelopmentSettingsProblems(input)", "writeRepDevelopmentSettings("].map(
    (needle) => save.indexOf(needle),
  );
  assert.ok(order.every((at) => at >= 0), "the save asks the dry run, the gate and the problems, then writes");
  assert.deepEqual([...order].sort((left, right) => left - right), order, "in that order: nothing is written before it is allowed and fits");
  assert.match(save, /if \(problems\.length > 0\) throw new RepDevelopmentError\(/, "a rule that does not fit refuses the whole save");
  assert.match(
    save,
    /Object\.keys\(input\)\.length === 0\) \{\s*throw new RepDevelopmentError\("Nothing to save/,
    "a save with no rules in it is refused, never read as every rule back to its start",
  );
  assert.ok(save.indexOf("Nothing to save") < save.indexOf("writeRepDevelopmentSettings("), "and refused before anything is written");
  assert.match(save, /some\(\(code\) => !offered\.has\(code\)\)/, "a focus product must be one the line really sells");

  const route = source("../app/api/coaching/rep-development/settings/route.ts");
  assert.match(route, /assertPermission\(access, "rep_development", "read"\)/);
  assert.match(route, /assertPermission\(access, "rep_development", "update"\)/);
  assert.match(
    route,
    /export async function PUT\([\s\S]*?const csrfError = assertSameOriginMutation\(request\);\s+if \(csrfError\) return csrfError;\s+const access = /,
    "the save refuses a cross-site request before it reads who is asking",
  );
}

// THE APPRAISAL IS CLOSED TO THE TRAINING MANAGER (owner, 31 Dec 2026). One switch, asked on the server
// before an appraisal is returned or saved; the coaching report, the survey and the board stay open.
function runTheAppraisalIsClosedToTheTrainingManager() {
  const tm = viewer("Training Manager", "T-1");
  assert.equal(
    REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
    false,
    "the appraisal is closed to the Training Manager until the owner says to open it",
  );
  assert.equal(canOpenRepAppraisal(tm), false, "the Training Manager opens no appraisal");
  assert.equal(canOpenRepAppraisal(tm, true), true, "the one switch opens it again");
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager", "SFE Manager", "CEO", "Super Admin", "Medical Rep"] as const) {
    assert.equal(canOpenRepAppraisal(viewer(role, "X-1")), true, `it closes nobody but the Training Manager: ${role}`);
  }
  // Everything else that seat does in Rep Development is as it was.
  assert.equal(canOpenRepDevelopment(tm), true, "the Training Manager still opens Rep Development");
  assert.equal(canReadRepAsManager(tm, otherRep, chain), true, "and reads every rep's coaching reports and survey");
  assert.equal(canWriteCoachingReportForRep(tm, rep), true, "and writes a coaching report for any rep");
  assert.equal(canChangeRepDevelopmentSettings(tm), true, "and keeps the Settings tab");

  const service = source("../src/lib/coaching/rep-development/service.ts");
  const record = functionBody(service, "function toRecord(");
  assert.match(
    record,
    /const canOpenAppraisal = !otherFormsClosed && canOpenRepAppraisal\(access\);\s+const appraisal = canOpenAppraisal \? loaded\.appraisal : null;/,
    "the record carries nothing of an appraisal to a viewer it is closed to",
  );
  assert.match(record, /appraisal: toAppraisalView\(appraisal, /, "and the view is built from that, never from the loaded row");
  assert.match(record, /appraisalClosed: !canOpenAppraisal,/, "nor is its next step shown");
  const workspace = functionBody(service, "export async function getRepDevelopmentWorkspace(");
  assert.match(workspace, /const appraisal = canOpenAppraisal \? \(appraisalByRep\.get\(key\) \?\? null\) : null;/, "the list carries no status and no rating");
  assert.match(workspace, /appraisalClosed: !canOpenAppraisal,/);
  const save = functionBody(service, "export async function saveRepDevelopment(");
  const refused = save.indexOf('if (input.form === "appraisal" && !canOpenRepAppraisal(access)) {');
  assert.ok(refused >= 0 && refused < save.indexOf("await saveAppraisal("), "a save of the appraisal is refused before it is tried");

  // The two rules that only score the appraisal go with it, and a save that does not show them never empties them.
  const settingsView = functionBody(service, "async function buildSettingsView(");
  assert.match(
    settingsView,
    /if \(!canOpenRepAppraisal\(access\)\) \{[\s\S]*?canSetAppraisalRules: false,\s+lines: \[\],\s+settings: \{ \.\.\.row\.settings, focusProducts, pharmacyCallsPerDay \}/,
    "the appraisal's measures are sent blank",
  );
  const settingsSave = functionBody(service, "export async function saveRepDevelopmentSettings(");
  const kept = settingsSave.search(
    /if \(!canOpenRepAppraisal\(access\)\) \{\s+const stored = await readRepDevelopmentSettings\(\);\s+next\.focusProducts = stored\.focusProducts;\s+next\.pharmacyCallsPerDay = stored\.pharmacyCallsPerDay;/,
  );
  assert.ok(kept >= 0 && kept < settingsSave.indexOf("writeRepDevelopmentSettings("), "the stored measures are put back before the write");

  // The screens draw what the server said, and an old address falls back to the coaching report.
  const recordView = source("../src/components/coaching/rep-development/rep-development-record.tsx");
  assert.match(recordView, /repDevelopmentTabOrder\.filter\(\(key\) => key !== "appraisal" \|\| record\.viewer\.canOpenAppraisal\)/, "no tab");
  assert.match(recordView, /const tab: RepDevelopmentTab = tabs\.includes\(askedTab\) \? askedTab : "coaching";/, "and ?tab=appraisal opens the first form");
  const finder = source("../src/components/coaching/rep-development/rep-development-finder.tsx");
  assert.equal((finder.match(/\{appraisalOpen \? \(\s*<(?:FormField label=\{repDevelopmentTabs\.appraisal\}|QuickFilter|td|CardField)/g) ?? []).length, 4, "the filter, the figure, the cell and the card field are all behind it");
  assert.match(finder, /\{appraisalOpen \? <th /, "and so is the column's heading");
}

function runSignOffAndPermissions() {
  assert.equal(canGiveHrSignOff(viewer("Training Manager", "T-1")), false, "nobody signs a paper that is closed to them");
  assert.equal(canGiveHrSignOff(viewer("Training Manager", "T-1"), true), true, "the signature comes back with the appraisal");
  assert.equal(canGiveHrSignOff(viewer("Super Admin", "B-10")), true);
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager", "CEO", "SFE Manager", "Medical Rep", "HR Operations"] as const) {
    assert.equal(canGiveHrSignOff(viewer(role, "X-1")), false, `${role} does not sign for HR / L&D`);
  }

  const expected: Partial<Record<PhoenixRole, string[]>> = {
    CEO: ["read"],
    "District Manager": ["read", "update"],
    "Medical Rep": REP_DEVELOPMENT_REP_DOOR_OPEN ? ["read", "update"] : [],
    // `update` for the second line's acknowledgement of a Field Coaching Report alone (13 Dec 2026).
    "National Sales Manager": ["read", "update"],
    "Regional Manager": ["read", "update"],
    "SFE Manager": ["read"],
    "Super Admin": ["read", "update"],
    "Training Manager": ["read", "update"],
  };
  for (const role of phoenixRoles) {
    const actions = [...(permissionMatrix[role].rep_development ?? [])].sort();
    assert.deepEqual(actions, expected[role] ?? [], `${role}: rep_development must be [${(expected[role] ?? []).join(", ")}]`);
  }
  // The matrix is the coarse gate and the access module the fine one: every role the page opens for
  // holds the key, and nobody holds the key without a door.
  for (const role of phoenixRoles) {
    assert.equal(
      canOpenRepDevelopment(viewer(role, "X-1")),
      (permissionMatrix[role].rep_development ?? []).includes("read"),
      `${role}: the page's door and the matrix must agree`,
    );
  }
}

// WHAT A SIGNATURE CLOSES (code review, 9 Dec 2026). Three holes the first build left open: the
// District Manager could change an appraisal after HR / L&D had signed it; a Field Coaching Report
// already shared with the rep could be saved with every score removed; and two first saves of one
// form at the same moment ended in a 500 for one of them.
function runWhatASignatureCloses() {
  assert.equal(appraisalClosedToManagerBy({ employeeAcknowledged: false, hrSigned: false }), null, "an unsigned appraisal is open to the District Manager");
  assert.equal(
    appraisalClosedToManagerBy({ employeeAcknowledged: false, hrSigned: true }),
    "hr",
    "the HR / L&D signature closes the appraisal to the District Manager, with or without the rep's acknowledgement",
  );
  assert.equal(appraisalClosedToManagerBy({ employeeAcknowledged: true, hrSigned: false }), "employee");
  assert.equal(appraisalClosedToManagerBy({ employeeAcknowledged: true, hrSigned: true }), "employee");

  const service = source("../src/lib/coaching/rep-development/service.ts");
  const appraisal = functionBody(service, "async function saveAppraisal(");
  const gate = appraisal.indexOf("appraisalClosedToManagerBy(");
  const firstManagerWrite = appraisal.indexOf("const write = async");
  assert.ok(gate >= 0 && gate < firstManagerWrite, "saveAppraisal asks who closed the appraisal before any District Manager write");
  assert.match(appraisal, /hrSigned: Boolean\(existing\?\.hr_acknowledged_at\)/, "the save reads the HR / L&D signature off the stored row");
  assert.match(appraisal, /if \(closedBy === "hr"\) \{\s*throw new RepDevelopmentError\(/, "a save after the HR / L&D signature is refused");
  assert.match(
    functionBody(service, "function toAppraisalView("),
    /canEdit:\s*viewer\.canFill &&\s*appraisalClosedToManagerBy\(\{ employeeAcknowledged, hrSigned: Boolean\(row\?\.hr_acknowledged_at\) \}\) === null/,
    "the screen offers no edit once the appraisal is closed, by the same rule the save uses",
  );

  assert.equal(coachingReportLacksAScore({ alreadyShared: false, scored: 0, share: false }), false, "a draft may be saved with nothing rated");
  assert.equal(coachingReportLacksAScore({ alreadyShared: false, scored: 0, share: true }), true, "a report is not shared with nothing rated");
  assert.equal(
    coachingReportLacksAScore({ alreadyShared: true, scored: 0, share: false }),
    true,
    "a report the rep can already read is never saved with every score removed",
  );
  assert.equal(coachingReportLacksAScore({ alreadyShared: true, scored: 1, share: false }), false);
  assert.match(
    functionBody(service, "async function saveCoaching("),
    /coachingReportLacksAScore\(\{ alreadyShared, scored: Object\.keys\(scores\)\.length, share \}\)/,
    "saveCoaching applies the rule to a shared report as well as to the save that shares it",
  );

  for (const name of ["saveCompetency", "saveAppraisal"]) {
    assert.match(
      functionBody(service, `async function ${name}(`),
      /if \(result\.error\?\.code === UNIQUE_VIOLATION\) throw new RepDevelopmentError\(savedAtTheSameMoment, 409\);\s*if \(result\.error\) throw result\.error;/,
      `${name}: a second first save at the same moment is told to open the form again, never a 500`,
    );
  }
  assert.match(service, /const UNIQUE_VIOLATION = "23505";/, "the unique key's own error code");
}

// WHAT THE SURVEY WAITS FOR (code review, 9 Dec 2026, second round). While the reps are closed a
// District Manager who handed in his ratings saw no gaps at all, because the summary waited for a
// self-assessment that could not arrive; a rep could acknowledge the survey before any action was
// agreed; two figure reads at once wrote over each other; and the portal row named a role the
// permission matrix refuses.
function runWhatTheSurveyWaitsFor() {
  const sent = (viewerIsRep: boolean, selfSubmitted: boolean, managerSubmitted: boolean) =>
    competencySummaryVisible({ managerSubmitted, selfSubmitted, viewerIsRep });
  assert.equal(sent(false, false, true), true, "a manager-side reader gets the gaps once the District Manager has handed in");
  assert.equal(sent(false, false, false), false, "nothing to work a gap out from before the District Manager hands in");
  assert.equal(sent(false, true, false), false);
  assert.equal(sent(true, false, true), false, "the rep is never sent the gaps before both halves are in: they give away his manager's ratings");
  assert.equal(sent(true, true, false), false);
  assert.equal(sent(true, true, true), true);
  assert.equal(sent(false, true, true), true);

  assert.equal(repMayAcknowledgeSurvey({ bothHandedIn: true, managerConfirmed: false }), false, "the rep does not acknowledge before his manager confirmed the agreed actions");
  assert.equal(repMayAcknowledgeSurvey({ bothHandedIn: false, managerConfirmed: true }), false);
  assert.equal(repMayAcknowledgeSurvey({ bothHandedIn: true, managerConfirmed: true }), true);

  const service = source("../src/lib/coaching/rep-development/service.ts");
  const view = functionBody(service, "function toSurveyView(");
  assert.match(
    view,
    /summary: competencySummaryVisible\(\{ managerSubmitted, selfSubmitted, viewerIsRep: viewer\.isRep \}\)/,
    "the view sends the summary by the one rule",
  );
  assert.match(
    view,
    /viewer\.isRep\s*\? repMayAcknowledgeSurvey\(\{ bothHandedIn: both, managerConfirmed: Boolean\(row\?\.manager_acknowledged_at\) \}\)/,
    "the screen offers the rep his acknowledgement by the same rule the save uses",
  );
  assert.match(
    functionBody(service, "async function saveCompetency("),
    /if \(!repMayAcknowledgeSurvey\(\{ bothHandedIn: both, managerConfirmed: Boolean\(existing\.manager_acknowledged_at\) \}\)\) \{\s*throw new RepDevelopmentError\(/,
    "a rep's acknowledgement before his manager's is refused on the server",
  );

  const appraisal = functionBody(service, "async function saveAppraisal(");
  const slowRead = appraisal.indexOf("readAppraisalCrmMonth(");
  const fresh = appraisal.indexOf("const latest = await readAppraisal(loaded.rep.hrId, loaded.year);");
  const figuresWrite = appraisal.indexOf("await write({ kpi_figures: stored });");
  assert.ok(
    slowRead >= 0 && slowRead < fresh && fresh < figuresWrite,
    "the stored figures are read again AFTER the slow read and before the write, so two reads at once do not write over each other",
  );
  assert.match(appraisal, /readStoredKpiFigures\(\(latest \?\? existing\)\?\.kpi_figures\)/, "the one new figure is merged into the freshly read ones");

  const navigation = source("../src/config/system-navigation.ts");
  assert.match(
    navigation,
    /const repDevelopmentRepNavigationRoles: readonly PhoenixRole\[\] = REP_DEVELOPMENT_REP_DOOR_OPEN \? \["Medical Rep"\] : \[\];/,
    "the portal row's Medical Rep comes from the one switch",
  );
  assert.match(
    navigation,
    /label: "Rep Development", permissions: \[\{ resource: "rep_development", action: "read" \}\], roles: \[\.\.\.repDevelopmentRepNavigationRoles, "District Manager"/,
    "the row never names the Medical Rep by hand: a role the matrix refuses is not written on a row",
  );
}

export function runRepDevelopmentAccessTests() {
  runWhoFills();
  runTheTrainingManagerWritesCoaching();
  runWhoReads();
  runTheRepReadsHisOwn();
  runTheSavePathsAreGated();
  runOnlyOneFileTells();
  runSettingsAndTheWeeklyListsPeople();
  runTheAppraisalIsClosedToTheTrainingManager();
  runSignOffAndPermissions();
  runWhatASignatureCloses();
  runWhatTheSurveyWaitsFor();
}
