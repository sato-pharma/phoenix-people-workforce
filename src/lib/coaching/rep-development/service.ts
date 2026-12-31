// REP DEVELOPMENT — server side (owner, 9 Dec 2026, OF-0006's three forms). Reads and writes the
// three tables of migration 20261209021611 through the service role, after the caller's route or page
// has passed `assertPermission(access, "rep_development", …)`; every read and write below is then
// narrowed again by ./access.ts. Three things this file holds to:
//   * the Competency Survey's blind rule is applied HERE, on the server: a side is never sent the
//     other side's ratings until both are handed in;
//   * a Medical Rep is sent his own Field Coaching Reports and appraisal only once his District
//     Manager shares them;
//   * this file sends nothing itself. A save returns what just happened (./waiting.ts) and the route
//     hands that to the sender AFTER the reply; the weekly list is read here and sent by its own job.
//     Who is told, and on which channel, is ./notify.ts and the Settings tab (owner, 9 Dec 2026).

import { canAccess, normalizeHrId, resolveNavigationMode, type AccessContext } from "@/lib/auth/permissions";
import { assertTestAccountWriteIsDryRun } from "@/lib/auth/test-dry-run";
import { addDaysIso } from "@/lib/crm/dates";
import { getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdForStorage, hrIdsMatch } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { loadProductNameMap, loadTargetableProducts } from "@/lib/sales/monthly-targets";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { loadManagerPlanHalfDays } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { afterResponse } from "@/lib/http/after-response";
import { coachingBadgeTitle } from "@/lib/badges/open-badges";
import { issueBadge } from "@/lib/badges/issue";
import {
  appraisalClosedToManagerBy,
  buildRepDevelopmentChainIndex,
  canChangeRepDevelopmentSettings,
  canOpenRepAppraisal,
  canFillForRep,
  canGiveHrSignOff,
  canWriteCoachingReportForRep,
  canOpenFieldCoachingBoard,
  coachingReportLacksAScore,
  canOpenRepDevelopment,
  canOpenRepDevelopmentTeam,
  canReadRepAsManager,
  competencySummaryVisible,
  competencyVisibility,
  isRepDevelopmentFiller,
  isRepDevelopmentRep,
  isRepDevelopmentSubject,
  repMayAcknowledgeSurvey,
  writesFieldCoachingReports,
} from "@/lib/coaching/rep-development/access";
import { appraisalCrmMonths, readAppraisalCrmMonth, readAppraisalSales } from "@/lib/coaching/rep-development/appraisal-figures";
import {
  actionPlanFields,
  appraisalCompetencyKeys,
  appraisalEvidenceFromSurvey,
  appraisalFiguresFromStored,
  averageFieldCoachingSummaries,
  buildAppraisalCompetencies,
  buildFollowUp,
  buildAppraisalOverall,
  buildAppraisalResults,
  competencyIds,
  competencyRatingsComplete,
  fieldCoachingSkillKeys,
  idpFields,
  normalizeCompliance,
  normalizeDateOnly,
  normalizeFollowUpItems,
  normalizeNextVisitActions,
  normalizeNotObserved,
  normalizePlanRows,
  normalizeRatings,
  normalizeText,
  normalizeTexts,
  normalizeTrainingManagerActions,
  previousFieldCoachingReport,
  readStoredKpiFigures,
  REP_DEVELOPMENT_FIRST_YEAR,
  repDevelopmentYears,
  sameTrainingManagerActions,
  strengthFields,
  summarizeCompetencySurvey,
  summarizeFieldCoaching,
  type AppraisalCompetencyResult,
  type AppraisalKpiFigure,
  type AppraisalOverall,
  type AppraisalResults,
  type CompetencySummary,
  type ComplianceMap,
  type FieldCoachingFollowUpItem,
  type FieldCoachingSummary,
  type PlanRow,
  type RatingMap,
  type StoredKpiFigures,
  type TextMap,
} from "@/lib/coaching/rep-development/calculations";
import { repDevelopmentModuleLinks, type RepDevelopmentModuleLink } from "@/lib/coaching/rep-development/links";
import {
  repDevelopmentNextStep,
  repDevelopmentSteps,
  type RepDevelopmentNextStep,
  type RepDevelopmentStepFacts,
} from "@/lib/coaching/rep-development/next-step";
import {
  coachingReportShareProblems,
  coachingSecondLineHrId,
  fieldCoachingChainStatus,
  isCoachingSecondLine,
  isTrainingManagerCoachingReport,
  maySecondLineAcknowledge,
  mayTrainingManagerAcknowledge,
  mayWriteTrainingManagerActions,
  trainingManagerSignedByRepAcknowledgement,
  type CoachingChainFacts,
} from "@/lib/coaching/rep-development/coaching-chain";
import {
  boardMonthLabel,
  boardMonths,
  buildFieldCoachingBoard,
  monthBounds,
  parseBoardMonth,
  type BoardReport,
  type FieldCoachingBoardFigures,
} from "@/lib/coaching/rep-development/board";
import {
  FIELD_COACHING_REQUIRED_FROM,
  owedDayLabel,
  owedKindLabel,
  parseFieldCoachingReason,
  type OwedKind,
  type OwedRepDay,
} from "@/lib/coaching/rep-development/plan-gate";
import {
  loadConfirmedRepDaysByManager,
  loadOwedFieldCoachingDays,
  loadOwedFieldCoachingDaysByManager,
} from "@/lib/coaching/rep-development/plan-gate-reader";
import { buildMyCoachingReports, type MyCoachingReports } from "@/lib/coaching/rep-development/my-reports";
import type { OwedFieldCoachingManager } from "@/lib/coaching/rep-development/notify";
import type { FieldCoachingPrefill } from "@/lib/coaching/rep-development/prefill";
import { readFieldCoachingPrefill } from "@/lib/coaching/rep-development/prefill-reader";
import { REP_DEVELOPMENT_COACHING_OPEN_TO_REPS, REP_DEVELOPMENT_OPEN_TO_REPS } from "@/lib/coaching/rep-development/rollout";
import {
  coachingOverdue,
  normalizeRepDevelopmentSettings,
  repDevelopmentLineCode,
  repDevelopmentLines,
  repDevelopmentSettingsDefaults,
  repDevelopmentSettingsProblems,
  type CoachingOverdue,
  type RepDevelopmentLineCode,
  type RepDevelopmentSettings,
} from "@/lib/coaching/rep-development/settings";
import {
  readRepDevelopmentSettings,
  readRepDevelopmentSettingsRow,
  writeRepDevelopmentSettings,
} from "@/lib/coaching/rep-development/settings-store";
import {
  groupRepDevelopmentWaiting,
  type RepDevelopmentSaveEvent,
  type RepDevelopmentSaveEventKind,
  type RepDevelopmentWaitingItem,
  type RepDevelopmentWaitingList,
} from "@/lib/coaching/rep-development/waiting";
import {
  appraisalKpis,
  appraisalPotentials,
  fieldCoachingSections,
  fieldCoachingVisitTypes,
  repDevelopmentStatus,
  type AppraisalKpiKey,
  type AppraisalPotential,
  type FieldCoachingVisitType,
} from "@/lib/coaching/rep-development/vocabulary";

export class RepDevelopmentError extends Error {
  // A plain field, not a constructor parameter property: the test runner strips types only, and a
  // parameter property is code it cannot strip, so this file could not be loaded by a test.
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function forbidden(message: string): never {
  throw new RepDevelopmentError(`Forbidden: ${message}`, 403);
}

export { REP_DEVELOPMENT_FIRST_YEAR, repDevelopmentYears };

const sectionKeys: ReadonlySet<string> = new Set(fieldCoachingSections.map((section) => section.key));
const kpiKeys: ReadonlySet<string> = new Set(appraisalKpis.map((kpi) => kpi.key));

// ─── Rows as the database holds them ──────────────────────────────────────────

type ReportDbRow = {
  id: string;
  rep_hr_id: string;
  coach_hr_id: string;
  /** The writer's role when it was written: "District Manager", or "Training Manager" for her own report. */
  coach_role: string | null;
  visit_date: string;
  visit_type: string;
  territory: string | null;
  line_name: string | null;
  calls_observed: number | null;
  specialties: string | null;
  scores: unknown;
  observations: unknown;
  key_strengths: string | null;
  priority_areas: string | null;
  action_plan: unknown;
  next_visit_date: string | null;
  follow_up_focus: string | null;
  shared_at: string | null;
  rep_comments: string | null;
  rep_acknowledged_at: string | null;
  tm_acknowledged_at: string | null;
  tm_acknowledged_by: string | null;
  second_line_acknowledged_at: string | null;
  second_line_acknowledged_by: string | null;
  /** A planned day with the rep that did not take place: the District Manager's reason, and no scores. */
  not_held_reason: string | null;
  /** The reason he picked for that day (plan-gate.ts FIELD_COACHING_REASONS); not_held_reason holds its words. */
  not_held_reason_code: string | null;
  /** A day the rep confirmed with him that was not in his plan: the reason he picked for the change, and its words. */
  off_plan_reason_code: string | null;
  off_plan_reason: string | null;
  /** The skills marked N/O on purpose (owner, 13 Dec 2026, part A). */
  not_observed: unknown;
  /** The previous visit's agreed actions and how each went (part C). */
  previous_actions_review: unknown;
  /** The Training Manager's action for the next visit, per skill key, and when and by whom it was last sent. */
  tm_actions: unknown;
  tm_actions_at: string | null;
  tm_actions_by: string | null;
  /** The writer's own action / support for the next visit, per skill key (owner, 20 Dec 2026); optional. */
  next_visit_actions: unknown;
  updated_at: string | null;
};

const reportColumns =
  "id,rep_hr_id,coach_hr_id,coach_role,visit_date,visit_type,territory,line_name,calls_observed,specialties,scores,observations,key_strengths,priority_areas,action_plan,next_visit_date,follow_up_focus,shared_at,rep_comments,rep_acknowledged_at,tm_acknowledged_at,tm_acknowledged_by,second_line_acknowledged_at,second_line_acknowledged_by,not_held_reason,not_held_reason_code,off_plan_reason_code,off_plan_reason,updated_at,not_observed,previous_actions_review,tm_actions,tm_actions_at,tm_actions_by,next_visit_actions";

type SurveyDbRow = {
  id: string;
  rep_hr_id: string;
  manager_hr_id: string | null;
  cycle_key: string;
  assessment_date: string | null;
  self_ratings: unknown;
  self_evidence: unknown;
  self_submitted_at: string | null;
  manager_ratings: unknown;
  manager_evidence: unknown;
  manager_submitted_at: string | null;
  development_actions: unknown;
  top_priorities: unknown;
  rep_acknowledged_at: string | null;
  manager_acknowledged_at: string | null;
  updated_at: string | null;
};

const surveyColumns =
  "id,rep_hr_id,manager_hr_id,cycle_key,assessment_date,self_ratings,self_evidence,self_submitted_at,manager_ratings,manager_evidence,manager_submitted_at,development_actions,top_priorities,rep_acknowledged_at,manager_acknowledged_at,updated_at";

type AppraisalDbRow = {
  id: string;
  rep_hr_id: string;
  manager_hr_id: string;
  review_year: number;
  review_date: string | null;
  potential: string | null;
  kpi_figures: unknown;
  kpi_comments: unknown;
  self_ratings: unknown;
  manager_ratings: unknown;
  evidence: unknown;
  compliance: unknown;
  strengths: unknown;
  development_areas: unknown;
  idp: unknown;
  manager_comments: string | null;
  employee_comments: string | null;
  hr_comments: string | null;
  shared_at: string | null;
  manager_acknowledged_at: string | null;
  employee_acknowledged_at: string | null;
  hr_acknowledged_at: string | null;
  hr_acknowledged_by: string | null;
  updated_at: string | null;
};

const appraisalColumns =
  "id,rep_hr_id,manager_hr_id,review_year,review_date,potential,kpi_figures,kpi_comments,self_ratings,manager_ratings,evidence,compliance,strengths,development_areas,idp,manager_comments,employee_comments,hr_comments,shared_at,manager_acknowledged_at,employee_acknowledged_at,hr_acknowledged_at,hr_acknowledged_by,updated_at";

// ─── What a screen is sent ────────────────────────────────────────────────────

export type RepDevelopmentStatusKey = keyof typeof repDevelopmentStatus;

export type RepDevelopmentViewer = {
  name: string | null;
  role: string;
  /** The viewer is the Medical Rep the forms are about. */
  isRep: boolean;
  /** The viewer fills the District Manager's side for this rep. */
  canFill: boolean;
  /** The viewer writes a Field Coaching Report for this rep: his District Manager, or the Training Manager. */
  canWriteCoaching: boolean;
  canHrSignOff: boolean;
  /** False where the appraisal is closed to this viewer (canOpenRepAppraisal): the record then carries nothing of it. */
  canOpenAppraisal: boolean;
  /** False while Rep Development is closed to Medical Reps (rollout.ts): what is shared waits for them. */
  repsCanOpen: boolean;
  /**
   * The coaching door alone (rollout.ts, owner 13 Dec 2026): a Medical Rep reads and acknowledges his
   * Field Coaching Reports while the survey and the appraisal stay closed to him.
   */
  repsCanOpenCoaching: boolean;
};

/**
 * One thing the District Manager still owes for one rep and one day (plan-gate.ts): the report for a day
 * the rep confirmed with him, why he changed his plan for a confirmed day he had not planned, or why he
 * did not go out on a planned day the rep did not confirm.
 */
export type OwedCoachingDayView = {
  date: string;
  /** "Sat 2 Jan" */
  label: string;
  repHrId: string;
  repName: string;
  kind: OwedKind;
  /** The rep confirmed a day that was not in his plan. */
  offPlan: boolean;
  /** What it asks of him, in words. */
  kindLabel: string;
  /** His own draft for that rep and day, when he has started one: the button opens it. */
  draftReportId: string | null;
  /** His shared report for that day — the one the off-plan reason is added to. */
  sharedReportId: string | null;
};

/** A Field Coaching Report waiting for this viewer's acknowledgement. */
export type CoachingAwaitingView = {
  reportId: string;
  repHrId: string;
  repName: string;
  coachName: string;
  visitDate: string;
  waitingFor: "trainingManager" | "secondLine";
};

export type FieldCoachingReportView = {
  id: string;
  coachName: string;
  /** The Training Manager wrote it herself: its writer is named as the Training Manager, its second line is the rep's District Manager. */
  writtenByTrainingManager: boolean;
  visitDate: string;
  visitType: FieldCoachingVisitType;
  territory: string;
  lineName: string;
  callsObserved: number | null;
  specialties: string;
  scores: RatingMap;
  /** The skills marked N/O on purpose; a skill neither scored nor here is not rated yet. */
  notObserved: string[];
  observations: TextMap;
  /** The previous visit's agreed actions as they were agreed, and how each went. Empty on a first report. */
  followUp: FieldCoachingFollowUpItem[];
  keyStrengths: string;
  priorityAreas: string;
  actionPlan: PlanRow[];
  nextVisitDate: string | null;
  followUpFocus: string;
  sharedAt: string | null;
  repComments: string;
  repAcknowledgedAt: string | null;
  /** The writer's own action / support for the next visit, per skill; optional, empty when none is written. */
  nextVisitActions: TextMap;
  /** The Training Manager's action for the next visit, per skill; empty when none is written. */
  tmActions: TextMap;
  tmActionsAt: string | null;
  tmActionsName: string | null;
  /** The Training Manager (or the Super Admin) may write them now. */
  canWriteTmActions: boolean;
  /** The Training Manager's acknowledgement, after the rep's (coaching-chain.ts). */
  tmAcknowledgedAt: string | null;
  tmName: string | null;
  /** The second line's acknowledgement — the District Manager's own manager — after the Training Manager's. */
  secondLineAcknowledgedAt: string | null;
  secondLineName: string | null;
  /** Set when the planned day did not take place: the reason, and the report carries no scores. */
  notHeldReason: string | null;
  /** Set when the rep confirmed a day that was not in his plan: why he changed the plan. */
  offPlanReason: string | null;
  updatedAt: string | null;
  summary: FieldCoachingSummary;
  status: RepDevelopmentStatusKey;
  /** The District Manager who wrote it may change it until the rep acknowledges it. */
  canEdit: boolean;
  /** The rep may comment on and acknowledge a shared report, once. */
  canComment: boolean;
  /** The Training Manager (or the Super Admin) may acknowledge it now. */
  canTmAcknowledge: boolean;
  /** The second line (or the Super Admin) may acknowledge it now. */
  canSecondLineAcknowledge: boolean;
};

export type CompetencySurveyView = {
  exists: boolean;
  cycleKey: string;
  assessmentDate: string | null;
  managerName: string | null;
  /** False while the blind rule hides that side from this viewer; its ratings are then not sent. */
  showSelf: boolean;
  showManager: boolean;
  selfRatings: RatingMap;
  selfEvidence: TextMap;
  selfSubmittedAt: string | null;
  managerRatings: RatingMap;
  managerEvidence: TextMap;
  managerSubmittedAt: string | null;
  developmentActions: TextMap;
  topPriorities: string[];
  repAcknowledgedAt: string | null;
  managerAcknowledgedAt: string | null;
  /** Gaps, priorities and discussion points — only once both sides are handed in. */
  summary: CompetencySummary | null;
  status: RepDevelopmentStatusKey;
  canEditSelf: boolean;
  canEditManager: boolean;
  canAgree: boolean;
  canAcknowledge: boolean;
};

export type AppraisalFigureMonth = { month: string; read: boolean; found: boolean };

export type AppraisalView = {
  exists: boolean;
  /** True for the rep while his District Manager has not shared it: nothing of it is sent. */
  hidden: boolean;
  reviewYear: number;
  reviewDate: string | null;
  managerName: string | null;
  potential: AppraisalPotential | null;
  figures: Partial<Record<AppraisalKpiKey, AppraisalKpiFigure | null>>;
  salesReadAt: string | null;
  figureMonths: AppraisalFigureMonth[];
  kpiComments: TextMap;
  selfRatings: RatingMap;
  managerRatings: RatingMap;
  evidence: TextMap;
  /** What the Competency Survey's District Manager ratings say about each appraisal competency. */
  surveyEvidence: Record<string, number | null>;
  compliance: ComplianceMap;
  strengths: PlanRow[];
  developmentAreas: PlanRow[];
  idp: PlanRow[];
  managerComments: string;
  employeeComments: string;
  hrComments: string;
  sharedAt: string | null;
  managerAcknowledgedAt: string | null;
  employeeAcknowledgedAt: string | null;
  hrAcknowledgedAt: string | null;
  hrAcknowledgedByName: string | null;
  results: AppraisalResults;
  competency: AppraisalCompetencyResult;
  overall: AppraisalOverall;
  status: RepDevelopmentStatusKey;
  canEdit: boolean;
  canSelf: boolean;
  canHr: boolean;
};

export type RepDevelopmentRecord = {
  today: string;
  year: number;
  years: number[];
  viewer: RepDevelopmentViewer;
  rep: {
    hrId: string;
    name: string;
    lineName: string | null;
    territory: string | null;
    districtName: string | null;
    managerName: string | null;
    active: boolean;
  };
  coaching: {
    reports: FieldCoachingReportView[];
    /** The year's reports this viewer may read, averaged — evidence for the survey and the appraisal. */
    yearAverage: ReturnType<typeof averageFieldCoachingSummaries>;
    /**
     * Whether his last field coaching visit is overdue, by the days set in Settings. Always "not
     * overdue" for the rep himself, for a rep who has left and for a year that is not this one.
     */
    overdue: CoachingOverdue;
    /** The days that make a visit overdue; null when the flag is off. */
    overdueDays: number | null;
    /**
     * The days this District Manager planned with this rep in a sent weekly plan and still owes a
     * report for (plan-gate.ts). Empty for everyone but the District Manager who fills for him.
     */
    owedDays: OwedCoachingDayView[];
  };
  competency: CompetencySurveyView;
  appraisal: AppraisalView;
  /** The reps this viewer may read, A to Z, for the record's switcher. Empty for the rep himself. */
  reps: RepDevelopmentRepOption[];
  /** What is to be done next for this rep (next-step.ts). Always null for the rep himself. */
  next: RepDevelopmentNextStep | null;
};

/** One Medical Rep in the record's switcher. */
export type RepDevelopmentRepOption = { hrId: string; name: string; detail: string };

export type RepDevelopmentRepRow = {
  hrId: string;
  name: string;
  lineName: string | null;
  districtName: string | null;
  managerName: string | null;
  canFill: boolean;
  /** The viewer writes a Field Coaching Report for him (canWriteCoachingReportForRep). */
  canWriteCoaching: boolean;
  coaching: {
    count: number;
    lastVisitDate: string | null;
    average: number | null;
    /** His last visit is older than the days set in Settings; never true in a year that is not this one. */
    overdue: boolean;
    /** Days since his last visit in any year; null when he has had none, or the year is not this one. */
    daysSinceVisit: number | null;
  };
  competency: RepDevelopmentStatusKey;
  /** Blank, whatever the rep's own stands at, where the workspace viewer's `canOpenAppraisal` is false. */
  appraisal: { status: RepDevelopmentStatusKey; finalRating: number | null; rating: string | null; provisional: boolean };
  /** What is to be done next for this rep and whose it is (next-step.ts); null when nothing is waiting. */
  next: RepDevelopmentNextStep | null;
  /**
   * His District Manager's Competency Survey ratings once handed in, else null. The Team TNA is worked
   * out from these over the reps that are showing, so it follows the list's filters (teamTnaFor).
   */
  tnaRatings: RatingMap | null;
};

export type RepDevelopmentWorkspace = {
  today: string;
  year: number;
  years: number[];
  viewer: {
    name: string | null;
    role: string;
    isRep: boolean;
    canFill: boolean;
    canWriteCoaching: boolean;
    ownHrId: string | null;
    /** The Training Manager and the Super Admin: they are shown the Settings tab. */
    canChangeSettings: boolean;
    /** The Training Manager and the managers above the District Managers: the Field coaching board tab. */
    canOpenBoard: boolean;
    /** False where the appraisal is closed to this viewer: the list then has no appraisal column at all. */
    canOpenAppraisal: boolean;
  };
  reps: RepDevelopmentRepRow[];
  /** The days without a visit that make a rep overdue; null when the flag is off or the year is not this one. */
  overdueDays: number | null;
  /** A District Manager's planned days with his reps that still owe a Field Coaching Report, oldest first. */
  owed: OwedCoachingDayView[];
  /** The Field Coaching Reports waiting for this viewer's acknowledgement, oldest first. */
  awaitingYou: CoachingAwaitingView[];
};

// ─── People ───────────────────────────────────────────────────────────────────

function findPerson(directory: readonly EmployeeDirectoryRow[], hrId: string | null | undefined) {
  if (!hrId) return null;
  return directory.find((person) => hrIdsMatch(person.hrId, hrId)) ?? null;
}

function personName(person: EmployeeDirectoryRow | null | undefined): string | null {
  return person ? person.displayName || person.fullName : null;
}

/** One key per person for maps and sets; never null, so an unreadable id matches nobody. */
function keyOf(hrId: string | null | undefined): string {
  return normalizeHrId(hrId) ?? "";
}

function isActive(person: EmployeeDirectoryRow): boolean {
  const status = String(person.employmentStatus ?? "active").toLowerCase();
  return status === "active" || status === "on_leave";
}

/** The district a rep belongs to: the District Manager seat's region, else the team's name. */
function districtFor(rep: EmployeeDirectoryRow, manager: EmployeeDirectoryRow | null): string | null {
  return manager?.regionName?.trim() || rep.regionName?.trim() || rep.teamName?.trim() || manager?.teamName?.trim() || null;
}

export function parseRepDevelopmentYear(value: unknown, todayIso: string = currentCairoDateOnlyIso()): number {
  const years = repDevelopmentYears(todayIso);
  const asked = typeof value === "number" ? value : Number(typeof value === "string" ? value : Number.NaN);
  return years.includes(asked) ? asked : (years[years.length - 1] ?? Number(todayIso.slice(0, 4)));
}

// ─── Status ───────────────────────────────────────────────────────────────────

type ChainRow = Pick<
  ReportDbRow,
  "shared_at" | "rep_acknowledged_at" | "tm_acknowledged_at" | "second_line_acknowledged_at" | "not_held_reason"
> &
  Partial<Pick<ReportDbRow, "coach_role">>;

function chainFacts(row: ChainRow): CoachingChainFacts {
  return {
    notHeld: Boolean(row.not_held_reason),
    repAcknowledged: Boolean(row.rep_acknowledged_at),
    secondLineAcknowledged: Boolean(row.second_line_acknowledged_at),
    shared: Boolean(row.shared_at),
    trainingManagerAcknowledged: Boolean(row.tm_acknowledged_at),
    writtenByTrainingManager: isTrainingManagerCoachingReport(row.coach_role),
  };
}

function reportStatus(row: ChainRow): RepDevelopmentStatusKey {
  return fieldCoachingChainStatus(chainFacts(row));
}

/**
 * The report's second line on the directory today (coaching-chain.ts): the writer's own manager, or the
 * rep's own District Manager on a report the Training Manager wrote herself.
 */
function secondLineHrIdOf(
  directory: readonly EmployeeDirectoryRow[],
  row: Pick<ReportDbRow, "coach_hr_id" | "rep_hr_id"> & Partial<Pick<ReportDbRow, "coach_role">>,
): string | null {
  return coachingSecondLineHrId({
    coachManagerHrId: findPerson(directory, row.coach_hr_id)?.managerHrId ?? null,
    coachRole: row.coach_role,
    repManagerHrId: findPerson(directory, row.rep_hr_id)?.managerHrId ?? null,
  });
}

function surveyStatus(row: SurveyDbRow | null): RepDevelopmentStatusKey {
  if (!row) return "notStarted";
  const self = Boolean(row.self_submitted_at);
  const manager = Boolean(row.manager_submitted_at);
  if (self && manager) return row.rep_acknowledged_at && row.manager_acknowledged_at ? "agreed" : "readyToMeet";
  if (self) return "waitingForManager";
  if (manager) return "waitingForRep";
  return "notStarted";
}

function appraisalStatus(row: AppraisalDbRow | null): RepDevelopmentStatusKey {
  if (!row) return "notStarted";
  if (row.employee_acknowledged_at) return "acknowledged";
  return row.shared_at ? "shared" : "draft";
}

/** The report columns the list reads: enough to count, average and tell a draft from a shared report. */
type ListReportRow = Pick<ReportDbRow, "rep_hr_id" | "coach_hr_id" | "visit_date" | "scores" | "shared_at">;

/** Where one rep's three forms stand, as the facts the next-step rule reads. */
function stepFacts(
  reports: ReadonlyArray<Pick<ReportDbRow, "coach_hr_id" | "shared_at">>,
  survey: SurveyDbRow | null,
  appraisal: AppraisalDbRow | null,
  viewerHrId: string | null | undefined,
  overdue: boolean,
): RepDevelopmentStepFacts {
  const drafts = reports.filter((row) => !row.shared_at);
  return {
    appraisal: {
      hrSigned: Boolean(appraisal?.hr_acknowledged_at),
      repAcknowledged: Boolean(appraisal?.employee_acknowledged_at),
      shared: Boolean(appraisal?.shared_at),
      started: Boolean(appraisal),
    },
    coaching: {
      count: reports.length,
      drafts: drafts.length,
      overdue,
      ownDrafts: drafts.filter((row) => hrIdsMatch(row.coach_hr_id, viewerHrId)).length,
    },
    survey: {
      managerConfirmed: Boolean(survey?.manager_acknowledged_at),
      managerHandedIn: Boolean(survey?.manager_submitted_at),
      selfHandedIn: Boolean(survey?.self_submitted_at),
    },
  };
}

// ─── Settings and overdue ─────────────────────────────────────────────────────

/**
 * The rules of the Settings tab for a screen. When the row cannot be read the screen still opens:
 * nothing is flagged overdue by guess and the two measures read as not set. A reminder never uses
 * this — it reads the row itself and sends nothing when it cannot (./notify.ts).
 */
async function settingsForScreen(): Promise<RepDevelopmentSettings> {
  try {
    return await readRepDevelopmentSettings();
  } catch (error) {
    logError("Rep Development settings could not be read; nothing is flagged overdue", {
      error,
      labels: { event: "rep_development_settings_unreadable" },
    });
    return { ...repDevelopmentSettingsDefaults, coachingOverdueDays: null };
  }
}

const notOverdue: CoachingOverdue = { daysSinceVisit: null, overdue: false };

/** Overdue is a fact about TODAY: a year that is not this one carries no flag. */
function overdueFor(
  rep: Pick<EmployeeDirectoryRow, "hireDate">,
  lastVisitDate: string | null,
  year: number,
  today: string,
  settings: RepDevelopmentSettings,
): CoachingOverdue {
  if (String(year) !== today.slice(0, 4)) return notOverdue;
  return coachingOverdue({
    hireDate: rep.hireDate ?? null,
    lastVisitDate,
    overdueDays: settings.coachingOverdueDays,
    todayIso: today,
  });
}

function latestDate(dates: ReadonlyArray<string | null | undefined>): string | null {
  let latest: string | null = null;
  for (const date of dates) if (date && (latest === null || date > latest)) latest = date;
  return latest;
}

// ─── Building what a screen is sent ───────────────────────────────────────────

function toVisitType(value: string | null | undefined): FieldCoachingVisitType {
  return value && value in fieldCoachingVisitTypes ? (value as FieldCoachingVisitType) : "coaching";
}

function toReportView(
  row: ReportDbRow,
  directory: readonly EmployeeDirectoryRow[],
  viewer: { hrId: string | null | undefined; role: string; isRep: boolean; canWriteCoaching: boolean },
): FieldCoachingReportView {
  const scores = normalizeRatings(row.scores, fieldCoachingSkillKeys);
  const acknowledged = Boolean(row.rep_acknowledged_at);
  const facts = chainFacts(row);
  const secondLine = isCoachingSecondLine(viewer, {
    coachHrId: row.coach_hr_id,
    secondLineHrId: secondLineHrIdOf(directory, row),
  });
  const nameOf = (hrId: string | null) => (hrId ? (personName(findPerson(directory, hrId)) ?? "Former employee") : null);
  return {
    actionPlan: normalizePlanRows(row.action_plan, actionPlanFields, 6),
    callsObserved: row.calls_observed,
    canComment: viewer.isRep && facts.shared && !facts.notHeld && !acknowledged,
    canEdit: viewer.canWriteCoaching && !facts.notHeld && !acknowledged && hrIdsMatch(row.coach_hr_id, viewer.hrId),
    writtenByTrainingManager: facts.writtenByTrainingManager === true,
    canSecondLineAcknowledge: !viewer.isRep && maySecondLineAcknowledge(facts, secondLine),
    canTmAcknowledge: !viewer.isRep && mayTrainingManagerAcknowledge(facts, viewer),
    canWriteTmActions: !viewer.isRep && mayWriteTrainingManagerActions(facts, viewer),
    tmActions: normalizeTrainingManagerActions(row.tm_actions),
    tmActionsAt: row.tm_actions_at,
    tmActionsName: nameOf(row.tm_actions_by),
    notHeldReason: row.not_held_reason,
    offPlanReason: row.off_plan_reason,
    secondLineAcknowledgedAt: row.second_line_acknowledged_at,
    secondLineName: nameOf(row.second_line_acknowledged_by),
    tmAcknowledgedAt: row.tm_acknowledged_at,
    tmName: nameOf(row.tm_acknowledged_by),
    coachName: personName(findPerson(directory, row.coach_hr_id)) ?? "Former employee",
    followUp: normalizeFollowUpItems(row.previous_actions_review),
    followUpFocus: row.follow_up_focus ?? "",
    id: row.id,
    keyStrengths: row.key_strengths ?? "",
    lineName: row.line_name ?? "",
    nextVisitActions: normalizeNextVisitActions(row.next_visit_actions),
    nextVisitDate: row.next_visit_date,
    notObserved: normalizeNotObserved(row.not_observed, scores),
    observations: normalizeTexts(row.observations, sectionKeys, 1200),
    priorityAreas: row.priority_areas ?? "",
    repAcknowledgedAt: row.rep_acknowledged_at,
    repComments: row.rep_comments ?? "",
    scores,
    sharedAt: row.shared_at,
    specialties: row.specialties ?? "",
    status: reportStatus(row),
    summary: summarizeFieldCoaching(scores),
    territory: row.territory ?? "",
    updatedAt: row.updated_at,
    visitDate: row.visit_date,
    visitType: toVisitType(row.visit_type),
  };
}

function readTopPriorities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim().slice(0, 200) : ""))
    .filter(Boolean)
    .slice(0, 3);
}

function toSurveyView(
  row: SurveyDbRow | null,
  cycleKey: string,
  directory: readonly EmployeeDirectoryRow[],
  rep: EmployeeDirectoryRow,
  viewer: { isRep: boolean; canFill: boolean },
): CompetencySurveyView {
  const selfSubmitted = Boolean(row?.self_submitted_at);
  const managerSubmitted = Boolean(row?.manager_submitted_at);
  const both = selfSubmitted && managerSubmitted;
  const visibility = competencyVisibility({ managerSubmitted, selfSubmitted, viewerIsRep: viewer.isRep });
  const selfRatings = visibility.showSelf ? normalizeRatings(row?.self_ratings, competencyIds) : {};
  const managerRatings = visibility.showManager ? normalizeRatings(row?.manager_ratings, competencyIds) : {};
  const acknowledgedByViewer = viewer.isRep ? Boolean(row?.rep_acknowledged_at) : Boolean(row?.manager_acknowledged_at);
  return {
    assessmentDate: row?.assessment_date ?? null,
    canAcknowledge:
      !acknowledgedByViewer &&
      (viewer.isRep
        ? repMayAcknowledgeSurvey({ bothHandedIn: both, managerConfirmed: Boolean(row?.manager_acknowledged_at) })
        : both && viewer.canFill),
    canAgree: both && viewer.canFill && !row?.rep_acknowledged_at,
    canEditManager: viewer.canFill && !managerSubmitted,
    canEditSelf: viewer.isRep && !selfSubmitted,
    cycleKey,
    developmentActions: both ? normalizeTexts(row?.development_actions, competencyIds, 600) : {},
    exists: Boolean(row),
    managerAcknowledgedAt: row?.manager_acknowledged_at ?? null,
    managerEvidence: visibility.showManager ? normalizeTexts(row?.manager_evidence, competencyIds, 600) : {},
    managerName: personName(findPerson(directory, row?.manager_hr_id ?? rep.managerHrId)),
    managerRatings,
    managerSubmittedAt: row?.manager_submitted_at ?? null,
    repAcknowledgedAt: row?.rep_acknowledged_at ?? null,
    selfEvidence: visibility.showSelf ? normalizeTexts(row?.self_evidence, competencyIds, 600) : {},
    selfRatings,
    selfSubmittedAt: row?.self_submitted_at ?? null,
    showManager: visibility.showManager,
    showSelf: visibility.showSelf,
    status: surveyStatus(row),
    // The gaps are the target minus the DISTRICT MANAGER's rating; `selfRatings` is already masked above.
    summary: competencySummaryVisible({ managerSubmitted, selfSubmitted, viewerIsRep: viewer.isRep })
      ? summarizeCompetencySurvey(selfRatings, managerRatings)
      : null,
    topPriorities: both ? readTopPriorities(row?.top_priorities) : [],
  };
}

function toAppraisalView(
  row: AppraisalDbRow | null,
  input: {
    year: number;
    today: string;
    directory: readonly EmployeeDirectoryRow[];
    rep: EmployeeDirectoryRow;
    survey: SurveyDbRow | null;
    viewer: { isRep: boolean; canFill: boolean; canHrSignOff: boolean };
  },
): AppraisalView {
  const { viewer } = input;
  // The rep is sent nothing of an appraisal his District Manager has not shared.
  const hidden = viewer.isRep && !row?.shared_at;
  const visible = hidden ? null : row;
  const stored: StoredKpiFigures = readStoredKpiFigures(visible?.kpi_figures);
  const figures = appraisalFiguresFromStored(stored);
  const selfRatings = normalizeRatings(visible?.self_ratings, appraisalCompetencyKeys);
  const managerRatings = normalizeRatings(visible?.manager_ratings, appraisalCompetencyKeys);
  const compliance = normalizeCompliance(visible?.compliance);
  const results = buildAppraisalResults(figures);
  const competency = buildAppraisalCompetencies(selfRatings, managerRatings);
  const surveyDone = Boolean(input.survey?.manager_submitted_at);
  const employeeAcknowledged = Boolean(row?.employee_acknowledged_at);
  const potential = visible?.potential && visible.potential in appraisalPotentials ? (visible.potential as AppraisalPotential) : null;
  return {
    // The rep's acknowledgement closes it to the District Manager, and so does the HR / L&D signature.
    canEdit:
      viewer.canFill &&
      appraisalClosedToManagerBy({ employeeAcknowledged, hrSigned: Boolean(row?.hr_acknowledged_at) }) === null,
    canHr: viewer.canHrSignOff && Boolean(row?.shared_at) && !row?.hr_acknowledged_at,
    canSelf: viewer.isRep && Boolean(row?.shared_at) && !employeeAcknowledged,
    competency,
    compliance,
    developmentAreas: normalizePlanRows(visible?.development_areas, strengthFields, 6),
    employeeAcknowledgedAt: visible?.employee_acknowledged_at ?? null,
    employeeComments: visible?.employee_comments ?? "",
    evidence: normalizeTexts(visible?.evidence, appraisalCompetencyKeys, 600),
    exists: Boolean(visible),
    figureMonths: hidden
      ? []
      : appraisalCrmMonths(input.year, input.today).map((month) => ({
          found: stored.crm[month]?.found ?? false,
          month,
          read: Boolean(stored.crm[month]),
        })),
    figures,
    hidden,
    hrAcknowledgedAt: visible?.hr_acknowledged_at ?? null,
    hrAcknowledgedByName: visible?.hr_acknowledged_by ? personName(findPerson(input.directory, visible.hr_acknowledged_by)) : null,
    hrComments: visible?.hr_comments ?? "",
    idp: normalizePlanRows(visible?.idp, idpFields, 8),
    kpiComments: normalizeTexts(visible?.kpi_comments, kpiKeys, 400),
    managerAcknowledgedAt: visible?.manager_acknowledged_at ?? null,
    managerComments: visible?.manager_comments ?? "",
    managerName: personName(findPerson(input.directory, visible?.manager_hr_id ?? input.rep.managerHrId)),
    managerRatings,
    overall: buildAppraisalOverall(results, competency, compliance),
    potential,
    results,
    reviewDate: visible?.review_date ?? null,
    reviewYear: input.year,
    salesReadAt: stored.sales?.readAt || null,
    selfRatings,
    sharedAt: visible?.shared_at ?? null,
    status: hidden ? "notStarted" : appraisalStatus(row),
    strengths: normalizePlanRows(visible?.strengths, strengthFields, 6),
    // The survey's District Manager ratings are evidence for whoever rates — never sent to the rep
    // before both survey sides are in, which the appraisal's own sharing does not prove.
    surveyEvidence: surveyDone && !viewer.isRep ? appraisalEvidenceFromSurvey(normalizeRatings(input.survey?.manager_ratings, competencyIds)) : {},
  };
}

// ─── Reads ────────────────────────────────────────────────────────────────────

async function readReportsForRep(repHrId: string): Promise<ReportDbRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("rep_field_coaching_reports")
    .select(reportColumns)
    .eq("rep_hr_id", repHrId)
    .order("visit_date", { ascending: false })
    .order("id", { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data ?? []) as ReportDbRow[];
}

async function readSurvey(repHrId: string, cycleKey: string): Promise<SurveyDbRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("rep_competency_surveys")
    .select(surveyColumns)
    .eq("rep_hr_id", repHrId)
    .eq("cycle_key", cycleKey)
    .maybeSingle();
  if (error) throw error;
  return (data as SurveyDbRow | null) ?? null;
}

async function readAppraisal(repHrId: string, year: number): Promise<AppraisalDbRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("rep_performance_appraisals")
    .select(appraisalColumns)
    .eq("rep_hr_id", repHrId)
    .eq("review_year", year)
    .maybeSingle();
  if (error) throw error;
  return (data as AppraisalDbRow | null) ?? null;
}

type LoadedRep = {
  today: string;
  year: number;
  directory: EmployeeDirectoryRow[];
  rep: EmployeeDirectoryRow;
  viewerPerson: EmployeeDirectoryRow | null;
  isRep: boolean;
  canFill: boolean;
  canWriteCoaching: boolean;
  reports: ReportDbRow[];
  survey: SurveyDbRow | null;
  appraisal: AppraisalDbRow | null;
  settings: RepDevelopmentSettings;
};

/** One rep's three forms for a year, after the question "may this viewer read them at all?". */
async function loadRep(access: AccessContext, repHrId: string, yearInput: unknown): Promise<LoadedRep> {
  if (!canOpenRepDevelopment(access)) forbidden(`${access.role} cannot open Rep Development.`);
  const today = currentCairoDateOnlyIso();
  const year = parseRepDevelopmentYear(yearInput, today);
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  const rep = findPerson(directory, repHrId);
  if (!rep || !isRepDevelopmentRep(rep)) throw new RepDevelopmentError("This Medical Representative was not found.", 404);

  const isRep = isRepDevelopmentSubject(access, rep.hrId);
  const [reports, survey, appraisal, settings] = await Promise.all([
    readReportsForRep(rep.hrId),
    readSurvey(rep.hrId, String(year)),
    readAppraisal(rep.hrId, year),
    settingsForScreen(),
  ]);
  if (!isRep) {
    const filledByViewer =
      reports.some((row) => hrIdsMatch(row.coach_hr_id, access.hrId)) ||
      hrIdsMatch(survey?.manager_hr_id, access.hrId) ||
      hrIdsMatch(appraisal?.manager_hr_id, access.hrId);
    if (!canReadRepAsManager(access, rep, buildRepDevelopmentChainIndex(directory), filledByViewer)) {
      forbidden("these forms belong to another team.");
    }
  }
  return {
    appraisal,
    canFill: isActive(rep) && canFillForRep(access, rep),
    canWriteCoaching: isActive(rep) && canWriteCoachingReportForRep(access, rep),
    directory,
    isRep,
    rep,
    reports,
    settings,
    survey,
    today,
    viewerPerson: findPerson(directory, access.hrId),
    year,
  };
}

/** The active Medical Reps this viewer may read as a manager or company reader, A to Z. */
function readableRepOptions(access: AccessContext, directory: readonly EmployeeDirectoryRow[]): RepDevelopmentRepOption[] {
  if (!canOpenRepDevelopmentTeam(access)) return [];
  const chainIndex = buildRepDevelopmentChainIndex(directory);
  return directory
    .filter((person) => isActive(person) && isRepDevelopmentRep(person) && canReadRepAsManager(access, person, chainIndex))
    .map((person) => ({
      detail: [person.lineName, districtFor(person, findPerson(directory, person.managerHrId))].filter(Boolean).join(" · "),
      hrId: person.hrId,
      name: personName(person) ?? "Medical Representative",
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * The related modules this viewer is offered beside Rep Development (links.ts holds the rule). His
 * own grants are asked here; each destination page still asks its own gate.
 */
export async function getRepDevelopmentModuleLinks(
  access: AccessContext,
  options: { repHrId?: string | null } = {},
): Promise<RepDevelopmentModuleLink[]> {
  const [employeeProfile, skillsSurvey, kpis, coaching] = await Promise.all([
    canAccess(access, "employee_profile", "read"),
    canAccess(access, "coaching_skills_survey", "read"),
    canAccess(access, "crm_visits", "read"),
    canAccess(access, "coaching", "read"),
  ]);
  return repDevelopmentModuleLinks({
    grants: { coaching, employeeProfile, kpis, skillsSurvey },
    isRep: !canOpenRepDevelopmentTeam(access) || isRepDevelopmentSubject(access, options.repHrId),
    repHrId: options.repHrId ?? null,
    role: access.role,
    variant: resolveNavigationMode(access) === "employee-portal" ? "portal" : "admin",
  });
}

function toRecord(access: AccessContext, loaded: LoadedRep, owedDays: OwedCoachingDayView[] = []): RepDevelopmentRecord {
  const { rep, directory, isRep, canFill, canWriteCoaching, year, today } = loaded;
  const manager = findPerson(directory, rep.managerHrId);
  const viewer = { canFill, canHrSignOff: canGiveHrSignOff(access), canWriteCoaching, hrId: access.hrId, isRep, role: access.role };
  // The rep reads only the reports shared with him, and never a planned day that did not take place.
  const readable = loaded.reports.filter((row) => !isRep || (Boolean(row.shared_at) && !row.not_held_reason));
  const reports = readable.map((row) => toReportView(row, directory, viewer));
  const yearPrefix = `${year}-`;
  // A visit counts from the day it was made, shared or not, in any year — a day that did not take
  // place is no visit. Nothing is flagged for the rep himself or for a rep who has left.
  const visits = loaded.reports.filter((row) => !row.not_held_reason);
  const overdue =
    isRep || !isActive(rep)
      ? notOverdue
      : overdueFor(rep, latestDate(visits.map((row) => row.visit_date)), year, today, loaded.settings);
  // While Rep Development is closed to reps the coaching door alone may be open: the rep is then
  // sent nothing of his survey or his appraisal.
  const otherFormsClosed = isRep && !REP_DEVELOPMENT_OPEN_TO_REPS;
  const survey = otherFormsClosed ? null : loaded.survey;
  // A viewer the appraisal is closed to is sent nothing of it: not the paper, not its status, not its step.
  const canOpenAppraisal = !otherFormsClosed && canOpenRepAppraisal(access);
  const appraisal = canOpenAppraisal ? loaded.appraisal : null;
  return {
    appraisal: toAppraisalView(appraisal, { directory, rep, survey, today, viewer, year }),
    coaching: {
      overdue,
      overdueDays: isRep ? null : loaded.settings.coachingOverdueDays,
      owedDays: isRep ? [] : owedDays,
      reports,
      yearAverage: averageFieldCoachingSummaries(
        reports
          .filter((report) => report.visitDate.startsWith(yearPrefix) && !report.notHeldReason)
          .map((report) => report.summary),
      ),
    },
    competency: toSurveyView(survey, String(year), directory, rep, viewer),
    // No step for the rep himself, and none for a rep who has left: his forms are kept to read.
    next:
      isRep || !isActive(rep)
        ? null
        : repDevelopmentNextStep(
            stepFacts(
              visits.filter((row) => row.visit_date.startsWith(yearPrefix)),
              loaded.survey,
              loaded.appraisal,
              access.hrId,
              overdue.overdue,
            ),
            { appraisalClosed: !canOpenAppraisal, canFill, canHrSignOff: viewer.canHrSignOff, isRep },
          ),
    rep: {
      active: isActive(rep),
      districtName: districtFor(rep, manager),
      hrId: rep.hrId,
      lineName: rep.lineName ?? null,
      managerName: personName(manager) ?? rep.managerName ?? null,
      name: personName(rep) ?? "Medical Representative",
      territory: rep.areaName ?? null,
    },
    reps: isRep ? [] : readableRepOptions(access, directory),
    today,
    viewer: {
      canFill,
      canHrSignOff: viewer.canHrSignOff,
      canOpenAppraisal,
      canWriteCoaching,
      isRep,
      name: personName(loaded.viewerPerson),
      repsCanOpen: REP_DEVELOPMENT_OPEN_TO_REPS,
      repsCanOpenCoaching: REP_DEVELOPMENT_OPEN_TO_REPS || REP_DEVELOPMENT_COACHING_OPEN_TO_REPS,
      role: access.role,
    },
    year,
    years: repDevelopmentYears(today),
  };
}

/** One Medical Rep's three forms for a year, as this viewer may read them. */
export async function getRepDevelopmentRecord(
  access: AccessContext,
  repHrId: string,
  options: { year?: unknown } = {},
): Promise<RepDevelopmentRecord> {
  const loaded = await loadRep(access, repHrId, options.year);
  return toRecord(access, loaded, await owedDaysForRecord(access, loaded));
}

/**
 * The planned days with this rep that his District Manager still owes a report for. Only for the
 * District Manager who fills for him; a read that fails shows nothing owed rather than closing the
 * record (the weekly plan's own gate reads again, and refuses, when the plan is sent).
 */
async function owedDaysForRecord(access: AccessContext, loaded: LoadedRep): Promise<OwedCoachingDayView[]> {
  if (!loaded.canFill || !loaded.viewerPerson || loaded.isRep) return [];
  try {
    const owed = await loadOwedFieldCoachingDays({ directory: loaded.directory, managerHrId: loaded.viewerPerson.hrId, to: loaded.today });
    return toOwedViews(
      owed.filter((day) => hrIdsMatch(day.repHrId, loaded.rep.hrId)),
      loaded.reports,
      loaded.viewerPerson.hrId,
    );
  } catch (error) {
    logError("The owed Field Coaching Reports could not be read for a record", {
      error,
      labels: { event: "rep_development_owed_unreadable" },
    });
    return [];
  }
}

type DraftLookupRow = Pick<ReportDbRow, "id" | "rep_hr_id" | "coach_hr_id" | "visit_date" | "shared_at" | "not_held_reason">;

function toOwedViews(owed: readonly OwedRepDay[], reports: readonly DraftLookupRow[], coachHrId: string): OwedCoachingDayView[] {
  return owed.map((day) => {
    const theirs = reports.filter(
      (row) => !row.not_held_reason && row.visit_date === day.date && hrIdsMatch(row.rep_hr_id, day.repHrId) && hrIdsMatch(row.coach_hr_id, coachHrId),
    );
    return {
      date: day.date,
      draftReportId: day.kind === "report" ? (theirs.find((row) => !row.shared_at)?.id ?? null) : null,
      kind: day.kind,
      kindLabel: owedKindLabel(day),
      label: owedDayLabel(day.date),
      offPlan: day.offPlan,
      repHrId: day.repHrId,
      repName: day.repName,
      sharedReportId: day.kind === "offPlanReason" ? (theirs.find((row) => row.shared_at)?.id ?? null) : null,
    };
  });
}

type AwaitingRow = ChainRow & Pick<ReportDbRow, "id" | "rep_hr_id" | "coach_hr_id" | "coach_role" | "visit_date">;

/** The Field Coaching Reports waiting for this viewer's acknowledgement: the Training Manager's step, then the second line's. */
async function coachingAwaitingFor(access: AccessContext, directory: readonly EmployeeDirectoryRow[]): Promise<CoachingAwaitingView[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("rep_field_coaching_reports")
    .select("id,rep_hr_id,coach_hr_id,coach_role,visit_date,shared_at,rep_acknowledged_at,tm_acknowledged_at,second_line_acknowledged_at,not_held_reason")
    .not("rep_acknowledged_at", "is", null)
    .is("second_line_acknowledged_at", null)
    .is("not_held_reason", null)
    .order("visit_date", { ascending: true })
    .limit(500);
  if (error) throw error;
  const awaiting: CoachingAwaitingView[] = [];
  for (const row of (data ?? []) as AwaitingRow[]) {
    const facts = chainFacts(row);
    const rep = findPerson(directory, row.rep_hr_id);
    const view = {
      coachName: personName(findPerson(directory, row.coach_hr_id)) ?? "Former employee",
      repHrId: rep?.hrId ?? row.rep_hr_id,
      repName: personName(rep) ?? "Medical Representative",
      reportId: row.id,
      visitDate: row.visit_date,
    };
    const secondLine = isCoachingSecondLine(access, {
      coachHrId: row.coach_hr_id,
      secondLineHrId: secondLineHrIdOf(directory, row),
    });
    if (mayTrainingManagerAcknowledge(facts, access)) awaiting.push({ ...view, waitingFor: "trainingManager" });
    else if (maySecondLineAcknowledge(facts, secondLine)) awaiting.push({ ...view, waitingFor: "secondLine" });
  }
  return awaiting;
}

/** The list a manager or company reader opens: every rep he may read, with where each form stands. */
export async function getRepDevelopmentWorkspace(
  access: AccessContext,
  options: { year?: unknown } = {},
): Promise<RepDevelopmentWorkspace> {
  if (!canOpenRepDevelopment(access)) forbidden(`${access.role} cannot open Rep Development.`);
  const today = currentCairoDateOnlyIso();
  const year = parseRepDevelopmentYear(options.year, today);
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  const viewerPerson = findPerson(directory, access.hrId);
  const canOpenAppraisal = canOpenRepAppraisal(access);
  const base = {
    awaitingYou: [] as CoachingAwaitingView[],
    owed: [] as OwedCoachingDayView[],
    today,
    overdueDays: null as number | null,
    viewer: {
      canChangeSettings: canChangeRepDevelopmentSettings(access),
      canFill: false,
      canWriteCoaching: false,
      canOpenAppraisal,
      canOpenBoard: canOpenFieldCoachingBoard(access),
      isRep: false,
      name: personName(viewerPerson),
      ownHrId: null as string | null,
      role: access.role,
    },
    year,
    years: repDevelopmentYears(today),
  };

  // A Medical Rep has no list: his page is his own record.
  if (!canOpenRepDevelopmentTeam(access)) {
    const own = viewerPerson && isRepDevelopmentRep(viewerPerson) ? viewerPerson.hrId : null;
    return { ...base, reps: [], viewer: { ...base.viewer, isRep: true, ownHrId: own } };
  }

  const chainIndex = buildRepDevelopmentChainIndex(directory);
  const reps = directory.filter(
    (person) => isActive(person) && isRepDevelopmentRep(person) && canReadRepAsManager(access, person, chainIndex),
  );
  const canHrSignOff = canGiveHrSignOff(access);
  const [forms, settings, owed, awaitingYou] = await Promise.all([
    loadYearForms(year, today),
    settingsForScreen(),
    workspaceOwed(access, viewerPerson, directory, today),
    coachingAwaitingFor(access, directory).catch((error: unknown) => {
      logError("The Field Coaching Reports awaiting acknowledgement could not be read", {
        error,
        labels: { event: "rep_development_awaiting_unreadable" },
      });
      return [] as CoachingAwaitingView[];
    }),
  ]);
  const { reportsByRep, surveyByRep, appraisalByRep } = forms;

  const rows: RepDevelopmentRepRow[] = reps
    .map((rep) => {
      const key = keyOf(rep.hrId);
      const manager = findPerson(directory, rep.managerHrId);
      const repReports = reportsByRep.get(key) ?? [];
      const overdue = overdueFor(rep, lastVisitOf(forms, key), year, today, settings);
      const average = averageFieldCoachingSummaries(
        repReports.map((row) => summarizeFieldCoaching(normalizeRatings(row.scores, fieldCoachingSkillKeys))),
      );
      const appraisal = canOpenAppraisal ? (appraisalByRep.get(key) ?? null) : null;
      const survey = surveyByRep.get(key) ?? null;
      const canFill = canFillForRep(access, rep);
      const canWriteCoaching = canWriteCoachingReportForRep(access, rep);
      const overall = appraisal
        ? toAppraisalView(appraisal, {
            directory,
            rep,
            survey: null,
            today,
            viewer: { canFill: false, canHrSignOff: false, isRep: false },
            year,
          }).overall
        : null;
      return {
        appraisal: {
          finalRating: overall?.finalRating ?? null,
          provisional: overall?.provisional ?? false,
          rating: overall?.rating ?? null,
          status: appraisalStatus(appraisal),
        },
        canFill,
        canWriteCoaching,
        coaching: {
          average: average.overallAverage,
          count: repReports.length,
          daysSinceVisit: overdue.daysSinceVisit,
          lastVisitDate: latestDate(repReports.map((row) => row.visit_date)),
          overdue: overdue.overdue,
        },
        competency: surveyStatus(survey),
        districtName: districtFor(rep, manager),
        hrId: rep.hrId,
        lineName: rep.lineName ?? null,
        managerName: personName(manager) ?? rep.managerName ?? null,
        name: personName(rep) ?? "Medical Representative",
        next: repDevelopmentNextStep(stepFacts(repReports, survey, appraisal, access.hrId, overdue.overdue), {
          appraisalClosed: !canOpenAppraisal,
          canFill,
          canHrSignOff,
          isRep: false,
        }),
        tnaRatings: survey?.manager_submitted_at ? normalizeRatings(survey.manager_ratings, competencyIds) : null,
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    ...base,
    awaitingYou,
    overdueDays: String(year) === today.slice(0, 4) ? settings.coachingOverdueDays : null,
    owed,
    reps: rows,
    viewer: { ...base.viewer, canFill: rows.some((row) => row.canFill), canWriteCoaching: rows.some((row) => row.canWriteCoaching) },
  };
}

/** A District Manager's owed days across his reps, with his drafts for them. Nothing for anyone else. */
async function workspaceOwed(
  access: AccessContext,
  viewerPerson: EmployeeDirectoryRow | null,
  directory: readonly EmployeeDirectoryRow[],
  today: string,
): Promise<OwedCoachingDayView[]> {
  if (access.role !== "District Manager" || !viewerPerson) return [];
  try {
    const owed = await loadOwedFieldCoachingDays({ directory, managerHrId: viewerPerson.hrId, to: today });
    if (owed.length === 0) return [];
    const { data, error } = await getSupabaseAdmin()
      .from("rep_field_coaching_reports")
      .select("id,rep_hr_id,coach_hr_id,visit_date,shared_at,not_held_reason")
      .is("not_held_reason", null)
      .in("visit_date", [...new Set(owed.map((day) => day.date))]);
    if (error) throw error;
    return toOwedViews(owed, (data ?? []) as DraftLookupRow[], viewerPerson.hrId);
  } catch (error) {
    logError("The owed Field Coaching Reports could not be read for the list", {
      error,
      labels: { event: "rep_development_owed_unreadable" },
    });
    return [];
  }
}

/**
 * The same owed list for a District Manager's portal home (./home-owed.ts draws it): every report and reason
 * he still owes, with his drafts, oldest first. Empty for anyone else, and for a read that failed (logged by
 * `workspaceOwed`): a landing card never fails the page, and the weekly plan's own gate still refuses the send.
 */
export async function getDistrictManagerOwedCoaching(access: AccessContext): Promise<OwedCoachingDayView[]> {
  if (access.role !== "District Manager" || !canOpenRepDevelopment(access)) return [];
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  return workspaceOwed(access, findPerson(directory, access.hrId), directory, currentCairoDateOnlyIso());
}

/**
 * The Field Coaching Reports shared with this Medical Rep that wait for his acknowledgement, for his portal
 * home (./home-owed.ts draws it; owner, 20 Dec 2026: "Add the rep card"): shared, not yet acknowledged, and
 * not a planned day that did not take place — exactly the reports `saveCoaching`'s "rep-comment" lets him
 * acknowledge. Oldest first. Empty for anyone else, while the reps' door is closed, and for a read that
 * failed (logged): a landing card never fails the page.
 */
export async function getRepCoachingAwaitingAcknowledgement(
  access: AccessContext,
): Promise<Array<{ reportId: string; visitDate: string; coachName: string }>> {
  if (access.role !== "Medical Rep" || !canOpenRepDevelopment(access)) return [];
  const repHrId = hrIdForStorage(access.hrId);
  if (!repHrId) return [];
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("rep_field_coaching_reports")
      .select("id,coach_hr_id,visit_date")
      .eq("rep_hr_id", repHrId)
      .not("shared_at", "is", null)
      .is("rep_acknowledged_at", null)
      .is("not_held_reason", null)
      .order("visit_date", { ascending: true })
      .limit(50);
    if (error) throw error;
    const rows = (data ?? []) as Array<Pick<ReportDbRow, "id" | "coach_hr_id" | "visit_date">>;
    if (rows.length === 0) return [];
    const directory = await getEmployeeDirectoryRows({ includeInactive: true });
    return rows.map((row) => ({
      coachName: personName(findPerson(directory, row.coach_hr_id)) ?? "Former employee",
      reportId: row.id,
      visitDate: row.visit_date,
    }));
  } catch (error) {
    logError("The Field Coaching Reports awaiting a rep could not be read for the rep's home", {
      error,
      labels: { event: "rep_development_rep_awaiting_unreadable" },
    });
    return [];
  }
}

/**
 * The Field Coaching Reports this viewer wrote, in any year, and where each one stands (./my-reports.ts holds
 * the rule), with the days he still owes a report for. For the District Manager and the Training Manager only.
 * A read that fails is thrown, never an empty list: "nothing pending" must be true when the page says it.
 */
export async function getMyCoachingReports(access: AccessContext): Promise<MyCoachingReports> {
  if (!writesFieldCoachingReports(access)) forbidden("this list is for whoever writes Field Coaching Reports.");
  const coachHrId = hrIdForStorage(access.hrId);
  if (!coachHrId) forbidden("your employee record could not be found.");
  const today = currentCairoDateOnlyIso();
  const [directory, rows] = await Promise.all([
    getEmployeeDirectoryRows({ includeInactive: true }),
    fetchAllRows<AwaitingRow>(
      () =>
        getSupabaseAdmin()
          .from("rep_field_coaching_reports")
          .select("id,rep_hr_id,coach_hr_id,coach_role,visit_date,shared_at,rep_acknowledged_at,tm_acknowledged_at,second_line_acknowledged_at,not_held_reason")
          .eq("coach_hr_id", coachHrId)
          .is("not_held_reason", null),
      "id",
    ),
  ]);
  const owedDays = await workspaceOwed(access, findPerson(directory, access.hrId), directory, today);
  return buildMyCoachingReports({
    owedDays,
    reports: rows.map((row) => {
      const rep = findPerson(directory, row.rep_hr_id);
      return {
        repAcknowledgedAt: row.rep_acknowledged_at,
        repHrId: rep?.hrId ?? row.rep_hr_id,
        repName: personName(rep) ?? "Medical Representative",
        reportId: row.id,
        secondLineAcknowledgedAt: row.second_line_acknowledged_at,
        secondLineName: personName(findPerson(directory, secondLineHrIdOf(directory, row))),
        sharedAt: row.shared_at,
        status: fieldCoachingChainStatus(chainFacts(row)),
        trainingManagerAcknowledgedAt: row.tm_acknowledged_at,
        visitDate: String(row.visit_date).slice(0, 10),
      };
    }),
    today,
  });
}

/** One District Manager under a Regional Manager and what he still owes (./home-owed.ts draws it). */
export type RegionOwedManager = {
  managerHrId: string;
  managerName: string;
  /** His owed entries, oldest first: the same list his own home and Rep Development show him. */
  days: OwedRepDay[];
};

/**
 * THE DISTRICT MANAGERS WHO OWE, ON A REGIONAL MANAGER'S PORTAL HOME (owner, 20 Dec 2026: "show Regional
 * Managers which District Managers owe coaching reports"). His District Managers are the Field coaching
 * board's: each active rep he may read in Rep Development, and that rep's own District Manager. What each
 * owes is the list that District Manager's own home shows him, up to today. Returns how many District
 * Managers are in his region, and only those who owe something. Empty for anyone else, and for a read that
 * failed (logged): a landing card never fails the page.
 */
export async function getRegionOwedCoachingByManager(
  access: AccessContext,
): Promise<{ districtManagerCount: number; owing: RegionOwedManager[] }> {
  const none = { districtManagerCount: 0, owing: [] as RegionOwedManager[] };
  if (access.role !== "Regional Manager" || !canOpenFieldCoachingBoard(access)) return none;
  try {
    const directory = await getEmployeeDirectoryRows({ includeInactive: true });
    const chainIndex = buildRepDevelopmentChainIndex(directory);
    const managers = new Map<string, EmployeeDirectoryRow>();
    for (const rep of directory) {
      if (!isActive(rep) || !isRepDevelopmentRep(rep) || !canReadRepAsManager(access, rep, chainIndex)) continue;
      const manager = findPerson(directory, rep.managerHrId);
      if (manager && isActive(manager) && isRepDevelopmentFiller(manager)) managers.set(keyOf(manager.hrId), manager);
    }
    if (managers.size === 0) return none;
    const owedByManager = await loadOwedFieldCoachingDaysByManager({
      directory,
      managerHrIds: [...managers.values()].map((manager) => manager.hrId),
      to: currentCairoDateOnlyIso(),
    });
    const owing: RegionOwedManager[] = [];
    for (const manager of managers.values()) {
      const days = owedByManager.get(canonicalHrIdKey(manager.hrId) ?? "") ?? [];
      if (days.length > 0) owing.push({ days, managerHrId: manager.hrId, managerName: personName(manager) ?? manager.hrId });
    }
    return { districtManagerCount: managers.size, owing };
  } catch (error) {
    logError("The owed Field Coaching Reports could not be read for a Regional Manager's home", {
      error,
      labels: { event: "rep_development_owed_unreadable" },
    });
    return none;
  }
}

/** A year's three forms for every rep, keyed by rep, and each rep's last visit in an earlier year. */
type YearForms = {
  reportsByRep: Map<string, ListReportRow[]>;
  surveyByRep: Map<string, SurveyDbRow>;
  appraisalByRep: Map<string, AppraisalDbRow>;
  /** Read only for this year: overdue is a fact about today. */
  earlierVisitByRep: Map<string, string>;
};

async function loadYearForms(year: number, today: string): Promise<YearForms> {
  const supabase = getSupabaseAdmin();
  const isThisYear = String(year) === today.slice(0, 4);
  const [reportRows, surveyRows, appraisalRows, earlierRows] = await Promise.all([
    fetchAllRows<ListReportRow>(
      () =>
        supabase
          .from("rep_field_coaching_reports")
          .select("rep_hr_id,coach_hr_id,visit_date,scores,shared_at")
          .gte("visit_date", `${year}-01-01`)
          .lte("visit_date", `${year}-12-31`)
          // A planned day that did not take place is no visit: never counted, averaged or dated.
          .is("not_held_reason", null),
      "id",
    ),
    fetchAllRows<SurveyDbRow>(() => supabase.from("rep_competency_surveys").select(surveyColumns).eq("cycle_key", String(year)), "id"),
    fetchAllRows<AppraisalDbRow>(
      () => supabase.from("rep_performance_appraisals").select(appraisalColumns).eq("review_year", year),
      "id",
    ),
    // A rep coached in December is not overdue on 2 January: the visits before this year count too.
    isThisYear
      ? fetchAllRows<Pick<ReportDbRow, "rep_hr_id" | "visit_date">>(
          () =>
            supabase
              .from("rep_field_coaching_reports")
              .select("rep_hr_id,visit_date")
              .lt("visit_date", `${year}-01-01`)
              .is("not_held_reason", null),
          "id",
        )
      : Promise.resolve([]),
  ]);
  const reportsByRep = new Map<string, ListReportRow[]>();
  for (const row of reportRows) {
    const key = keyOf(row.rep_hr_id);
    if (key) reportsByRep.set(key, [...(reportsByRep.get(key) ?? []), row]);
  }
  const earlierVisitByRep = new Map<string, string>();
  for (const row of earlierRows) {
    const key = keyOf(row.rep_hr_id);
    if (key && row.visit_date > (earlierVisitByRep.get(key) ?? "")) earlierVisitByRep.set(key, row.visit_date);
  }
  return {
    appraisalByRep: new Map(appraisalRows.map((row) => [keyOf(row.rep_hr_id), row] as const)),
    earlierVisitByRep,
    reportsByRep,
    surveyByRep: new Map(surveyRows.map((row) => [keyOf(row.rep_hr_id), row] as const)),
  };
}

/** A rep's last field coaching visit in any year the forms were read for. */
function lastVisitOf(forms: YearForms, repKey: string): string | null {
  return latestDate([...(forms.reportsByRep.get(repKey) ?? []).map((row) => row.visit_date), forms.earlierVisitByRep.get(repKey)]);
}

/**
 * Every step waiting on a District Manager or on HR / L&D today, for the weekly list (./notify.ts).
 * A system read with no viewer: each step is worked out as the rep's own District Manager reads it,
 * and a rep whose seat has no District Manager on it is in nobody's list. Reads the Settings row
 * itself and THROWS when it cannot: a reminder is never sent on a guess.
 */
export async function getRepDevelopmentWaitingList(): Promise<RepDevelopmentWaitingList> {
  const today = currentCairoDateOnlyIso();
  const year = parseRepDevelopmentYear(Number(today.slice(0, 4)), today);
  const supabase = getSupabaseAdmin();
  const [directory, settings, forms, earlierUnsigned] = await Promise.all([
    getEmployeeDirectoryRows({ includeInactive: true }),
    readRepDevelopmentSettings(),
    loadYearForms(year, today),
    // An appraisal is often shared around the turn of the year: one shared in an earlier year and not
    // yet signed stays on the HR / L&D list after 1 January, until it is signed.
    fetchAllRows<Pick<AppraisalDbRow, "rep_hr_id" | "review_year">>(
      () =>
        supabase
          .from("rep_performance_appraisals")
          .select("rep_hr_id,review_year")
          .lt("review_year", year)
          .not("shared_at", "is", null)
          .is("hr_acknowledged_at", null),
      "id",
    ),
  ]);
  const earlierUnsignedByRep = new Map<string, number[]>();
  for (const row of earlierUnsigned) {
    const key = keyOf(row.rep_hr_id);
    if (key) earlierUnsignedByRep.set(key, [...(earlierUnsignedByRep.get(key) ?? []), Number(row.review_year)].sort());
  }
  const managerSteps: Array<{ managerHrId: string | null; managerName: string | null; item: RepDevelopmentWaitingItem }> = [];
  const hrSteps: RepDevelopmentWaitingItem[] = [];
  for (const rep of directory) {
    if (!isActive(rep) || !isRepDevelopmentRep(rep)) continue;
    const key = keyOf(rep.hrId);
    const manager = findPerson(directory, rep.managerHrId);
    const filler = manager && isActive(manager) && isRepDevelopmentFiller(manager) ? manager : null;
    const overdue = overdueFor(rep, lastVisitOf(forms, key), year, today, settings);
    const facts = stepFacts(
      forms.reportsByRep.get(key) ?? [],
      forms.surveyByRep.get(key) ?? null,
      forms.appraisalByRep.get(key) ?? null,
      filler?.hrId ?? null,
      overdue.overdue,
    );
    const base = { lineName: rep.lineName ?? null, repHrId: rep.hrId, repName: personName(rep) ?? "Medical Representative" };
    const step = filler ? repDevelopmentNextStep(facts, { canFill: true, canHrSignOff: false, isRep: false }) : null;
    if (filler && step?.mine) {
      const aboutVisit = step.key === "coachAgain" || step.key === "firstCoaching";
      managerSteps.push({
        item: {
          ...base,
          detail: !aboutVisit
            ? null
            : overdue.daysSinceVisit === null
              ? "No visit yet"
              : `Last visit ${overdue.daysSinceVisit} ${overdue.daysSinceVisit === 1 ? "day" : "days"} ago`,
          report: step.report ?? null,
          step: step.label,
          tab: step.tab,
        },
        managerHrId: filler.hrId,
        managerName: personName(filler),
      });
    }
    const sign = repDevelopmentSteps.hrSignAppraisal;
    for (const earlierYear of earlierUnsignedByRep.get(key) ?? []) {
      hrSteps.push({ ...base, detail: `Review year ${earlierYear}`, report: null, step: sign.label, tab: sign.tab });
    }
    if (facts.appraisal.shared && !facts.appraisal.hrSigned) {
      hrSteps.push({ ...base, detail: null, report: null, step: sign.label, tab: sign.tab });
    }
  }
  managerSteps.push(...(await owedWaitingSteps(directory, today)));
  return groupRepDevelopmentWaiting({ hrSteps, managerSteps, today, year });
}

/**
 * THE OWED REPORTS ON THE WEEKLY LIST (owner, 13 Dec 2026, part D): everything owed up to yesterday — a
 * report for a day a rep confirmed, or the reason a planned day did not happen or a day was off the plan
 * (./plan-gate.ts) — on its District Manager's own list, in the gate's own words: their next weekly plan
 * waits for them. One read for every District Manager. A read that fails leaves them off
 * this week's list and says so in the log; the plan's own gate still refuses the send.
 */
async function owedWaitingSteps(
  directory: readonly EmployeeDirectoryRow[],
  today: string,
): Promise<Array<{ managerHrId: string | null; managerName: string | null; item: RepDevelopmentWaitingItem }>> {
  try {
    return (await readOwedFieldCoachingByManager(directory, today)).flatMap(({ manager, days }) =>
      days.map((day) => ({
        item: {
          detail: `${owedDayLabel(day.date)}. Your next weekly plan waits for it.`,
          lineName: day.lineName,
          report: "new",
          repHrId: day.repHrId,
          repName: day.repName,
          step: day.kind === "report" && !day.offPlan ? "Write the Field Coaching Report" : `Field Coaching Report: ${owedKindLabel(day)}`,
          tab: "coaching",
        },
        managerHrId: manager.hrId,
        managerName: personName(manager),
      })),
    );
  } catch (error) {
    logError("The owed Field Coaching Reports could not be read for the weekly list", {
      error,
      labels: { event: "rep_development_owed_unreadable" },
    });
    return [];
  }
}

type OwedFieldCoachingByManager = {
  manager: EmployeeDirectoryRow;
  days: Array<OwedRepDay & { lineName: string | null }>;
};

/** Each active District Manager who owes a report for a day up to yesterday, with those days. Throws when it cannot be read. */
async function readOwedFieldCoachingByManager(
  directory: readonly EmployeeDirectoryRow[],
  today: string,
): Promise<OwedFieldCoachingByManager[]> {
  const fillers = directory.filter((person) => isActive(person) && isRepDevelopmentFiller(person));
  if (fillers.length === 0) return [];
  const owedByManager = await loadOwedFieldCoachingDaysByManager({
    directory,
    managerHrIds: fillers.map((person) => person.hrId),
    to: addDaysIso(today, -1),
  });
  const result: OwedFieldCoachingByManager[] = [];
  for (const manager of fillers) {
    const days = (owedByManager.get(canonicalHrIdKey(manager.hrId) ?? "") ?? []).map((day) => {
      const rep = findPerson(directory, day.repHrId);
      return { ...day, lineName: rep?.lineName ?? null, repHrId: rep?.hrId ?? day.repHrId };
    });
    if (days.length > 0) result.push({ days, manager });
  }
  return result;
}

/**
 * THE MORNING REMINDER'S LIST (owner, 13 Dec 2026, part D): each District Manager who owes something on a
 * Field Coaching Report for a day already past, with the reps, the days and what each needs, for ./notify.ts
 * (`sendFieldCoachingOwedReminders`). Called by the 06:55 Cairo morning job; a read that fails THROWS,
 * so the job records a failed run instead of a quiet morning.
 */
export async function getOwedFieldCoachingForReminders(): Promise<OwedFieldCoachingManager[]> {
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  const owed = await readOwedFieldCoachingByManager(directory, currentCairoDateOnlyIso());
  return owed.map(({ manager, days }) => ({
    days,
    managerHrId: manager.hrId,
  }));
}

// ─── The Field Coaching Report's suggestions (part B) ────────────────────────

/**
 * What Phoenix CRM already knows about one coaching visit: the calls he observed, the specialties
 * visited, and his next planned day with the rep (./prefill.ts). Only for the District Manager who
 * writes this rep's reports — anybody else is refused, so nobody reads another team's visits here.
 */
export async function getFieldCoachingPrefill(access: AccessContext, repHrId: string, visitDateInput: unknown): Promise<FieldCoachingPrefill> {
  if (!canOpenRepDevelopment(access)) forbidden(`${access.role} cannot open Rep Development.`);
  const visitDate = normalizeDateOnly(visitDateInput);
  if (!visitDate) throw new RepDevelopmentError("Choose the date of the visit.");
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  const rep = findPerson(directory, repHrId);
  if (!rep || !isRepDevelopmentRep(rep)) throw new RepDevelopmentError("This Medical Representative was not found.", 404);
  const coach = findPerson(directory, access.hrId);
  if (!coach || !isActive(rep) || !canWriteCoachingReportForRep(access, rep)) {
    forbidden("only the Medical Representative's own District Manager or the Training Manager writes this report.");
  }
  return readFieldCoachingPrefill({ coachHrId: coach.hrId, repHrId: rep.hrId, today: currentCairoDateOnlyIso(), visitDate });
}

// ─── The Field coaching board (part D) ────────────────────────────────────────

export type FieldCoachingBoardView = FieldCoachingBoardFigures & {
  today: string;
  month: string;
  monthLabel: string;
  months: Array<{ value: string; label: string }>;
  lines: string[];
  regions: string[];
  line: string | null;
  region: string | null;
  /** The first day a planned day owes a report (plan-gate.ts): nothing earlier is ever owed. */
  requiredFrom: string;
};

type BoardReportRow = Pick<
  ReportDbRow,
  | "rep_hr_id"
  | "coach_hr_id"
  | "coach_role"
  | "visit_date"
  | "shared_at"
  | "rep_acknowledged_at"
  | "tm_acknowledged_at"
  | "second_line_acknowledged_at"
  | "not_held_reason"
  | "off_plan_reason"
  | "scores"
  | "not_observed"
>;

/**
 * The board for one month, over the reps this viewer may read, narrowed by line and by region
 * (./board.ts holds the rule). Reads the month's reports, and the sent weekly plans of every District
 * Manager in scope in ONE read.
 */
export async function getFieldCoachingBoard(
  access: AccessContext,
  options: { month?: unknown; line?: unknown; region?: unknown } = {},
): Promise<FieldCoachingBoardView> {
  if (!canOpenFieldCoachingBoard(access)) forbidden("the Field coaching board is for the Training Manager and the managers above the District Managers.");
  const today = currentCairoDateOnlyIso();
  const month = parseBoardMonth(options.month, today);
  const { from, to } = monthBounds(month);
  const directory = await getEmployeeDirectoryRows({ includeInactive: true });
  const chainIndex = buildRepDevelopmentChainIndex(directory);
  const readable = directory.filter((person) => isRepDevelopmentRep(person) && canReadRepAsManager(access, person, chainIndex));
  const regionOf = (rep: EmployeeDirectoryRow) => districtFor(rep, findPerson(directory, rep.managerHrId));
  const active = readable.filter(isActive);
  const lines = [...new Set(active.map((rep) => rep.lineName?.trim()).filter((value): value is string => Boolean(value)))].sort();
  const regions = [...new Set(active.map(regionOf).filter((value): value is string => Boolean(value)))].sort();
  const line = typeof options.line === "string" && lines.includes(options.line) ? options.line : null;
  const region = typeof options.region === "string" && regions.includes(options.region) ? options.region : null;
  const scoped = readable.filter((rep) => (!line || rep.lineName?.trim() === line) && (!region || regionOf(rep) === region));
  const scopedKeys = new Set(scoped.map((rep) => keyOf(rep.hrId)));

  const reportRows = await fetchAllRows<BoardReportRow & { id: string }>(
    () =>
      getSupabaseAdmin()
        .from("rep_field_coaching_reports")
        .select("id,rep_hr_id,coach_hr_id,coach_role,visit_date,shared_at,rep_acknowledged_at,tm_acknowledged_at,second_line_acknowledged_at,not_held_reason,off_plan_reason,scores,not_observed")
        .gte("visit_date", from)
        .lte("visit_date", to),
    "id",
  );
  const scopedRows = reportRows.filter((row) => scopedKeys.has(keyOf(row.rep_hr_id)));
  // The Training Manager's own reports (owner, 20 Dec 2026): her row, never judged on a plan.
  const trainingManagerKeys = new Set(
    scopedRows.filter((row) => isTrainingManagerCoachingReport(row.coach_role)).map((row) => keyOf(row.coach_hr_id)),
  );
  const reports: BoardReport[] = scopedRows
    .map((row) => {
      const scores = normalizeRatings(row.scores, fieldCoachingSkillKeys);
      return {
        coachHrId: row.coach_hr_id,
        notHeld: Boolean(row.not_held_reason),
        notObserved: normalizeNotObserved(row.not_observed, scores),
        offPlanAnswered: Boolean(row.off_plan_reason),
        repAcknowledged: Boolean(row.rep_acknowledged_at),
        repHrId: row.rep_hr_id,
        scores,
        secondLineAcknowledged: Boolean(row.second_line_acknowledged_at),
        shared: Boolean(row.shared_at),
        trainingManagerAcknowledged: Boolean(row.tm_acknowledged_at),
        visitDate: String(row.visit_date).slice(0, 10),
      };
    });

  // The District Managers in scope: each active scoped rep's own District Manager, and whoever wrote a report
  // this month — the Training Manager's own reports included, as a row of her own.
  const managerByKey = new Map<string, EmployeeDirectoryRow>();
  for (const rep of scoped.filter(isActive)) {
    const manager = findPerson(directory, rep.managerHrId);
    if (manager && isActive(manager) && isRepDevelopmentFiller(manager)) managerByKey.set(keyOf(manager.hrId), manager);
  }
  for (const report of reports) {
    const coach = findPerson(directory, report.coachHrId);
    if (coach) managerByKey.set(keyOf(coach.hrId), coach);
  }
  const managers = [...managerByKey.values()];
  const isTrainingManagerRow = (hrId: string) => trainingManagerKeys.has(keyOf(hrId));
  // Only a District Manager plans rep-days and owes reports: the Training Manager is not asked for either.
  const managerHrIds = managers.filter((manager) => !isTrainingManagerRow(manager.hrId)).map((manager) => manager.hrId);
  // The days a rep confirmed with his manager (plan-gate-reader.ts): from the first week of 2027, up to today.
  const confirmedFrom = from > FIELD_COACHING_REQUIRED_FROM ? from : FIELD_COACHING_REQUIRED_FROM;
  const confirmedTo = to < today ? to : today;
  const [halves, confirmedByManager] = await Promise.all([
    managerHrIds.length === 0
      ? []
      : loadManagerPlanHalfDays({
          customerCounts: false,
          from,
          isTest: false,
          managerHrIds,
          plannerKinds: ["dm"],
          to,
        }),
    // Asks nothing when there is no manager, or when the month is before 2027 (`to` before `from`).
    loadConfirmedRepDaysByManager({ from: confirmedFrom, managerHrIds, to: confirmedTo }),
  ]);
  const planned = halves
    .filter((half) => half.kind === "with_rep" && half.repHrId && scopedKeys.has(keyOf(half.repHrId)))
    .map((half) => ({ date: half.date, managerHrId: half.managerHrId, repHrId: half.repHrId as string }));
  const confirmed = managers.filter((manager) => !isTrainingManagerRow(manager.hrId)).flatMap((manager) =>
    (confirmedByManager.get(canonicalHrIdKey(manager.hrId) ?? "") ?? [])
      .filter((day) => scopedKeys.has(keyOf(day.repHrId)))
      .map((day) => ({ date: day.date, managerHrId: manager.hrId, repHrId: day.repHrId })),
  );

  const figures = buildFieldCoachingBoard({
    managers: managers.map((manager) =>
      isTrainingManagerRow(manager.hrId)
        ? { detail: "Training Manager · her own reports", hrId: manager.hrId, name: personName(manager) ?? "Training Manager", trainingManager: true }
        : {
            detail: [manager.lineName, manager.regionName?.trim() || manager.teamName?.trim()].filter(Boolean).join(" · "),
            hrId: manager.hrId,
            name: personName(manager) ?? "District Manager",
          },
    ),
    mayWriteFor: (managerHrId, repHrId) => {
      const rep = findPerson(directory, repHrId);
      return Boolean(rep && isActive(rep) && isRepDevelopmentRep(rep) && canFillForRep({ hrId: managerHrId, role: "District Manager" }, rep));
    },
    confirmed,
    nameOf: (repHrId) => personName(findPerson(directory, repHrId)) ?? "A Medical Representative",
    planned,
    reports,
    today,
  });
  return {
    ...figures,
    line,
    lines,
    month,
    monthLabel: boardMonthLabel(month),
    months: boardMonths(today).map((value) => ({ label: boardMonthLabel(value), value })),
    region,
    regions,
    requiredFrom: FIELD_COACHING_REQUIRED_FROM,
    today,
  };
}

// ─── The Settings tab ─────────────────────────────────────────────────────────

export type RepDevelopmentSettingsView = {
  settings: RepDevelopmentSettings;
  /** Null until somebody saves the tab: the rules shown are then the starting ones. */
  updatedAt: string | null;
  updatedByName: string | null;
  /**
   * The viewer sets the appraisal's two measures too, the focus products and the pharmacy visits a day.
   * False where the appraisal is closed to him: both are then sent blank, and a save keeps them as stored.
   */
  canSetAppraisalRules: boolean;
  /** The three lines with the products a focus measure can name, A to Z. Empty without `canSetAppraisalRules`. */
  lines: Array<{ code: RepDevelopmentLineCode; name: string; products: Array<{ code: string; name: string }> }>;
};

async function buildSettingsView(access: AccessContext): Promise<RepDevelopmentSettingsView> {
  if (!canOpenRepAppraisal(access)) {
    const [row, directory] = await Promise.all([readRepDevelopmentSettingsRow(), getEmployeeDirectoryRows({ includeInactive: true })]);
    const { focusProducts, pharmacyCallsPerDay } = repDevelopmentSettingsDefaults;
    return {
      canSetAppraisalRules: false,
      lines: [],
      settings: { ...row.settings, focusProducts, pharmacyCallsPerDay },
      updatedAt: row.updatedAt,
      updatedByName: personName(findPerson(directory, row.updatedBy)),
    };
  }
  const [row, directory, names, lineProducts] = await Promise.all([
    readRepDevelopmentSettingsRow(),
    getEmployeeDirectoryRows({ includeInactive: true }),
    loadProductNameMap(),
    Promise.all(repDevelopmentLines.map((line) => loadTargetableProducts(line.code, null))),
  ]);
  return {
    canSetAppraisalRules: true,
    lines: repDevelopmentLines.map((line, index) => {
      const products = (lineProducts[index] ?? []).map((product) => ({ code: product.productCode, name: product.productName }));
      const listed = new Set(products.map((product) => product.code));
      // A focus product that has since left the line's list is still shown, by name, so it can be taken off.
      for (const code of row.settings.focusProducts[line.code].productCodes) {
        if (!listed.has(code)) products.push({ code, name: names.get(code) ?? "A product no longer on the list" });
      }
      return { code: line.code, name: line.name, products: products.sort((left, right) => left.name.localeCompare(right.name)) };
    }),
    settings: row.settings,
    updatedAt: row.updatedAt,
    updatedByName: personName(findPerson(directory, row.updatedBy)),
  };
}

/** The Settings tab, for the Training Manager and the Super Admin only. */
export async function getRepDevelopmentSettingsView(access: AccessContext): Promise<RepDevelopmentSettingsView> {
  if (!canChangeRepDevelopmentSettings(access)) forbidden("only the Training Manager and the Administrator open the settings.");
  return buildSettingsView(access);
}

/** One save of the Settings tab: the whole set of rules, refused whole when any of it does not fit. */
export async function saveRepDevelopmentSettings(access: AccessContext, input: unknown): Promise<RepDevelopmentSettingsView> {
  await assertTestAccountWriteIsDryRun(access);
  if (!canChangeRepDevelopmentSettings(access)) forbidden("only the Training Manager and the Administrator change the settings.");
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length === 0) {
    throw new RepDevelopmentError("Nothing to save: send the whole set of rules.");
  }
  const problems = repDevelopmentSettingsProblems(input);
  if (problems.length > 0) throw new RepDevelopmentError(problems.join(" "));
  const next = normalizeRepDevelopmentSettings(input);
  // The appraisal's two measures belong to whoever opens the appraisal. A save by anybody else keeps
  // them as they are stored, whatever it sent: a screen that does not show them must never empty them.
  if (!canOpenRepAppraisal(access)) {
    const stored = await readRepDevelopmentSettings();
    next.focusProducts = stored.focusProducts;
    next.pharmacyCallsPerDay = stored.pharmacyCallsPerDay;
  }
  const current = await buildSettingsView(access);
  for (const line of current.lines) {
    const offered = new Set(line.products.map((product) => product.code));
    if (next.focusProducts[line.code].productCodes.some((code) => !offered.has(code))) {
      throw new RepDevelopmentError(`${line.name}: choose the focus products from the list.`);
    }
  }
  await writeRepDevelopmentSettings(next, hrIdForStorage(access.hrId));
  return buildSettingsView(access);
}

// ─── Writes ───────────────────────────────────────────────────────────────────

export type RepDevelopmentSaveInput = {
  form: string;
  action: string;
  repHrId: string;
  year?: unknown;
  payload: Record<string, unknown>;
};

// One survey per rep and year, one appraisal per rep and year (the tables' unique keys). Two first
// saves at the same moment both find no row and both insert; the second is told so, never a 500.
const UNIQUE_VIOLATION = "23505";
const savedAtTheSameMoment = "This form was saved by someone else at the same moment. Open it again, then save.";

function requireFiller(loaded: LoadedRep): EmployeeDirectoryRow {
  if (!loaded.canFill || !loaded.viewerPerson) {
    forbidden("only the Medical Representative's own District Manager fills this.");
  }
  return loaded.viewerPerson;
}

/** The Field Coaching Report's writer: the rep's own District Manager, or the Training Manager (canWriteCoachingReportForRep). */
function requireCoachingWriter(loaded: LoadedRep): EmployeeDirectoryRow {
  if (!loaded.canWriteCoaching || !loaded.viewerPerson) {
    forbidden("only the Medical Representative's own District Manager or the Training Manager writes this report.");
  }
  return loaded.viewerPerson;
}

function requireRep(loaded: LoadedRep) {
  if (!loaded.isRep) forbidden("only the Medical Representative fills this.");
  if (!isActive(loaded.rep)) forbidden("this record is closed.");
}

async function saveCoaching(
  access: AccessContext,
  loaded: LoadedRep,
  action: string,
  payload: Record<string, unknown>,
): Promise<{ kind: RepDevelopmentSaveEventKind; report: string; coachHrId?: string } | null> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const actor = hrIdForStorage(access.hrId);
  const reportId = typeof payload.reportId === "string" && payload.reportId ? payload.reportId : null;
  const existing = reportId ? (loaded.reports.find((row) => row.id === reportId) ?? null) : null;
  if (reportId && !existing) throw new RepDevelopmentError("This report was not found.", 404);
  if (existing?.not_held_reason) {
    throw new RepDevelopmentError("This planned day did not take place. There is nothing on it to change or acknowledge.", 409);
  }

  if (action === "rep-comment") {
    requireRep(loaded);
    if (!existing?.shared_at) forbidden("this report has not been shared with you.");
    if (existing.rep_acknowledged_at) throw new RepDevelopmentError("You have already acknowledged this report.", 409);
    const acknowledge = payload.acknowledge === true;
    // On a report the Training Manager wrote herself, his acknowledgement also signs her step 3 in her
    // name: she wrote it, so the second line — his own District Manager — is next (coaching-chain.ts).
    const signedForTrainingManager = acknowledge
      ? trainingManagerSignedByRepAcknowledgement({ coachHrId: existing.coach_hr_id, coachRole: existing.coach_role })
      : null;
    const { error } = await supabase
      .from("rep_field_coaching_reports")
      .update({
        rep_acknowledged_at: acknowledge ? now : null,
        rep_comments: normalizeText(payload.repComments, 2000) || null,
        ...(signedForTrainingManager && !existing.tm_acknowledged_at
          ? { tm_acknowledged_at: now, tm_acknowledged_by: hrIdForStorage(signedForTrainingManager) }
          : {}),
        updated_at: now,
        updated_by: actor,
      })
      .eq("id", existing.id)
      .is("rep_acknowledged_at", null);
    if (error) throw error;
    // The Training Manager acknowledges next (coaching-chain.ts).
    return acknowledge ? { coachHrId: existing.coach_hr_id, kind: "coachingRepAcknowledged", report: existing.id } : null;
  }

  if (action === "tm-actions") {
    if (!existing) throw new RepDevelopmentError("Choose the report to write on.");
    if (access.role !== "Training Manager" && access.role !== "Super Admin") forbidden("only the Training Manager writes the actions for the next visit.");
    if (isTrainingManagerCoachingReport(existing.coach_role)) {
      throw new RepDevelopmentError("The Training Manager wrote this report. Its agreed actions are in its action plan.", 409);
    }
    if (!mayWriteTrainingManagerActions(chainFacts(existing), access)) {
      throw new RepDevelopmentError(
        existing.tm_acknowledged_at
          ? "The Training Manager has acknowledged this report. Its actions can no longer be changed."
          : "This report has not been shared yet.",
        409,
      );
    }
    const before = normalizeTrainingManagerActions(existing.tm_actions);
    const actions = normalizeTrainingManagerActions(payload.actions);
    if (sameTrainingManagerActions(before, actions)) {
      if (Object.keys(actions).length === 0) throw new RepDevelopmentError("Write an action under at least one skill.");
      return null;
    }
    const { data, error } = await supabase
      .from("rep_field_coaching_reports")
      .update({ tm_actions: actions, tm_actions_at: now, tm_actions_by: actor, updated_at: now, updated_by: actor })
      .eq("id", existing.id)
      .is("tm_acknowledged_at", null)
      .select("id");
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new RepDevelopmentError("The Training Manager has acknowledged this report. Its actions can no longer be changed.", 409);
    }
    // Taking every action back tells nobody: there is nothing to work on.
    return Object.keys(actions).length > 0 ? { coachHrId: existing.coach_hr_id, kind: "coachingActionsSent", report: existing.id } : null;
  }

  if (action === "tm-acknowledge") {
    if (!existing) throw new RepDevelopmentError("Choose the report to acknowledge.");
    if (access.role !== "Training Manager" && access.role !== "Super Admin") forbidden("only the Training Manager acknowledges here.");
    if (isTrainingManagerCoachingReport(existing.coach_role)) {
      throw new RepDevelopmentError("The Training Manager wrote this report. The rep's acknowledgement signs her step.", 409);
    }
    if (!mayTrainingManagerAcknowledge(chainFacts(existing), access)) {
      throw new RepDevelopmentError(
        existing.tm_acknowledged_at
          ? "The Training Manager has already acknowledged this report."
          : "The Medical Representative acknowledges this report first.",
        409,
      );
    }
    const { error } = await supabase
      .from("rep_field_coaching_reports")
      .update({ tm_acknowledged_at: now, tm_acknowledged_by: actor, updated_at: now, updated_by: actor })
      .eq("id", existing.id)
      .is("tm_acknowledged_at", null);
    if (error) throw error;
    // The second line acknowledges next.
    return { coachHrId: existing.coach_hr_id, kind: "coachingTrainingManagerAcknowledged", report: existing.id };
  }

  if (action === "second-line-acknowledge") {
    if (!existing) throw new RepDevelopmentError("Choose the report to acknowledge.");
    const secondLine = isCoachingSecondLine(access, {
      coachHrId: existing.coach_hr_id,
      secondLineHrId: secondLineHrIdOf(loaded.directory, existing),
    });
    if (!secondLine) {
      forbidden(
        isTrainingManagerCoachingReport(existing.coach_role)
          ? "only the Medical Representative's own District Manager acknowledges this report as the second line."
          : "only the District Manager's own manager acknowledges as the second line.",
      );
    }
    if (!maySecondLineAcknowledge(chainFacts(existing), true)) {
      throw new RepDevelopmentError(
        existing.second_line_acknowledged_at
          ? "The second line has already acknowledged this report."
          : "The Training Manager acknowledges this report first.",
        409,
      );
    }
    const { error } = await supabase
      .from("rep_field_coaching_reports")
      .update({ second_line_acknowledged_at: now, second_line_acknowledged_by: actor, updated_at: now, updated_by: actor })
      .eq("id", existing.id)
      .is("second_line_acknowledged_at", null);
    if (error) throw error;
    // The chain is complete (coaching-chain.ts: "completed"), so the coached rep earns the Open Badge
    // "Coaching completed" (owner, 15 Dec 2026). After the reply; one badge per report, never a second.
    await afterResponse("open_badge_coaching_completed", () =>
      issueBadge({ achievement: "coaching-completed", hrId: existing.rep_hr_id, sourceId: existing.id, sourceType: "field_coaching_report", title: coachingBadgeTitle(existing.visit_date) }));
    return null;
  }

  if (action === "not-held") {
    const coach = requireFiller(loaded);
    if (access.role !== "District Manager") forbidden("only the District Manager gives the reason for a planned day that did not happen.");
    const date = normalizeDateOnly(payload.visitDate);
    if (!date) throw new RepDevelopmentError("Choose the planned day.");
    const reason = parseFieldCoachingReason(payload.reasonCode, payload.reason);
    if (!reason.ok) throw new RepDevelopmentError(reason.error);
    const owed = await loadOwedFieldCoachingDays({ directory: loaded.directory, managerHrId: coach.hrId, to: loaded.today });
    if (!owed.some((day) => day.kind === "reason" && day.date === date && hrIdsMatch(day.repHrId, loaded.rep.hrId))) {
      throw new RepDevelopmentError(
        "This day does not need a reason: it is not a planned day with this Medical Representative, or the rep recorded a double visit with you on it.",
        409,
      );
    }
    // His own draft for that day, if he started one, becomes the record of the day; else a new row.
    const draft = loaded.reports.find(
      (row) => !row.shared_at && row.visit_date === date && hrIdsMatch(row.coach_hr_id, coach.hrId),
    );
    const notHeld = {
      action_plan: [],
      not_held_reason: reason.text,
      not_held_reason_code: reason.code,
      observations: {},
      scores: {},
      shared_at: now,
      updated_at: now,
      updated_by: actor,
      visit_date: date,
    };
    const result = draft
      ? await supabase.from("rep_field_coaching_reports").update(notHeld).eq("id", draft.id)
      : await supabase.from("rep_field_coaching_reports").insert({
          ...notHeld,
          coach_hr_id: coach.hrId,
          coach_role: access.role,
          created_by: actor,
          line_name: loaded.rep.lineName ?? null,
          rep_hr_id: loaded.rep.hrId,
          territory: loaded.rep.areaName ?? null,
          visit_type: "coaching",
        });
    if (result.error) throw result.error;
    return null;
  }

  if (action === "off-plan-reason") {
    const coach = requireFiller(loaded);
    if (access.role !== "District Manager") forbidden("only the District Manager gives the reason a day was not in the plan.");
    if (!existing?.shared_at) throw new RepDevelopmentError("Choose the shared report.");
    if (!hrIdsMatch(existing.coach_hr_id, coach.hrId)) forbidden("another District Manager wrote this report.");
    const reason = parseFieldCoachingReason(payload.reasonCode, payload.reason);
    if (!reason.ok) throw new RepDevelopmentError(reason.error);
    const owed = await loadOwedFieldCoachingDays({ directory: loaded.directory, managerHrId: coach.hrId, to: loaded.today });
    if (!owed.some((day) => day.kind === "offPlanReason" && day.date === existing.visit_date && hrIdsMatch(day.repHrId, loaded.rep.hrId))) {
      throw new RepDevelopmentError("This day was in your plan, or its reason is already given.", 409);
    }
    const { error } = await supabase
      .from("rep_field_coaching_reports")
      .update({ off_plan_reason: reason.text, off_plan_reason_code: reason.code, updated_at: now, updated_by: actor })
      .eq("id", existing.id)
      .is("off_plan_reason", null);
    if (error) throw error;
    return null;
  }

  if (action !== "save") throw new RepDevelopmentError("Unknown action.");
  const coach = requireCoachingWriter(loaded);
  if (existing) {
    if (!hrIdsMatch(existing.coach_hr_id, coach.hrId)) forbidden("someone else wrote this report.");
    if (existing.rep_acknowledged_at) {
      throw new RepDevelopmentError("The Medical Representative has acknowledged this report. It can no longer be changed.", 409);
    }
  }
  const visitDate = normalizeDateOnly(payload.visitDate);
  if (!visitDate) throw new RepDevelopmentError("Enter the date of the visit.");
  if (visitDate > loaded.today) throw new RepDevelopmentError("The date of the visit cannot be in the future.");
  const nextVisitDate = normalizeDateOnly(payload.nextVisitDate);
  const scores = normalizeRatings(payload.scores, fieldCoachingSkillKeys);
  const notObserved = normalizeNotObserved(payload.notObserved, scores);
  const observations = normalizeTexts(payload.observations, sectionKeys, 1200);
  const actionPlan = normalizePlanRows(payload.actionPlan, actionPlanFields, 6);
  const keyStrengths = normalizeText(payload.keyStrengths, 2000);
  const priorityAreas = normalizeText(payload.priorityAreas, 2000);
  // The actions this visit follows up come from the previous report itself; the screen sends only the marks.
  const previous = previousFieldCoachingReport(
    loaded.reports.map((entry) => ({ entry, id: entry.id, notHeld: Boolean(entry.not_held_reason), shared: Boolean(entry.shared_at), visitDate: entry.visit_date })),
    { excludeId: existing?.id ?? null, visitDate },
  );
  const followUp = buildFollowUp(previous ? normalizePlanRows(previous.entry.action_plan, actionPlanFields, 6) : [], payload.followUp);
  const share = payload.share === true;
  const alreadyShared = Boolean(existing?.shared_at);
  if (share && !alreadyShared) {
    // Part A: the first share is where the report must be whole (coaching-chain.ts).
    const problems = coachingReportShareProblems({
      actionPlan,
      followUp,
      keyStrengths,
      nextVisitDate,
      notObserved,
      observations,
      priorityAreas,
      scores,
      visitDate,
    });
    if (problems.length > 0) {
      throw new RepDevelopmentError(`Before you share the report: ${problems.map((problem) => problem.message).join(" ")}`);
    }
  }
  if (coachingReportLacksAScore({ alreadyShared, scored: Object.keys(scores).length, share })) {
    throw new RepDevelopmentError(
      alreadyShared ? "This report is shared. Keep at least one skill rated." : "Rate at least one skill before sharing the report.",
    );
  }
  // A day the rep confirmed that was not in his plan: sharing its report needs the reason he changed the
  // plan (owner, 14 Dec 2026). A reason sent with a draft is kept; an invalid one is refused.
  const offPlanPicked = payload.offPlanReasonCode ? parseFieldCoachingReason(payload.offPlanReasonCode, payload.offPlanReason) : null;
  if (offPlanPicked && !offPlanPicked.ok) throw new RepDevelopmentError(offPlanPicked.error);
  const offPlanReason = offPlanPicked?.ok ? offPlanPicked : null;
  if (share && !alreadyShared && !offPlanReason && !existing?.off_plan_reason && access.role === "District Manager") {
    const owed = await loadOwedFieldCoachingDays({ directory: loaded.directory, managerHrId: coach.hrId, to: loaded.today });
    if (owed.some((day) => day.offPlan && day.date === visitDate && hrIdsMatch(day.repHrId, loaded.rep.hrId))) {
      throw new RepDevelopmentError("This day was not in your plan. Choose why you changed it before you share the report.");
    }
  }
  const calls = typeof payload.callsObserved === "number" ? payload.callsObserved : Number.NaN;
  const callsObserved = Number.isInteger(calls) && calls >= 0 && calls <= 60 ? calls : null;
  const visitType = toVisitType(typeof payload.visitType === "string" ? payload.visitType : null);

  const row = {
    action_plan: actionPlan,
    calls_observed: callsObserved,
    follow_up_focus: normalizeText(payload.followUpFocus, 600) || null,
    key_strengths: keyStrengths || null,
    line_name: loaded.rep.lineName ?? null,
    next_visit_date: nextVisitDate,
    // Written only when the screen sent it, so a tab opened before this box existed never erases one.
    ...(payload.nextVisitActions !== undefined ? { next_visit_actions: normalizeNextVisitActions(payload.nextVisitActions) } : {}),
    not_observed: notObserved,
    observations,
    ...(offPlanReason ? { off_plan_reason: offPlanReason.text, off_plan_reason_code: offPlanReason.code } : {}),
    previous_actions_review: followUp,
    priority_areas: priorityAreas || null,
    scores,
    shared_at: existing?.shared_at ?? (share ? now : null),
    specialties: normalizeText(payload.specialties, 300) || null,
    territory: normalizeText(payload.territory, 200) || loaded.rep.areaName || null,
    updated_at: now,
    updated_by: actor,
    visit_date: visitDate,
    visit_type: visitType,
  };
  const result = existing
    ? await supabase.from("rep_field_coaching_reports").update(row).eq("id", existing.id).select("id").single()
    : await supabase
        .from("rep_field_coaching_reports")
        .insert({
          ...row,
          coach_hr_id: coach.hrId,
          coach_role: access.role,
          created_by: actor,
          rep_hr_id: loaded.rep.hrId,
        })
        .select("id")
        .single();
  if (result.error) throw result.error;
  // Told once: on the save that shares it, never on a later save of a report already shared. The
  // notice opens that very report, not whichever is newest.
  const savedId = String((result.data as { id?: string | null } | null)?.id ?? existing?.id ?? "");
  return share && !alreadyShared && savedId ? { coachHrId: coach.hrId, kind: "coachingShared", report: savedId } : null;
}

async function saveCompetency(
  access: AccessContext,
  loaded: LoadedRep,
  action: string,
  payload: Record<string, unknown>,
): Promise<RepDevelopmentSaveEventKind | null> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const actor = hrIdForStorage(access.hrId);
  const existing = loaded.survey;
  const cycleKey = String(loaded.year);

  const write = async (patch: Record<string, unknown>) => {
    const row = { ...patch, updated_at: now, updated_by: actor };
    const result = existing
      ? await supabase.from("rep_competency_surveys").update(row).eq("id", existing.id)
      : await supabase.from("rep_competency_surveys").insert({
          manager_hr_id: findPerson(loaded.directory, loaded.rep.managerHrId)?.hrId ?? null,
          ...row,
          created_by: actor,
          cycle_key: cycleKey,
          rep_hr_id: loaded.rep.hrId,
        });
    if (result.error?.code === UNIQUE_VIOLATION) throw new RepDevelopmentError(savedAtTheSameMoment, 409);
    if (result.error) throw result.error;
  };

  const submit = payload.submit === true;
  if (action === "save-self") {
    requireRep(loaded);
    if (existing?.self_submitted_at) throw new RepDevelopmentError("You have already handed in your self-assessment.", 409);
    const ratings = normalizeRatings(payload.ratings, competencyIds);
    if (submit && !competencyRatingsComplete(ratings)) {
      throw new RepDevelopmentError("Rate every competency before you hand in the survey.");
    }
    await write({
      self_evidence: normalizeTexts(payload.evidence, competencyIds, 600),
      self_ratings: ratings,
      self_submitted_at: submit ? now : null,
    });
    return submit ? "surveySelfHandedIn" : null;
  }

  if (action === "save-manager") {
    const manager = requireFiller(loaded);
    if (existing?.manager_submitted_at) throw new RepDevelopmentError("You have already handed in your ratings.", 409);
    const ratings = normalizeRatings(payload.ratings, competencyIds);
    if (submit && !competencyRatingsComplete(ratings)) {
      throw new RepDevelopmentError("Rate every competency before you hand in the survey.");
    }
    await write({
      assessment_date: submit ? loaded.today : (existing?.assessment_date ?? null),
      manager_evidence: normalizeTexts(payload.evidence, competencyIds, 600),
      manager_hr_id: manager.hrId,
      manager_ratings: ratings,
      manager_submitted_at: submit ? now : null,
    });
    return submit ? "surveyManagerHandedIn" : null;
  }

  const both = Boolean(existing?.self_submitted_at && existing?.manager_submitted_at);
  if (action === "agree") {
    requireFiller(loaded);
    if (!existing || !both) throw new RepDevelopmentError("Both sides hand in their ratings before the actions are agreed.", 409);
    if (existing.rep_acknowledged_at) {
      throw new RepDevelopmentError("The Medical Representative has acknowledged this survey. It can no longer be changed.", 409);
    }
    await write({
      development_actions: normalizeTexts(payload.developmentActions, competencyIds, 600),
      top_priorities: readTopPriorities(payload.topPriorities),
    });
    return null;
  }

  if (action === "acknowledge") {
    if (!existing || !both) throw new RepDevelopmentError("Both sides hand in their ratings before the survey is acknowledged.", 409);
    if (loaded.isRep) {
      requireRep(loaded);
      if (!repMayAcknowledgeSurvey({ bothHandedIn: both, managerConfirmed: Boolean(existing.manager_acknowledged_at) })) {
        throw new RepDevelopmentError("Your District Manager confirms the agreed actions first. Then you acknowledge the survey.", 409);
      }
      await write({ rep_acknowledged_at: existing.rep_acknowledged_at ?? now });
      return null;
    }
    requireFiller(loaded);
    await write({ manager_acknowledged_at: existing.manager_acknowledged_at ?? now });
    return null;
  }

  throw new RepDevelopmentError("Unknown action.");
}

async function saveAppraisal(
  access: AccessContext,
  loaded: LoadedRep,
  action: string,
  payload: Record<string, unknown>,
): Promise<RepDevelopmentSaveEventKind | null> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const actor = hrIdForStorage(access.hrId);
  const existing = loaded.appraisal;

  const update = async (patch: Record<string, unknown>) => {
    if (!existing) throw new RepDevelopmentError("This appraisal has not been started.", 409);
    const { error } = await supabase
      .from("rep_performance_appraisals")
      .update({ ...patch, updated_at: now, updated_by: actor })
      .eq("id", existing.id);
    if (error) throw error;
  };

  if (action === "self") {
    requireRep(loaded);
    if (!existing?.shared_at) forbidden("this appraisal has not been shared with you.");
    if (existing.employee_acknowledged_at) throw new RepDevelopmentError("You have already acknowledged this appraisal.", 409);
    await update({
      employee_acknowledged_at: payload.acknowledge === true ? now : null,
      employee_comments: normalizeText(payload.employeeComments, 2000) || null,
      self_ratings: normalizeRatings(payload.selfRatings, appraisalCompetencyKeys),
    });
    return null;
  }

  if (action === "hr") {
    if (!canGiveHrSignOff(access)) forbidden("only the Administrator signs for HR / L&D.");
    if (!existing?.shared_at) throw new RepDevelopmentError("The District Manager shares the appraisal before HR / L&D signs it.", 409);
    if (existing.hr_acknowledged_at) throw new RepDevelopmentError("HR / L&D has already signed this appraisal.", 409);
    const acknowledge = payload.acknowledge === true;
    await update({
      hr_acknowledged_at: acknowledge ? now : null,
      hr_acknowledged_by: acknowledge ? (loaded.viewerPerson?.hrId ?? actor) : null,
      hr_comments: normalizeText(payload.hrComments, 2000) || null,
    });
    return acknowledge ? "appraisalSigned" : null;
  }

  // Everything below is the District Manager's.
  const manager = requireFiller(loaded);
  const closedBy = appraisalClosedToManagerBy({
    employeeAcknowledged: Boolean(existing?.employee_acknowledged_at),
    hrSigned: Boolean(existing?.hr_acknowledged_at),
  });
  if (closedBy === "employee") {
    throw new RepDevelopmentError("The Medical Representative has acknowledged this appraisal. It can no longer be changed.", 409);
  }
  if (closedBy === "hr") {
    throw new RepDevelopmentError("HR / L&D has signed this appraisal. It can no longer be changed.", 409);
  }
  const write = async (patch: Record<string, unknown>) => {
    const row = { ...patch, manager_hr_id: manager.hrId, updated_at: now, updated_by: actor };
    const result = existing
      ? await supabase.from("rep_performance_appraisals").update(row).eq("id", existing.id)
      : await supabase.from("rep_performance_appraisals").insert({
          ...row,
          created_by: actor,
          rep_hr_id: loaded.rep.hrId,
          review_year: loaded.year,
        });
    if (result.error?.code === UNIQUE_VIOLATION) throw new RepDevelopmentError(savedAtTheSameMoment, 409);
    if (result.error) throw result.error;
  };

  if (action === "read-figures") {
    const target = typeof payload.target === "string" ? payload.target : "";
    // The measures are read from the Settings row itself, never from the screen's fallback: a read
    // stored with "measure not set" must mean it really is not set.
    const settings = await readRepDevelopmentSettings();
    const line = repDevelopmentLineCode(loaded.rep.lineName);
    const sales =
      target === "sales"
        ? await readAppraisalSales(access, loaded.rep.hrId, loaded.year, line ? settings.focusProducts[line] : null)
        : null;
    const crmMonth =
      !sales && appraisalCrmMonths(loaded.year, loaded.today).includes(target)
        ? await readAppraisalCrmMonth(access, loaded.rep.hrId, target, loaded.today, settings.pharmacyCallsPerDay)
        : null;
    if (!sales && !crmMonth) throw new RepDevelopmentError("Choose the figures to read.");
    // The read above takes seconds. Merge it into the figures as they are stored NOW, so another read
    // that finished meanwhile (a second tab, another month) is not written over with this request's copy.
    const latest = await readAppraisal(loaded.rep.hrId, loaded.year);
    const stored = readStoredKpiFigures((latest ?? existing)?.kpi_figures);
    if (sales) stored.sales = sales;
    if (crmMonth) stored.crm[target] = crmMonth;
    await write({ kpi_figures: stored });
    return null;
  }

  if (action !== "save") throw new RepDevelopmentError("Unknown action.");
  const share = payload.share === true;
  const managerRatings = normalizeRatings(payload.managerRatings, appraisalCompetencyKeys);
  if (share && Object.keys(managerRatings).length < appraisalCompetencyKeys.size) {
    throw new RepDevelopmentError("Rate every competency before sharing the appraisal.");
  }
  const potential = typeof payload.potential === "string" && payload.potential in appraisalPotentials ? payload.potential : null;
  await write({
    compliance: normalizeCompliance(payload.compliance),
    development_areas: normalizePlanRows(payload.developmentAreas, strengthFields, 6),
    evidence: normalizeTexts(payload.evidence, appraisalCompetencyKeys, 600),
    idp: normalizePlanRows(payload.idp, idpFields, 8),
    kpi_comments: normalizeTexts(payload.kpiComments, kpiKeys, 400),
    manager_acknowledged_at: existing?.manager_acknowledged_at ?? (payload.acknowledge === true ? now : null),
    manager_comments: normalizeText(payload.managerComments, 2000) || null,
    manager_ratings: managerRatings,
    potential,
    review_date: normalizeDateOnly(payload.reviewDate),
    shared_at: existing?.shared_at ?? (share ? now : null),
    strengths: normalizePlanRows(payload.strengths, strengthFields, 6),
  });
  return share && !existing?.shared_at ? "appraisalShared" : null;
}

const eventTabs: Record<RepDevelopmentSaveEventKind, RepDevelopmentSaveEvent["tab"]> = {
  appraisalShared: "appraisal",
  appraisalSigned: "appraisal",
  coachingActionsSent: "coaching",
  coachingRepAcknowledged: "coaching",
  coachingShared: "coaching",
  coachingTrainingManagerAcknowledged: "coaching",
  surveyManagerHandedIn: "competency",
  surveySelfHandedIn: "competency",
};

/**
 * Every save of the three forms. Returns the rep's record as the viewer now reads it, and what just
 * happened when somebody else is to be told of it (./waiting.ts) — the route hands that to the
 * sender after the reply. This function sends nothing.
 */
export async function saveRepDevelopment(
  access: AccessContext,
  input: RepDevelopmentSaveInput,
): Promise<{ record: RepDevelopmentRecord | null; event: RepDevelopmentSaveEvent | null }> {
  await assertTestAccountWriteIsDryRun(access);
  const loaded = await loadRep(access, input.repHrId, input.year);
  // The coaching door alone may be open to reps: his survey and appraisal stay closed to him.
  if (loaded.isRep && !REP_DEVELOPMENT_OPEN_TO_REPS && input.form !== "coaching") {
    forbidden("this form is not open to Medical Representatives yet.");
  }
  if (input.form === "appraisal" && !canOpenRepAppraisal(access)) {
    forbidden("the appraisal is not open to the Training Manager.");
  }
  let saved: { kind: RepDevelopmentSaveEventKind; report: string | null; coachHrId?: string } | null;
  if (input.form === "coaching") saved = await saveCoaching(access, loaded, input.action, input.payload);
  else if (input.form === "competency") saved = withoutReport(await saveCompetency(access, loaded, input.action, input.payload));
  else if (input.form === "appraisal") saved = withoutReport(await saveAppraisal(access, loaded, input.action, input.payload));
  else throw new RepDevelopmentError("Unknown form.");
  const event = saved ? saveEvent(access, loaded, saved.kind, saved.report, saved.coachHrId ?? null) : null;
  // The write has landed. A read-back that fails must not lose the notice: the route still tells
  // whoever is to be told, and says the form could not be read back.
  try {
    return { event, record: await getRepDevelopmentRecord(access, input.repHrId, { year: loaded.year }) };
  } catch (error) {
    logError("A Rep Development save landed but the record could not be read back", {
      error,
      labels: { event: "rep_development_read_back_failed" },
    });
    return { event, record: null };
  }
}

function withoutReport(kind: RepDevelopmentSaveEventKind | null): { kind: RepDevelopmentSaveEventKind; report: null } | null {
  return kind ? { kind, report: null } : null;
}

/** What just happened, from the forms as they were loaded for the save. */
function saveEvent(
  access: AccessContext,
  loaded: LoadedRep,
  kind: RepDevelopmentSaveEventKind,
  report: string | null,
  coachHrId: string | null = null,
): RepDevelopmentSaveEvent {
  // An appraisal's signature is told to whoever wrote it, and a coaching report's acknowledgement
  // names the District Manager who wrote it; everything else, the seat's manager today.
  const manager =
    findPerson(loaded.directory, kind === "appraisalSigned" ? loaded.appraisal?.manager_hr_id : coachHrId) ??
    findPerson(loaded.directory, loaded.rep.managerHrId);
  // A report the Training Manager wrote herself: the rep's acknowledgement signs her step, so the
  // second line — the rep's own District Manager — is told then (coaching-chain.ts).
  const reportRow = kind.startsWith("coaching") && report ? (loaded.reports.find((row) => row.id === report) ?? null) : null;
  const writtenByTrainingManager = isTrainingManagerCoachingReport(reportRow?.coach_role);
  // The second line is that District Manager's own manager on the directory today.
  const secondLine =
    kind === "coachingTrainingManagerAcknowledged" && manager
      ? findPerson(loaded.directory, manager.managerHrId)
      : kind === "coachingRepAcknowledged" && writtenByTrainingManager
        ? findPerson(loaded.directory, loaded.rep.managerHrId)
        : null;
  return {
    ...(writtenByTrainingManager ? { writtenByTrainingManager: true } : {}),
    secondLineHrId: secondLine?.hrId ?? null,
    actorHrId: loaded.viewerPerson?.hrId ?? access.hrId ?? null,
    actorName: personName(loaded.viewerPerson),
    kind,
    lineName: loaded.rep.lineName ?? null,
    managerHrId: manager?.hrId ?? null,
    managerName: personName(manager),
    repHrId: loaded.rep.hrId,
    repName: personName(loaded.rep) ?? "Medical Representative",
    report,
    tab: eventTabs[kind],
    year: loaded.year,
  };
}
