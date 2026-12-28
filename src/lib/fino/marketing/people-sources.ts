/**
 * Where the marketing seats' answers about people come from: each page's own loader, as the signed-in person, behind
 * the page's own gate. Server only. A press looks its code up again in the same rows, so a key typed by hand gives
 * nothing more.
 */
import { canAccess, type AccessContext, type PermissionAction, type PermissionResource } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { OrganogramReportRow } from "@/lib/reports/vacancies";
import type { VacationRequestStatus } from "@/lib/vacation/types";

import { type FinoWho, t } from "../answers.ts";
import { cairoDay, inPortal, loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoText } from "../types.ts";
import { dayText, jobText, monthText } from "../words.ts";

import {
  candidateAnswer,
  candidatesAnswer,
  chartAnswer,
  chartTeamAnswer,
  type ChartSeat,
  deskAnswer,
  type DeskRow,
  excusePart,
  feedbackOwedAnswer,
  leaveReportAnswer,
  type LeaveRow,
  type LeaveState,
  leaveStepsAnswer,
  managerPeopleAnswer,
  type MonthDays,
  monthTripsAnswer,
  myAttendanceAnswer,
  myCardAnswer,
  myClaimsAnswer,
  myExcusesAnswer,
  myReportsAnswer,
  mySignatureAnswer,
  mySupportAnswer,
  myTripsAnswer,
  type OddDay,
  otherDeskAnswer,
  personAttendanceAnswer,
  personLeaveAnswer,
  phoenixSupportAnswer,
  planWeekAnswer,
  probationAnswer,
  probationPersonAnswer,
  repMonthAnswer,
  type StepState,
  teamAnswer,
  teamAttendanceAnswer,
  type Trip,
} from "./people-answers.ts";
import type { PeopleQuestionId } from "./people-questions.ts";
import type { Drill } from "./press.ts";

/** The page is in the portal, and every one of these answers is about a signed-in person: a seat with nobody in it has none. */
const gate = (resource: PermissionResource, action: PermissionAction = "read") => async (access: AccessContext) =>
  inPortal(access) && Boolean(access.hrId?.trim()) && (await canAccess(access, resource, action));

/** How many answered requests stand under the waiting ones. */
const HISTORY = 10;
const lastPart = (id: string) => id.slice(id.lastIndexOf(":") + 1);
const byDay = <Row,>(rows: Row[], of: (row: Row) => string, newest = false) => [...rows].sort((a, b) => (newest ? of(b).localeCompare(of(a)) : of(a).localeCompare(of(b))));
const isMe = (ask: Ask, hrId: string | null | undefined) => canonicalHrIdKey(hrId) === canonicalHrIdKey(ask.hrId);
const nameIn = (people: People, hrId: string | null | undefined, name?: string | null): FinoText | null => {
  const who = people.who(hrId, { name }).name;
  return who.en === "—" ? null : who;
};

// ── the approvals on their desk ─────────────────────────────────────────────────────────────────

const leaveReport = async (ask: Ask) => (await import("@/lib/vacation/service")).getVacationReportData(ask.access, { status: "all" });

async function leaveDesk(ask: Ask) {
  const [{ getVacationRequestsOnMyTurn }, { getMyApprovalHistory }, people] = await Promise.all([import("@/lib/approvals-hub/service"), import("@/lib/action-center/service"), loadPeople(ask.access)]);
  const [waiting, decided, report] = await Promise.all([getVacationRequestsOnMyTurn(ask.access), getMyApprovalHistory(ask.access, { only: "leave" }), leaveReport(ask)]);
  const requests = new Map(report.rows.map((row) => [row.id, row]));
  const days = (row: { endDate: string; startDate: string } | undefined): FinoText => {
    if (!row) return t("Leave", "إجازة");
    const [start, end] = [dayText(row.startDate, ask.today), dayText(row.endDate, ask.today)];
    return row.startDate.slice(0, 10) === row.endDate.slice(0, 10) ? start : t(`${start.en} to ${end.en}`, `${start.ar} إلى ${end.ar}`);
  };
  const rows: DeskRow[] = [
    ...byDay(waiting, (row) => row.createdAt).map((row) => ({ code: row.id, decided: null, sent: cairoDay(row.createdAt), what: days(row), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    ...decided.slice(0, HISTORY).map((item) => {
      const row = requests.get(lastPart(item.id));
      return { code: row ? row.id : null, decided: { at: cairoDay(item.decidedAt), how: item.decision }, sent: null, what: days(row), who: people.who(item.employeeHrId, { name: item.employeeName }) };
    }),
  ];
  return { decidedTotal: decided.length, rows };
}

const STEP_STATE: Record<string, StepState> = { approved: "approved", pending: "waiting", rejected: "rejected", returned: "returned" };

const leaveSteps: Drill = async (ask, code) => {
  const [{ getVacationApprovalDetail, getVacationRequestsOnMyTurn }, report] = await Promise.all([import("@/lib/approvals-hub/service"), leaveReport(ask)]);
  const row = report.rows.find((entry) => entry.id === code) ?? (await getVacationRequestsOnMyTurn(ask.access)).find((entry) => entry.id === code);
  if (!row) return null;
  const [detail, people] = await Promise.all([getVacationApprovalDetail(ask.access, code), loadPeople(ask.access)]);
  if (detail.notFound) throw new Error("The leave request's steps could not be read.");
  return leaveStepsAnswer({
    days: row.durationDays,
    end: row.endDate,
    href: ask.page("hlv"),
    sent: cairoDay(row.createdAt),
    start: row.startDate,
    steps: [...detail.steps].sort((a, b) => a.order - b.order).map((step) => ({ at: step.decidedAt ? cairoDay(step.decidedAt) : null, state: STEP_STATE[step.status] ?? "closed", who: approver(people, step.approverName) })),
    today: ask.today,
    who: people.who(row.employeeHrId, { name: row.employeeName }),
  });
};

/** The page's step holds an HR ID or a name in one field; an ID nobody has is never printed. */
function approver(people: People, text: string | null): FinoWho {
  const found = people.who(text);
  if (found.name.en !== "—" || !text || /^[a-z]{1,3}(-?\d+)?$/i.test(text.trim())) return found;
  return { ...found, name: people.named(text) ?? found.name };
}

async function excuseDesk(ask: Ask) {
  const [{ getManagerPendingExcuses }, { getExcuseApprovalDetail }, { getMyApprovalHistory }, people] = await Promise.all([import("@/lib/excuses/service"), import("@/lib/approvals-hub/service"), import("@/lib/action-center/service"), loadPeople(ask.access)]);
  const [pending, decided] = await Promise.all([getManagerPendingExcuses(ask.access), getMyApprovalHistory(ask.access, { only: "excuse" })]);
  const last = await Promise.all(decided.slice(0, HISTORY).map(async (item) => ({ item, request: (await getExcuseApprovalDetail(ask.access, lastPart(item.id))).request })));
  const what = (row: { excuseDate: string; excuseType: string }): FinoText => {
    const [day, part] = [dayText(row.excuseDate, ask.today), excusePart(row.excuseType)];
    return t(`${day.en}, ${part.en}`, `${day.ar}، ${part.ar}`);
  };
  const rows: DeskRow[] = [
    ...pending.filter((row) => !isMe(ask, row.employeeHrId)).map((row) => ({ code: null, decided: null, sent: cairoDay(row.createdAt), what: what(row), who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    ...last.map(({ item, request }) => ({ code: null, decided: { at: cairoDay(item.decidedAt), how: item.decision }, sent: null, what: request ? what(request) : t("Excuse", "إذن"), who: people.who(item.employeeHrId, { name: item.employeeName }) })),
  ];
  return { decidedTotal: decided.length, rows };
}

const weekOf = (week: string | null | undefined, today: string): FinoText => {
  const day = dayText(week, today);
  return t(`Week of ${day.en}`, `أسبوع ${day.ar}`);
};

/** What waits, and the Phoenix CRM weeks answered before: the two lists a press may open. */
async function readPlans(ask: Ask) {
  const [{ getPlanApprovalsForResponder }, { loadManagerDecisionsBy }] = await Promise.all([import("@/lib/approvals-hub/service"), import("@/lib/phoenix-crm/server/manager-plan-queue")]);
  const [plans, decisions] = await Promise.all([getPlanApprovalsForResponder(ask.access), loadManagerDecisionsBy(ask.access.hrId, Boolean(ask.access.testPersona))]);
  if (plans.unavailable.length) throw new Error(`The plans waiting could not be read: ${plans.unavailable.join(", ")}.`);
  return { decisions, plans };
}

async function planDesk(ask: Ask) {
  const [{ getPlanApprovalDetail }, { getMyApprovalHistory }, people] = await Promise.all([import("@/lib/approvals-hub/service"), import("@/lib/action-center/service"), loadPeople(ask.access)]);
  // The page's history is two lists: the weeks of Phoenix CRM, and the plan pages from before it.
  const [{ decisions, plans }, older] = await Promise.all([readPlans(ask), getMyApprovalHistory(ask.access, { only: "weekly_plan" })]);
  const decided = byDay(decisions, (row) => row.decidedAt, true);
  const what = (row: (typeof decided)[number]): FinoText => {
    const week = weekOf(row.weekStart, ask.today);
    if (row.kind === "edit") return t(`Asked to change it: ${week.en.toLowerCase()}`, `طلب تعديل: ${week.ar}`);
    if (row.kind === "removal") return t(`Customer off their own list: ${row.customerName ?? "—"}`, `شيل عميل من قايمته: ${row.customerName ?? "—"}`);
    if (row.kind === "single_visit_day") {
      const day = dayText(row.visitDate, ask.today);
      return t(`Another day of single visits: ${day.en}`, `يوم زيارات فردية زيادة: ${day.ar}`);
    }
    return week;
  };
  const fromCrm = decided.map((row) => ({ at: row.decidedAt, read: async (): Promise<DeskRow> => ({ code: row.kind === "plan" ? row.id : null, decided: { at: cairoDay(row.decidedAt), how: row.decision }, sent: null, what: what(row), who: people.who(row.managerHrId) }) }));
  const before = older
    .filter((item) => item.module === "weekly_plan")
    .map((item) => ({
      at: item.decidedAt,
      read: async (): Promise<DeskRow> => {
        const plan = await getPlanApprovalDetail(ask.access, lastPart(item.id));
        const monthly = plan.planKind === "monthly";
        const month = monthly && !plan.notFound ? monthText(plan.periodStartDate.slice(0, 7), ask.today) : null;
        return {
          code: null,
          decided: { at: cairoDay(item.decidedAt), how: item.decision },
          sent: null,
          what: month ? t(`Month of ${month.en}`, `شهر ${month.ar}`) : plan.notFound ? t("A plan", "خطة") : weekOf(plan.periodStartDate, ask.today),
          who: people.who(item.employeeHrId, { name: item.employeeName }),
        };
      },
    }));
  const answered = byDay([...fromCrm, ...before], (row) => row.at, true);
  const rows: DeskRow[] = [
    ...plans.awaiting.map((row) => ({
      code: row.source === "crm_manager" ? row.id : null,
      decided: null,
      sent: row.submittedAt ? cairoDay(row.submittedAt) : null,
      what: /^\d{4}-\d{2}-\d{2}/.test(row.periodKey) ? weekOf(row.periodKey, ask.today) : t(row.planKind === "monthly" ? "Monthly plan" : "Weekly plan", row.planKind === "monthly" ? "خطة شهرية" : "خطة أسبوعية"),
      who: people.who(row.employeeHrId, { name: row.employeeName }),
    })),
    ...(await Promise.all(answered.slice(0, HISTORY).map((row) => row.read()))),
  ];
  return { decidedTotal: answered.length, rows };
}

const planWeek: Drill = async (ask, code) => {
  const { decisions, plans } = await readPlans(ask);
  if (![...plans.awaiting, ...decisions].some((row) => row.id === code)) return null;
  const [{ resolvePhoenixCrmViewer }, { loadManagerPlanHubDetail }] = await Promise.all([import("@/lib/phoenix-crm/server/access"), import("@/lib/phoenix-crm/server/manager-plan-hub")]);
  // The detail hides a viewer it could not read behind "not found", so the viewer is asked here first.
  await resolvePhoenixCrmViewer(ask.access);
  const [detail, people] = await Promise.all([loadManagerPlanHubDetail(ask.access, code), loadPeople(ask.access)]);
  if (detail.kind !== "plan") throw new Error("The week could not be read.");
  return planWeekAnswer({
    href: ask.page("hpl"),
    rows: detail.board.days.flatMap((day) => day.slots.flatMap((slot) => (slot.summary ? [{ day: day.date, half: slot.half, what: slot.summary }] : []))),
    status: detail.status,
    today: ask.today,
    week: detail.board.weekStart,
    who: (detail.board.manager ? nameIn(people, detail.board.manager.hrId, detail.managerName) : null) ?? t(detail.managerName, detail.managerName),
  });
};

async function otherDesk(ask: Ask) {
  const [{ getAwaitingMyActionItemsWithHealth }, { getDecisionsMadeForMe }, { getMarketingInboxQueueLink }, people] = await Promise.all([
    import("@/lib/action-center/service"),
    import("@/lib/action-center/decided-for-me"),
    import("@/lib/marketing-requests/service"),
    loadPeople(ask.access),
  ]);
  const [waiting, decided, marketing] = await Promise.all([getAwaitingMyActionItemsWithHealth(ask.access, "portal"), getDecisionsMadeForMe(ask.access), getMarketingInboxQueueLink(ask.access, "/employee-portals/marketing-requests")]);
  if (waiting.unavailable.length) throw new Error(`Some requests could not be read: ${waiting.unavailable.join(", ")}.`);
  const seen = new Set<string>();
  return otherDeskAnswer({
    // One request can reach the list twice, by the person's manager and by the line.
    decided: decided
      .filter((row) => !seen.has(`${row.id}${row.decidedAt}`) && seen.add(`${row.id}${row.decidedAt}`))
      .map((row) => ({ at: cairoDay(row.decidedAt), by: people.who(row.decidedByHrId, { name: row.decidedByName }).name, how: row.decision, module: row.module, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    href: ask.page("hoa"),
    marketingWaits: marketing !== null,
    today: ask.today,
    waiting: waiting.items.map((item) => ({ module: item.module, sent: cairoDay(item.submittedAt), who: people.who(item.employeeHrId, { name: item.employeeName }) })),
  });
}

// ── the team, and the company's chart ───────────────────────────────────────────────────────────

async function readTeam(ask: Ask) {
  const [{ getEmployeeDirectoryRows }, { resolveEmployee360VisibleRows }, people] = await Promise.all([import("@/lib/employees/employee-directory"), import("@/lib/employee-360/access"), loadPeople(ask.access)]);
  const active = await getEmployeeDirectoryRows({ includeInactive: false });
  const rows = (await resolveEmployee360VisibleRows(active, ask.access)).filter((row) => !isMe(ask, row.hrId));
  const lines = new Map(active.map((row) => [canonicalHrIdKey(row.hrId), row.lineName]));
  return { active, lines, people, rows };
}
type TeamRow = Awaited<ReturnType<typeof readTeam>>["rows"][number];
const isRep = (row: Pick<TeamRow, "jobTitle">) => /medical representative/i.test(row.jobTitle ?? "");
const NO_MANAGER = "none";

const teamPress: Drill = async (ask, code) => {
  const [level, key] = [code.slice(0, 2), code.slice(2)];
  const { people, rows } = await readTeam(ask);
  if (level === "m:") {
    const theirs = rows.filter((row) => (canonicalHrIdKey(row.managerHrId) || NO_MANAGER) === key);
    if (!theirs.length) return null;
    return managerPeopleAnswer({
      href: ask.page("hteam"),
      manager: key === NO_MANAGER ? t("nobody named", "حد مش مكتوب") : people.who(theirs[0].managerHrId, { name: theirs[0].managerName }).name,
      people: theirs.map((row) => ({ area: row.areaName, code: isRep(row) ? canonicalHrIdKey(row.hrId) || null : null, line: row.lineName, who: people.who(row.hrId) })),
    });
  }
  const row = level === "p:" ? rows.find((entry) => canonicalHrIdKey(entry.hrId) === key) : undefined;
  if (!row || !isRep(row)) return null;
  const [{ getEmployee360Summary }, { resolvePeriod }] = await Promise.all([import("@/lib/employee-360/service"), import("@/lib/employee-360/period")]);
  const month = await getEmployee360Summary(row.hrId, resolvePeriod({ preset: "thisMonth" }).current, ask.access);
  return repMonthAnswer({
    area: row.areaName,
    figures: month.isMapped ? { activeDays: month.activeDays, am: month.amVisits, customers: month.distinctCustomers, doubles: month.doublesReceived, perDay: Math.round(month.visitsPerActiveDay * 10) / 10, pharmacies: month.pharmacyVisits, pm: month.pmVisits } : null,
    href: ask.page("hteam"),
    line: row.lineName,
    manager: nameIn(people, row.managerHrId, row.managerName),
    month: ask.today.slice(0, 7),
    today: ask.today,
    who: people.who(row.hrId),
  });
};

async function readChart(ask: Ask) {
  const [{ canAccessCompanyOrganogram, getOrganogramReport, resolveOrganogramLinesForEmployee }, people] = await Promise.all([import("@/lib/reports/organogram"), loadPeople(ask.access)]);
  const lines = canAccessCompanyOrganogram(ask.access) ? null : (await resolveOrganogramLinesForEmployee(ask.access)) ?? [];
  if (lines && !lines.length) return { people, rows: [], team: new Map<string, OrganogramReportRow[]>() };
  const report = await getOrganogramReport(ask.access, lines ? { lineNames: lines, mode: "line" } : { mode: "company" });
  if (report.diagnostic) throw new Error(`The organogram could not be read: ${report.diagnostic.message}`);
  const team = new Map<string, OrganogramReportRow[]>();
  for (const row of report.organogramRows) {
    const above = canonicalHrIdKey(row.managerHrId);
    if (above) team.set(above, [...(team.get(above) ?? []), row]);
  }
  return { people, rows: report.organogramRows, team };
}
/** An empty seat carries the seat's own code where a person has an HR ID; it is a key here, and is never printed. */
const seatOf = (people: People, row: OrganogramReportRow): ChartSeat => ({
  area: row.areaName,
  job: jobText(row.jobTitle ?? row.positionTitle),
  line: row.ownLineName ?? row.lineName,
  who: row.type === "employee" ? people.who(row.hrId, { job: row.jobTitle, name: row.displayName }) : null,
});

const chartPress: Drill = async (ask, code) => {
  const { people, rows, team } = await readChart(ask);
  const manager = rows.find((row) => canonicalHrIdKey(row.hrId) === code);
  const theirs = team.get(code);
  if (!manager || !theirs) return null;
  return chartTeamAnswer({
    href: ask.page("horg"),
    manager: seatOf(people, manager),
    team: theirs.map((row) => ({ ...seatOf(people, row), code: team.has(canonicalHrIdKey(row.hrId) ?? "") ? canonicalHrIdKey(row.hrId) || null : null })),
  });
};

// ── candidates ──────────────────────────────────────────────────────────────────────────────────

async function readCandidates(ask: Ask) {
  const [{ listCandidatesSentToManager }, { listApplications }, { listViewerTeamManagers }, { managerHoldsFolders }, { fenceRowsByCandidate }, { isAwaitingManagerAnswer }, { managerHoldDaysLeft }] = await Promise.all([
    import("@/lib/recruitment/candidates"),
    import("@/lib/recruitment/applications"),
    import("@/lib/recruitment/hiring-manager-team"),
    import("@/lib/recruitment/folder-holders"),
    import("@/lib/recruitment/workspace/fence"),
    import("@/lib/recruitment/my-candidates-find"),
    import("@/lib/recruitment/manager-hold-window"),
  ]);
  const [everySent, everyApplication, managers, holdsFolders] = await Promise.all([listCandidatesSentToManager(ask.hrId), listApplications(ask.access), listViewerTeamManagers(ask.access), managerHoldsFolders(ask.hrId)]);
  const [sent, applications] = await Promise.all([fenceRowsByCandidate(ask.access, everySent, (row) => row.id), fenceRowsByCandidate(ask.access, everyApplication, (row) => row.candidateId)]);
  const sentIds = new Set(sent.map((row) => row.id));
  const all = [
    ...sent.map((row) => {
      const at = row.managerNotified?.sentAt ?? null;
      // A manager who keeps CV folders has no clock on them, and the page draws none.
      return { candidate: row, daysLeft: at && !holdsFolders && row.status === "sent_to_manager" ? managerHoldDaysLeft(at) : null, job: row.appliedForJobTitle, sent: at, waits: isAwaitingManagerAnswer(row.status) };
    }),
    ...applications.flatMap((row) => {
      if (!row.candidate || !row.requisition || sentIds.has(row.candidate.id)) return [];
      return [{ candidate: row.candidate, daysLeft: null, job: row.requisition.jobTitle, sent: row.managerNotified?.sentAt ?? null, waits: row.stage === "hiring_manager_interview" && row.candidate.status !== "rejected" }];
    }),
  ];
  return { all, managers };
}

const candidatePress: Drill = async (ask, code) => {
  const found = (await readCandidates(ask)).all.find((row) => row.candidate.id === code);
  if (!found) return null;
  const { candidate } = found;
  const { CANDIDATE_LINK_PARAM } = await import("@/lib/recruitment/candidate-page-link");
  return candidateAnswer({
    area: candidate.preferredAreaName,
    background: candidate.declaredBackground,
    daysLeft: found.daysLeft,
    employer: candidate.currentEmployer,
    experience: candidate.yearsExperience,
    href: `${ask.page("hcv")}?${CANDIDATE_LINK_PARAM}=${encodeURIComponent(candidate.id)}`,
    job: found.job,
    name: candidate.fullName,
    now: candidate.currentJobTitle,
    sent: found.sent ? cairoDay(found.sent) : null,
    today: ask.today,
  });
};

// ── probation ───────────────────────────────────────────────────────────────────────────────────

const readProbation = async (ask: Ask) => (await import("@/lib/probation/service")).getProbationTrackerRows(ask.access);

const probationPress: Drill = async (ask, code) => {
  const [rows, people] = await Promise.all([readProbation(ask), loadPeople(ask.access)]);
  const row = rows.find((entry) => canonicalHrIdKey(entry.hr_id) === code);
  if (!row) return null;
  return probationPersonAnswer({
    above: nameIn(people, row.manager_manager_hr_id, row.manager_manager_name),
    area: row.area_name || null,
    ends: row.probation_end_date,
    hired: row.hire_date || null,
    href: ask.page("hpro"),
    line: row.line_name || null,
    manager: nameIn(people, row.manager_hr_id, row.manager_name),
    overdue: Boolean(row.overdue_decision),
    today: ask.today,
    who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }),
  });
};

async function feedbackOwed(ask: Ask) {
  const [{ listFeedbackTasks }, { listScorableProbationers }, people] = await Promise.all([import("@/lib/probation/intelligence/feedback-workflow"), import("@/lib/probation/intelligence/manual-dv-day"), loadPeople(ask.access)]);
  const [tasks, scorable] = await Promise.all([listFeedbackTasks(ask.access), listScorableProbationers(ask.access)]);
  const ends = new Map(scorable.map((row) => [canonicalHrIdKey(row.employeeHrId), row.probationEndDate]));
  const open = new Set(tasks.map((row) => canonicalHrIdKey(row.employeeHrId)));
  return feedbackOwedAnswer({
    href: ask.page("hpro"),
    rows: [
      ...byDay(tasks, (row) => row.dvDate).map((row) => ({ ends: ends.get(canonicalHrIdKey(row.employeeHrId)) ?? null, late: row.sla.state === "overdue", visitDay: row.dvDate, who: people.who(row.employeeHrId) })),
      ...byDay(
        scorable.filter((row) => row.submittedCount < row.requiredCount && !open.has(canonicalHrIdKey(row.employeeHrId))),
        (row) => row.probationEndDate ?? "9999",
      ).map((row) => ({ ends: row.probationEndDate, late: false, visitDay: null, who: people.who(row.employeeHrId, { name: row.employeeName }) })),
    ],
    today: ask.today,
  });
}

// ── attendance ──────────────────────────────────────────────────────────────────────────────────

/** This month's finished days from the page's own report. Today is still running, so it is judged tomorrow. */
async function monthDays(ask: Ask, hrId: string): Promise<MonthDays> {
  const [{ getEmployeeAttendanceData }, { isLateOrEarlyDay }] = await Promise.all([import("@/lib/attendance/employee-attendance"), import("@/lib/attendance/attendance-day-display")]);
  if (!hrId.trim()) throw new Error("Attendance is read for one person.");
  const data = await getEmployeeAttendanceData(hrId, `${ask.today.slice(0, 7)}-01`, ask.today, { includeNoRecordDays: true });
  const rows = data.rows.filter((row) => row.rawDate < ask.today);
  const days = rows.flatMap((row): OddDay[] => {
    const kind = row.status === "Single punch" ? "single" : isLateOrEarlyDay(row) ? "late" : row.status === "Short day" ? "short" : null;
    return kind ? [{ day: row.rawDate, early: Number(row.earlyLeaveMinutes) || 0, excused: Boolean(row.approvedExcuse), firstPunch: row.firstPunch, kind, lastPunch: row.lastPunch, late: Number(row.lateMinutes) || 0, worked: row.timeLong }] : [];
  });
  const none = (data.noRecordDates ?? []).filter((day) => day < ask.today).map((day): OddDay => ({ day, early: 0, excused: false, firstPunch: "", kind: "none", lastPunch: "", late: 0, worked: "" }));
  return { days: byDay([...days, ...none], (row) => row.day, true), recorded: rows.length };
}

async function attendanceTeam(ask: Ask) {
  const [{ loadAttendancePickerReports }, { getEmployeeDirectoryRows }] = await Promise.all([import("@/lib/attendance/employee-attendance"), import("@/lib/employees/employee-directory")]);
  const [team, active] = await Promise.all([loadAttendancePickerReports(ask.access), getEmployeeDirectoryRows({ includeInactive: false })]);
  // The page's list is empty when it could not be read, and somebody with people under them never has an empty one.
  if (!team.length && active.some((row) => isMe(ask, row.managerHrId))) throw new Error("The people under this manager could not be read.");
  return team.filter((row) => !isMe(ask, row.hrId));
}

const attendancePress: Drill = async (ask, code) => {
  const row = (await attendanceTeam(ask)).find((entry) => canonicalHrIdKey(entry.hrId) === code);
  if (!row) return null;
  const [month, people] = await Promise.all([monthDays(ask, row.hrId), loadPeople(ask.access)]);
  return personAttendanceAnswer({ ...month, href: ask.page("hatm"), month: ask.today.slice(0, 7), today: ask.today, who: people.who(row.hrId, { name: row.fullName }) });
};

// ── their own trips and expenses ────────────────────────────────────────────────────────────────

async function myTrips(ask: Ask): Promise<Array<{ month: string; trips: Trip[] }>> {
  const [{ getMedicalRepPortalData }, { expenseApprovalState }, { isImportedHistoryTrip }] = await Promise.all([import("@/lib/employee-portal/service"), import("@/lib/outstation/approval-state"), import("@/lib/outstation/imported-history")]);
  const { workload } = await getMedicalRepPortalData(ask.access, { includePortalOverview: false, includeTeamRank: false, includeWorkforceSummary: false });
  if (!workload) throw new Error("The trips could not be read.");
  const months = new Map<string, Trip[]>();
  // The page holds the trips of the people under a manager too; another person's money is never said here.
  for (const row of byDay(workload.expenseRows.filter((entry) => isMe(ask, entry.hrId) && entry.date), (entry) => String(entry.date), true)) {
    const day = String(row.date).slice(0, 10);
    const state = expenseApprovalState(row);
    const place = [row.capturedLocation?.brickLabel, row.capturedLocation?.areaLabel].filter(Boolean).join(", ") || row.toCity || row.to || "";
    const trip: Trip = { amount: row.total ?? 0, approved: row.approvedAmount ?? null, day, km: row.km ?? null, place, state: state === "pending" && isImportedHistoryTrip(row.date) ? "old" : state };
    months.set(day.slice(0, 7), [...(months.get(day.slice(0, 7)) ?? []), trip]);
  }
  return [...months].map(([month, trips]) => ({ month, trips }));
}

async function myClaims(ask: Ask) {
  const [{ getOwnOutstationPendingActions, listOwnOutstationSubmissions }, { myClaimStanding }] = await Promise.all([import("@/lib/outstation/service"), import("@/lib/outstation/my-claims-summary")]);
  const [claims, owed] = await Promise.all([listOwnOutstationSubmissions(ask.access), getOwnOutstationPendingActions(ask.access)]);
  const { departurePhotoDue: photos, missingTicket: tickets } = owed;
  return myClaimsAnswer({
    claims: byDay(claims, (row) => row.tripStartDate, true).map((row) => ({
      amount: row.claimedTotalAmount,
      day: row.tripStartDate.slice(0, 10),
      end: row.tripEndDate.slice(0, 10),
      place: [row.capturedBrick, row.capturedArea].filter(Boolean).join(", "),
      sent: cairoDay(row.submittedAt ?? row.tripStartDate),
      state: myClaimStanding(row),
    })),
    href: ask.page("hclm"),
    owed: photos && tickets ? new Set([...photos.filter((row) => !row.windowClosed), ...tickets].map((row) => row.id)).size : null,
    today: ask.today,
  });
}

// ── the vacation report ─────────────────────────────────────────────────────────────────────────

const LEAVE_STATE: Partial<Record<VacationRequestStatus, LeaveState>> = { approved: "approved", cancelled: "cancelled", rejected: "rejected", returned: "returned" };

async function leaveByPerson(ask: Ask) {
  const [report, people] = await Promise.all([leaveReport(ask), loadPeople(ask.access)]);
  const leaveOf = new Map<string, LeaveRow[]>();
  for (const row of byDay(report.rows, (entry) => entry.startDate, true)) {
    const key = canonicalHrIdKey(row.employeeHrId);
    if (key) leaveOf.set(key, [...(leaveOf.get(key) ?? []), { days: row.durationDays, end: row.endDate.slice(0, 10), start: row.startDate.slice(0, 10), state: LEAVE_STATE[row.status] ?? "waiting" }]);
  }
  return report.employeeEligibility.flatMap((row) => {
    const code = canonicalHrIdKey(row.hrId);
    if (!code || isMe(ask, row.hrId)) return [];
    return [{ code, leave: leaveOf.get(code) ?? [], left: row.annualBalanceDays ?? null, who: people.who(row.hrId, { name: row.displayName }) }];
  });
}

const desk = (kind: "excuse" | "leave" | "plan", id: PeopleQuestionId, read: (ask: Ask) => Promise<{ decidedTotal: number; rows: DeskRow[] }>) => async (ask: Ask) => {
  const { decidedTotal, rows } = await read(ask);
  return deskAnswer({ decidedTotal, href: ask.page(id), kind, rows, today: ask.today });
};

export const PEOPLE_SOURCES: Record<PeopleQuestionId, Source> = {
  hatm: {
    answer: async (ask) => {
      const [team, people] = await Promise.all([attendanceTeam(ask), loadPeople(ask.access)]);
      const read = await Promise.all(team.map(async (row) => ({ ...(await monthDays(ask, row.hrId)), code: canonicalHrIdKey(row.hrId) || "", who: people.who(row.hrId, { name: row.fullName }) })));
      return teamAttendanceAnswer({ href: ask.page("hatm"), month: ask.today.slice(0, 7), team: read, today: ask.today });
    },
    may: gate("attendance"),
  },
  hatt: { answer: async (ask) => myAttendanceAnswer({ ...(await monthDays(ask, ask.hrId)), href: ask.page("hatt"), month: ask.today.slice(0, 7), today: ask.today }), may: gate("attendance") },
  hcard: {
    answer: async (ask) => {
      const { getOwnBusinessCard, listBusinessCardRequestsForViewer } = await import("@/lib/business-cards/request-service");
      const [card, requests] = await Promise.all([getOwnBusinessCard(ask.access), listBusinessCardRequestsForViewer(ask.access)]);
      return myCardAnswer({
        card: card && { email: card.email, line: card.lineArea, mobile: card.mobile, name: card.name, title: card.title },
        href: ask.page("hcard"),
        requests: byDay(requests, (row) => row.createdAt, true).map((row) => ({ sent: cairoDay(row.createdAt), state: row.status })),
        today: ask.today,
      });
    },
    may: gate("business_card_requests", "create"),
  },
  hclm: { answer: myClaims, may: gate("outstation", "create") },
  hcv: {
    answer: async (ask) => {
      const [{ all, managers }, people] = await Promise.all([readCandidates(ask), loadPeople(ask.access)]);
      const waiting = byDay(all.filter((row) => row.waits), (row) => row.sent ?? "9999");
      return candidatesAnswer({
        closed: all.length - waiting.length,
        href: ask.page("hcv"),
        managers: managers.map((row) => ({ name: people.who(row.hrId, { name: row.fullName }).name, waiting: row.awaitingCount })),
        rows: waiting.map((row) => ({ code: row.candidate.id, daysLeft: row.daysLeft, experience: row.candidate.yearsExperience, job: row.job, name: row.candidate.fullName, sent: row.sent ? cairoDay(row.sent) : null })),
        today: ask.today,
      });
    },
    may: gate("hiring_interviews"),
  },
  hex: {
    answer: desk("excuse", "hex", excuseDesk),
    may: async (access) => !(await import("@/lib/excuses/service")).isExcuseExcludedRole(access.role) && gate("leave")(access),
  },
  hexp: { answer: async (ask) => myTripsAnswer({ href: ask.page("hexp"), months: await myTrips(ask), today: ask.today }), may: gate("expenses") },
  hfb: { answer: feedbackOwed, may: gate("probation") },
  hlv: { answer: desk("leave", "hlv", leaveDesk), may: gate("leave") },
  hlvt: { answer: async (ask) => leaveReportAnswer({ href: ask.page("hlvt"), people: await leaveByPerson(ask), today: ask.today }), may: gate("leave") },
  hoa: { answer: otherDesk, may: gate("leave") },
  horg: {
    answer: async (ask) => {
      const { people, rows, team } = await readChart(ask);
      const managers = new Map(rows.flatMap((row) => (team.has(canonicalHrIdKey(row.hrId) ?? "") ? [[canonicalHrIdKey(row.hrId)!, row] as const] : [])));
      const seats = new Map(rows.map((row) => [canonicalHrIdKey(row.hrId), row]));
      return chartAnswer({
        empty: rows.filter((row) => row.type === "vacancy").length,
        href: ask.page("horg"),
        managers: [...managers].map(([code, row]) => {
          const theirs = team.get(code) ?? [];
          const above = seats.get(canonicalHrIdKey(row.managerHrId));
          const boss = above ? seatOf(people, above) : null;
          return {
            above: boss?.who?.name ?? (above ? t("An empty seat", "مكان فاضي") : row.managerHrId ? nameIn(people, row.managerHrId, row.managerName) : null),
            code,
            empty: theirs.filter((one) => one.type === "vacancy").length,
            people: new Set(theirs.filter((one) => one.type === "employee").map((one) => canonicalHrIdKey(one.hrId))).size,
            seat: seatOf(people, row),
          };
        }),
        people: new Set(rows.filter((row) => row.type === "employee").map((row) => canonicalHrIdKey(row.hrId))).size,
      });
    },
    may: async (access) => {
      const { canAccessCompanyOrganogram, isLineScopedOrganogramRole } = await import("@/lib/reports/organogram");
      return (canAccessCompanyOrganogram(access) || isLineScopedOrganogramRole(access)) && gate("organogram")(access);
    },
  },
  hph: {
    answer: async (ask) => {
      const [{ supportLinkCaller }, { supportBotToken }] = await Promise.all([import("@/lib/support-bot/rules"), import("@/lib/support-bot/telegram-api")]);
      return phoenixSupportAnswer({ closed: supportLinkCaller(ask.access).ok ? (supportBotToken() ? null : "off") : ask.access.seatView ? "seat" : "off", href: ask.page("hph") });
    },
    may: gate("internal_messages"),
  },
  hpl: { answer: desk("plan", "hpl", planDesk), may: gate("weekly_plans") },
  hpro: {
    answer: async (ask) => {
      const [rows, people] = await Promise.all([readProbation(ask), loadPeople(ask.access)]);
      const read = rows.map((row) => ({ area: row.area_name || null, code: canonicalHrIdKey(row.hr_id) || "", ends: row.probation_end_date, overdue: Boolean(row.overdue_decision), who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }) }));
      const soonest = byDay(read, (row) => row.ends);
      return probationAnswer({ href: ask.page("hpro"), rows: [...soonest.filter((row) => row.overdue), ...soonest.filter((row) => !row.overdue)], today: ask.today });
    },
    may: gate("probation"),
  },
  hrep: {
    answer: async (ask) => {
      // The page's own read: it leaves the audit line every read of a report must leave (.claude/rules/report-it.md).
      const { rows } = await (await import("@/lib/report-it/service")).listReports(ask.access, { limit: 50, offset: 0 });
      const mine = rows.filter((row) => isMe(ask, row.submitted_by_hr_id));
      return myReportsAnswer({ href: ask.page("hrep"), rows: mine.map((row) => ({ due: row.due_at ?? null, medicines: row.suspected_medicines.join(", "), sent: cairoDay(row.created_at), state: row.status })), today: ask.today, total: mine.length });
    },
    may: gate("report_it"),
  },
  hsig: {
    answer: async (ask) => {
      const [{ getSignatureCardForHrId }, { signatureLinesFor }] = await Promise.all([import("@/lib/email-signature/service"), import("@/lib/email-signature/signature-content")]);
      const card = await getSignatureCardForHrId(ask.hrId);
      const lines = card ? signatureLinesFor(card).lines : null;
      return mySignatureAnswer({ href: ask.page("hsig"), lines: lines?.name ? { email: lines.email, line: lines.area, mobile: lines.mobile, name: lines.name, title: lines.title } : null });
    },
    may: gate("employee_profile"),
  },
  hsup: {
    answer: async (ask) => {
      const rows = await (await import("@/lib/support-requests/service")).listSupportRequestsForViewer(ask.access, 25);
      return mySupportAnswer({ href: ask.page("hsup"), rows: rows.map((row) => ({ sent: cairoDay(row.createdAt), state: row.status, subject: row.subject })), today: ask.today });
    },
    may: gate("support_requests", "create"),
  },
  hteam: {
    answer: async (ask) => {
      const { active, lines, people, rows } = await readTeam(ask);
      const teams = new Map<string, TeamRow[]>();
      for (const row of rows) {
        const key = canonicalHrIdKey(row.managerHrId) || NO_MANAGER;
        teams.set(key, [...(teams.get(key) ?? []), row]);
      }
      return teamAnswer({
        direct: active.filter((row) => isMe(ask, row.managerHrId)).map((row) => people.who(row.hrId).name),
        href: ask.page("hteam"),
        managers: [...teams]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([code, theirs]) => ({
            code,
            line: lines.get(code) ?? null,
            people: theirs.length,
            who: code === NO_MANAGER ? { href: null, job: t("—", "—"), name: t("No manager on the record", "مفيش مدير مكتوب") } : people.who(theirs[0].managerHrId, { name: theirs[0].managerName }),
          })),
        total: rows.length,
      });
    },
    may: gate("employee_profile"),
  },
  hxc: {
    answer: async (ask) => {
      const [{ getExcuseWorkspace }, people] = await Promise.all([import("@/lib/excuses/service"), loadPeople(ask.access)]);
      const { monthly, requests } = await getExcuseWorkspace(ask.access);
      return myExcusesAnswer({
        allowance: monthly.allowance,
        href: ask.page("hxc"),
        left: monthly.remaining,
        month: monthly.yearMonth,
        rows: byDay(requests, (row) => row.excuseDate, true).map((row) => ({ day: row.excuseDate, manager: nameIn(people, row.managerHrId, row.managerName), part: row.excuseType, state: row.status })),
        today: ask.today,
        used: monthly.used,
      });
    },
    may: async (access) => !(await import("@/lib/excuses/service")).isExcuseExcludedRole(access.role) && gate("leave")(access),
  },
};

/** What a press on a name opens, by the question it stands in. The question's own gate is asked again first. */
export const PEOPLE_DRILLS: Partial<Record<PeopleQuestionId, Drill>> = {
  hatm: attendancePress,
  hcv: candidatePress,
  hexp: async (ask, code) => {
    const month = (await myTrips(ask)).find((row) => row.month === code);
    return month ? monthTripsAnswer({ ...month, href: ask.page("hexp"), today: ask.today }) : null;
  },
  hlv: leaveSteps,
  hlvt: async (ask, code) => {
    const found = (await leaveByPerson(ask)).find((row) => row.code === code);
    return found ? personLeaveAnswer({ href: ask.page("hlvt"), leave: found.leave, left: found.left, today: ask.today, who: found.who }) : null;
  },
  horg: chartPress,
  hpl: planWeek,
  hpro: probationPress,
  hteam: teamPress,
};
