/** Where the marketing seats' answers about return on spending, stock, orders, Satoslim, awareness and marketing requests come from: each page's own gate and its own loader. Server only. */
import { canAccess, type AccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { RoiTrackerRow } from "@/lib/marketing-requests/roi-tracker-service";
import type { MarketingRequestStatus, MarketingValidationWorkspace } from "@/lib/marketing-requests/types";
import type { MakeItHappenWorkspace } from "@/lib/sales/make-it-happen/engine";

import { t } from "../answers.ts";
import { cairoDay, inPortal, loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoAnswer, FinoText } from "../types.ts";
import {
  activityAnswer,
  activityText,
  awarenessAnswer,
  awarenessInboxAnswer,
  ceoApprovalsAnswer,
  comingRequestsAnswer,
  commentsAnswer,
  customerRequestsAnswer,
  customerReturnAnswer,
  CUSTOMER_PHOTO,
  decidedRequestsAnswer,
  deskText,
  directOrdersAnswer,
  directOrderStepsAnswer,
  egyptTrialsAnswer,
  feedbackAnswer,
  feedbackRepAnswer,
  functionsSheetAnswer,
  functionsTeamAnswer,
  gapText,
  kindText,
  LINK_WAITS,
  lossAnswer,
  marketNewsAnswer,
  moneyCardAnswer,
  ONLY_SAVE,
  openRequestsAnswer,
  ownRequestsAnswer,
  paceAnswer,
  paceProductAnswer,
  paceRepAnswer,
  paceRepsAnswer,
  pricePackAnswer,
  pricesAnswer,
  productRequestsAnswer,
  productReturnAnswer,
  remarkText,
  requesterAnswer,
  requestersAnswer,
  requestStepsAnswer,
  reviewAnswer,
  reviewClosedAnswer,
  reviewManagerAnswer,
  statusText,
  stepText,
  trialAnswer,
  trialText,
  validationAnswer,
  validationCustomerAnswer,
  watchedRequestsAnswer,
  type FinoMoneyRow,
  type FinoOwnRequest,
  type FinoPaceProduct,
  type FinoSheetFigures,
  type FinoSheetItem,
  type FinoTrackedRequest,
  type FinoValidationCustomer,
} from "./business-answers.ts";
import type { BusinessQuestionId } from "./business-questions.ts";
import type { Drill } from "./press.ts";

const marketing = () => import("@/lib/marketing-requests/service");
const dayOf = (moment: string | null | undefined) => (moment ? cairoDay(moment) : null);
const sameId = (a: string | null | undefined, b: string | null | undefined) => Boolean(canonicalHrIdKey(a)) && canonicalHrIdKey(a) === canonicalHrIdKey(b);
/** What a colleague wrote, on one line. */
const oneLine = (text: string | null | undefined) => text?.replace(/\s*\n\s*/g, " ").trim() || null;
/** A code of a drill is `r:<request>`, `p:<product>`: the letter says what was pressed. */
const pressed = (code: string, letter: string) => (code.startsWith(`${letter}:`) ? code.slice(letter.length + 1) : null);
const distinct = (names: Array<string | null | undefined>) => [...new Set(names.flatMap((name) => (name?.trim() ? [name.trim()] : [])))];

/** The portal's own page rules for a marketing seat, one key a page (src/lib/employee-portal/page-guards.ts). */
const mayOpen = (page: "requests" | "roi" | "validation") => async (access: AccessContext) => {
  const navigation = await import("@/lib/employee-portal/navigation");
  const may = { requests: navigation.canUseEmployeePortalMarketingRequests, roi: navigation.canUseEmployeePortalMarketingRoiTracking, validation: navigation.canUseEmployeePortalMarketingValidation }[page];
  return inPortal(access) && may(access.role);
};
const mayRead = (resource: "direct_orders" | "market_awareness" | "marketing_field_feedback" | "marketing_functions") => async (access: AccessContext) => inPortal(access) && canAccess(access, resource, "read");
/** The seats the ROI Dashboard's page names, and its own key. */
const DASHBOARD_SEATS: readonly PhoenixRole[] = ["Product Manager", "Group Product Manager", "Marketing Manager"];
const mayOpenDashboard = async (access: AccessContext) => inPortal(access) && DASHBOARD_SEATS.includes(access.role) && (await import("@/lib/sales-marketing-intelligence/service")).canAccessSalesMarketingIntelligence(access);
const mayPlan = async (access: AccessContext) => inPortal(access) && (await canAccess(access, "sales", "read")) && (await import("@/lib/sales/make-it-happen/scope")).canUseMakeItHappen(access.role);

// ── one marketing request ───────────────────────────────────────────────────────────────────────

/** Its steps, as the request's own page shows them; null when this person may not open that page. */
async function stepsOf(ask: Ask, input: { customer: string; href: string; id: string; next: string[]; page: string }): Promise<FinoAnswer | null> {
  const [service, people] = await Promise.all([marketing(), loadPeople(ask.access)]);
  const detail = await service.getMarketingRequestDetail(input.id, ask.access).catch((error: { status?: number }) => {
    if (error.status === 403 || error.status === 404) return null;
    throw error;
  });
  if (!detail) return null;
  return requestStepsAnswer({
    cost: detail.request.estimatedCost,
    customer: input.customer,
    href: input.href,
    next: input.next,
    page: input.page,
    products: detail.products.map((product) => product.productNameSnapshot),
    sent: dayOf(detail.request.submittedAt),
    status: detail.request.status,
    // A copied-in reviewer comments; the request never waits for one.
    steps: detail.steps.filter((step) => !step.isCc).map((step) => ({
      day: dayOf(step.decisionAt),
      note: oneLine(step.decisionNote),
      status: step.status,
      step: stepText(step.stepName),
      who: people.who(step.decisionByHrId ?? step.assignedHrId, { name: step.decisionByHrId ? step.decisionByName : step.assignedName }).name,
    })),
    today: ask.today,
  });
}

/** A pressed request: found in the page's own rows first, then opened. */
const requestDrill = (id: BusinessQuestionId, page: string, next: string[], rowsOf: (ask: Ask) => Promise<Array<{ customerName: string; id: string }>>): Drill => async (ask, code) => {
  const wanted = pressed(code, "r");
  const row = wanted ? (await rowsOf(ask)).find((entry) => entry.id === wanted) : null;
  return row ? stepsOf(ask, { customer: row.customerName, href: ask.page(id), id: row.id, next, page }) : null;
};

/** Every request this person sent, from the four lists of the page. */
async function ownRows(ask: Ask) {
  const service = await marketing();
  const workspace = await service.getMarketingRequestDraftWorkspace(ask.access);
  const customers = new Map(workspace.customers.map((row) => [row.id, row.displayName]));
  const mine = <Row extends { requesterHrId: string }>(rows: Row[]) => rows.filter((row) => sameId(row.requesterHrId, ask.hrId));
  const sent = mine([...workspace.returned, ...workspace.inApproval, ...workspace.rejected, ...workspace.drafts]);
  return {
    approved: mine(workspace.approvedRequests),
    rows: [...sent.map((row) => ({ customerName: customers.get(row.customerId) ?? "—", id: row.id })), ...mine(workspace.approvedRequests).map((row) => ({ customerName: row.customerName, id: row.id }))],
    sent: sent.map((row) => ({ customer: customers.get(row.customerId) ?? "—", row })),
    workspace,
  };
}

async function ownRequests(ask: Ask): Promise<FinoOwnRequest[]> {
  const [service, { getSupabaseAdmin }, people, own] = await Promise.all([marketing(), import("@/lib/supabase/server"), loadPeople(ask.access), ownRows(ask)]);
  const { stepProgressByRequestId: at, rejectionByRequestId: refused } = own.workspace;
  const [opened, details] = await Promise.all([
    service.loadMarketingStepOpenedAt(getSupabaseAdmin(), own.sent.map(({ row }) => row.id)),
    Promise.all(own.rows.map((row) => service.getMarketingRequestDetail(row.id, ask.access))),
  ]);
  const products = new Map(details.map((detail) => [detail.request.id, detail.products.map((product) => product.productNameSnapshot)]));
  const sent = own.sent.map(({ customer, row }): FinoOwnRequest => {
    const step = at[row.id];
    const no = refused[row.id];
    const since = step ? opened.get(service.marketingStepKey(row.id, step.sequence)) : null;
    return {
      cost: row.estimatedCost,
      customer,
      id: row.id,
      invoiceLate: 0,
      products: products.get(row.id) ?? [],
      since: dayOf(row.status === "rejected" ? no?.decidedAt : since ?? row.submittedAt),
      status: row.status,
      where: row.status === "rejected" && no ? t(`Rejected by ${(people.named(no.decidedByName) ?? t("—", "—")).en}`, `رفضه ${(people.named(no.decidedByName) ?? t("—", "—")).ar}`) : row.status === "pending_approval" && step ? deskText(stepText(step.currentStepName), people.named(step.currentApproverName)) : statusText(row.status),
    };
  });
  const approved = own.approved.map((row): FinoOwnRequest => ({ cost: row.sumOfAmount, customer: row.customerName, id: row.id, invoiceLate: row.invoiceDaysOverdue, products: products.get(row.id) ?? [], since: dayOf(row.moneyTransferDate), status: row.status, where: row.moneyTransferDate ? t("Approved and paid", "اتوافق عليه واتصرف") : statusText(row.status) }));
  return [...sent, ...approved];
}

// ── the ROI pages ───────────────────────────────────────────────────────────────────────────────

async function dashboard(ask: Ask, product?: string) {
  const { getSalesMarketingDashboard, parseSalesMarketingDashboardFilters } = await import("@/lib/sales-marketing-intelligence/service");
  return getSalesMarketingDashboard(ask.access, parseSalesMarketingDashboardFilters(product ? { product } : {}));
}
type Dashboard = Awaited<ReturnType<typeof dashboard>>;
const moneyRow = (row: Dashboard["requestReport"][number]): FinoMoneyRow => ({ cost: row.estimatedCost, customer: row.customerName, goal: row.requiredRoiValue, id: row.id, line: row.line ?? "—", months: row.roiDurationMonths, paid: row.payDate, result: row.actualRoiStatus, sales: row.actualSalesValue });

/** The tracker's rows: the money that was approved, or (`every`) each request it shows, whatever became of it. */
async function tracker(ask: Ask, every: boolean) {
  const [{ getMarketingRoiTracker }, { emptyRoiFilterState }, { ROI_LIVE_TRACKER_STATUSES }] = await Promise.all([import("@/lib/marketing-requests/roi-tracker-service"), import("@/lib/marketing-requests/roi-report-types"), import("@/lib/marketing-requests/roi-live-stages")]);
  return getMarketingRoiTracker(ask.access, { ...emptyRoiFilterState(), ...(every ? { status: [...ROI_LIVE_TRACKER_STATUSES] } : {}) }, new Date().toISOString());
}

/** The tracker's customers. A sale two requests claim is counted once, by the page's own function. */
async function trackedCustomers(ask: Ask) {
  const [{ buildKpiBand, getMarketingRoiReport }, { emptyRoiFilterState }, report] = await Promise.all([import("@/lib/marketing-requests/roi-report-service"), import("@/lib/marketing-requests/roi-report-types"), tracker(ask, false)]);
  const { attributionLines } = await getMarketingRoiReport(ask.access, emptyRoiFilterState(), new Date().toISOString());
  const groups = new Map<string, RoiTrackerRow[]>();
  for (const row of report.rows) groups.set(row.customerName, [...(groups.get(row.customerName) ?? []), row]);
  return { customers: [...groups].map(([name, rows]) => ({ name, rows, sales: buildKpiBand(rows, report.salesDataAsOf, 0, attributionLines).totalActualValue })), report };
}
const tracked = (people: People) => (row: RoiTrackerRow): FinoTrackedRequest => ({ by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, id: row.requestId, paid: row.payDate, products: distinct(row.products.map((product) => product.productName)), result: row.resultStatus, sales: row.actualSalesValue, status: row.status });

const TRACKER = "Marketing ROI Tracker";
const OPEN: readonly MarketingRequestStatus[] = ["pending_validation", "pending_approval", "returned", "finance_hold"];
/** A pressed request of the tracker, from the tracker's own row: a Product Manager sees its steps there, though the request's own page is closed to him. */
const trackedSteps = (id: BusinessQuestionId, next: string[]): Drill => async (ask, code) => {
  const wanted = pressed(code, "r");
  const [report, people] = await Promise.all([tracker(ask, true), loadPeople(ask.access)]);
  const row = report.rows.find((entry) => entry.requestId === wanted);
  if (!row) return null;
  return requestStepsAnswer({
    cost: row.estimatedCost,
    customer: row.customerName,
    href: ask.page(id),
    next,
    page: TRACKER,
    products: distinct(row.products.map((product) => product.productName)),
    sent: null,
    status: row.status,
    steps: row.approvals.filter((step) => !step.isCc).sort((a, b) => a.sequence - b.sequence).map((step) => ({ day: dayOf(step.decisionAt), note: oneLine(step.decisionNote), status: step.status, step: stepText(step.stepName), who: people.who(step.decisionByHrId ?? step.assignedHrId).name })),
    today: ask.today,
  });
};

// ── make it happen, and the Business Review ─────────────────────────────────────────────────────

async function plan(ask: Ask, rep?: string): Promise<MakeItHappenWorkspace> {
  const { buildMakeItHappenWorkspace } = await import("@/lib/sales/make-it-happen/workspace");
  return buildMakeItHappenWorkspace(ask.access, rep ? { rep } : {});
}
async function planOf(workspace: MakeItHappenWorkspace) {
  const { achievementOf, monthLabel, periodMonths } = await import("@/lib/sales/make-it-happen/engine");
  const months = periodMonths(workspace.periodKind, workspace.periodKey) ?? [];
  const named = (labels: (line: MakeItHappenWorkspace["lines"][number]) => string[]) => months.filter((month) => workspace.lines.some((line) => labels(line).includes(monthLabel(month, true))));
  const products = workspace.lines.flatMap((line) =>
    line.rows.map((row) => {
      const expected = row.trend.expectedUnits * row.price;
      const product: FinoPaceProduct = { code: `${line.lineCode}|${row.productCode}`, expected, name: row.name, reach: achievementOf(row.gradedValue, expected, row.targetValue), sold: row.gradedValue, target: row.targetValue };
      return { line: line.lineName, product, row };
    }),
  );
  return { closed: named((line) => line.closedMonthLabels), open: named((line) => line.forecastMonthLabels), products };
}

/** The review this person's page opens on: its months, its lines, and the managers in them. */
async function review(ask: Ask) {
  const [service, { loadReviewPortalScope }, people] = await Promise.all([import("@/lib/business-review/service"), import("@/lib/business-review/portal-scope"), loadPeople(ask.access)]);
  const { scope } = await loadReviewPortalScope({ hrId: ask.access.hrId, sessionRole: ask.access.role });
  if (scope.kind !== "company" && scope.kind !== "line") return { closed: "none" as const };
  const loaded = await service.loadBusinessReview({ from: null, publishedOnly: true, to: null }).catch((error) => {
    if (error instanceof service.NoPublishedReviewMonthError) return null;
    throw error;
  });
  if (!loaded) return { closed: "unpublished" as const };
  const mine = <Row extends { lineId: string }>(rows: Row[]) => (scope.kind === "line" ? rows.filter((row) => row.lineId === scope.line) : rows);
  const managers = mine(service.getReviewCompanyDms(loaded.review)).map((row) => ({
    row: { code: `${row.lineId}|${row.dmSeatId ?? row.dm}`, name: people.named(row.dm) ?? t(row.dm, row.dm), place: scope.kind === "line" ? row.region : `${row.line}, ${row.region}`, reach: row.allProducts.ach, sales: row.allProducts.sales, spent: row.marketingCost },
    seat: { lineId: row.lineId, name: row.dm, seatId: row.dmSeatId },
  }));
  return { areas: mine(service.getReviewCompanyAreas(loaded.review)), closed: null, lineIds: distinct(managers.map((manager) => manager.seat.lineId)) as Array<Parameters<typeof service.getReviewDataset>[1]>, loaded, managers, people, service };
}

// ── validation, orders and the rest ─────────────────────────────────────────────────────────────

async function validationCustomers(ask: Ask): Promise<FinoValidationCustomer[]> {
  const [service, people, { linkStatusIsSelectable }, { customerIsEvidenceValidated, fieldEvidenceGapInput }, { pharmacyRecordGapLabel, pharmacyStands }] = await Promise.all([marketing(), loadPeople(ask.access), import("@/lib/marketing-requests/code-link-reach"), import("@/lib/marketing-requests/validation-report"), import("@/lib/marketing-requests/pharmacy-on-record")]);
  const workspace = await service.getMarketingValidationWorkspace(ask.access);
  const groups = new Map<string, MarketingValidationWorkspace["rows"]>();
  for (const row of workspace.rows) groups.set(row.customer.id, [...(groups.get(row.customer.id) ?? []), row]);
  return [...groups].map(([id, rows]) => {
    const { customer } = rows[0];
    const pharmacies = rows.map((row) => ({ missing: pharmacyStands(row.pharmacy.evidenceStatus, row.pharmacyRecord) ? null : gapText(pharmacyRecordGapLabel(row.pharmacyRecord)), name: row.pharmacy.displayName, store: row.distributorName ?? "—" }));
    const ready = customerIsEvidenceValidated(rows.map(fieldEvidenceGapInput)) && rows.some((row) => linkStatusIsSelectable(row.validationStatus));
    const missing: FinoText[] = [];
    if (!ready && customer.evidenceStatus !== "complete") missing.push(workspace.crmDoctorProofs[id] ? ONLY_SAVE : CUSTOMER_PHOTO);
    const seen = new Set<string>();
    if (!ready) for (const { missing: gap, name } of pharmacies) if (gap && !seen.has(name)) { seen.add(name); missing.push(t(`${name}: ${gap.en}`, `${name}: ${gap.ar}`)); }
    if (!ready && !missing.length) missing.push(LINK_WAITS);
    return { by: people.who(customer.ownerHrId).name, id, missing, name: customer.displayName, pharmacies };
  });
}

/** An order's products, each with its own boxes: never one sum of two products. */
const boxesText = (row: { basketUnits?: { qty: string } | null; productName: string; qty: number | null }) => (row.basketUnits ? `${row.productName} (${row.basketUnits.qty})` : row.qty === null ? row.productName : `${row.productName} (${row.qty})`);
async function orderStatus(status: string, salesMonth: string | null) {
  const { describeDirectOrderStatus } = await import("@/lib/direct-orders/status-labels");
  return describeDirectOrderStatus(status, salesMonth).stage === "finance" ? "finance" : status;
}

const FUNCTIONS_HOME = "bplan";
async function sheetOf(ask: Ask, authorHrId: string | null) {
  const [{ loadMonthSheet }, rules, { MARKETING_FUNCTION_CATEGORIES }] = await Promise.all([import("@/lib/marketing-functions/service"), import("@/lib/marketing-functions/rules"), import("@/lib/marketing-functions/vocabulary")]);
  const sheet = await loadMonthSheet(ask.access, { authorHrId, monthKey: ask.today.slice(0, 7) });
  const rows = sheet?.items ?? [];
  const late = rows.map((row) => rules.isItemOverdue(row, ask.today));
  const figures: FinoSheetFigures = { done: rules.monthFigures(rows).done, items: rows.length, late: late.filter(Boolean).length, unsaid: rows.filter(rules.itemHasNoStatus).length };
  const items = rows.map((row, index): FinoSheetItem => ({ due: row.dueDate, late: late[index], status: row.statusEnd ?? row.statusMid, text: oneLine(row.description) ?? "—", type: kindText(row.categoryKey, MARKETING_FUNCTION_CATEGORIES.find((kind) => kind.key === row.categoryKey)?.title ?? "—") }));
  return { figures, items, opened: Boolean(sheet?.month) || rows.length > 0, sheet };
}

async function trials(ask: Ask) {
  const [{ loadClinicalTrialsPage }, { statusLabel }] = await Promise.all([import("@/lib/clinical-trials/service"), import("@/lib/clinical-trials/rules")]);
  const first = await loadClinicalTrialsPage(ask.access, { egypt: "1", status: "live" });
  const rest = await Promise.all(Array.from({ length: Math.max(first.board.pages - 1, 0) }, (_, index) => loadClinicalTrialsPage(ask.access, { egypt: "1", page: String(index + 2), status: "live" })));
  return { first, rows: [first, ...rest].flatMap((page) => page.board.rows), statusLabel };
}

const watchMarket = async (ask: Ask, params: Record<string, string> = {}) => (await import("@/lib/market-watch/service")).loadMarketWatchPage(ask.access, params);
async function awareness(ask: Ask) {
  const [service, people] = await Promise.all([import("@/lib/market-awareness/service"), loadPeople(ask.access)]);
  return { people, service };
}
/** What the activity costs by its latest word: what was approved, else what was asked for. */
const activityCost = (row: { amendedCost: number | null; approvedCost: number | null; estimatedCost: number }) => row.approvedCost ?? row.amendedCost ?? row.estimatedCost;
/** Whose answer an open activity waits for, by name. */
function activityDesk(people: People, row: { approvers: Array<{ assignedHrId: string | null; assignedName: string | null; decision: string | null }>; status: string }): FinoText | null {
  if (row.status !== "pending_group" && row.status !== "pending_ceo") return null;
  const names = row.approvers.filter((step) => !step.decision && step.assignedHrId).map((step) => people.who(step.assignedHrId, { name: step.assignedName }).name);
  return names.length ? t(names.map((name) => name.en).join(", "), names.map((name) => name.ar).join("، ")) : null;
}

/** What an activity is called: its own title, or its products when nobody gave it one. */
const activityName = (row: { products: ReadonlyArray<{ productName: string | null }>; title: string | null }): string => row.title?.trim() || row.products.map((product) => product.productName).filter(Boolean).join(", ") || "—";

export const BUSINESS_SOURCES: Record<BusinessQuestionId, Source> = {
  baware: {
    answer: async (ask) => {
      const { service } = await awareness(ask);
      const rows = await service.listActivities(ask.access);
      return awarenessAnswer({ activities: rows.map((row) => ({ area: row.areaName ?? row.regionName ?? "—", cost: activityCost(row), day: row.startDate, id: row.id, products: row.products.map((product) => product.productName ?? "—"), status: row.status, title: activityName(row) })), href: ask.page("baware"), today: ask.today });
    },
    may: mayRead("market_awareness"),
  },
  bawait: {
    answer: async (ask) => {
      const { people, service } = await awareness(ask);
      const [open, history] = await Promise.all([service.listInbox(ask.access, "open"), service.listInbox(ask.access, "history")]);
      const by = (row: (typeof open)[number]["activity"]) => people.who(row.requesterHrId, { name: row.requesterName }).name;
      const answeredOn = (row: (typeof open)[number]["activity"]) => dayOf(row.approvedAt ?? row.rejectedAt ?? row.approvers.map((step) => step.decidedAt).filter(Boolean).sort().at(-1));
      return awarenessInboxAnswer({
        answered: history.length,
        href: ask.page("bawait"),
        open: open.map(({ activity, canDecide }) => ({ by: by(activity), cost: activityCost(activity), id: activity.id, mine: canDecide, since: dayOf(activity.submittedAt), title: activityName(activity), where: activityDesk(people, activity) ?? activityText(activity.status) })),
        recent: history.map(({ activity }) => ({ by: by(activity), cost: activityCost(activity), id: activity.id, since: answeredOn(activity), status: activity.status, title: activityName(activity) })),
        today: ask.today,
      });
    },
    may: mayRead("market_awareness"),
  },
  bceo: {
    answer: async (ask) => {
      const [{ getMarketingCeoApprovals }, { resolveCeoApprovalsRange }, people] = await Promise.all([import("@/lib/marketing-requests/ceo-approvals-service"), import("@/lib/marketing-requests/ceo-approvals"), loadPeople(ask.access)]);
      const { range, rows } = await getMarketingCeoApprovals(ask.access, resolveCeoApprovalsRange({}, ask.today), { includeCarriedOver: true });
      return ceoApprovalsAnswer({
        from: range.from,
        href: `${ask.page("bceo")}?carry=1`,
        requests: rows.map((row) => ({ approved: cairoDay(row.approvedAtIso), by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, earlier: row.listedAs === "carried_over", id: row.requestId, money: row.financeState })),
        today: ask.today,
      });
    },
    may: async (access) => inPortal(access) && (await import("@/lib/marketing-requests/ceo-approvals")).canViewMarketingCeoApprovals(access.role),
  },
  bcome: {
    answer: async (ask) => {
      const [service, people] = await Promise.all([marketing(), loadPeople(ask.access)]);
      const { upcomingRows } = await service.getApproverPendingRequests(ask.access);
      return comingRequestsAnswer({ href: ask.page("bcome"), requests: upcomingRows.map((row) => ({ by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, id: row.id, since: dayOf(row.submittedAt), where: deskText(stepText(row.awaitingStepName), people.named(row.awaitingApproverName)) })), today: ask.today });
    },
    may: mayOpen("requests"),
  },
  bcust: {
    answer: async (ask) => {
      const { customers, report } = await trackedCustomers(ask);
      return customerReturnAnswer({
        cost: report.kpi.totalEstimatedCost,
        customers: customers.map(({ name, rows, sales }) => ({ cost: rows.reduce((sum, row) => sum + row.estimatedCost, 0), name, requests: rows.length, sales, waiting: rows.filter((row) => row.resultStatus === "awaiting_data").length })),
        href: ask.page("bcust"),
        requests: report.rows.length,
        sales: report.kpi.totalActualValue,
        salesUntil: report.salesDataAsOf,
        today: ask.today,
      });
    },
    may: mayOpen("roi"),
  },
  bdist: {
    answer: async (ask) => {
      const read = await review(ask);
      if (read.closed) return reviewClosedAnswer({ href: ask.page("bdist"), reason: read.closed });
      const { from, to } = read.loaded.resolution.window;
      return reviewAnswer({
        from,
        href: ask.page("bdist"),
        lines: read.lineIds.map((line) => read.service.getReviewDataset(read.loaded.review, line)).map((line) => ({ name: line.meta.line, reach: line.line.allProducts.ach, sales: line.line.allProducts.sales })),
        managers: read.managers.map((manager) => manager.row),
        to,
        today: ask.today,
      });
    },
    may: async (access) => inPortal(access) && (await canAccess(access, "sales", "read")) && (await import("@/lib/business-review/portal-scope")).mayHoldReviewScope(access.role),
  },
  bdone: {
    answer: async (ask) => {
      const [service, people] = await Promise.all([marketing(), loadPeople(ask.access)]);
      const { rows, truncated } = await service.getApproverDecidedRequests(ask.access);
      return decidedRequestsAnswer({
        cut: truncated,
        href: ask.page("bdone"),
        requests: rows.map((row) => ({ by: people.who(row.requesterHrId, { name: row.requesterName }).name, cost: row.estimatedCost, customer: row.customerName, id: row.id, mine: row.myDecision?.status ?? "", now: row.outcome, since: dayOf(row.myDecision?.at ?? row.decidedAt), waiting: row.waitingFor ? deskText(stepText(row.waitingFor.stepName), people.named(row.waitingFor.approverName)) : null })),
        today: ask.today,
      });
    },
    may: mayOpen("requests"),
  },
  begypt: {
    answer: async (ask) => {
      const { first, rows, statusLabel } = await trials(ask);
      return egyptTrialsAnswer({
        checked: dayOf(first.lastCheckedAt),
        failed: first.watches.filter((watch) => watch.lastError).length,
        href: `${ask.page("begypt")}?egypt=1`,
        today: ask.today,
        trials: rows.map((row) => ({ id: row.nctId, ours: row.ours, products: distinct(row.products.map((product) => product.name)), sites: distinct(row.egyptSites), status: trialText(statusLabel(row.status)), title: row.brief || row.title })),
      });
    },
    may: mayRead("marketing_functions"),
  },
  bfeed: {
    answer: async (ask) => {
      const [{ loadFieldFeedbackBoard }, { CALL_REMARKS }, people] = await Promise.all([import("@/lib/marketing-functions/service"), import("@/lib/marketing-functions/vocabulary"), loadPeople(ask.access)]);
      const board = await loadFieldFeedbackBoard(ask.access);
      const remark = (key: string) => remarkText(key, CALL_REMARKS.find((entry) => entry.key === key)?.label ?? "—");
      const [most] = [...board.teamGaps].sort((a, b) => b.reps - a.reps);
      return feedbackAnswer({
        forms: board.forms.length,
        href: ask.page("bfeed"),
        reps: board.tracks.map((row) => ({ area: row.repArea, code: row.repHrId, gaps: [...row.recurringGaps, ...row.latestGaps].map(remark), last: row.lastVisitDate, name: people.who(row.repHrId, { name: row.repName }).name, visits: row.visits })),
        teamGap: most?.reps ? { reps: most.reps, text: remark(most.key) } : null,
        today: ask.today,
      });
    },
    may: mayRead("marketing_field_feedback"),
  },
  bloss: {
    answer: async (ask) => {
      const page = await dashboard(ask);
      return lossAnswer({ cut: page.requestReport.length < page.summary.marketingRequestCount, href: ask.page("bloss"), requests: page.requestReport.filter((row) => row.actualRoiStatus === "behind" || row.actualRoiStatus === "no_data").map(moneyRow), today: ask.today, total: page.summary.marketingRequestCount });
    },
    may: mayOpenDashboard,
  },
  bmine: {
    answer: async (ask) => ownRequestsAnswer({ href: ask.page("bmine"), requests: await ownRequests(ask), today: ask.today }),
    may: mayOpen("requests"),
  },
  bnews: {
    answer: async (ask) => {
      const first = await watchMarket(ask);
      const rest = await Promise.all(Array.from({ length: Math.max(first.list.pages - 1, 0) }, (_, index) => watchMarket(ask, { page: String(index + 2) })));
      return marketNewsAnswer({
        failed: Object.values(first.states).some((state) => state?.last_error),
        href: ask.page("bnews"),
        items: [first, ...rest].flatMap((page) => page.list.items).map((item) => ({ day: item.day, headline: item.headline, ours: item.ours, product: item.productName, topic: item.topic })),
        today: ask.today,
        total: first.list.total,
      });
    },
    may: mayRead("marketing_functions"),
  },
  bopen: {
    answer: async (ask) => {
      const [report, people, service, { getSupabaseAdmin }] = await Promise.all([tracker(ask, true), loadPeople(ask.access), marketing(), import("@/lib/supabase/server")]);
      const rows = report.rows.filter((row) => OPEN.includes(row.status));
      const opened = await service.loadMarketingStepOpenedAt(getSupabaseAdmin(), rows.map((row) => row.requestId));
      return openRequestsAnswer({
        href: ask.page("bopen"),
        requests: rows.map((row) => {
          const step = row.approvals.find((entry) => entry.status === "current" && !entry.isCc);
          const answered = row.approvals.map((entry) => entry.decisionAt).filter((day): day is string => Boolean(day)).sort();
          return {
            by: people.who(row.requesterHrId, { name: row.requesterName }).name,
            cost: row.estimatedCost,
            customer: row.customerName,
            id: row.requestId,
            since: dayOf((step && opened.get(service.marketingStepKey(row.requestId, step.sequence))) ?? answered.at(-1)),
            status: row.status,
            where: step && row.status === "pending_approval" ? deskText(stepText(step.stepName), step.assignedHrId ? people.who(step.assignedHrId).name : null) : statusText(row.status),
          };
        }),
        today: ask.today,
      });
    },
    may: mayOpen("roi"),
  },
  border: {
    answer: async (ask) => {
      const [{ getDirectOrderReport }, { loadDirectOrderWorkspaceView }] = await Promise.all([import("@/lib/direct-orders/service"), import("@/lib/direct-orders/workspace-data")]);
      const href = ask.page("border");
      const [report, workspace] = await Promise.all([getDirectOrderReport(ask.access), loadDirectOrderWorkspaceView(ask.access, { basePath: href, view: "overview" })]);
      const waiting = new Map(workspace.needsAction.flatMap((group) => group.items).map((item) => [item.id, item]));
      const orders = await Promise.all(report.map(async (row) => ({ forMe: waiting.has(row.id), id: row.id, pharmacy: row.pharmacyName, products: boxesText(row), since: dayOf(row.createdAt), status: await orderStatus(row.status, row.salesMonth), value: row.salesValue })));
      const others = [...waiting.values()].filter((item) => !report.some((row) => row.id === item.id));
      return directOrdersAnswer({ href, orders: [...orders, ...others.map((item) => ({ forMe: true, id: item.id, pharmacy: item.title, products: "—", since: dayOf(item.createdAt), status: "pending_approval", value: item.salesValue }))], today: ask.today, waiting: waiting.size });
    },
    may: mayRead("direct_orders"),
  },
  bpace: {
    answer: async (ask) => {
      const workspace = await plan(ask);
      const { closed, open, products } = await planOf(workspace);
      return paceAnswer({ closed, href: ask.page("bpace"), open, period: workspace.periodKey, products: products.map((row) => row.product), today: ask.today });
    },
    may: mayPlan,
  },
  bplan: {
    answer: async (ask) => {
      const [{ listMarketingAuthors }, people] = await Promise.all([import("@/lib/marketing-functions/service"), loadPeople(ask.access)]);
      const authors = await listMarketingAuthors(ask.access);
      const month = ask.today.slice(0, 7);
      if (!authors.length) {
        const { figures, items } = await sheetOf(ask, null);
        return functionsSheetAnswer({ figures, href: ask.page(FUNCTIONS_HOME), items, month, own: true, today: ask.today, who: people.who(ask.hrId).name });
      }
      const sheets = await Promise.all(authors.map(async (author) => ({ author, ...(await sheetOf(ask, author.hrId)) })));
      return functionsTeamAnswer({ href: ask.page(FUNCTIONS_HOME), month, people: sheets.map(({ author, figures, opened }) => ({ ...figures, code: author.hrId, name: people.who(author.hrId, { name: author.name }).name, opened })), today: ask.today });
    },
    may: mayRead("marketing_functions"),
  },
  bprice: {
    answer: async (ask) => {
      const page = await watchMarket(ask);
      return pricesAnswer({
        failed: Boolean(page.states.prices?.last_error),
        href: ask.page("bprice"),
        packs: page.prices.flatMap((table) => table.ours.map((pack) => ({ cheaper: pack.cheaper, code: `${table.watchId}|${pack.row.key}`, each: pack.row.each, high: pack.high, low: pack.low, name: pack.row.name, old: pack.row.old, others: pack.others, price: pack.row.price, product: table.productName }))),
        unmatched: page.prices.filter((table) => !table.ours.length).map((table) => table.productName),
      });
    },
    may: mayRead("marketing_functions"),
  },
  bprod: {
    answer: async (ask) => {
      const page = await dashboard(ask);
      const { behindRequests, marketingRequestCount, noDataRequests, onTrackRequests } = page.summary;
      return productReturnAnswer({
        cost: page.summary.totalMarketingCost,
        goal: page.summary.requiredRoiValue,
        href: ask.page("bprod"),
        products: page.productRoi.map((row) => ({ code: row.value, cost: row.marketingCost, goal: row.requiredRoiValue, name: row.label, requests: row.requestCount, sales: row.actualSalesValue })),
        requests: marketingRequestCount,
        sales: page.summary.actualAttributedSalesValue,
        waiting: marketingRequestCount - behindRequests - noDataRequests - onTrackRequests,
      });
    },
    may: mayOpenDashboard,
  },
  brep: {
    answer: async (ask) => {
      const [workspace, people] = await Promise.all([plan(ask), loadPeople(ask.access)]);
      return paceRepsAnswer({ company: workspace.lines.length > 1, href: ask.page("brep"), period: workspace.periodKey, reps: workspace.reps.map((row) => ({ expected: row.expectedValue, key: row.key, name: people.who(row.key, { name: row.name }).name, reach: row.expectedAchievement, sold: row.gradedValue, target: row.targetValue })), today: ask.today });
    },
    may: mayPlan,
  },
  bsay: {
    answer: async (ask) => {
      const [{ COMMENT_PLATFORM_LABELS, commentStanding }, { loadCommentSettings, loadCommentTeam }, { metaCommentsToken }] = await Promise.all([import("@/lib/satoslim-orders/comments/rules"), import("@/lib/satoslim-orders/comments/store"), import("@/lib/satoslim-orders/comments/meta")]);
      const now = new Date();
      const [settings, team] = await Promise.all([loadCommentSettings(), loadCommentTeam(now)]);
      return commentsAnswer({
        answered: team.answered.length,
        comments: team.waiting.map((row) => ({ day: cairoDay(row.commentedAt), health: row.reason === "health", platform: COMMENT_PLATFORM_LABELS[row.platform], text: oneLine(row.text) ?? "—" })),
        href: ask.page("bsay"),
        today: ask.today,
        total: team.waitingTotal,
        working: commentStanding(settings, metaCommentsToken() !== null, now).working,
      });
    },
    may: async (access) => inPortal(access) && (await import("@/lib/satoslim-orders/access")).canAnswerSatoslimComments(access.role, access.hrId),
  },
  bval: {
    answer: async (ask) => validationAnswer({ customers: await validationCustomers(ask), href: ask.page("bval") }),
    may: mayOpen("validation"),
  },
  bwatch: {
    answer: async (ask) => {
      const [service, people] = await Promise.all([marketing(), loadPeople(ask.access)]);
      const { productNames, rows, summary } = await service.getMarketingWatchedProductRequests(ask.access);
      return watchedRequestsAnswer({
        href: ask.page("bwatch"),
        names: productNames,
        requests: rows.map((row) => {
          // The page prints "step · person" in one line.
          const [step, name] = (row.waitingFor ?? "").split(" · ");
          return { by: people.named(row.requesterName) ?? t("—", "—"), cost: row.estimatedCost, customer: row.customerName, id: row.id, now: row.outcome, products: row.productNames, since: dayOf(row.raisedAt), waiting: step ? deskText(stepText(step), people.named(name)) : null };
        }),
        summary: { approved: summary.approved, cancelled: summary.closedOrCancelled, moving: summary.inApproval, rejected: summary.rejected, returned: summary.returned },
        today: ask.today,
      });
    },
    may: async (access) => inPortal(access) && (await import("@/lib/marketing-requests/product-watchers")).isMarketingProductWatcher(access.hrId),
  },
  bwho: {
    answer: async (ask) => {
      const [{ getMarketingManagerScorecard }, people] = await Promise.all([import("@/lib/marketing-requests/manager-scorecard-service"), loadPeople(ask.access)]);
      const board = await getMarketingManagerScorecard(ask.access, new Date().toISOString());
      return requestersAnswer({
        approved: board.totals.approvedValue,
        asked: board.totals.totalRequestedValue,
        href: ask.page("bwho"),
        people: board.rows.map((row) => ({ approved: row.approvedValue, asked: row.totalRequestedValue, code: row.managerHrId, name: people.who(row.managerHrId, { name: row.managerName }).name, requests: row.totalRequests, sales: row.actualValue, waiting: row.awaitingRequests })),
        sales: board.totals.actualValue,
        salesUntil: board.salesDataAsOf,
        today: ask.today,
      });
    },
    may: mayOpen("roi"),
  },
};

const bcustSteps = trackedSteps("bcust", ["bcust", "bwho", "bloss"]);
const bwhoSteps = trackedSteps("bwho", ["bwho", "bcust", "bopen"]);

/** What a pressed name opens, by the question it stands in. */
export const BUSINESS_DRILLS: Partial<Record<BusinessQuestionId, Drill>> = {
  baware: async (ask, code) => {
    const { people, service } = await awareness(ask);
    const row = (await service.listActivities(ask.access)).find((entry) => entry.id === code);
    if (!row) return null;
    const tracking = await service.loadActivityTracking(ask.access, row.id);
    // A month nobody published is not a month with no sales: it is left out.
    const published = (month: string) => tracking.lastClosedPeriod !== null && month <= tracking.lastClosedPeriod;
    return activityAnswer({
      area: row.areaName ?? row.regionName ?? "—",
      closed: tracking.lastClosedPeriod,
      day: row.startDate,
      href: ask.page("baware"),
      months: tracking.series.flatMap((series) => series.area.filter((point) => published(point.period)).map((point) => ({ after: tracking.windowPeriods.includes(point.period), area: point.totalValue, brick: series.brick.find((entry) => entry.period === point.period)?.totalValue ?? 0, line: series.line.name, month: point.period }))).sort((a, b) => a.month.localeCompare(b.month)),
      products: row.products.map((product) => product.productName ?? "—"),
      status: row.status,
      title: activityName(row),
      today: ask.today,
      waiting: activityDesk(people, row),
    });
  },
  bceo: requestDrill("bceo", "CEO Approvals", ["bceo", "allreq"], async (ask) => {
    const [{ getMarketingCeoApprovals }, { resolveCeoApprovalsRange }] = await Promise.all([import("@/lib/marketing-requests/ceo-approvals-service"), import("@/lib/marketing-requests/ceo-approvals")]);
    return (await getMarketingCeoApprovals(ask.access, resolveCeoApprovalsRange({}, ask.today), { includeCarriedOver: true })).rows.map((row) => ({ customerName: row.customerName, id: row.requestId }));
  }),
  bcome: requestDrill("bcome", "Marketing Inbox", ["bcome", "wait"], async (ask) => (await (await marketing()).getApproverPendingRequests(ask.access)).upcomingRows),
  bcust: async (ask, code) => {
    const name = pressed(code, "c");
    if (!name) return bcustSteps(ask, code);
    const [{ customers }, people] = await Promise.all([trackedCustomers(ask), loadPeople(ask.access)]);
    const customer = customers.find((entry) => entry.name === name);
    return customer ? customerRequestsAnswer({ customer: customer.name, href: ask.page("bcust"), requests: customer.rows.map(tracked(people)), sales: customer.sales, today: ask.today }) : null;
  },
  bdist: async (ask, code) => {
    const read = await review(ask);
    if (read.closed) return null;
    const manager = read.managers.find((entry) => entry.row.code === code);
    if (!manager) return null;
    const { lineId, name, seatId } = manager.seat;
    return reviewManagerAnswer({
      areas: read.areas.filter((area) => area.lineId === lineId && (seatId ? area.dmSeatId === seatId : area.dm === name)).map((area) => ({ name: area.area, reach: area.hasTarget ? area.allProducts.ach : null, reps: area.repHrIds.map((hrId) => read.people.who(hrId).name).filter((rep) => rep.en !== "—"), sales: area.allProducts.sales, spent: area.marketingCommitted })),
      href: ask.page("bdist"),
      manager: manager.row,
    });
  },
  bdone: requestDrill("bdone", "Marketing Inbox", ["bdone", "wait"], async (ask) => (await (await marketing()).getApproverDecidedRequests(ask.access)).rows),
  begypt: async (ask, code) => {
    const { rows, statusLabel } = await trials(ask);
    const row = rows.find((entry) => entry.nctId === code);
    if (!row) return null;
    const phases = row.phases.filter((phase) => phase !== "NA").map((phase) => phase.replace(/^EARLY_PHASE/, "Early phase ").replace(/^PHASE/, "Phase "));
    return trialAnswer({
      href: `${ask.page("begypt")}?egypt=1&q=${encodeURIComponent(row.nctId)}`,
      today: ask.today,
      trial: { conditions: row.conditions, ends: row.completionDate, patients: row.enrollment, phase: phases.join(", ") || null, products: distinct(row.products.map((product) => product.name)), researcher: row.leadResearcher, sites: distinct(row.egyptSites), sponsor: row.sponsor, starts: row.startDate, status: trialText(statusLabel(row.status)), title: row.brief || row.title, tried: row.interventions, updated: row.lastUpdatePosted },
    });
  },
  bfeed: async (ask, code) => {
    const [{ loadFieldFeedbackBoard }, { CALL_REMARKS, isStrengthRating }, people] = await Promise.all([import("@/lib/marketing-functions/service"), import("@/lib/marketing-functions/vocabulary"), loadPeople(ask.access)]);
    const board = await loadFieldFeedbackBoard(ask.access);
    const row = board.tracks.find((entry) => sameId(entry.repHrId, code));
    if (!row) return null;
    const [form] = board.forms.filter((entry) => sameId(entry.repHrId, code)).sort((a, b) => b.visitDate.localeCompare(a.visitDate));
    return feedbackRepAnswer({
      advice: oneLine(form?.recommendations),
      by: form ? people.who(form.authorHrId, { name: form.authorName }).name : t("—", "—"),
      href: ask.page("bfeed"),
      last: row.lastVisitDate,
      name: people.who(row.repHrId, { name: row.repName }).name,
      ratings: row.remarks.map((remark) => ({ before: remark.previous ?? null, now: remark.latest ?? null, strong: isStrengthRating(remark.latest), text: remarkText(remark.key, CALL_REMARKS.find((entry) => entry.key === remark.key)?.label ?? "—") })),
      today: ask.today,
      visits: row.visits,
    });
  },
  bloss: async (ask, code) => {
    const id = pressed(code, "r");
    const row = id ? (await dashboard(ask)).requestReport.find((entry) => entry.id === id) : null;
    return row ? moneyCardAnswer({ href: ask.page("bloss"), request: moneyRow(row), today: ask.today }) : null;
  },
  bmine: requestDrill("bmine", "Marketing Requests", ["bmine", "roi"], async (ask) => (await ownRows(ask)).rows),
  bopen: trackedSteps("bopen", ["bopen", "bcome"]),
  border: async (ask, code) => {
    const [{ getDirectOrderReport, getDirectOrderRequest }, people] = await Promise.all([import("@/lib/direct-orders/service"), loadPeople(ask.access)]);
    const found = await getDirectOrderRequest(ask.access, code);
    if (!found) return null;
    const [row] = await getDirectOrderReport(ask.access, { requestId: code });
    return directOrderStepsAnswer({
      href: ask.page("border"),
      pharmacy: row?.pharmacyName ?? "—",
      products: row ? [boxesText(row)] : [],
      status: await orderStatus(found.request.status, found.request.salesMonth),
      steps: found.steps.map((step) => ({ day: dayOf(step.decidedAt), note: oneLine(step.decisionComment), status: step.status, step: stepText(step.label), who: step.decidedByHrId ?? step.approverHrId ? people.who(step.decidedByHrId ?? step.approverHrId).name : stepText(step.role ?? step.label) })),
      today: ask.today,
      value: found.request.salesValue,
    });
  },
  bpace: async (ask, code) => {
    const wanted = pressed(code, "p");
    const [workspace, people] = await Promise.all([plan(ask), loadPeople(ask.access)]);
    const { closed, open, products } = await planOf(workspace);
    const found = products.find((entry) => entry.product.code === wanted);
    if (!found) return null;
    if (!workspace.bricksAvailable) throw new Error("The product's bricks could not be read.");
    const reps = new Map<string, { boxes: number; bricks: number; manager: FinoText | null; name: FinoText | null }>();
    for (const brick of found.row.bricks) {
      const key = brick.repName ?? `|${brick.districtManagerName ?? ""}`;
      const rep = reps.get(key) ?? { boxes: 0, bricks: 0, manager: people.named(brick.districtManagerName), name: people.named(brick.repName) };
      reps.set(key, { ...rep, boxes: rep.boxes + brick.expectedUnits, bricks: rep.bricks + 1 });
    }
    return paceProductAnswer({ closed, history: found.row.history.map((month) => ({ boxes: month.units, month: month.period })), href: ask.page("bpace"), line: found.line, open, period: workspace.periodKey, product: found.product, reps: [...reps.values()], today: ask.today });
  },
  bplan: async (ask, code) => {
    const [{ listMarketingAuthors }, people] = await Promise.all([import("@/lib/marketing-functions/service"), loadPeople(ask.access)]);
    const author = (await listMarketingAuthors(ask.access)).find((entry) => sameId(entry.hrId, code));
    if (!author) return null;
    const { figures, items } = await sheetOf(ask, author.hrId);
    return functionsSheetAnswer({ figures, href: ask.page(FUNCTIONS_HOME), items, month: ask.today.slice(0, 7), own: false, today: ask.today, who: people.who(author.hrId, { name: author.name }).name });
  },
  bprice: async (ask, code) => {
    const { prices } = await watchMarket(ask);
    for (const table of prices) {
      const pack = table.ours.find((entry) => `${table.watchId}|${entry.row.key}` === code);
      const group = pack && table.groups.find((entry) => entry.rows.some((row) => row.key === pack.row.key));
      if (pack && group) return pricePackAnswer({ href: ask.page("bprice"), name: pack.row.name, packs: group.rows.map((row) => ({ each: row.each, maker: row.maker ?? "—", name: row.name, ours: row.ours, price: row.price })), size: group.label });
    }
    return null;
  },
  bprod: async (ask, code) => {
    const product = pressed(code, "p");
    const row = product ? (await dashboard(ask)).productRoi.find((entry) => entry.value === product) : null;
    if (!row) return null;
    const page = await dashboard(ask, row.value);
    return productRequestsAnswer({ cost: row.marketingCost, cut: page.requestReport.length < row.requestCount, href: ask.page("bprod"), product: row.label, requests: page.requestReport.map(moneyRow), sales: row.actualSalesValue, today: ask.today });
  },
  brep: async (ask, code) => {
    const people = await loadPeople(ask.access);
    const rep = (await plan(ask)).reps.find((entry) => entry.key === code);
    if (!rep) return null;
    const workspace = await plan(ask, rep.key);
    if (workspace.viewingRep?.key !== rep.key) throw new Error("The rep's plan could not be read.");
    const { products } = await planOf(workspace);
    return paceRepAnswer({ half: rep.pediaSato ? { names: rep.pediaSato.productNames, reach: rep.pediaSato.achievement } : null, href: `${ask.page("brep")}?rep=${encodeURIComponent(rep.key)}`, period: workspace.periodKey, products: products.map((row) => row.product), rep: people.who(rep.key, { name: rep.name }).name, today: ask.today });
  },
  bval: async (ask, code) => {
    const customer = (await validationCustomers(ask)).find((entry) => entry.id === code);
    return customer ? validationCustomerAnswer({ customer, href: ask.page("bval") }) : null;
  },
  bwatch: requestDrill("bwatch", "Watched Products", ["bwatch", "bopen"], async (ask) => (await (await marketing()).getMarketingWatchedProductRequests(ask.access)).rows),
  bwho: async (ask, code) => {
    const who = pressed(code, "m");
    if (!who) return bwhoSteps(ask, code);
    const [report, people] = await Promise.all([tracker(ask, true), loadPeople(ask.access)]);
    const rows = report.rows.filter((row) => sameId(row.requesterHrId, who));
    return rows.length ? requesterAnswer({ href: ask.page("bwho"), name: people.who(who, { name: rows[0].requesterName }).name, requests: rows.map(tracked(people)) }) : null;
  },
};
