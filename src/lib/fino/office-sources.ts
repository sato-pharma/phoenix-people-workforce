/**
 * The questions of the office seats: marketing, finance, hiring, the CEO, the QPPV and the Production Planner. Each asks
 * its page's own gate and calls its page's own loader, as the signed-in person. Pay stands on some of these records (an
 * offer, a resignation) and is never handed on.
 */
import { canAccess, canAccessSystemAdministratorWorkspace, isHrAuthorityRole, type AccessContext } from "@/lib/auth/permissions";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";

import { t } from "./answers.ts";
import {
  everyRequestAnswer,
  financeWaitingAnswer,
  interviewsAnswer,
  myInterviewsAnswer,
  leaversAnswer,
  leftAnswer,
  lotsAnswer,
  managerCvsAnswer,
  managersAwayAnswer,
  materialsAnswer,
  myStoppedRequestsAnswer,
  noticesAnswer,
  offersAnswer,
  ordersMonthAnswer,
  ordersWaitingAnswer,
  papersAnswer,
  receiptsOwedAnswer,
  requestsForMeAnswer,
  returnAnswer,
  screeningAnswer,
  signedSheetsAnswer,
  trialsAnswer,
  unpaidAnswer,
  type FinoNotice,
} from "./office-answers.ts";
import { cairoDay, inPortal, loadPeople, offersFor, unreadable, type Ask, type Source } from "./people.ts";
import type { FinoOfficeQuestionId } from "./questions.ts";
import type { FinoText } from "./types.ts";
import { jobText, shiftDay } from "./words.ts";

const names = (nameEn: string, nameAr: string): FinoText => t(nameEn.trim() || nameAr, nameAr.trim() || nameEn);

// ── marketing requests ──────────────────────────────────────────────────────────────────────────

const marketing = () => import("@/lib/marketing-requests/service");

/** The step names as the chain holds them. A step not here keeps its own words. */
const STEP_AR: Array<[RegExp, string]> = [
  [/finance/i, "المالية"],
  [/\bceo\b/i, "الرئيس التنفيذي"],
  [/marketing manager/i, "مدير التسويق"],
  [/national/i, "مدير المبيعات القومي"],
  [/regional/i, "مدير المبيعات الإقليمي"],
  [/group product/i, "مدير مجموعة المنتجات"],
  [/product manager/i, "مدير المنتج"],
  [/sfe/i, "مدير SFE"],
];
const stepText = (name: string | null | undefined): FinoText => {
  const en = name?.trim() || "No step open";
  return t(en, name?.trim() ? STEP_AR.find(([pattern]) => pattern.test(en))?.[1] ?? en : "مفيش خطوة مفتوحة");
};

/** The portal's own page rules for a marketing seat; the admin copy of a page is the owner's and the office's. */
async function mayOpenMarketing(access: AccessContext, page: "requests" | "roi"): Promise<boolean> {
  const navigation = await import("@/lib/employee-portal/navigation");
  return inPortal(access) && (page === "roi" ? navigation.canUseEmployeePortalMarketingRoiTracking(access.role) : navigation.canUseEmployeePortalMarketingRequests(access.role));
}

const OPEN_REQUESTS = ["pending_validation", "pending_approval", "returned", "finance_hold"];

const RETURNED = t("Returned to the requester", "رجع لصاحب الطلب");
const HELD = t("On hold at Finance", "موقوف عند المالية");

const marketerOpens = (access: AccessContext) => canAccess(access, "marketing_functions");

// ── the market ──────────────────────────────────────────────────────────────────────────────────

const noticesOf = (rows: Array<{ batches: string | null; kind: string; product: string; publishedOn: string | null }>): FinoNotice[] =>
  rows.map(({ batches, kind, product, publishedOn }) => ({ batches, day: publishedOn, kind, product }));

// ── finance ─────────────────────────────────────────────────────────────────────────────────────

const readsDirectOrders = (access: AccessContext) => canAccess(access, "direct_orders");
const readOrders = async (ask: Ask) => (await import("@/lib/direct-orders/service")).getDirectOrderReport(ask.access);

// ── the training sheets and the planner ─────────────────────────────────────────────────────────

const signedSheets = (id: "sheet" | "signed", order: "name" | "newest"): Source => ({
  answer: async (ask) => {
    const [{ listPvTrainingPeople }, { loadPvTrainingSheets }, { parseLetterDate }] = await Promise.all([import("@/lib/pv-training/training-sheets"), import("@/lib/pv-training/server"), import("@/lib/offers/dates")]);
    const signed = await loadPvTrainingSheets();
    return signedSheetsAnswer({
      href: ask.page(id),
      order,
      people: listPvTrainingPeople(signed).map(({ appearances, key, name }) => {
        // A sheet prints its date in words: "Wednesday, 11 November 2026".
        const [newest] = appearances.map(({ sheet }) => ({ date: parseLetterDate(sheet.date.replace(/^\w+,\s*/, "")) ?? "", training: sheet.title })).sort((a, b) => b.date.localeCompare(a.date));
        return { ...newest, key, name, sheets: appearances.length };
      }),
      today: ask.today,
    });
  },
  may: async (access) => (await import("@/lib/pv-training/access")).canOpenPvTrainingEvidence(access.hrId),
});

/** The planner opens to people by name, never by role: its own list decides. */
async function mayReadPlanner(access: AccessContext): Promise<boolean> {
  const [{ canReadProductionPlanning }, { resolveProductionPlanningLevel }] = await Promise.all([import("@/lib/production-planning/access"), import("@/lib/production-planning/access-db")]);
  return canReadProductionPlanning(await resolveProductionPlanningLevel(access));
}

// ── one question, one page ──────────────────────────────────────────────────────────────────────

export const OFFICE_SOURCES: Record<FinoOfficeQuestionId, Source> = {
  allreq: {
    answer: async (ask) => {
      const [{ rows }, people] = await Promise.all([(await marketing()).getMarketingAllRequestsWorkspace(ask.access), loadPeople(ask.access)]);
      const steps = new Map<string, { cost: number; count: number; oldestSent: string | null; step: FinoText; who: FinoText | null }>();
      // The rows of the old spreadsheet are an archive: nothing in them waits for anybody.
      for (const row of rows.filter((entry) => entry.isPhoenixSubmission && OPEN_REQUESTS.includes(entry.status))) {
        const step = row.status === "returned" ? RETURNED : row.status === "finance_hold" ? HELD : stepText(row.currentStepName);
        const who = row.status === "returned" ? null : people.named(row.currentApproverName);
        const key = `${step.en}|${who?.en ?? ""}`;
        const group = steps.get(key) ?? { cost: 0, count: 0, oldestSent: null, step, who };
        const sent = row.submittedAt ? cairoDay(row.submittedAt) : null;
        group.count += 1;
        group.cost += row.estimatedCost;
        if (sent && (!group.oldestSent || sent < group.oldestSent)) group.oldestSent = sent;
        steps.set(key, group);
      }
      return everyRequestAnswer({ href: ask.page("allreq"), steps: [...steps.values()], today: ask.today });
    },
    may: async (access) => (await import("@/lib/employee-portal/navigation")).canUseEmployeePortalMarketingAllRequests(access.role),
  },
  dosum: {
    answer: async (ask) => {
      const month = ask.today.slice(0, 7);
      const approved = (await readOrders(ask)).filter((row) => row.status === "approved");
      const lines = new Map<string, { count: number; line: string; value: number }>();
      for (const row of approved.filter((order) => order.salesMonth?.startsWith(month))) {
        const line = lines.get(row.line) ?? { count: 0, line: row.line || "—", value: 0 };
        lines.set(row.line, { ...line, count: line.count + 1, value: line.value + row.salesValue });
      }
      const unbooked = approved.filter((row) => !row.salesMonth);
      return ordersMonthAnswer({
        href: ask.page("dosum"),
        lines: [...lines.values()],
        month,
        today: ask.today,
        unbooked: { count: unbooked.length, value: unbooked.reduce((sum, row) => sum + row.salesValue, 0) },
      });
    },
    may: readsDirectOrders,
  },
  dow: {
    answer: async (ask) => {
      const [rows, people, { ownsDirectOrderBookingQueue }] = await Promise.all([readOrders(ask), loadPeople(ask.access), import("@/lib/direct-orders/finance-authority")]);
      const order = (row: (typeof rows)[number], since: string) => ({ by: people.who(row.requesterHrId, { name: row.requesterName }).name, pharmacy: row.pharmacyName, since: cairoDay(since), step: row.activeStepLabel, value: row.salesValue });
      return ordersWaitingAnswer({
        href: ask.page("dow"),
        mine: ownsDirectOrderBookingQueue(ask.access),
        orders: rows.filter((row) => row.status === "pending_approval").map((row) => order(row, row.createdAt)),
        toBook: rows.filter((row) => row.status === "approved" && !row.salesMonth).map((row) => order(row, row.decidedAt ?? row.createdAt)),
        today: ask.today,
      });
    },
    may: readsDirectOrders,
  },
  fstop: {
    answer: async (ask) => {
      const [{ getMarketingFinanceAgeing }, { getApproverPendingRequests }, people] = await Promise.all([import("@/lib/marketing-requests/finance-ageing-service"), marketing(), loadPeople(ask.access)]);
      const [ageing, coming] = await Promise.all([
        getMarketingFinanceAgeing(ask.access),
        getApproverPendingRequests(ask.access)
          .then(({ upcomingRows }) => upcomingRows.length)
          .catch((error) => {
            unreadable("the marketing requests on their way to Finance", error);
            return null;
          }),
      ]);
      return financeWaitingAnswer({
        coming,
        href: ask.page("fstop"),
        requests: ageing.rows.map((row) => ({ by: people.named(row.requesterName) ?? t("—", "—"), cost: row.estimatedCost, customer: row.customerName, days: row.daysWaiting })),
        today: ask.today,
      });
    },
    may: async (access) => ["CEO", "Finance Manager", "Super Admin"].includes(access.role),
  },
  iv: {
    answer: async (ask) => {
      const [calendar, { fenceInterviewBookings }, people] = await Promise.all([import("@/lib/recruitment/interview-calendar"), import("@/lib/recruitment/workspace/fence"), loadPeople(ask.access)]);
      const caller = await calendar.interviewCalendarCaller(ask.access);
      const days = await Promise.all([ask.today, shiftDay(ask.today, 1)].map((day) => calendar.listInterviewCalendarDay(caller, day)));
      const bookings = await fenceInterviewBookings(ask.access, days.flatMap((day) => day.bookings));
      const hers = bookings.filter((row) => hrIdsMatch(row.interviewerHrId, ask.hrId) || row.panelists.some((panelist) => hrIdsMatch(panelist.hrId, ask.hrId)));
      return interviewsAnswer({
        href: ask.page("iv"),
        interviews: hers.map((row) => ({
          candidate: people.named(row.candidateName)?.en ?? row.candidateName,
          date: row.dateKey,
          declined: row.interviewerConfirmation === "declined",
          done: row.ended || row.outcome !== null,
          job: jobText(row.jobTitle ?? row.candidateJobTitle),
          place: row.location,
          platform: row.platform,
          start: row.startMinutes,
        })),
        others: bookings.filter((row) => !hers.includes(row) && !row.ended && row.outcome === null).length,
        today: ask.today,
      });
    },
    may: async (access) => Boolean(await (await import("@/lib/recruitment/interview-calendar")).resolveInterviewCalendarRole(access).catch(() => null)),
  },
  mint: {
    answer: async (ask) => {
      const [{ listMyUpcomingInterviewsFor }, people] = await Promise.all([import("@/lib/recruitment/interview-calendar"), loadPeople(ask.access)]);
      const bookings = await listMyUpcomingInterviewsFor(ask.access);
      return myInterviewsAnswer({
        // The list's own reach (myUpcomingBookingRows).
        days: 21,
        href: ask.page("mint"),
        interviews: bookings.map((row) => ({
          candidate: people.named(row.candidateName)?.en ?? row.candidateName,
          date: row.dateKey,
          declined: row.interviewerConfirmation === "declined",
          done: row.ended || row.outcome !== null,
          job: jobText(row.jobTitle ?? row.candidateJobTitle),
          place: row.location,
          platform: row.platform,
          start: row.startMinutes,
        })),
        today: ask.today,
      });
    },
    may: async (access) => Boolean(await (await import("@/lib/recruitment/interview-calendar")).resolveInterviewCalendarRole(access).catch(() => null)),
  },
  leaving: {
    answer: async (ask) => {
      const [{ getResignationsDashboardData }, { isDeclinedOfferResignation, selectOpenResignations }, people] = await Promise.all([import("@/lib/resignations/service"), import("@/lib/resignations/view-model"), loadPeople(ask.access)]);
      const { records } = await getResignationsDashboardData(ask.access);
      return leaversAnswer({
        href: ask.page("leaving"),
        // Somebody who turned the offer down never worked here, so they are not leaving.
        people: selectOpenResignations(records)
          .filter((record) => !isDeclinedOfferResignation(record))
          .map((record) => ({ approved: record.status === "approved", lastDay: record.effectiveDate.slice(0, 10), who: people.who(record.employeeHrId, { job: record.jobTitle, name: record.employeeName }) })),
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "resignations"),
  },
  left1: {
    answer: async (ask) => {
      const [{ getLeavingData }, { ALL_LINES }] = await Promise.all([import("@/lib/retention/leaving-page"), import("@/lib/retention/leaving")]);
      const data = await getLeavingData(ask.access);
      const all = data.views[ALL_LINES];
      return leftAnswer({
        from: data.from,
        href: ask.page("left1"),
        left: all.left,
        lines: data.lines.map((row) => ({ here: row.here, left: row.left, line: row.line, middle: row.medianDays })),
        middle: all.medianDays,
        threeMonths: all.withinThreeMonths,
        today: ask.today,
        withoutLastDay: data.withoutLastDay,
        withStart: all.withStart,
      });
    },
    may: (access) => canAccess(access, "retention"),
  },
  lots: {
    answer: async (ask) => {
      const [{ evaluateExpiryForProduct, loadProductionPlanningData }, { toDisplayQty }, { productionPlanningStrings }] = await Promise.all([
        import("@/lib/production-planning/service"),
        import("@/lib/production-planning/rules"),
        import("@/lib/production-planning/strings"),
      ]);
      const data = await loadProductionPlanningData(ask.access);
      const materials = new Map(data.materials.map((row) => [row.id, row]));
      const places = new Map(data.locations.map((row) => [row.id, names(row.nameEn, row.nameAr)]));
      const units = { ar: productionPlanningStrings("ar").unitLabel, en: productionPlanningStrings("en").unitLabel };
      const lot = (row: { expiryDate: string; locationId: string; materialId: string; qty: bigint }, days: number) => {
        const material = materials.get(row.materialId);
        if (!material) throw new Error("A lot of the planner names a material that is not on its list.");
        const { text } = toDisplayQty(row.qty, material.basePerDisplay);
        return {
          days,
          expires: row.expiryDate,
          left: t(`${text} ${units.en(material.displayUnit)}`.trim(), `${text} ${units.ar(material.displayUnit)}`.trim()),
          name: names(material.nameEn, material.nameAr),
          place: places.get(row.locationId) ?? t("—", "—"),
        };
      };
      // Two products share a material, and Sato's own lot of it is one lot.
      const verdicts = new Map(data.products.flatMap((product) => evaluateExpiryForProduct(data, product.id, ask.today)).map((row) => [`${row.materialId}|${row.locationId}|${row.expiryDate}`, row]));
      const soon = [...verdicts.values()].filter((row) => row.severity !== "expired");
      return lotsAnswer({
        expired: (data.expiredStock ?? []).flatMap((row) => (row.expiryDate ? [lot({ ...row, expiryDate: row.expiryDate }, 0)] : [])),
        href: ask.page("lots"),
        lots: soon.map((row) => lot(row, row.daysLeft)),
        settingRead: data.settings.updatedAt !== null,
        today: ask.today,
        warnDays: data.settings.expiryWarnDays,
      });
    },
    may: mayReadPlanner,
  },
  mcv: {
    answer: async (ask) => {
      const [{ loadManagerCvEngagement }, { fenceManagerEngagementReport }, people] = await Promise.all([import("@/lib/recruitment/manager-cv-engagement"), import("@/lib/recruitment/workspace/fence"), loadPeople(ask.access)]);
      const { rows } = await fenceManagerEngagementReport(ask.access, await loadManagerCvEngagement(ask.access));
      return managerCvsAnswer({
        href: ask.page("mcv"),
        managers: rows.map((row) => ({ answered: row.answered, area: row.managerArea, left: row.inactive, name: people.who(row.managerHrId, { name: row.managerName }).name, received: row.received, unopened: row.notOpened })),
      });
    },
    may: async (access) => (await import("@/lib/recruitment/manager-cv-engagement")).canViewManagerCvEngagement(access),
  },
  mgrleave: {
    answer: async (ask) => {
      const [{ managerOnLeaveCandidates, managersOnLeaveToday }, { getEmployeeDirectoryRows }, { getApprovedLeaveDayMap }, { listOnVacationToday }, people] = await Promise.all([
        import("@/lib/ceo/command-center"),
        import("@/lib/employees/employee-directory"),
        import("@/lib/attendance/working-days"),
        import("@/lib/vacation/on-vacation-today"),
        loadPeople(ask.access),
      ]);
      const candidates = managerOnLeaveCandidates(await getEmployeeDirectoryRows({ includeInactive: false }));
      // With no HR ID the lookup reads the leave of the whole company.
      if (!candidates.length) throw new Error("The directory named no manager.");
      const [days, onLeave] = await Promise.all([
        getApprovedLeaveDayMap({ dateFromIso: ask.today, dateToIso: ask.today, employeeHrIds: candidates.map((row) => row.hrId) }),
        listOnVacationToday(ask.today),
      ]);
      return managersAwayAnswer({
        href: ask.page("mgrleave"),
        people: managersOnLeaveToday(candidates, days, ask.today).map((row) => ({ lastDay: onLeave.find((leave) => hrIdsMatch(leave.hrId, row.hrId))?.endDate ?? null, who: people.who(row.hrId, { job: row.role, name: row.name }) })),
        today: ask.today,
      });
    },
    may: async (access) => !inPortal(access) && (access.role === "CEO" || canAccessSystemAdministratorWorkspace(access)),
  },
  mreq: {
    answer: async (ask) => {
      const [workspace, people] = await Promise.all([(await marketing()).getMarketingRequestDraftWorkspace(ask.access), loadPeople(ask.access)]);
      const customers = new Map(workspace.customers.map((row) => [row.id, row.displayName]));
      const own = (row: { requesterHrId: string }) => canonicalHrIdKey(row.requesterHrId) === canonicalHrIdKey(ask.hrId);
      const request = (returned: boolean) => (row: (typeof workspace.inApproval)[number]) => {
        const at = workspace.stepProgressByRequestId[row.id];
        return { cost: row.estimatedCost, customer: customers.get(row.customerId) ?? "—", returned, sent: row.submittedAt ? cairoDay(row.submittedAt) : null, step: stepText(at?.currentStepName), who: people.named(at?.currentApproverName) };
      };
      return myStoppedRequestsAnswer({ href: ask.page("mreq"), requests: [...workspace.returned.filter(own).map(request(true)), ...workspace.inApproval.filter(own).map(request(false))], today: ask.today });
    },
    may: (access) => mayOpenMarketing(access, "requests"),
  },
  offers: {
    answer: async (ask) => {
      const [{ isIsoDate, offerLetterLapsed, parseLetterDate }, offers] = await Promise.all([import("@/lib/offers/dates"), offersFor(ask.access)]);
      return offersAnswer({
        href: ask.page("offers"),
        offers: offers
          .filter((offer) => offer.status === "sent")
          .map((offer) => ({
            candidate: offer.candidateName,
            job: jobText(offer.title),
            lapsed: offerLetterLapsed(offer.validUntil, ask.today),
            sent: offer.sentAt ? cairoDay(offer.sentAt) : null,
            validUntil: isIsoDate(offer.validUntil) ? offer.validUntil : parseLetterDate(offer.validUntil),
          })),
        today: ask.today,
        waitingApproval: offers.filter((offer) => offer.status === "pending_approval").length,
      });
    },
    may: (access) => canAccess(access, "offers"),
  },
  order: {
    answer: async (ask) => {
      const [{ getEveryProductionOrderTiming }, { sortOrderTiming }] = await Promise.all([import("@/lib/production-planning/order-timing-service"), import("@/lib/production-planning/order-timing")]);
      const products = await getEveryProductionOrderTiming(ask.access);
      return materialsAnswer({
        href: ask.page("order"),
        materials: sortOrderTiming(products.flatMap(({ nameAr, nameEn, timing }) => timing.rows.map((row) => ({ ...row, product: names(nameEn, nameAr) })))).map((row) => ({
          atLeast: row.overCeiling,
          daysLate: row.daysLate,
          lastsUntil: row.lastsUntil,
          name: names(row.nameEn, row.nameAr),
          orderBy: row.orderBy,
          product: row.product,
          status: row.status,
        })),
        notTimed: products.filter(({ timing }) => !timing.salesProductCode || timing.batchesPerMonth === null).map(({ nameAr, nameEn }) => names(nameEn, nameAr)),
        today: ask.today,
      });
    },
    may: mayReadPlanner,
  },
  owe: {
    answer: async (ask) => {
      const [{ loadDirectOrderReceiptRegister }, people] = await Promise.all([import("@/lib/direct-orders/receipt-books"), loadPeople(ask.access)]);
      const register = await loadDirectOrderReceiptRegister(ask.access);
      return receiptsOwedAnswer({
        awaitingExit: register.awaitingExit.length,
        href: ask.page("owe"),
        lines: register.receiptLinesLabel,
        noBook: register.noBook.length,
        orders: register.missing.map((row) => ({ by: people.named(row.requesterName) ?? t("—", "—"), due: row.custodyEntered ? row.deliveryDue : row.custodyDue, late: row.lateness !== null, pharmacy: row.pharmacyName, value: row.salesValue })),
        today: ask.today,
      });
    },
    may: async (access) => (await readsDirectOrders(access)) && (await import("@/lib/direct-orders/finance-authority")).canManageDirectOrderReceiptBooks(access),
  },
  papers: {
    answer: async (ask) => {
      const [{ loadHiringDocsTracker }, { papersOwed, TRACKER_FIRST_SENT_DAY }] = await Promise.all([import("@/lib/offers/hiring-docs-tracker"), import("@/lib/offers/hiring-docs-tracker-logic")]);
      const { people } = await loadHiringDocsTracker(ask.access);
      return papersAnswer({
        href: ask.page("papers"),
        people: people.flatMap((row) => {
          const owed = row.papers ? papersOwed(row.papers) : [];
          return owed.length ? [{ job: jobText(row.title), late: owed.filter((paper) => paper.state === "late").length, name: row.name, papers: owed.map((paper) => paper.label), start: row.postponedUntil ?? row.startKey }] : [];
        }),
        since: TRACKER_FIRST_SENT_DAY,
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "offers"),
  },
  recall: {
    answer: async (ask) => {
      const { loadMarketWatchPage } = await import("@/lib/market-watch/service");
      const [ours, theirs] = await Promise.all([loadMarketWatchPage(ask.access, { about: "ours", view: "notices" }), loadMarketWatchPage(ask.access, { about: "competitor", view: "notices" })]);
      return noticesAnswer({
        competitors: { notices: noticesOf(theirs.board.rows), total: theirs.board.total },
        href: `${ask.page("recall")}?view=notices`,
        incomplete: Boolean(ours.states.notices.last_error),
        noProducts: ours.ownOnly && !ours.products.length,
        ours: { notices: noticesOf(ours.board.rows), total: ours.board.total },
        today: ask.today,
        year: ours.filters.year,
      });
    },
    may: marketerOpens,
  },
  roi: {
    answer: async (ask) => {
      const [{ getMarketingRoiTracker }, { emptyRoiFilterState }, { normalizeHrId }] = await Promise.all([import("@/lib/marketing-requests/roi-tracker-service"), import("@/lib/marketing-requests/roi-report-types"), import("@/lib/auth/permissions")]);
      const me = normalizeHrId(ask.hrId);
      // A seat with nobody in it has no requests of its own, and a tracker asked for nobody would answer for everybody.
      if (!me) return returnAnswer({ cost: 0, href: ask.page("roi"), requests: [], sales: 0, salesUntil: null, today: ask.today });
      const report = await getMarketingRoiTracker(ask.access, { ...emptyRoiFilterState(), requester: [me] }, new Date().toISOString());
      return returnAnswer({
        cost: report.kpi.totalEstimatedCost,
        href: ask.page("roi"),
        requests: report.rows.map((row) => ({ cost: row.estimatedCost, customer: row.customerName, result: row.resultStatus, sales: row.actualSalesValue })),
        sales: report.kpi.totalActualValue,
        salesUntil: report.salesDataAsOf,
        today: ask.today,
      });
    },
    may: (access) => mayOpenMarketing(access, "roi"),
  },
  scr: {
    answer: async (ask) => {
      const { loadScreeningWorkspace } = await import("@/lib/recruitment/screening-workspace");
      const { decisionCounts, rows } = await loadScreeningWorkspace(ask.hrId, {}, { access: ask.access, canAttachToRequisition: false, canSendToManagers: false });
      const sources = new Map<string, { count: number; oldest: string; source: string }>();
      for (const row of rows) {
        const day = cairoDay(row.createdAt);
        const source = sources.get(row.source ?? "") ?? { count: 0, oldest: day, source: row.source ?? "—" };
        sources.set(row.source ?? "", { ...source, count: source.count + 1, oldest: day < source.oldest ? day : source.oldest });
      }
      return screeningAnswer({
        href: ask.page("scr"),
        sources: [...sources.values()],
        today: ask.today,
        total: decisionCounts.new,
        yesterday: rows.filter((row) => cairoDay(row.createdAt) >= shiftDay(ask.today, -1)).length,
      });
    },
    may: async (access) => isHrAuthorityRole(access.role) && (await canAccess(access, "recruitment")) && (await canAccess(access, "candidates")),
  },
  sheet: signedSheets("sheet", "name"),
  signed: signedSheets("signed", "newest"),
  trial: {
    answer: async (ask) => {
      const { loadClinicalTrialsPage } = await import("@/lib/clinical-trials/service");
      const page = await loadClinicalTrialsPage(ask.access, { kind: "ingredient", recent: "new", status: "all" });
      return trialsAnswer({
        checked: page.lastCheckedAt ? cairoDay(page.lastCheckedAt) : null,
        failed: page.watches.filter((watch) => watch.lastError).length,
        href: `${ask.page("trial")}?recent=new&kind=ingredient&status=all`,
        noProducts: page.ownOnly && !page.watches.length,
        today: ask.today,
        total: page.board.total,
        trials: page.board.rows.map((row) => ({ inEgypt: row.inEgypt, posted: row.firstPosted, products: [...new Set(row.products.map((product) => product.name))], status: row.status, title: row.brief || row.title })),
      });
    },
    may: marketerOpens,
  },
  unpaid: {
    answer: async (ask) => {
      const [{ getMarketingCeoApprovals }, { resolveCeoApprovalsRange }, people] = await Promise.all([import("@/lib/marketing-requests/ceo-approvals-service"), import("@/lib/marketing-requests/ceo-approvals"), loadPeople(ask.access)]);
      const { rows } = await getMarketingCeoApprovals(ask.access, resolveCeoApprovalsRange({}, ask.today), { includeCarriedOver: true });
      return unpaidAnswer({
        // The page opens on this month alone; the earlier unpaid ones come with this switch.
        href: `${ask.page("unpaid")}?carry=1`,
        requests: rows
          .filter((row) => row.financeState === "waiting_finance" || row.financeState === "held")
          .map((row) => ({ approved: cairoDay(row.approvedAtIso), behalf: Boolean(row.approvedOnBehalfBy), by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, held: row.financeState === "held" })),
        today: ask.today,
      });
    },
    may: async (access) => (await import("@/lib/marketing-requests/ceo-approvals")).canViewMarketingCeoApprovals(access.role),
  },
  wait: {
    answer: async (ask) => {
      const [service, { getSupabaseAdmin }, people] = await Promise.all([marketing(), import("@/lib/supabase/server"), loadPeople(ask.access)]);
      const { rows } = await service.getApproverPendingRequests(ask.access);
      const opened = await service.loadMarketingStepOpenedAt(getSupabaseAdmin(), rows.map((row) => row.id));
      return requestsForMeAnswer({
        href: ask.page("wait"),
        requests: rows.map((row) => {
          const since = opened.get(service.marketingStepKey(row.id, row.stepSequence));
          return { by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, since: since ? cairoDay(since) : null };
        }),
        today: ask.today,
      });
    },
    may: (access) => mayOpenMarketing(access, "requests"),
  },
};
