/**
 * Where Fino's answers come from. Each one is the page's OWN function, asked as the signed-in person: he works out no
 * figure and holds no rule of any module. A question a person may not open is not on their list, and asking for it
 * anyway is refused here, because this file is the access boundary, not the list.
 *
 * A read that fails throws, and he says that the page could not be read. He never says a zero he is not sure of.
 */
import { canAskCloudflareText } from "@/lib/ai/cloudflare-text";
import { canAccess, filterEmployeeDirectoryForAccess, type AccessContext } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { forbiddenError } from "@/lib/http/api-errors";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { getEmployeeDirectory, getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";

import { finoKeeps } from "./access.ts";
import {
  askHrAboutLeaveAnswer,
  bellAnswer,
  contractsAnswer,
  deductionCausesAnswer,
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
} from "./answers.ts";
import { isClosingKey, isPharmacyKey, readClosingKey, readPharmacyKey } from "./closing-answers.ts";
import { answerClosing, answerPharmacies, CLOSING_SOURCES, notInYourSales, productsToAsk } from "./closing-sources.ts";
import { FINO_FIGURE_KEYS, FINO_FIGURE_QUESTION, mergeFigures, newsAnswer, newsCard, newsLines, type FinoFigureKey, type FinoFigures } from "./news.ts";
import { lockedAnswer } from "./field-answers.ts";
import { answerCustomer, answerFind, crmClosedOnThisPhone, customersToAsk, FIELD_SOURCES, mayFindCustomers } from "./field-sources.ts";
import { mayBeAskedAbout, splitAsked } from "./clarify.ts";
import { isCustomerKey } from "./customers.ts";
import { answerGuide, guidesFor } from "./guides.ts";
import { howKey, isHowKey } from "./how.ts";
import { noticesToKnow } from "./notices.ts";
import { OFFICE_SOURCES } from "./office-sources.ts";
import { FINO_LINES, pageNameFor, type FinoClosingQuestionId, type FinoFieldQuestionId, type FinoLine, type FinoOfficeQuestionId, type FinoQuestionId, type FinoSalesQuestionId, type FinoTeamQuestionId } from "./questions.ts";
import type { HiringQuestionId } from "./hr/hiring-questions.ts";
import { HIRING_DRILLS, HIRING_SOURCES } from "./hr/hiring-sources.ts";
import type { PayQuestionId } from "./hr/pay-questions.ts";
import { PAY_DRILLS, PAY_SOURCES } from "./hr/pay-sources.ts";
import type { RecordsQuestionId } from "./hr/records-questions.ts";
import { RECORDS_DRILLS, RECORDS_SOURCES } from "./hr/records-sources.ts";
import type { TimeQuestionId } from "./hr/time-questions.ts";
import { TIME_DRILLS, TIME_SOURCES } from "./hr/time-sources.ts";
import { HR_SEATS } from "./hr/seats.ts";
import { HR_TOPIC_NAMES, hrTopicOf } from "./hr/topics.ts";
import type { BusinessQuestionId } from "./marketing/business-questions.ts";
import { BUSINESS_DRILLS, BUSINESS_SOURCES } from "./marketing/business-sources.ts";
import type { KpisQuestionId } from "./marketing/kpis-questions.ts";
import { KPIS_DRILLS, KPIS_SOURCES } from "./marketing/kpis-sources.ts";
import type { PeopleQuestionId } from "./marketing/people-questions.ts";
import { PEOPLE_DRILLS, PEOPLE_SOURCES } from "./marketing/people-sources.ts";
import { isMarketingKey, MARKETERS, readMarketingKey, type Drill } from "./marketing/press.ts";
import { TOPIC_NAMES, topicOf } from "./marketing/topics.ts";
import type { VisitsQuestionId } from "./marketing/visits-questions.ts";
import { VISITS_DRILLS, VISITS_SOURCES } from "./marketing/visits-sources.ts";
import { readOtherQueues } from "./queues.ts";
import { SALES_SOURCES, weakestReps } from "./sales-sources.ts";
import { isRepKey, readRepKey, REP_LISTS, repActions, WEAKEST, type RepList } from "./team-answers.ts";
import { answerRep, TEAM_SOURCES } from "./team-sources.ts";
import { CEO_HR_ID, cairoDay, inPortal, loadPeople, nameOf, profileHref, unreadable, type Ask, type Source } from "./people.ts";
import { keepFinoDay, readFinoState, type FinoPersonState } from "./store.ts";
import type { FinoAnswer, FinoNewsLine, FinoPerson, FinoQuestion, FinoStart } from "./types.ts";
import { isFindKey, readFindKey } from "./whose-list.ts";
import { callText, isWoman, shiftDay } from "./words.ts";

const DAYS_AHEAD = 30;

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
    // A trip that owes his location again and no photo must not be told a photo is missing.
    standing: claim.locationOnly && myClaimStanding(claim) === "departure_photo" ? ("location" as const) : word[myClaimStanding(claim)],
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

// ── one question, one page ──────────────────────────────────────────────────────────────────────

/** The most the bell's own reader gives at once. */
const BELL_READS = 20;

/** Each notice a press away from its page; opening it reads it on the bell too. */
async function answerBell({ access, today }: Ask): Promise<FinoAnswer> {
  const { listInAppNotificationsForViewer } = await import("@/lib/notifications/in-app");
  return bellAnswer({ notices: noticesToKnow(await listInAppNotificationsForViewer(access, BELL_READS), today), read: BELL_READS, today });
}

/** The questions of the HR Manager's seat, and everybody's about themselves. The other seats' are in the three files beside this one. */
const OWN_SOURCES: Record<Exclude<FinoQuestionId, FinoFieldQuestionId | FinoOfficeQuestionId | FinoSalesQuestionId | FinoTeamQuestionId | FinoClosingQuestionId | BusinessQuestionId | KpisQuestionId | PeopleQuestionId | VisitsQuestionId | HiringQuestionId | PayQuestionId | RecordsQuestionId | TimeQuestionId>, Source> = {
  // The bell is the person's own and asks for no page's permission.
  bell: { answer: answerBell, may: async (access) => Boolean(access.hrId?.trim()) },
  // Not his to answer: whoever types it is sent to HR (owner, 31 Dec 2026).
  carry: {
    answer: async ({ access }) => askHrAboutLeaveAnswer({ how: inPortal(access) ? howKey("hr_support_request") : null }),
    may: (access) => canAccess(access, "leave", "create"),
  },
  cause: {
    answer: async ({ hrId, page }) => {
      const [{ deductionCausesFor }, { readAttendancePolicy }] = await Promise.all([import("@/lib/deductions/causes"), import("@/lib/attendance/policy-explainer-loader")]);
      const [rows, policy] = await Promise.all([getEmployeeDirectoryRows({ includeInactive: true }), readAttendancePolicy(hrId)]);
      const me = rows.find((row) => canonicalHrIdKey(row.hrId) === canonicalHrIdKey(hrId));
      if (!me) throw new Error("This account has no employee record.");
      return deductionCausesAnswer({ causes: deductionCausesFor({ hrId, jobTitle: me.jobTitle, punches: policy.punches }), hours: policy.explainer, href: page("cause") });
    },
    may: (access) => canAccess(access, "employee_profile"),
  },
  contract: {
    answer: async (ask) => {
      const [people, rows] = await Promise.all([loadPeople(ask.access), readContracts(ask)]);
      return contractsAnswer({
        href: ask.page("contract"),
        people: rows.map((row) => ({ date: row.date, opinion: row.opinion, who: people.who(row.hrId, { name: row.name }) })),
        today: ask.today,
        until: shiftDay(ask.today, DAYS_AHEAD),
      });
    },
    may: (access) => canAccess(access, "contracts"),
  },
  ded: {
    answer: async ({ access, page, today, when }) => {
      const { getPublishedDeductions } = await import("@/lib/deductions/published");
      return myDeductionsAnswer({ ...(await getPublishedDeductions(access, today, when && when < today.slice(0, 7) ? when : undefined)), href: page("ded"), month: when, today });
    },
    may: (access) => canAccess(access, "employee_profile"),
  },
  disp: {
    answer: async (ask) => {
      const { cases, unread } = await readMyDisputes(ask);
      return myDisputeAnswer({ cases, href: ask.page("disp"), today: ask.today, unread });
    },
    may: (access) => canAccess(access, "attendance"),
  },
  disputes: {
    answer: async ({ access, page, today }) => {
      const [{ listPublishedDeductionCommentThreads }, { deductionDisputeAwaitsHr }, { isDeductionsDecisionActor }, { listDailyCases }, { dailyDisputeInInbox, disputeWaitsOnReviewer }] = await Promise.all([
        import("@/lib/deductions/portal"),
        import("@/lib/deductions/dispute-waiting"),
        import("@/lib/deductions/permissions"),
        import("@/lib/dispute-center/daily"),
        import("@/lib/dispute-center/state"),
      ]);
      const [people, threads, daily] = await Promise.all([loadPeople(access), listPublishedDeductionCommentThreads(), listDailyCases(access)]);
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
      return disputesAnswer({ count: waiting.length, href: page("disputes"), people: waiting, today });
    },
    may: async (access) => {
      const { isDeductionsReadActor } = await import("@/lib/deductions/permissions");
      // The page's own list (VIEW_ROLES) leaves the Finance Manager out, whom the module's readers include.
      return isDeductionsReadActor(access) && access.role !== "Finance Manager" && (await canAccess(access, "deductions"));
    },
  },
  exp: {
    answer: async (ask) => myExpenseAnswer({ claims: await readMyClaims(ask), href: ask.page("exp"), today: ask.today }),
    may: (access) => canAccess(access, "outstation", "create"),
  },
  gaps: {
    answer: async ({ access, page }) => {
      const [{ getEmployeeRecordGaps }, logic, people] = await Promise.all([
        import("@/lib/employees/record-gaps"),
        import("@/lib/employees/record-gaps-logic"),
        loadPeople(access),
      ]);
      const { rows } = await getEmployeeRecordGaps(access);
      return recordGapsAnswer({
        counts: logic.recordGapCounts(rows),
        href: page("gaps"),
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
    answer: async ({ page, today }) => {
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
          .map((holiday) => ({ end: holiday.endDate, name: holiday.name, onGoogle: holiday.source === "google_calendar", start: holiday.startDate })),
        href: page("hol"),
        reachable: calendarReachable,
        today,
      });
    },
    may: (access) => canAccess(access, "leave"),
  },
  holds: {
    answer: async ({ access, page, today }) => {
      const [{ getDeviceRegisterData }, people] = await Promise.all([import("@/lib/devices/service"), loadPeople(access)]);
      const register = await getDeviceRegisterData();
      return leaversHoldingAnswer({
        devices: register.stats.heldByLeavers,
        href: page("holds"),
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
        loadPeople(ask.access),
        readWaitingLeave(ask),
        readOtherQueues(ask.access),
        import("@/lib/vacation/calculations"),
      ]);
      return waitingAnswer({
        href: ask.page("inb"),
        leave: leave.map((row) => ({
          days: row.durationDays,
          end: row.endDate,
          start: row.startDate,
          type: ask.access.role === "Super Admin" ? vacationTypeLabel(row.vacationType) : null,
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
    answer: async ({ access, page, today, when }) => {
      const { peopleWhoWorked } = await import("@/lib/retention/leaving");
      const [people, rows] = await Promise.all([loadPeople(access), getEmployeeDirectoryRows({ includeInactive: true })]);
      const month = when ?? today.slice(0, 7);
      const worked = peopleWhoWorked(rows, today);
      const during = (day: string | null): day is string => Boolean(day?.startsWith(month));
      const pick = (field: "joinedOn" | "leftOn") =>
        worked.people.flatMap((row) => {
          const day = row[field];
          return during(day) ? [{ day, who: people.who(row.hrId, { job: row.jobTitle, name: row.name }) }] : [];
        });
      return joinedLeftAnswer({
        href: page("join"),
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
    answer: async ({ access, page: at }) => {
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
        how: inPortal(access) ? howKey("leave_request") : null,
        reportHref: at("reqw"),
        requestHref: at("left"),
        waiting,
      });
    },
    may: (access) => canAccess(access, "leave", "create"),
  },
  news: {
    answer: async (ask) => {
      const [state, allowed, rows] = await Promise.all([readFinoState(ask.hrId), allowedQuestions(ask.access), getEmployeeDirectoryRows({ includeInactive: true })]);
      const { compared, lines, since, unread } = await readDay(ask, state, allowed, rows);
      return newsAnswer({ compared, lines, since, today: ask.today, unread });
    },
    // The news compares with what he kept, and he keeps nothing while the owner looks at a seat.
    may: async (access) => finoKeeps(access),
  },
  norec: {
    answer: async ({ access, page, today }) => {
      const [{ loadFieldAbsencePage }, people] = await Promise.all([import("@/lib/field-absence/server/service"), loadPeople(access)]);
      const { calendar } = await loadFieldAbsencePage(access, { view: "week", week: today });
      const day = calendar.days.find((row) => row.date === calendar.today);
      if (!day) throw new Error("The absence calendar has no day for today.");
      return noRecordAnswer({
        expected: day.expected,
        href: page("norec"),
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
    answer: async ({ access, page, today }) => {
      const [{ listOnVacationToday }, people] = await Promise.all([import("@/lib/vacation/on-vacation-today"), loadPeople(access)]);
      const rows = await listOnVacationToday(today);
      return onLeaveAnswer({
        // The page opens on the same people: approved, today, applied.
        href: `${page("off")}?startDate=${today}&endDate=${today}&source=HR%20Approved&applied=1`,
        people: rows.map((row) => ({ lastDay: row.endDate, part: row.dayPartLabel, type: row.typeLabel, who: people.who(row.hrId, { name: row.name }) })),
        today,
      });
    },
    may: async (access) => {
      const { canReadCompanyVacationReport } = await import("@/lib/auth/permissions");
      return canReadCompanyVacationReport(access) && (await canAccess(access, "leave"));
    },
  },
  pay: { answer: async ({ page }) => payslipAnswer(page("pay")), may: (access) => canAccess(access, "payslips") },
  prob: {
    answer: async (ask) => {
      const [people, rows] = await Promise.all([loadPeople(ask.access), readProbation(ask)]);
      return probationAnswer({
        href: ask.page("prob"),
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
          const [rows, people] = await Promise.all([getOwnLeaveRequestSteps(ask.hrId, request.id), loadPeople(ask.access)]);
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
        href: ask.page("reqw"),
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

const SOURCES: Record<FinoQuestionId, Source> = { ...OWN_SOURCES, ...FIELD_SOURCES, ...OFFICE_SOURCES, ...SALES_SOURCES, ...TEAM_SOURCES, ...CLOSING_SOURCES, ...KPIS_SOURCES, ...VISITS_SOURCES, ...BUSINESS_SOURCES, ...PEOPLE_SOURCES, ...HIRING_SOURCES, ...RECORDS_SOURCES, ...TIME_SOURCES, ...PAY_SOURCES };
const DRILLS: Partial<Record<FinoQuestionId, Drill>> = { ...KPIS_DRILLS, ...VISITS_DRILLS, ...BUSINESS_DRILLS, ...PEOPLE_DRILLS, ...HIRING_DRILLS, ...RECORDS_DRILLS, ...TIME_DRILLS, ...PAY_DRILLS };

async function askFor(access: AccessContext): Promise<Ask> {
  const hrId = access.hrId?.trim() ?? "";
  // Only the owner, looking at an office seat, stands on a page with nobody in the seat.
  if (!hrId && !access.seatView) throw forbiddenError("This account has no employee record.");
  return {
    access,
    hrId,
    page: (id) => pageOf(access, FINO_LINES.find((question) => question.id === id)!) ?? "",
    today: currentCairoDateOnlyIso(),
  };
}

/** The address of the question's page on this person's own side of Phoenix; null when that side has no such page. */
const pageOf = (access: AccessContext, question: FinoLine): string | null => (inPortal(access) ? question.portal : question.admin);

/**
 * Whether this person is offered the question, and answered when they ask it: it is one of their seat's own, their
 * side of Phoenix has its page, the page is not one the owner fenced the seat off, and the page's own gate opens.
 * The owner may ask the questions of every seat whose page he can open.
 */
async function mayAsk(access: AccessContext, question: (typeof FINO_LINES)[number]): Promise<boolean> {
  const { seats } = question;
  if (seats && !seats.includes(access.role) && access.role !== "Super Admin") return false;
  if (question.section !== "job" && !access.hrId?.trim()) return false;
  const href = pageOf(access, question);
  if (href === null || isPageFencedForRole(access.role, href)) return false;
  const [{ resolveModuleLocksForAccess }, { resolveLockedModuleForPath }] = await Promise.all([import("@/lib/auth/module-locks"), import("@/lib/navigation/module-catalog")]);
  const locks = await resolveModuleLocksForAccess(access);
  if (locks.length && resolveLockedModuleForPath(href.split("?")[0], locks.map((lock) => lock.moduleKey))) return false;
  return SOURCES[question.id].may(access);
}

/** The headings of a seat whose list is long; the other seats' lists have none. */
function headingsOf(role: string): { names: readonly string[]; of: (id: string) => string | undefined } | null {
  if ((MARKETERS as readonly string[]).includes(role)) return { names: TOPIC_NAMES, of: topicOf };
  return (HR_SEATS as readonly string[]).includes(role) ? { names: HR_TOPIC_NAMES, of: hrTopicOf } : null;
}

/** The person's own list, as the box shows it: their seat's questions first, and the other seats' behind one press. */
async function allowedQuestions(access: AccessContext): Promise<Array<FinoQuestion & { id: FinoQuestionId }>> {
  const allowed = await Promise.all(FINO_LINES.map(async (question) => ((await mayAsk(access, question)) ? question : null)));
  const topics = headingsOf(access.role);
  const list = allowed.flatMap((question): Array<FinoQuestion & { id: FinoQuestionId }> => {
    if (!question) return [];
    const { ar, i, id, k, seats, t } = question;
    const section = question.section === "job" && seats && !seats.includes(access.role) ? "more" : question.section;
    return [{ ar, href: pageOf(access, question) ?? "", i, id, k, p: pageNameFor(question, access.role, inPortal(access)), section, t, ...(topics && section === "job" ? { topic: topics.of(id) } : {}) }];
  });
  return topics ? list.sort((a, b) => topics.names.indexOf(a.topic ?? "") - topics.names.indexOf(b.topic ?? "")) : list;
}

/** What a person's words can lead to, for the free AI that is asked when he is not sure: their questions, then their guides. */
export async function questionsToChooseFrom(access: AccessContext): Promise<FinoQuestion[]> {
  const mine = canonicalHrIdKey(access.hrId);
  const line = getEmployeeDirectoryRows({ includeInactive: true }).then((rows) => rows.find((row) => canonicalHrIdKey(row.hrId) === mine)?.lineName ?? null);
  const guides = line.then((name) => guidesFor(access, name)).catch((error) => {
    unreadable("the how-to pages", error);
    return [];
  });
  return [...(await allowedQuestions(access)), ...(await guides)];
}

/** The pages that ask a phone for its owner's fingerprint before they open. */
const CRM_PAGES = "/employee-portals/field-crm";

/** One answer. A question outside the person's own access is refused, whatever the browser asks for. */
export async function answerFinoQuestion(access: AccessContext, asked: string): Promise<FinoAnswer> {
  const { base: id, when } = splitAsked(asked);
  const today = await askFor(access);
  // The browser names a month or a day out of the few he offers; anything else is refused like a question off the list.
  if (when && !mayBeAskedAbout(isRepKey(id.slice(1)) ? periodOfRepKey(id.slice(1)) : isClosingKey(id.slice(1)) ? "smon" : id, when, today.today)) throw forbiddenError("This question is not on your list.");
  const ask: Ask = when ? { ...today, when } : today;
  if (id.startsWith("@") && isHowKey(id.slice(1))) return answerHow(ask, id.slice(1));
  if (id.startsWith("@") && isFindKey(id.slice(1))) return answerSearch(ask, readFindKey(id.slice(1)));
  if (id === `@${WEAKEST.key}`) {
    if (!(await mayAsk(access, questionOf("best")))) throw forbiddenError("This question is not on your list.");
    return weakestReps(ask);
  }
  if (id.startsWith("@") && isRepKey(id.slice(1))) return answerRepOfTeam(ask, id.slice(1));
  if (id.startsWith("@") && (isClosingKey(id.slice(1)) || isPharmacyKey(id.slice(1)))) return answerOfClosing(ask, id.slice(1));
  if (id.startsWith("@") && isMarketingKey(id.slice(1))) return answerOfMarketing(ask, id.slice(1));
  if (id.startsWith("@")) return isCustomerKey(id.slice(1)) ? answerOwnCustomer(ask, id.slice(1)) : answerPerson(ask, id.slice(1));
  const question = FINO_LINES.find((entry) => entry.id === id);
  if (!question || !(await mayAsk(access, question))) throw forbiddenError("This question is not on your list.");
  const page = pageOf(access, question) ?? "";
  if (page.startsWith(CRM_PAGES) && (await crmClosedOnThisPhone(access))) return lockedAnswer(page);
  return SOURCES[question.id].answer(ask);
}

/** A rep's list goes back as far as the team question it was pressed on. */
const periodOfRepKey = (key: string): string => {
  const list = readRepKey(key)?.list ?? "vis";
  return list === "plan" ? "rplan" : LIST_OF[list];
};

/** Whose question a rep's list belongs to: its gate is asked before the list is read. */
const LIST_OF: Record<RepList, FinoQuestionId> = { cov: "tcov", freq: "tfreq", plan: "clsa", sale: "smon", vis: "clsa" };
const questionOf = (id: FinoQuestionId) => FINO_LINES.find((question) => question.id === id)!;
/** The lists behind a rep's name that this viewer may open. */
async function repListsFor(access: AccessContext): Promise<RepList[]> {
  const open = await Promise.all(REP_LISTS.map((list) => mayAsk(access, questionOf(LIST_OF[list]))));
  return REP_LISTS.filter((_, index) => open[index]);
}

/** One rep of the asker's own team, by name: the team question's own gate, and the page's own team. */
async function answerRepOfTeam(ask: Ask, key: string): Promise<FinoAnswer> {
  const asked = readRepKey(key);
  const question = asked && FINO_LINES.find((entry) => entry.id === LIST_OF[asked.list]);
  if (!asked || !question || !(await mayAsk(ask.access, question))) throw forbiddenError("This question is not on your list.");
  const page = pageOf(ask.access, question) ?? "";
  if (page.startsWith(CRM_PAGES) && (await crmClosedOnThisPhone(ask.access))) return lockedAnswer(page);
  const answer =
    asked.list === "sale"
      ? await answerClosing(ask, { code: asked.hrId, level: "rep", line: "", view: "now" }, repActions(asked.hrId, (await repListsFor(ask.access)).filter((list) => list !== "sale")))
      : await answerRep(ask, { hrId: asked.hrId, list: asked.list });
  // Somebody of another team: this viewer may still open the person's card, by the card's own gate.
  if (!answer) return answerPerson(ask, asked.hrId);
  // Another list of the same rep is offered only where this viewer may open it.
  const lists = await repListsFor(ask.access);
  return { ...answer, actions: answer.actions.filter(({ href }) => !isRepKey(href.replace(/^ask:@/, "")) || lists.includes(readRepKey(href.replace(/^ask:@/, ""))?.list as RepList)) };
}

/** A line, a product, an area, a district, or a list of pharmacies: the question's own gate, and the viewer's own reach. */
async function answerOfClosing(ask: Ask, key: string): Promise<FinoAnswer> {
  const [closing, pharmacy] = [readClosingKey(key), readPharmacyKey(key)];
  if (!(await mayAsk(ask.access, questionOf(pharmacy ? pharmacy.list : "smon")))) throw forbiddenError("This question is not on your list.");
  const answer = pharmacy ? await answerPharmacies(ask, pharmacy.list, pharmacy.line) : closing ? await answerClosing(ask, closing) : null;
  // A product is asked for by name, so one that this person does not sell is said so.
  if (!answer && closing?.level === "prod") return notInYourSales(ask);
  if (!answer) throw forbiddenError("This is not in your own sales.");
  return answer;
}

/** The line of the person asking, for a guide that one line alone has. */
async function lineOf(hrId: string): Promise<string | null> {
  const key = canonicalHrIdKey(hrId);
  return key ? (await getEmployeeDirectoryRows({ includeInactive: true })).find((row) => canonicalHrIdKey(row.hrId) === key)?.lineName ?? null : null;
}

/** How a thing is done: a guide of this person's own seat. */
async function answerHow(ask: Ask, key: string): Promise<FinoAnswer> {
  const answer = await answerGuide(ask, key, await lineOf(ask.hrId));
  if (!answer) throw forbiddenError("This guide is not on your list.");
  return answer;
}

/** The customers of the team by a name, a place or a speciality: the Directory's own gate and reach, and the phone's lock. */
async function answerSearch(ask: Ask, typed: string): Promise<FinoAnswer> {
  if (!typed || !(await mayFindCustomers(ask.access))) throw forbiddenError("This question is not on your list.");
  if (inPortal(ask.access) && (await crmClosedOnThisPhone(ask.access))) return lockedAnswer(CRM_PAGES);
  return answerFind(ask, typed, inPortal(ask.access) ? `${CRM_PAGES}/directory` : "/admin/phoenix-crm/directory");
}

/** What stands behind a pressed name in a marketing answer: its question's own gate, the phone's lock, then the drill. */
async function answerOfMarketing(ask: Ask, key: string): Promise<FinoAnswer> {
  const pressed = readMarketingKey(key);
  const question = pressed && FINO_LINES.find((entry) => entry.id === pressed.id);
  const drill = question && DRILLS[question.id];
  if (!pressed || !question || !drill || !(await mayAsk(ask.access, question))) throw forbiddenError("This question is not on your list.");
  const page = pageOf(ask.access, question) ?? "";
  if (page.startsWith(CRM_PAGES) && (await crmClosedOnThisPhone(ask.access))) return lockedAnswer(page);
  const answer = await drill(ask, pressed.code);
  if (!answer) throw forbiddenError("This is not in your own pages.");
  return answer;
}

/** The rep's own customer: the same gate as the question about customers, and never one of another territory. */
async function answerOwnCustomer(ask: Ask, key: string): Promise<FinoAnswer> {
  const answer = (await mayAskAboutCustomers(ask.access)) ? await answerCustomer(ask, key) : null;
  if (!answer) throw forbiddenError("This customer is not on your list.");
  return answer;
}

const CUSTOMERS = FINO_LINES.find((question) => question.id === "doc")!;
const mayAskAboutCustomers = (access: AccessContext) => mayAsk(access, CUSTOMERS);

/** The rep's customers by name. Without them he still answers, so a failed read costs the names and nothing else. */
async function customersByName(ask: Ask): Promise<FinoPerson[]> {
  if (!(await mayAskAboutCustomers(ask.access))) return [];
  return customersToAsk(ask.access, ask.page("doc")).catch((error) => {
    unreadable("the rep's own customers", error);
    return [];
  });
}

async function answerPerson({ access, today }: Ask, hrId: string): Promise<FinoAnswer> {
  const key = canonicalHrIdKey(hrId);
  const row = key && (await visiblePeople(access)).find((person) => canonicalHrIdKey(person.hrId) === key);
  if (!row) throw forbiddenError("This person is not on your list.");
  const [{ canViewEmployeeLeaveRecord, getEmployeeAnnualLeaveBalanceDays }, { listOnVacationToday }, people] = await Promise.all([
    import("@/lib/vacation/service"),
    import("@/lib/vacation/on-vacation-today"),
    loadPeople(access),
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
  // A manager's rep: the lists of customers are one press away, each behind its own question's gate.
  const lists = /medical rep/i.test(row.jobTitle ?? "") ? await repListsFor(access) : [];
  return personAnswer({
    annualLeaveLeft: left,
    joined: row.hireDate,
    lastDay: row.lastWorkingDate,
    lists: repActions(row.hrId, lists),
    line: row.lineName,
    manager: row.managerHrId ? people.who(row.managerHrId, { name: row.managerName }).name : null,
    onLeaveUntil: away.find((leave) => canonicalHrIdKey(leave.hrId) === key)?.endDate ?? null,
    today,
    who: people.who(row.hrId),
  });
}

/** The people this person may look up by name: Employee 360's own list in the portal, the employee directory in the admin menu. */
async function visiblePeople(access: AccessContext): Promise<EmployeeDirectoryRow[]> {
  if (isPageFencedForRole(access.role, "/employee-360")) return [];
  if (inPortal(access)) {
    const { resolveEmployee360VisibleRows } = await import("@/lib/employee-360/access");
    return resolveEmployee360VisibleRows(await getEmployeeDirectoryRows({ includeInactive: false }), access);
  }
  if (!(await canAccess(access, "employees"))) return [];
  return filterEmployeeDirectoryForAccess(await getEmployeeDirectory(), access).employees;
}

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

type Day = { compared: readonly FinoFigureKey[]; lines: FinoNewsLine[]; since: string | null; unread: FinoFigureKey[] };

/**
 * What changed for this person, worked out once a day and kept. The lines are filtered by what the person may ask NOW:
 * a seat that lost a page at noon does not go on reading the morning's line about it.
 */
async function readDay(ask: Ask, state: FinoPersonState, allowed: Array<{ id: FinoQuestionId }>, rows: EmployeeDirectoryRow[]): Promise<Day> {
  const { hrId, today } = ask;
  const mine = new Set<string>(allowed.map((question) => question.id));
  const keys = FINO_FIGURE_KEYS.filter((key) => mine.has(FINO_FIGURE_QUESTION[key]));
  const forMe = (day: Omit<Day, "compared">): Day => ({ ...day, compared: keys, lines: day.lines.filter((line) => mine.has(line.id)), unread: day.unread.filter((key) => keys.includes(key)) });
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
  const keeps = finoKeeps(access);
  // Names and guides are a help and not a condition: without them he still answers.
  const without = <T>(what: string, none: T) => (error: unknown): T => {
    unreadable(what, error);
    return none;
  };
  const everybody = getEmployeeDirectoryRows({ includeInactive: true });
  const allowed = allowedQuestions(access);
  const mine = (row: EmployeeDirectoryRow) => Boolean(hrId) && canonicalHrIdKey(row.hrId) === canonicalHrIdKey(hrId);
  const [rows, state, questions, found, customers, pages, finds, guides, products] = await Promise.all([
    everybody,
    keeps
      ? readFinoState(hrId).catch((error) => {
          // What he remembers is a comfort, not a condition: without it he still answers.
          unreadable("the kept row of this person", error);
          return null;
        })
      : null,
    allowed,
    visiblePeople(access),
    customersByName(ask),
    pagesOf(access),
    mayFindCustomers(access),
    everybody.then((all) => guidesFor(access, all.find(mine)?.lineName ?? null)).catch(without("the how-to pages", [])),
    allowed.then((list) => (list.some((question) => question.id === "smon") ? productsToAsk() : [])).catch(without("the products by name", [])),
  ]);
  const me = rows.find(mine);
  if (!me && hrId) throw forbiddenError("This account has no employee record.");
  // A rep whose question has no answer is told to contact the CEO (owner, 28 Dec 2026). No other seat is.
  const contact = access.role === "Medical Rep" ? rows.find((row) => canonicalHrIdKey(row.hrId) === CEO_HR_ID) : undefined;

  const day =
    state &&
    (await readDay(ask, state, questions, rows).catch((error) => {
      unreadable("what changed since the last opening", error);
      return null;
    }));

  const people: FinoPerson[] = [...customers, ...found.map((row) => ({
    href: profileHref(access, row.hrId),
    id: row.hrId,
    name: row.displayName,
    nameAr: row.nameAr?.trim() ?? "",
    note: [row.jobTitle, row.lineName, row.areaName].filter(Boolean).join(" · "),
    page: "Employee 360",
    ...(/medical rep/i.test(row.jobTitle ?? "") ? { rep: true as const } : {}),
  }))];

  return {
    // A rep's list is asked for by name only where the team question behind it is on this person's own list.
    about: access.role === "Medical Rep" ? [] : REP_LISTS.filter((list) => questions.some((question) => question.id === LIST_OF[list])),
    ...(contact ? { contact: callText(contact) } : {}),
    birthday: keeps && isBirthday(me?.birthDate, today) && state?.birthdaySeenOn !== today,
    finds,
    guides,
    keeps,
    // Only where it can be kept that it was shown: a wish that comes back on every page is a nuisance.
    newYear: state ? newYearToWish(today, state.newYearSeenOn) : null,
    news: newsCard({
      compared: day?.compared ?? [],
      lines: day?.lines ?? [],
      show: Boolean(day?.since) && state?.newsSeenOn !== today,
      since: day?.since ?? null,
      today,
      unread: day?.unread ?? [],
    }),
    pages,
    people,
    person: me ? { call: callText(me), female: isWoman(me.gender), key: me.hrId } : { call: { ar: "دكتور", en: "Doctor" }, female: false, key: access.role },
    products,
    questions,
    reads: keeps && canAskCloudflareText(),
    saved: state?.saved.filter((id) => questions.some((question) => question.id === id)) ?? [],
    today,
  };
}

/**
 * The year to wish somebody well for, from the last day of the old year to 3 January (owner, 31 Dec 2026), once: the
 * first opening of Phoenix in those days. New Year's Day is often a day off, so a wish on that day alone misses most.
 */
export function newYearToWish(today: string, seenOn: string | null): number | null {
  const day = today.slice(5);
  const year = Number(today.slice(0, 4)) + (day === "12-31" ? 1 : 0);
  if (day !== "12-31" && !(day >= "01-01" && day <= "01-03")) return null;
  return seenOn && seenOn >= `${year - 1}-12-31` ? null : year;
}

/** Born on 29 February: 28 February in a year without one. */
export function isBirthday(birthDate: string | null | undefined, today: string): boolean {
  const day = /^\d{4}-(\d{2}-\d{2})/.exec(String(birthDate ?? ""))?.[1];
  if (!day) return false;
  if (day === "02-29" && today.slice(5) === "02-28") return shiftDay(today, 1).slice(5) !== "02-29";
  return day === today.slice(5);
}

/**
 * The pages the admin search finds for this person, and no other. The employee portal's frame hands over its own menu
 * instead (`FinoHost`): that menu knows which rows a person may not even know about, and the catalog does not.
 */
async function pagesOf(access: AccessContext): Promise<Array<{ href: string; label: string }>> {
  if (inPortal(access)) return [];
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

