// WHO MAY FILL, READ AND SIGN THE THREE REP DEVELOPMENT FORMS (owner, 9 Dec 2026, OF-0006's
// forms). The permission matrix (`rep_development`) is the coarse gate; these are the fine ones, and
// every route and page calls them after `assertPermission`.
//
//   fill      the District Manager (by role, so an acting District Manager counts) for the Medical
//             Reps who report to his seat: the Field Coaching Report, the DM column of the Competency
//             Survey, and the appraisal. The Medical Rep fills his own Self column, his own comments
//             and his own acknowledgement — nothing else, and nobody else's.
//   read      the District Manager, the Regional Manager and the National Sales Manager for the people
//             in their own chain; the Training Manager, the SFE Manager, the CEO and the Super Admin for
//             the whole company; whoever filled a form keeps reading it after a team move.
//   the rep   reads HIS OWN forms, because all three papers are discussed with him and carry his
//             signature: a Field Coaching Report and an appraisal once the District Manager shares
//             them, and the DM column of the survey only once both sides have handed theirs in.
//   blind     the two halves of the Competency Survey are rated apart — "before looking at the
//             self-rating" — so neither side is sent the other's ratings until both are handed in.
//             The masking is done in the service, on the server, never by hiding a column.
//   HR / L&D  the appraisal's third signature: the Super Admin. It was the Training Manager's too until
//             the owner closed the appraisal to that seat (31 Dec 2026, rollout.ts): the Training Manager
//             reads and signs the other two forms' side and is sent nothing of an appraisal.
//   closed    MANAGERS FIRST, REPS LATER (owner, 9 Dec 2026): until he opens it, a Medical Rep has no
//             door at all — rollout.ts holds the one switch, and the matrix and the portal row read it.
//
// THIS IS NOT THE TEAM COACHING SKILLS SURVEY. That quarterly survey is never shown to the person
// rated (owner and OF-0006, 2026-10-31) and none of its rules or data are touched here.
// Pinned by tests/rep-development-access.test.ts.

import { normalizeHrId, type AccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import type { EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { resolveJobFunctionRole } from "@/lib/employees/job-function";
import { hrIdsMatch } from "@/lib/hr-id";
import {
  REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
  REP_DEVELOPMENT_REP_DOOR_OPEN,
} from "@/lib/coaching/rep-development/rollout";
import {
  isWithinManagerHierarchy,
  reportsToManagerSeat,
  type SeatContinuitySubject,
} from "@/lib/workforce/hierarchy-resolver";

export type RepDevelopmentViewer = Pick<AccessContext, "hrId" | "role">;

export type RepDevelopmentPerson = Pick<
  EmployeeDirectoryRow,
  "hrId" | "jobTitle" | "positionTitle" | "managerHrId" | "pendingManagerReplacementForHrId"
>;

const companyReaders: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>([
  "Super Admin",
  "CEO",
  "SFE Manager",
  "Training Manager",
]);

const chainReaders: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>([
  "District Manager",
  "Regional Manager",
  "National Sales Manager",
]);

const fillerRoles: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["District Manager"]);

const hrSignOffRoles: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["Super Admin", "Training Manager"]);

/** The people these forms are about: Medical Reps. */
export function isRepDevelopmentRep(person: Pick<EmployeeDirectoryRow, "jobTitle" | "positionTitle">): boolean {
  if (resolveJobFunctionRole(person.jobTitle) === "Medical Rep") return true;
  if (resolveJobFunctionRole(person.positionTitle) === "Medical Rep") return true;
  const title = `${person.jobTitle ?? ""} ${person.positionTitle ?? ""}`.toLowerCase();
  return title.includes("medical representative") || title.includes("medical rep");
}

export function isRepDevelopmentSubject(viewer: RepDevelopmentViewer, repHrId: string | null | undefined): boolean {
  return Boolean(viewer.hrId && repHrId && hrIdsMatch(viewer.hrId, repHrId));
}

/** A manager or company reader: someone who opens the team view. */
export function canOpenRepDevelopmentTeam(viewer: RepDevelopmentViewer): boolean {
  return companyReaders.has(viewer.role) || chainReaders.has(viewer.role);
}

/**
 * Anyone the page opens for at all: the team view's readers, and a Medical Rep for his own forms —
 * but only once Rep Development is opened to the reps (owner, 9 Dec 2026: "Managers first, reps
 * later"; the switch is rollout.ts). `openToReps` is a parameter so the test can ask both answers.
 */
export function canOpenRepDevelopment(
  viewer: RepDevelopmentViewer,
  openToReps: boolean = REP_DEVELOPMENT_REP_DOOR_OPEN,
): boolean {
  if (canOpenRepDevelopmentTeam(viewer)) return true;
  return openToReps && viewer.role === "Medical Rep" && Boolean(normalizeHrId(viewer.hrId));
}

/**
 * Who opens the Field coaching board (owner, 13 Dec 2026, part D): the Training Manager, who follows
 * every District Manager's coaching, and the company readers beside her; the Regional and National
 * Sales Managers for their own chain. Not the District Manager — his own list is his board.
 */
export function canOpenFieldCoachingBoard(viewer: RepDevelopmentViewer): boolean {
  return companyReaders.has(viewer.role) || viewer.role === "Regional Manager" || viewer.role === "National Sales Manager";
}

export function canFillRepDevelopment(viewer: RepDevelopmentViewer): boolean {
  return fillerRoles.has(viewer.role) && Boolean(normalizeHrId(viewer.hrId));
}

/**
 * Is this PERSON, read off the directory with no session, someone who fills the forms — a District
 * Manager by job title? The weekly list asks it: a rep whose seat reports to anybody else (a vacant
 * district held by a Regional Manager) is in nobody's list, because that person cannot fill.
 */
export function isRepDevelopmentFiller(person: Pick<EmployeeDirectoryRow, "jobTitle" | "positionTitle">): boolean {
  return fillerRoles.has(resolveJobFunctionRole(person.jobTitle)) || fillerRoles.has(resolveJobFunctionRole(person.positionTitle));
}

/**
 * Who has a list of the Field Coaching Reports he wrote (./my-reports.ts, owner, 28 Dec 2026: "anyone who
 * can submit a coaching report"): the District Manager and the Training Manager, the two
 * `canWriteCoachingReportForRep` ever says yes to.
 */
export function writesFieldCoachingReports(viewer: RepDevelopmentViewer): boolean {
  return canFillRepDevelopment(viewer) || (viewer.role === "Training Manager" && Boolean(normalizeHrId(viewer.hrId)));
}

/**
 * May this viewer be sent anything of a rep's Performance Appraisal? Asked after `canOpenRepDevelopment`:
 * everyone that opens Rep Development, except the Training Manager since the owner closed it to that seat
 * (31 Dec 2026; the switch is rollout.ts). The service asks it before it returns or saves an appraisal,
 * so a hidden tab is never what keeps it closed. `openToTrainingManager` is a parameter so the test can
 * ask both answers. The Medical Rep's own door onto it is REP_DEVELOPMENT_OPEN_TO_REPS.
 */
export function canOpenRepAppraisal(
  viewer: Pick<RepDevelopmentViewer, "role">,
  openToTrainingManager: boolean = REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
): boolean {
  return viewer.role !== "Training Manager" || openToTrainingManager;
}

/** The appraisal's HR / L&D signature: nobody signs a paper that is closed to them. */
export function canGiveHrSignOff(
  viewer: RepDevelopmentViewer,
  openToTrainingManager: boolean = REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
): boolean {
  return hrSignOffRoles.has(viewer.role) && canOpenRepAppraisal(viewer, openToTrainingManager);
}

/**
 * The seats that sign an appraisal for HR / L&D, by the same rule as the signature itself. notify.ts tells
 * whoever holds them when one is shared (owner, 31 Dec 2026: "notify me when an appraisal is waiting for my
 * signature"), so the notice always reaches the person who can act on it.
 */
export function appraisalSignerRoles(
  openToTrainingManager: boolean = REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
): PhoenixRole[] {
  return [...hrSignOffRoles].filter((role) => canGiveHrSignOff({ hrId: null, role }, openToTrainingManager));
}

/**
 * Who changes the rules on the Settings tab — the overdue days, the reminder channels, the focus
 * products and the pharmacy visits a day (owner, 9 Dec 2026: "setting page for administrator and
 * OF-0006"): the Training Manager and the Super Admin, and nobody else reads the tab. The two rules
 * that only score the appraisal are shown to, and saved by, whoever `canOpenRepAppraisal` says yes to.
 */
export function canChangeRepDevelopmentSettings(viewer: RepDevelopmentViewer): boolean {
  return viewer.role === "Super Admin" || viewer.role === "Training Manager";
}

export function buildRepDevelopmentChainIndex(
  directory: readonly RepDevelopmentPerson[],
): ReadonlyMap<string, SeatContinuitySubject> {
  const index = new Map<string, SeatContinuitySubject>();
  for (const person of directory) {
    const key = normalizeHrId(person.hrId);
    if (key) index.set(key, person);
  }
  return index;
}

/** May this viewer fill the District Manager's side of a form for this rep? Never his own. */
export function canFillForRep(viewer: RepDevelopmentViewer, rep: RepDevelopmentPerson): boolean {
  if (isRepDevelopmentSubject(viewer, rep.hrId)) return false;
  if (!canFillRepDevelopment(viewer)) return false;
  if (!isRepDevelopmentRep(rep)) return false;
  const viewerKey = normalizeHrId(viewer.hrId);
  if (!viewerKey) return false;
  return reportsToManagerSeat({ canonicalize: normalizeHrId, employee: rep, viewerCanonicalHrId: viewerKey });
}

/**
 * THE TRAINING MANAGER WRITES HER OWN FIELD COACHING REPORT FOR ANY MEDICAL REP (owner, 20 Dec 2026:
 * "make salma able to do a coaching report her self to the reps"). The Field Coaching Report only:
 * the Competency Survey and the appraisal stay the District Manager's (canFillForRep). Never her own,
 * and never a report the District Manager owes — his debt counts his own reports alone (plan-gate.ts).
 */
export function canWriteCoachingReportForRep(viewer: RepDevelopmentViewer, rep: RepDevelopmentPerson): boolean {
  if (canFillForRep(viewer, rep)) return true;
  if (viewer.role !== "Training Manager" || !normalizeHrId(viewer.hrId)) return false;
  if (isRepDevelopmentSubject(viewer, rep.hrId)) return false;
  return isRepDevelopmentRep(rep);
}

/**
 * May this viewer read this rep's forms as a manager or company reader? `filledByViewer` is true when
 * the viewer filled the form in question — a District Manager keeps reading what he wrote after the
 * rep moves team. The rep's own reading is `isRepDevelopmentSubject`, asked separately.
 */
export function canReadRepAsManager(
  viewer: RepDevelopmentViewer,
  rep: RepDevelopmentPerson,
  chainIndex: ReadonlyMap<string, SeatContinuitySubject>,
  filledByViewer = false,
): boolean {
  if (isRepDevelopmentSubject(viewer, rep.hrId)) return false;
  if (companyReaders.has(viewer.role)) return true;
  if (!chainReaders.has(viewer.role)) return false;
  if (filledByViewer) return true;
  const viewerKey = normalizeHrId(viewer.hrId);
  if (!viewerKey) return false;
  return isWithinManagerHierarchy({
    byCanonicalHrId: chainIndex,
    canonicalize: normalizeHrId,
    employee: rep,
    viewerCanonicalHrId: viewerKey,
  });
}

/**
 * The Competency Survey's blind rule, for one side. A side sees the OTHER side's ratings only once
 * both are handed in. A company or chain reader who is neither side sees what the District Manager
 * sees. PURE — the service applies it to every row it returns.
 */
export function competencyVisibility(input: {
  viewerIsRep: boolean;
  selfSubmitted: boolean;
  managerSubmitted: boolean;
}): { showSelf: boolean; showManager: boolean } {
  const both = input.selfSubmitted && input.managerSubmitted;
  if (input.viewerIsRep) return { showManager: both, showSelf: true };
  return { showManager: true, showSelf: both };
}

/**
 * Whether a viewer is sent the survey's gaps and priorities. A gap is the target minus the DISTRICT
 * MANAGER's rating, so a manager-side reader has everything it needs once the manager has handed
 * in; the rep would read his manager's ratings off the gaps, so he waits for both halves. PURE.
 */
export function competencySummaryVisible(input: {
  viewerIsRep: boolean;
  selfSubmitted: boolean;
  managerSubmitted: boolean;
}): boolean {
  if (input.selfSubmitted && input.managerSubmitted) return true;
  return !input.viewerIsRep && input.managerSubmitted;
}

/**
 * The rep acknowledges the survey only after his District Manager has confirmed the agreed actions:
 * his acknowledgement closes them, so it must never come before they are written. PURE.
 */
export function repMayAcknowledgeSurvey(input: { bothHandedIn: boolean; managerConfirmed: boolean }): boolean {
  return input.bothHandedIn && input.managerConfirmed;
}

/**
 * Who has closed an appraisal to the District Manager, if anyone. The rep's acknowledgement closes
 * it, and so does the HR / L&D signature: nothing a signature covers may change under it. While the
 * reps cannot open Rep Development the HR / L&D signature is the only one that can close it. PURE.
 */
export function appraisalClosedToManagerBy(input: { employeeAcknowledged: boolean; hrSigned: boolean }): "employee" | "hr" | null {
  if (input.employeeAcknowledged) return "employee";
  return input.hrSigned ? "hr" : null;
}

/**
 * A Field Coaching Report the rep can read is never left without a score: the rule holds on the
 * save that shares it AND on every later save of a report that is already shared. PURE.
 */
export function coachingReportLacksAScore(input: { share: boolean; alreadyShared: boolean; scored: number }): boolean {
  return (input.share || input.alreadyShared) && input.scored === 0;
}
