/**
 * Where Fino's answers come from. Each one is the page's OWN function, asked as the signed-in person: he works out no
 * figure and holds no rule of any module. A question a person may not open is not on their list, and asking for it
 * anyway is refused here, because this file is the access boundary, not the list.
 *
 * A read that fails throws, and he says that the page could not be read. He never says a zero he is not sure of.
 */
import { canAccess, filterEmployeeDirectoryForAccess, type AccessContext } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { forbiddenError } from "@/lib/http/api-errors";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { getEmployeeDirectory, getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { logStructured } from "@/lib/observability/log";

import {
  contractsAnswer,
  deductionText,
  disputesAnswer,
  holidayAnswer,
  joinedLeftAnswer,
  leaveLeftAnswer,
  leaversHoldingAnswer,
  myDeductionsAnswer,
  myDisputeAnswer,
  myExpenseAnswer,
  myRequestAnswer,
  noRecordAnswer,
  onLeaveAnswer,
  payslipAnswer,
  personAnswer,
  probationAnswer,
  recordGapsAnswer,
  waitingAnswer,
  type FinoQueue,
  type FinoWho,
} from "./answers.ts";
import { FINO_FIGURE_KEYS, FINO_FIGURE_QUESTION, mergeFigures, newsAnswer, newsCard, newsLines, type FinoFigureKey, type FinoFigures } from "./news.ts";
import { FINO_QUESTIONS, type FinoQuestionId } from "./questions.ts";
import { keepFinoDay, readFinoState, type FinoPersonState } from "./store.ts";
import type { FinoAnswer, FinoNewsLine, FinoPerson, FinoQuestion, FinoStart, FinoText } from "./types.ts";
import { callText, isWoman, jobText, shiftDay } from "./words.ts";

const DAYS_AHEAD = 30;

// ── who is who ──────────────────────────────────────────────────────────────────────────────────

type People = {
  /** A person by HR ID. `fallback` is the name the page holds, for somebody who is not in the directory. */
  who: (hrId: string | null | undefined, fallback?: { job?: string | null; name?: string | null }) => FinoWho;
  /** The Arabic name of somebody the page names by display name only. */
  named: (name: string | null | undefined) => FinoText | null;
};

async function loadPeople(): Promise<People> {
  const rows = await getEmployeeDirectoryRows({ includeInactive: true });
  const byId = new Map<string, EmployeeDirectoryRow>();
  const byName = new Map<string, FinoText>();
  for (const row of rows) {
    const key = canonicalHrIdKey(row.hrId);
    if (key) byId.set(key, row);
    byName.set(row.displayName.trim().toLowerCase(), nameOf(row));
  }
  return {
    named: (name) => {
      const text = String(name ?? "").trim();
      return text ? byName.get(text.toLowerCase()) ?? { ar: text, en: text } : null;
    },
    who: (hrId, fallback) => {
      const row = byId.get(canonicalHrIdKey(hrId) ?? "");
      if (row) return { href: profileHref(row.hrId), job: jobText(row.jobTitle, row.gender), name: nameOf(row) };
      const name = fallback?.name?.trim() || "—";
      return { href: null, job: jobText(fallback?.job), name: { ar: name, en: name } };
    },
  };
}

const nameOf = (row: Pick<EmployeeDirectoryRow, "displayName" | "nameAr">): FinoText => ({ ar: row.nameAr?.trim() || row.displayName, en: row.displayName });
const profileHref = (hrId: string) => `/employee-360/${encodeURIComponent(hrId)}`;

type Ask = { access: AccessContext; hrId: string; today: string };

// ── the figures more than one answer needs ──────────────────────────────────────────────────────

async function readWaitingLeave({ access }: Ask) {
  const { getVacationRequestsOnMyTurn } = await import("@/lib/approvals-hub/service");
  return getVacationRequestsOnMyTurn(access);
}

async function readProbation({ access }: Ask) {
  const [{ probationDecisionsDue }, { getProbationRows }] = await Promise.all([import("@/lib/needs-you/sources"), import("@/lib/probation/service")]);
  return probationDecisionsDue(await getProbationRows(access));
}

async function readContracts({ access }: Ask) {
  const [{ getContractRenewalDashboardData }, { isDateWithinLifecycleRiskWindow, lifecycleRiskWindows }] = await Promise.all([
    import("@/lib/contracts/service"),
    import("@/lib/lifecycle-risk/metrics"),
  ]);
  const board = await getContractRenewalDashboardData(access);
  return board.rows
    .filter((row) => isDateWithinLifecycleRiskWindow(row.contract_renewal_date, lifecycleRiskWindows.contractRiskDays))
    .map((row) => ({
      date: row.contract_renewal_date,
      hrId: row.hr_id,
      name: row.full_name,
      // Newest first, so the first one is what the managers say now.
      opinion: board.recommendationsUnavailable ? undefined : row.manager_recommendations[0]?.recommendation ?? null,
    }));
}

async function readDisputeCount(): Promise<number> {
  const { countOpenDeductionsDisputes } = await import("@/lib/deductions/comments");
  return countOpenDeductionsDisputes();
}

async function readMyRequest({ hrId }: Ask) {
  const { getOwnLatestLeaveRequests } = await import("@/lib/vacation/own-latest-requests");
  const latest = await getOwnLatestLeaveRequests(hrId, 5);
  return latest.find((request) => ["needs_assignment", "pending_hr", "pending_manager"].includes(request.status)) ?? latest[0] ?? null;
}

async function readMyClaims({ access }: Ask) {
  const [{ listOwnOutstationSubmissions }, { isPassedValidation, myClaimStanding }, { payableExpenseAmount }] = await Promise.all([
    import("@/lib/outstation/service"),
    import("@/lib/outstation/my-claims-summary"),
    import("@/lib/outstation/payable"),
  ]);
  const word = { arrival_photo: "held", departure_photo: "photo", inconsistent: "held", paid: "paid", passed: "passed", rejected: "rejected", review: "review", workload: "held" } as const;
  return (await listOwnOutstationSubmissions(access)).map((claim) => ({
    amount: isPassedValidation(claim) ? payableExpenseAmount(claim.decision?.approvedAmount, claim.claimedTotalAmount) : claim.claimedTotalAmount,
    day: claim.tripStartDate ?? claim.submittedAt ?? "",
    destination: claim.destination,
    id: claim.id,
    standing: word[myClaimStanding(claim)],
  }));
}

/** The person's OWN disputes: a reviewer's lists hold the whole company's, so every row is asked whose it is. */
async function readMyDisputes({ access }: Ask) {
  const [{ listCalendarCases }, { listDeductionCases }, { listDailyCases }, { listDigestCases }] = await Promise.all([
    import("@/lib/dispute-center/calendar"),
    import("@/lib/dispute-center/deduction"),
    import("@/lib/dispute-center/daily"),
    import("@/lib/dispute-center/digest"),
  ]);
  const settled = await Promise.allSettled([listCalendarCases(access), listDeductionCases(access), listDailyCases(access), listDigestCases(access)]);
  if (settled.every((read) => read.status === "rejected")) throw (settled[0] as PromiseRejectedResult).reason;
  const cases = settled
    .flatMap((read) => (read.status === "fulfilled" ? read.value : []))
    .filter((dispute) => dispute.viewer.isOwner)
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .map((dispute) => ({
      day: cairoDay(dispute.lastActivityAt),
      favours: dispute.decision ? dispute.decision.favoursEmployee : null,
      ref: `${dispute.kind}:${dispute.ref}`,
      state: dispute.state,
      title: dispute.title,
    }));
  return { cases, unread: settled.filter((read) => read.status === "rejected").length };
}

/** The Cairo day of a stored moment; a plain day stays the day it is. */
const cairoDay = (moment: string) => (/^\d{4}-\d{2}-\d{2}$/.test(moment) ? moment : currentCairoDateOnlyIso(new Date(moment)));

// ── one question, one page ──────────────────────────────────────────────────────────────────────

type Source = { answer: (ask: Ask) => Promise<FinoAnswer>; may: (access: AccessContext) => Promise<boolean> };

/** Every other queue that waits for this person, each behind its own page's gate. A failed one says so. */
async function readOtherQueues(access: AccessContext): Promise<FinoQueue[]> {
  const [hub, actions, orders, marketing, awareness] = await Promise.all([
    import("@/lib/approvals-hub/service"),
    import("@/lib/action-center/service"),
    import("@/lib/direct-orders/service"),
    import("@/lib/marketing-requests/service"),
    import("@/lib/market-awareness/service"),
  ]);
  const badge = async (read: Promise<{ available: boolean; count: number }>) => {
    const value = await read;
    if (!value.available) throw new Error("The queue could not be read.");
    return value.count;
  };
  const queues: Array<{ count: () => Promise<number>; href: string; may: () => Promise<boolean>; name: FinoText; page: string }> = [
    { count: () => badge(hub.getExcuseAwaitingBadge(access)), href: "/admin/approvals/excuse", may: () => canAccess(access, "leave"), name: { ar: "الأذونات", en: "Excuses" }, page: "Excuse Approvals" },
    { count: () => badge(hub.getPlanAwaitingBadge(access)), href: "/admin/approvals/plan", may: () => canAccess(access, "weekly_plans"), name: { ar: "الخطط", en: "Plans" }, page: "Plan Approvals" },
    { count: () => orders.countDirectOrderAwaitingFast(access), href: "/admin/direct-orders?view=needs-action", may: () => canAccess(access, "direct_orders"), name: { ar: "دايركت أوردرز", en: "Direct orders" }, page: "D.Orders Approvals" },
    { count: async () => (await marketing.getMarketingApproverBadge(access)).count, href: "/admin/marketing-requests/inbox", may: async () => true, name: { ar: "طلبات ماركتنج", en: "Marketing requests" }, page: "Marketing Inbox" },
    { count: async () => (await awareness.getMarketAwarenessDecisionBadge(access)).count, href: "/admin/market-awareness/inbox", may: () => canAccess(access, "market_awareness"), name: { ar: "أنشطة توعية", en: "Awareness activities" }, page: "Awareness Inbox" },
    { count: () => actions.countAwaitingMyActionItems(access, "admin", { strict: true }), href: "/admin/approvals-hub", may: () => canAccess(access, "leave"), name: { ar: "موافقات تانية", en: "Other approvals" }, page: "Other Approvals" },
  ];
  const read = await Promise.all(
    queues.map(async ({ count, href, may, name, page }): Promise<FinoQueue | null> => {
      if (!(await may())) return null;
      try {
        return { count: await count(), href, name, page };
      } catch (error) {
        unreadable(`queue ${page}`, error);
        return { count: null, href, name, page };
      }
    }),
  );
  return read.filter((queue): queue is FinoQueue => queue !== null);
}

/** A page that did not answer. The person is told; this line is for whoever looks at why. */
function unreadable(what: string, error: unknown) {
  logStructured("WARNING", "Fino could not read a page", {
    context: { reason: String((error as { message?: unknown } | null)?.message ?? error), what },
    labels: { event: "fino_source_unreadable" },
  });
}

const everyone = async () => true;

const SOURCES: Record<FinoQuestionId, Source> = {
  contract: {
    answer: async (ask) => {
      const [people, rows] = await Promise.all([loadPeople(), readContracts(ask)]);
      return contractsAnswer({
        href: "/contracts",
        people: rows.map((row) => ({ date: row.date, opinion: row.opinion, who: people.who(row.hrId, { name: row.name }) })),
        today: ask.today,
        until: shiftDay(ask.today, DAYS_AHEAD),
      });
    },
    may: (access) => canAccess(access, "contracts"),
  },
  ded: {
    answer: async ({ access, today }) => {
      const [{ getPortalDeductionLedger }, { deductionCategoryName }] = await Promise.all([import("@/lib/deductions/portal"), import("@/lib/deductions/types")]);
      const month = today.slice(0, 7);
      const { rows } = await getPortalDeductionLedger({ access });
      return myDeductionsAnswer({
        href: "/workspace/deductions",
        month,
        rows: rows.filter((row) => row.monthKey === month).map((row) => ({ category: deductionCategoryName(row.category), dates: row.dates, outcome: row.outcome })),
        today,
      });
    },
    may: (access) => canAccess(access, "employee_profile"),
  },
  disp: {
    answer: async (ask) => {
      const { cases, unread } = await readMyDisputes(ask);
      return myDisputeAnswer({ cases, href: "/admin/disputes", today: ask.today, unread });
    },
    may: (access) => canAccess(access, "attendance"),
  },
  disputes: {
    answer: async ({ access, today }) => {
      const [{ listPublishedDeductionCommentThreads }, { deductionDisputeAwaitsHr }, { isDeductionsDecisionActor }, { listDailyCases }, { dailyDisputeInInbox, disputeWaitsOnReviewer }] = await Promise.all([
        import("@/lib/deductions/portal"),
        import("@/lib/deductions/dispute-waiting"),
        import("@/lib/deductions/permissions"),
        import("@/lib/dispute-center/daily"),
        import("@/lib/dispute-center/state"),
      ]);
      const [people, threads, daily] = await Promise.all([loadPeople(), listPublishedDeductionCommentThreads(), listDailyCases(access)]);
      const { deductionCategoryName } = await import("@/lib/deductions/types");
      const month = threads.flatMap((thread) => {
        const newest = thread.comments[0];
        const waits =
          newest &&
          deductionDisputeAwaitsHr({
            newestLineAt: newest.createdAt,
            newestLineFromEmployee: !isDeductionsDecisionActor({ role: (newest.authorRole ?? "") as AccessContext["role"] }),
            settledAt: thread.settledAt ?? null,
          });
        if (!waits || !thread.line) return [];
        return [
          {
            deduction: deductionText(deductionCategoryName(thread.line.deductionType)),
            since: cairoDay(newest.createdAt),
            who: people.who(thread.line.employeeCode, { name: thread.line.employeeName }),
          },
        ];
      });
      const days = daily
        .filter((dispute) => dailyDisputeInInbox(dispute) && disputeWaitsOnReviewer(dispute.state))
        .map((dispute) => ({
          deduction: dispute.dailyLine ? deductionText(dispute.dailyLine.typeLabel) : { ar: "خصم يومي", en: "Daily deduction" },
          since: cairoDay(dispute.lastActivityAt),
          who: people.who(dispute.employeeHrId, { name: dispute.employeeName }),
        }));
      const waiting = [...month, ...days].sort((a, b) => a.since.localeCompare(b.since));
      return disputesAnswer({ count: waiting.length, href: "/admin/deductions?tab=disputes", people: waiting, today });
    },
    may: async (access) => {
      const { isDeductionsReadActor } = await import("@/lib/deductions/permissions");
      // The page's own list (VIEW_ROLES) leaves the Finance Manager out, whom the module's readers include.
      return isDeductionsReadActor(access) && access.role !== "Finance Manager" && (await canAccess(access, "deductions"));
    },
  },
  exp: {
    answer: async (ask) => myExpenseAnswer({ claims: await readMyClaims(ask), href: "/workspace/submit-expense", today: ask.today }),
    may: (access) => canAccess(access, "outstation", "create"),
  },
  gaps: {
    answer: async ({ access }) => {
      const [{ getEmployeeRecordGaps }, logic, people] = await Promise.all([
        import("@/lib/employees/record-gaps"),
        import("@/lib/employees/record-gaps-logic"),
        loadPeople(),
      ]);
      const { rows } = await getEmployeeRecordGaps(access);
      return recordGapsAnswer({
        counts: logic.recordGapCounts(rows),
        href: "/employees/record-gaps",
        people: rows
          .filter((row) => logic.rowHasRecordGap(row, "all"))
          .sort((a, b) => b.gaps - a.gaps || a.displayName.localeCompare(b.displayName))
          .map((row) => ({
            bank: logic.recordGapBankWord(row.bank),
            medical: logic.recordGapInsuranceWord(row.medicalInsurance),
            social: logic.recordGapInsuranceWord(row.socialInsurance),
            who: people.who(row.hrId, { job: row.jobTitle, name: row.displayName }),
          })),
      });
    },
    may: (access) => canAccess(access, "employees"),
  },
  hol: {
    answer: async ({ today }) => {
      const [{ getConfirmedNationalHolidaysForPeriods }, { employeeHolidayList }] = await Promise.all([
        import("@/lib/vacation/national-holidays"),
        import("@/lib/vacation/employee-holiday-list"),
      ]);
      const from = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
      const { calendarReachable, holidays } = await getConfirmedNationalHolidaysForPeriods(
        [0, 1, 2, 3].map((ahead) => ({ month: ((from + ahead) % 12) + 1, year: Math.floor((from + ahead) / 12) })),
      );
      return holidayAnswer({
        holidays: employeeHolidayList(holidays)
          .filter((holiday) => (holiday.endDate ?? holiday.startDate) >= today)
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
          .map((holiday) => ({ end: holiday.endDate, name: holiday.name, start: holiday.startDate })),
        href: "/workspace/leave-management/vacation-request",
        reachable: calendarReachable,
        today,
      });
    },
    may: (access) => canAccess(access, "leave"),
  },
  holds: {
    answer: async ({ today }) => {
      const [{ getDeviceRegisterData }, people] = await Promise.all([import("@/lib/devices/service"), loadPeople()]);
      const register = await getDeviceRegisterData();
      return leaversHoldingAnswer({
        devices: register.stats.heldByLeavers,
        href: "/devices",
        people: register.leaversHolding.map((leaver) => ({
          devices: leaver.devices.map((device) => device.category),
          lastDay: leaver.lastWorkingDate,
          who: people.who(leaver.employeeHrId, { job: leaver.jobTitle, name: leaver.employeeName }),
        })),
        today,
      });
    },
    may: (access) => canAccess(access, "company_devices"),
  },
  inb: {
    answer: async (ask) => {
      const [people, leave, others, { vacationTypeLabel }] = await Promise.all([
        loadPeople(),
        readWaitingLeave(ask),
        readOtherQueues(ask.access),
        import("@/lib/vacation/calculations"),
      ]);
      return waitingAnswer({
        href: "/admin/approvals/vacation",
        leave: leave.map((row) => ({
          days: row.durationDays,
          end: row.endDate,
          start: row.startDate,
          type: vacationTypeLabel(row.vacationType),
          waitingDays: row.slaAgeDays,
          who: people.who(row.employeeHrId, { name: row.employeeName }),
        })),
        others,
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "leave"),
  },
  join: {
    answer: async ({ today }) => {
      const { peopleWhoWorked } = await import("@/lib/retention/leaving");
      const [people, rows] = await Promise.all([loadPeople(), getEmployeeDirectoryRows({ includeInactive: true })]);
      const month = today.slice(0, 7);
      const worked = peopleWhoWorked(rows, today);
      const during = (day: string | null): day is string => Boolean(day?.startsWith(month));
      const pick = (field: "joinedOn" | "leftOn") =>
        worked.people.flatMap((row) => {
          const day = row[field];
          return during(day) ? [{ day, who: people.who(row.hrId, { job: row.jobTitle, name: row.name }) }] : [];
        });
      return joinedLeftAnswer({
        href: "/retention/leaving",
        joined: pick("joinedOn"),
        left: pick("leftOn"),
        month,
        today,
        withoutLastDay: worked.withoutLastDay,
      });
    },
    may: (access) => canAccess(access, "retention"),
  },
  left: {
    answer: async ({ access }) => {
      const [{ getVacationRequestPageData }, { availableBalanceAfterPending }] = await Promise.all([
        import("@/lib/vacation/service"),
        import("@/lib/vacation/calculations"),
      ]);
      const page = await getVacationRequestPageData(access);
      if (page.pendingPaidDaysUnread.includes("annual")) throw new Error("The days waiting for approval could not be read.");
      const waiting = page.pendingPaidDaysByType.annual ?? 0;
      return leaveLeftAnswer({
        balance: page.balance
          ? {
              left: availableBalanceAfterPending(page.balance.balanceBeforeDays, waiting),
              taken: page.balance.usedPaidDays,
              yearly: page.balance.entitlementDays,
            }
          : null,
        firstSixMonths: page.balance?.unpaidReason === "first_six_months",
        reportHref: "/workspace/leave-management/vacation-report",
        requestHref: "/workspace/leave-management/vacation-request",
        waiting,
      });
    },
    may: (access) => canAccess(access, "leave", "create"),
  },
  news: {
    answer: async (ask) => {
      const [state, allowed, rows] = await Promise.all([readFinoState(ask.hrId), allowedQuestions(ask.access), getEmployeeDirectoryRows({ includeInactive: true })]);
      const { lines, since, unread } = await readDay(ask, state, allowed, rows);
      return newsAnswer({ lines, since, today: ask.today, unread });
    },
    may: everyone,
  },
  norec: {
    answer: async ({ access, today }) => {
      const [{ loadFieldAbsencePage }, people] = await Promise.all([import("@/lib/field-absence/server/service"), loadPeople()]);
      const { calendar } = await loadFieldAbsencePage(access, { view: "week", week: today });
      const day = calendar.days.find((row) => row.date === calendar.today);
      if (!day) throw new Error("The absence calendar has no day for today.");
      return noRecordAnswer({
        expected: day.expected,
        href: "/admin/field-absence",
        kind: day.kind,
        people: day.notSeen.map((entry) => ({
          area: entry.areaName ?? entry.regionName,
          line: entry.lineName,
          manager: people.named(entry.managerName),
          who: people.who(entry.key, { job: entry.tierLabel, name: entry.name }),
        })),
        unread: calendar.judged ? [] : calendar.unreadable.length ? calendar.unreadable.map(String) : ["Phoenix CRM"],
      });
    },
    may: async (access) => {
      const { canReadFieldAbsence } = await import("@/lib/field-absence/access");
      return canReadFieldAbsence(access) && (await canAccess(access, "field_absence"));
    },
  },
  off: {
    answer: async ({ today }) => {
      const [{ listOnVacationToday }, people] = await Promise.all([import("@/lib/vacation/on-vacation-today"), loadPeople()]);
      const rows = await listOnVacationToday(today);
      return onLeaveAnswer({
        // The page opens on the same people: approved, today, applied.
        href: `/admin/vacation-report?startDate=${today}&endDate=${today}&source=HR%20Approved&applied=1`,
        people: rows.map((row) => ({ lastDay: row.endDate, part: row.dayPartLabel, type: row.typeLabel, who: people.who(row.hrId, { name: row.name }) })),
        today,
      });
    },
    may: async (access) => {
      const { canReadCompanyVacationReport } = await import("@/lib/auth/permissions");
      return canReadCompanyVacationReport(access) && (await canAccess(access, "leave"));
    },
  },
  pay: { answer: async () => payslipAnswer("/workspace/payslips"), may: (access) => canAccess(access, "payslips") },
  prob: {
    answer: async (ask) => {
      const [people, rows] = await Promise.all([loadPeople(), readProbation(ask)]);
      return probationAnswer({
        href: "/probation",
        people: rows.map((row) => ({ daysLeft: row.days_remaining, end: row.probation_end_date, who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }) })),
        today: ask.today,
        until: shiftDay(ask.today, DAYS_AHEAD),
      });
    },
    may: async (access) => {
      const { canReadAllProbation } = await import("@/lib/probation/service");
      return canReadAllProbation(access) && (await canAccess(access, "probation"));
    },
  },
  reqw: {
    answer: async (ask) => {
      const request = await readMyRequest(ask);
      let steps: Parameters<typeof myRequestAnswer>[0]["steps"] = [];
      if (request) {
        const { getOwnLeaveRequestSteps } = await import("@/lib/vacation/own-latest-requests");
        try {
          const [rows, people] = await Promise.all([getOwnLeaveRequestSteps(ask.hrId, request.id), loadPeople()]);
          steps = rows.map((step) => ({
            decidedOn: step.decidedAt ? cairoDay(step.decidedAt) : null,
            hr: step.stepKey === "hr",
            order: step.order,
            status: step.status,
            who: step.approverHrId ? people.who(step.approverHrId, { name: step.approverHrId }).name : null,
          }));
        } catch (error) {
          unreadable("the steps of the person's own leave request", error);
          steps = null;
        }
      }
      return myRequestAnswer({
        href: "/workspace/leave-management/vacation-report",
        request: request && {
          days: request.durationDays,
          end: request.endDate,
          sentOn: cairoDay(request.createdAt),
          start: request.startDate,
          status: request.status,
          type: request.typeLabel,
        },
        steps,
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "leave"),
  },
};

async function askFor(access: AccessContext): Promise<Ask> {
  const hrId = access.hrId?.trim();
  if (!hrId) throw forbiddenError("This account has no employee record.");
  return { access, hrId, today: currentCairoDateOnlyIso() };
}

/** The page's gate, and the pages the owner fenced this seat off although a key of theirs would open them. */
const mayAsk = async (access: AccessContext, question: (typeof FINO_QUESTIONS)[number]) =>
  !isPageFencedForRole(access.role, question.href) && (await SOURCES[question.id].may(access));

async function allowedQuestions(access: AccessContext) {
  const allowed = await Promise.all(FINO_QUESTIONS.map(async (question) => ((await mayAsk(access, question)) ? question : null)));
  return allowed.filter((question) => question !== null);
}

const mayFindPeople = async (access: AccessContext) => !isPageFencedForRole(access.role, "/employee-360") && (await canAccess(access, "employees"));

/** One answer. A question outside the person's own access is refused, whatever the browser asks for. */
export async function answerFinoQuestion(access: AccessContext, id: string): Promise<FinoAnswer> {
  const ask = await askFor(access);
  if (id.startsWith("@")) return answerPerson(ask, id.slice(1));
  const question = FINO_QUESTIONS.find((entry) => entry.id === id);
  if (!question || !(await mayAsk(access, question))) throw forbiddenError("This question is not on your list.");
  return SOURCES[question.id].answer(ask);
}

async function answerPerson({ access, today }: Ask, hrId: string): Promise<FinoAnswer> {
  const key = canonicalHrIdKey(hrId);
  const row = key && (await mayFindPeople(access)) ? (await visiblePeople(access)).find((person) => canonicalHrIdKey(person.hrId) === key) : null;
  if (!row) throw forbiddenError("This person is not on your list.");
  const [{ canViewEmployeeLeaveRecord, getEmployeeAnnualLeaveBalanceDays }, { listOnVacationToday }, people] = await Promise.all([
    import("@/lib/vacation/service"),
    import("@/lib/vacation/on-vacation-today"),
    loadPeople(),
  ]);
  // The leave section of Employee 360 asks these two; without them the card says nothing about leave.
  const seesLeave = (await canAccess(access, "leave")) && (await canViewEmployeeLeaveRecord(access, row.hrId));
  const [left, away] = seesLeave
    ? await Promise.all([
        getEmployeeAnnualLeaveBalanceDays(row.hrId).catch((error) => {
          unreadable("a leave balance", error);
          return null;
        }),
        listOnVacationToday(today),
      ])
    : [undefined, []];
  return personAnswer({
    annualLeaveLeft: left,
    joined: row.hireDate,
    lastDay: row.lastWorkingDate,
    line: row.lineName,
    manager: row.managerHrId ? people.who(row.managerHrId, { name: row.managerName }).name : null,
    onLeaveUntil: away.find((leave) => canonicalHrIdKey(leave.hrId) === key)?.endDate ?? null,
    today,
    who: people.who(row.hrId),
  });
}

const visiblePeople = async (access: AccessContext) => filterEmployeeDirectoryForAccess(await getEmployeeDirectory(), access).employees;

// ── the morning ─────────────────────────────────────────────────────────────────────────────────

/** A page slower than this is left out of the news; he is never kept waiting for one. */
const FIGURE_WAIT_MS = 9_000;

/** Today's figures, each read on its own. One that fails or is slow is in `unread`: never a zero, and never silent. */
async function readFigures(ask: Ask, keys: readonly FinoFigureKey[]): Promise<{ figures: FinoFigures; unread: FinoFigureKey[] }> {
  const reads: Record<FinoFigureKey, () => Promise<unknown>> = {
    disputes: readDisputeCount,
    myDispute: async () => {
      const { cases, unread: missing } = await readMyDisputes(ask);
      if (missing) throw new Error("One kind of dispute could not be read.");
      return cases[0] ? { favours: cases[0].favours, ref: cases[0].ref, state: cases[0].state } : null;
    },
    myExpense: async () => {
      const [claim] = await readMyClaims(ask);
      return claim ? { id: claim.id, standing: claim.standing } : null;
    },
    myRequest: async () => {
      const request = await readMyRequest(ask);
      return request ? { id: request.id, status: request.status } : null;
    },
    opinions: async () => {
      const rows = await readContracts(ask);
      if (rows.some((row) => row.opinion === undefined)) throw new Error("The managers' opinions could not be read.");
      return Object.fromEntries(rows.map((row) => [row.hrId, row.opinion ?? null]));
    },
    probation: async () => (await readProbation(ask)).map((row) => row.hr_id).sort(),
    waiting: async () => (await readWaitingLeave(ask)).map((row) => row.id).sort(),
  };
  const figures: Record<string, unknown> = {};
  const unread: FinoFigureKey[] = [];
  await Promise.all(
    keys.map(async (key) => {
      let clock: ReturnType<typeof setTimeout> | undefined;
      try {
        figures[key] = await Promise.race([
          reads[key](),
          new Promise((_, reject) => {
            clock = setTimeout(() => reject(new Error("The page took too long.")), FIGURE_WAIT_MS);
          }),
        ]);
      } catch (error) {
        unreadable(`the figure "${key}"`, error);
        unread.push(key);
      } finally {
        clearTimeout(clock);
      }
    }),
  );
  return { figures: figures as FinoFigures, unread };
}

type Day = { lines: FinoNewsLine[]; since: string | null; unread: FinoFigureKey[] };

/**
 * What changed for this person, worked out once a day and kept. The lines are filtered by what the person may ask NOW:
 * a seat that lost a page at noon does not go on reading the morning's line about it.
 */
async function readDay(ask: Ask, state: FinoPersonState, allowed: Array<{ id: FinoQuestionId }>, rows: EmployeeDirectoryRow[]): Promise<Day> {
  const { hrId, today } = ask;
  const mine = new Set<string>(allowed.map((question) => question.id));
  const keys = FINO_FIGURE_KEYS.filter((key) => mine.has(FINO_FIGURE_QUESTION[key]));
  const forMe = (day: Day): Day => ({ ...day, lines: day.lines.filter((line) => mine.has(line.id)), unread: day.unread.filter((key) => keys.includes(key)) });
  if (state.figuresOn === today) return forMe({ lines: state.news, since: state.newsSince, unread: state.figures.unread ?? [] });

  const { figures, unread } = await readFigures(ask, keys);
  // Not one page answered: the day is not kept, so the next opening asks again, and nobody is told that all is quiet.
  if (keys.length && unread.length === keys.length) throw new Error("None of the pages answered.");
  const since = state.figuresOn && state.figuresOn < today ? state.figuresOn : null;
  const names = new Map(rows.map((row) => [canonicalHrIdKey(row.hrId), nameOf(row)]));
  const lines = since
    ? newsLines({ before: state.figures, nameOf: (id) => names.get(canonicalHrIdKey(id)) ?? { ar: "موظف", en: "An employee" }, now: figures, since, today })
    : [];
  await keepFinoDay(hrId, { figures: mergeFigures(state.figures, figures, unread), news: lines, since, today }).catch((error) => unreadable("keeping today's figures", error));
  return forMe({ lines, since, unread });
}

/** Everything he needs to stand on the page: who this is, what they may ask, and what changed since last time. */
export async function startFinoFor(access: AccessContext): Promise<FinoStart> {
  const ask = await askFor(access);
  const { hrId, today } = ask;
  const [rows, state, questions, findsPeople, pages] = await Promise.all([
    getEmployeeDirectoryRows({ includeInactive: true }),
    readFinoState(hrId).catch((error) => {
      // What he remembers is a comfort, not a condition: without it he still answers.
      unreadable("the kept row of this person", error);
      return null;
    }),
    allowedQuestions(access),
    mayFindPeople(access),
    pagesOf(access),
  ]);
  const me = rows.find((row) => canonicalHrIdKey(row.hrId) === canonicalHrIdKey(hrId));
  if (!me) throw forbiddenError("This account has no employee record.");

  const day =
    state &&
    (await readDay(ask, state, questions, rows).catch((error) => {
      unreadable("what changed since the last opening", error);
      return null;
    }));

  const people: FinoPerson[] = findsPeople
    ? (await visiblePeople(access)).map((row) => ({
        href: profileHref(row.hrId),
        id: row.hrId,
        name: row.displayName,
        nameAr: row.nameAr?.trim() ?? "",
        note: [row.jobTitle, row.lineName, row.areaName].filter(Boolean).join(" · "),
        page: "Employee 360",
      }))
    : [];

  return {
    birthday: isBirthday(me.birthDate, today) && state?.birthdaySeenOn !== today,
    news: newsCard({
      lines: day?.lines ?? [],
      show: Boolean(day?.since) && state?.newsSeenOn !== today,
      since: day?.since ?? null,
      today,
      unread: day?.unread ?? [],
    }),
    pages,
    people,
    person: { call: callText(me), female: isWoman(me.gender), key: me.hrId },
    questions: questions as FinoQuestion[],
    saved: state?.saved.filter((id) => questions.some((question) => question.id === id)) ?? [],
    today,
  };
}

/** Born on 29 February: 28 February in a year without one. */
export function isBirthday(birthDate: string | null | undefined, today: string): boolean {
  const day = /^\d{4}-(\d{2}-\d{2})/.exec(String(birthDate ?? ""))?.[1];
  if (!day) return false;
  if (day === "02-29" && today.slice(5) === "02-28") return shiftDay(today, 1).slice(5) !== "02-29";
  return day === today.slice(5);
}

/** The pages today's search finds for this person, and no other. */
async function pagesOf(access: AccessContext): Promise<Array<{ href: string; label: string }>> {
  const [permissions, { buildCommandPaletteItems }, { resolveModuleLocksForAccess }, { isNavItemLockedFor }] = await Promise.all([
    import("@/lib/auth/permissions"),
    import("@/lib/navigation/command-palette-items"),
    import("@/lib/auth/module-locks"),
    import("@/lib/navigation/module-catalog"),
  ]);
  const mode = permissions.usesHrNamespace(access.role) ? "hr" : permissions.resolveNavigationMode(access);
  const [matrix, locks] = await Promise.all([permissions.getPermissionMatrix(), resolveModuleLocksForAccess(access)]);
  const locked = locks.map((lock) => lock.moduleKey);
  const seen = new Set<string>();
  return buildCommandPaletteItems(mode, permissions.buildPermissionLookup(matrix, access.role), access.role)
    .filter((item) => !isNavItemLockedFor(item, locked))
    .flatMap(({ href, label }) => {
      if (seen.has(`${label}|${href}`)) return [];
      seen.add(`${label}|${href}`);
      return [{ href, label }];
    });
}

