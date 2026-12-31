/**
 * Phoenix CRM — a district manager's week, planned against what happened (owner, 2026-10-16: "a separate
 * report comparing the district manager's actual versus planned", read by "him rsm dsm sfe nsm admin ceo").
 *
 *   - WITH A REP: a ticked customer is DONE when the rep logged a visit on him that day naming this
 *     manager — the double visit's own rule (`countsAsManagersDoubleVisit`, the manager report's), read
 *     from the same countable visits; a product manager's when the visit names him as its product manager
 *     (`countsAsPlannersVisitWithRep`, owner, 2026-10-17). Ticking a rep is not itself a double visit.
 *   - SINGLE VISIT: DONE when he logged it himself (`phoenix_crm_manager_visits`), planned or not.
 *   - ADMIN: never checkable.
 *   - His unplanned single visits are listed APART and never fill a planned row.
 *   - A single visit in a VACANT area shows where it says its customer is — the address, area and brick
 *     he recorded (`visitPlaceText`, owner, 2026-10-19; every single visit since 2026-10-20).
 *   - Only a SENT week (`isManagerPlanSent`) is judged; a draft or a returned week shows its visits apart
 *     and counts nothing planned.
 *
 * A day closes for its visits at 02:00 Cairo the next morning (`viewer.visitDay`), so until then it reads
 * "Today", never "Not done".
 */

import { addDaysIso } from "@/lib/crm/dates";
import { validationError } from "@/lib/http/api-errors";
import { formatPhoenixLongDate } from "@/lib/i18n/format";
import { fieldWeekStart, repPlanWeek } from "@/lib/phoenix-crm/calendar";
import {
  countManagerOutcomes,
  countsAsPlannersVisitWithRep,
  isManagerPlanSent,
  managerAdminActivityLabel,
  managerCustomerFlagLabel,
  managerEvidenceKey,
  visitsAnsweringAnArea,
  managerOutcome,
  managerOutcomeLabel,
  managerPlanStatusLine,
  managerWeekPassed,
  managerPlanSummaryText,
  managerSlotKindLabel,
  managerDmVisitTitle,
  managerSeniorPeopleTitle,
  managerSeniorPeople,
  oneVisitNamesEveryone,
  countsAsDmsVisitWithSenior,
  countsAsPlannersVisitWithPeer,
  isSeatlessPlannerKind,
  managerVisitWindow,
  type ManagerCountRow,
  type ManagerHalf,
  type ManagerOutcome,
  type ManagerPlanStatus,
  type ManagerPlanSummary,
  type ManagerSlotKind,
} from "@/lib/phoenix-crm/manager-plan-rules";
import { planCustomerKey } from "@/lib/phoenix-crm/manager-day-plan";
import { personKey } from "@/lib/phoenix-crm/scope";
import { readWorldFor, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadVisitCompanionIds, loadVisitIdsWithCompanions } from "@/lib/phoenix-crm/server/visit-companions";
import { managerPlace, managerPlanChoices, managerPlanWriterFor, resolveManagerPlanReader } from "@/lib/phoenix-crm/server/manager-plan-reach";
import {
  loadManagerSlotCustomers,
  loadManagerSlotRows,
  MANAGER_PLAN_COLUMNS,
  managerPlanRowOf,
  type ManagerPlanRow,
} from "@/lib/phoenix-crm/server/manager-plan-rows";
import { loadManagerVisits } from "@/lib/phoenix-crm/server/manager-visits";
import { loadPeopleNames, nameOf, type PeopleNames } from "@/lib/phoenix-crm/server/people";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** Last week, this week and the coming week. */
export function managerReportWeeks(cairoToday: string): string[] {
  const thisWeek = fieldWeekStart(cairoToday);
  return [...new Set([addDaysIso(thisWeek, -7), thisWeek, repPlanWeek(cairoToday)])];
}

function reportWeekName(weekStart: string, cairoToday: string): string {
  const thisWeek = fieldWeekStart(cairoToday);
  if (weekStart === thisWeek) return "This week";
  if (weekStart < thisWeek) return "Last week";
  return "Coming week";
}

export type ManagerReportCustomer = {
  name: string;
  /** `c:<id>` / `m:<id>` — what the day page sets a planned customer against the visit that answers it by. */
  key: string | null;
  own: boolean;
  flagLabel: string | null;
  outcome: ManagerOutcome;
  outcomeLabel: string;
  /** His single visit was in a vacant area: where it says the customer is. Null otherwise. */
  place: string | null;
};

export type ManagerReportHalf = {
  half: ManagerHalf;
  kind: ManagerSlotKind;
  kindLabel: string;
  /** "With Ahmed Ali", "Training", "Single visit · Nasr City". */
  title: string;
  note: string | null;
  customers: ManagerReportCustomer[];
};

export type ManagerReportDay = { date: string; dateText: string; halves: ManagerReportHalf[] };

export type ManagerReportUnplanned = { date: string; dateText: string; name: string; own: boolean; place: string | null };

export type ManagerReport = {
  managerHrId: string;
  status: ManagerPlanStatus | null;
  statusLine: string;
  summary: ManagerPlanSummary;
  summaryText: string;
  days: ManagerReportDay[];
  unplanned: ManagerReportUnplanned[];
};

export type ManagerReportView = {
  isTest: boolean;
  mode: "own" | "pick";
  weekStart: string;
  weeks: Array<{ weekStart: string; name: string }>;
  /**
   * The managers to choose between, each with the week in two numbers — himself first when he plans a week
   * too (`managerPlanChoices`). Null when there is nobody to choose: a district manager reading his own.
   */
  managers: Array<{ hrId: string; name: string; place: string; summaryText: string }> | null;
  manager: { hrId: string; name: string; place: string } | null;
  report: ManagerReport | null;
};

/** The half-days each manager stood with a rep on a visit — "<seat>|<date>|<customer>" keys. */
async function loadWithRepDone(
  managerHrIds: ReadonlyArray<string>,
  seatIds: ReadonlyArray<string>,
  weekStart: string,
  isTest: boolean,
  productManagerHrIds: ReadonlyArray<string> = [],
  peerPlannerHrIds: ReadonlyArray<string> = [],
  sharedCompanionVisitIds?: Promise<string[]>,
): Promise<Map<string, Set<string>>> {
  const done = new Map<string, Set<string>>();
  const peerPlanners = new Set(dedupeIds(peerPlannerHrIds));
  const managers = dedupeIds(managerHrIds);
  if (managers.length === 0 || seatIds.length === 0) return done;
  const productManagers = dedupeIds(productManagerHrIds);
  const weekEnd = managerVisitWindow(weekStart).to;
  // Any mix of companions (owner, 2026-10-27): a planner past the visit's three fixed places is on
  // `phoenix_crm_visit_companions` alone, so the visits naming him there are read by their own id too.
  // A caller summing several weeks of ONE manager hands the same read in: it names no week.
  const companionVisitIds = await (sharedCompanionVisitIds ?? loadVisitIdsWithCompanions([...managers, ...productManagers]));
  const readBy = (column: "id" | "manager_hr_id" | "senior_hr_id" | "product_manager_hr_id", part: string[]): Promise<Row[]> => {
    // The product manager's own slot is asked of the managers who plan as one, and not at all when none does.
    const ids = column === "id" ? companionVisitIds : column === "product_manager_hr_id" ? productManagers : managers;
    if (ids.length === 0) return Promise.resolve([]);
    // A companion's visits are every one he was ever listed on, so they are asked a part at a time.
    if (column === "id" && ids.length > 150) return Promise.all(chunk(ids, 150).map((ids150) => readIn(column, part, ids150))).then((rows) => rows.flat());
    return readIn(column, part, ids);
  };
  const readIn = (column: "id" | "manager_hr_id" | "senior_hr_id" | "product_manager_hr_id", part: string[], ids: string[]): Promise<Row[]> => {
    return fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_countable_visits_with_history")
          .select("id, seat_id, customer_id, visit_date, kind, manager_hr_id, senior_hr_id, product_manager_hr_id")
          .in("seat_id", part)
          .eq("is_test", isTest)
          // Ruled out by the owner: it counts for nobody, the manager named on it included (26 Dec 2026).
          .eq("left_out_of_kpis", false)
          .gte("visit_date", weekStart)
          .lte("visit_date", weekEnd)
          .in(column, ids),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
  };
  for (const part of chunk(dedupeIds(seatIds), 100)) {
    // A product manager is on a visit in its own slot (owner, 2026-10-17), so it is read too.
    const [asManager, asSenior, asProductManager, asCompanion] = await Promise.all([
      readBy("manager_hr_id", part),
      readBy("senior_hr_id", part),
      readBy("product_manager_hr_id", part),
      readBy("id", part),
    ]);
    const rows = [...asManager, ...asSenior, ...asProductManager, ...asCompanion];
    const companionsOf = await loadVisitCompanionIds(rows.map((row) => String(row.id)));
    for (const row of rows) {
      const seatId = textOrNull(row.seat_id);
      const customerId = textOrNull(row.customer_id);
      const date = textOrNull(row.visit_date)?.slice(0, 10) ?? null;
      if (!seatId || !customerId || !date) continue;
      const companionHrIds = companionsOf.get(String(row.id)) ?? [];
      const visit = { companionHrIds, kind: row.kind, managerHrId: row.manager_hr_id, seniorHrId: row.senior_hr_id, productManagerHrId: row.product_manager_hr_id };
      for (const manager of managers) {
        if (!countsAsPlannersVisitWithRep(visit, manager)) continue;
        const keys = done.get(manager) ?? new Set<string>();
        keys.add(`${seatId}|${date}|${customerId}`);
        // With a district manager (owner, 2026-10-23): the area is answered by a visit naming him AND that
        // district manager (`countsAsPlannersVisitWithDm`), or by him alone where the district has none.
        keys.add(`dmany|${seatId}|${date}`);
        const visitManager = personKey(textOrNull(row.manager_hr_id));
        if (visitManager) keys.add(`dm|${seatId}|${date}|${visitManager}`);
        // With my manager or product manager (owner, 2026-10-23): a district manager's area is answered by a chain
        // visit naming him as its manager AND the person he picked (`countsAsDmsVisitWithSenior`).
        for (const picked of [row.senior_hr_id, row.product_manager_hr_id, ...companionHrIds]) {
          const pickedKey = personKey(textOrNull(picked));
          if (pickedKey && countsAsDmsVisitWithSenior(visit, manager, pickedKey)) keys.add(`srv|${seatId}|${date}|${String(row.id)}|${pickedKey}`);
        }
        // A regional, national or product manager's With a manager or product manager (owner, 2026-10-25): a chain
        // visit naming him AND the person he picked, whichever column each sits in (`countsAsPlannersVisitWithPeer`).
        if (peerPlanners.has(manager)) {
          for (const named of [row.manager_hr_id, row.senior_hr_id, row.product_manager_hr_id, ...companionHrIds]) {
            const peerKey = personKey(textOrNull(named));
            if (peerKey && countsAsPlannersVisitWithPeer(visit, manager, peerKey)) keys.add(`srv|${seatId}|${date}|${String(row.id)}|${peerKey}`);
          }
        }
        done.set(manager, keys);
      }
    }
  }
  return done;
}

/** The reports of these managers for one week, each computed the same way. */
export async function computeManagerReports(
  viewer: Pick<PhoenixCrmViewer, "cairoToday" | "visitDay">,
  managerHrIds: ReadonlyArray<string>,
  weekStart: string,
  isTest: boolean,
  names: PeopleNames,
): Promise<Map<string, ManagerReport>> {
  return buildManagerReports(viewer, managerHrIds, weekStart, isTest, names, {});
}

/**
 * Only the counts of one manager's weeks — planned, done, not done, unplanned — keyed by week start, for a
 * reader that prints no name: the landing's plan card. 🔴 THE COUNTS ARE THE REPORT'S OWN (2026-11-30, the
 * portal home's plan card, max 27.8 s on production): every outcome is decided by the same code as the full
 * report, and only what dresses it is skipped — the people's names and the unplanned customers' names, which
 * feed titles, the status line and the unplanned list's labels, never a count. `plans` are his week rows the
 * caller already read for `isTest`'s world (one per manager and week — `phoenix_crm_manager_plans_week_uniq`),
 * so no week's plan is read a second time, and the visits naming him as a companion are read ONCE for every
 * week: that read names no week, and one manager's weeks ask it of exactly the same person.
 */
export async function computeManagerWeekSummaries(
  viewer: Pick<PhoenixCrmViewer, "cairoToday" | "visitDay">,
  managerHrId: string,
  plans: ReadonlyArray<ManagerPlanRow>,
  isTest: boolean,
): Promise<Map<string, ManagerPlanSummary>> {
  const key = personKey(managerHrId);
  const weeks = key ? plans.filter((plan) => plan.managerHrId === key) : [];
  if (!key || weeks.length === 0) return new Map();
  const companionVisitIds = loadVisitIdsWithCompanions([key]);
  // A week with no rep's territory never asks for it, so a failed read must not surface unhandled.
  companionVisitIds.catch(() => undefined);
  const reports = await Promise.all(
    weeks.map((plan) => buildManagerReports(viewer, [key], plan.weekStart, isTest, new Map(), { companionVisitIds, countsOnly: true, plans: [plan] })),
  );
  return new Map(weeks.flatMap((plan, index) => {
    const summary = reports[index].get(key)?.summary;
    return summary ? [[plan.weekStart, summary] as const] : [];
  }));
}

type ManagerReportOptions = {
  /** The visits naming these managers as a companion, read once for several of one manager's weeks. */
  companionVisitIds?: Promise<string[]>;
  /** Skip the name reads: the report's counts are exact, its names are fallbacks. Never handed to a reader that prints it. */
  countsOnly?: boolean;
  /** The week's plan rows, already read for this world — the week is not read again. */
  plans?: ReadonlyArray<ManagerPlanRow>;
};

async function buildManagerReports(
  viewer: Pick<PhoenixCrmViewer, "cairoToday" | "visitDay">,
  managerHrIds: ReadonlyArray<string>,
  weekStart: string,
  isTest: boolean,
  names: PeopleNames,
  options: ManagerReportOptions,
): Promise<Map<string, ManagerReport>> {
  const managers = dedupeIds(managerHrIds);
  const reports = new Map<string, ManagerReport>();
  if (managers.length === 0) return reports;
  const planRows: ManagerPlanRow[] = [];
  if (options.plans) {
    for (const plan of options.plans) if (plan.weekStart === weekStart && managers.includes(plan.managerHrId)) planRows.push(plan);
  } else {
    for (const part of chunk(managers, 100)) {
      const rows = await fetchAllRowsKeyset<Row>(
        () =>
          getSupabaseAdmin()
            .from("phoenix_crm_manager_plans")
            .select(MANAGER_PLAN_COLUMNS)
            .in("manager_hr_id", part)
            .eq("week_start", weekStart)
            .eq("is_test", isTest),
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      );
      for (const row of rows) {
        const plan = managerPlanRowOf(row);
        if (plan) planRows.push(plan);
      }
    }
  }
  const planOf = new Map(planRows.map((plan) => [plan.managerHrId, plan]));
  const managerOfPlan = new Map(planRows.map((plan) => [plan.planId, plan.managerHrId]));
  // 🔴 ONLY A WEEK HE SENT IS A PLAN TO JUDGE: a draft, or a week returned to him, is still his to change,
  // so its half-days are neither planned nor missed (every outside reader's rule, `isManagerPlanSent`).
  // The visits he logged that week are still shown — apart, with the unplanned ones.
  const slots = await loadManagerSlotRows(planRows.filter((plan) => isManagerPlanSent(plan.status)).map((plan) => plan.planId));
  const [slotCustomers, visits, withRepDone] = await Promise.all([
    loadManagerSlotCustomers(slots.map((slot) => slot.slotId)),
    loadManagerVisits(managers, managerVisitWindow(weekStart), isTest),
    loadWithRepDone(
      managers,
      slots.flatMap((slot) =>
        slot.kind === "with_rep" && slot.repSeatId ? [slot.repSeatId] : slot.kind === "with_dm" || slot.kind === "with_area" ? (slot.dmVisit?.areas.flatMap((area) => area.seatIds) ?? []) : slot.kind === "with_senior" ? (slot.seniorVisit?.areas.flatMap((area) => area.seatIds) ?? []) : [],
      ),
      weekStart,
      isTest,
      // The Training Manager is on a rep's visit in the same slot as a product manager (owner, 2026-10-24).
      planRows.filter((plan) => isSeatlessPlannerKind(plan.plannerKind)).map((plan) => plan.managerHrId),
      planRows.filter((plan) => plan.plannerKind === "rsm" || plan.plannerKind === "nsm" || plan.plannerKind === "pm").map((plan) => plan.managerHrId),
      options.companionVisitIds,
    ),
  ]);
  const customersBySlot = new Map<string, typeof slotCustomers>();
  for (const row of slotCustomers) customersBySlot.set(row.slotId, [...(customersBySlot.get(row.slotId) ?? []), row]);
  const visitedBy = new Map<string, Map<string, (typeof visits)[number]>>();
  for (const visit of visits) {
    const keys = visitedBy.get(visit.managerHrId) ?? new Map<string, (typeof visits)[number]>();
    keys.set(`${visit.visitDate}|${visit.customerId ? `c:${visit.customerId}` : `m:${visit.managerCustomerId}`}`, visit);
    visitedBy.set(visit.managerHrId, keys);
  }
  const noNames: PeopleNames = new Map();
  const [repNames, deciderNames] = options.countsOnly
    ? [noNames, noNames]
    : await Promise.all([
        loadPeopleNames([...slots.map((slot) => slot.repHrId), ...slots.map((slot) => slot.dmVisit?.dmHrId), ...slots.flatMap((slot) => managerSeniorPeople(slot.seniorVisit).map((person) => person.hrId))]),
        loadPeopleNames(planRows.flatMap((plan) => [plan.firstApproverHrId, plan.secondApproverHrId, plan.decidedByHrId])),
      ]);
  const personName = (hrId: string) => (deciderNames.has(hrId) ? nameOf(deciderNames, hrId) : nameOf(names, hrId));

  // The visits listed apart: unplanned, of a week he has not sent, or marked planned on a half-day that is gone
  // (re-saved without it). The names below and the list itself ask this one question, so no row is left nameless.
  const listedApart = (visit: (typeof visits)[number]) => visit.isUnplanned || !visit.planSlotId || !isManagerPlanSent(planOf.get(visit.managerHrId)?.status ?? null);
  // Their customer names (none for the counts alone: a name is never a count).
  const unplannedRep = options.countsOnly ? [] : visits.filter((visit) => listedApart(visit) && visit.customerId).map((visit) => String(visit.customerId));
  const unplannedOwn = options.countsOnly ? [] : visits.filter((visit) => listedApart(visit) && visit.managerCustomerId).map((visit) => String(visit.managerCustomerId));
  const [repCustomerRows, ownCustomerRows] = await Promise.all([
    unplannedRep.length === 0
      ? Promise.resolve([] as Row[])
      : fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from("phoenix_crm_customers").select("id, name").in("id", dedupeIds(unplannedRep)), {
          cursorColumn: "id",
          cursorOf: (row) => String(row.id),
        }),
    unplannedOwn.length === 0
      ? Promise.resolve([] as Row[])
      : fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from("phoenix_crm_manager_customers").select("id, name").in("id", dedupeIds(unplannedOwn)), {
          cursorColumn: "id",
          cursorOf: (row) => String(row.id),
        }),
  ]);
  const customerName = new Map([...repCustomerRows, ...ownCustomerRows].map((row) => [String(row.id), textOrNull(row.name) ?? "Customer"]));

  for (const managerHrId of managers) {
    const plan = planOf.get(managerHrId) ?? null;
    const countRows: ManagerCountRow[] = [];
    const daysByDate = new Map<string, ManagerReportHalf[]>();
    const plannedKeys = new Set<string>();
    const mySlots = slots
      .filter((slot) => managerOfPlan.get(slot.planId) === managerHrId)
      .sort((left, right) => left.date.localeCompare(right.date) || left.half.localeCompare(right.half));
    for (const slot of mySlots) {
      if (slot.kind === "with_dm") {
        const dmHrId = slot.dmVisit?.dmHrId ?? null;
        const dmName = dmHrId ? nameOf(repNames, dmHrId) : null;
        const keys = withRepDone.get(managerHrId);
        const areaRows = (slot.dmVisit?.areas ?? []).map((area): ManagerReportCustomer => {
          const done = area.seatIds.some((seatId) => keys?.has(dmHrId ? `dm|${seatId}|${slot.date}|${dmHrId}` : `dmany|${seatId}|${slot.date}`) ?? false);
          const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
          countRows.push({ outcome, gone: false, evidenceKey: managerEvidenceKey({ kind: slot.kind, repSeatId: null, date: slot.date, customerId: null, managerCustomerId: null, areaSeatId: area.seatId }) });
          return { key: null, name: area.areaName, own: false, flagLabel: null, outcome, outcomeLabel: managerOutcomeLabel(outcome), place: null };
        });
        const halves = daysByDate.get(slot.date) ?? [];
        halves.push({ half: slot.half, kind: slot.kind, kindLabel: managerSlotKindLabel(slot.kind), title: managerDmVisitTitle(dmName, slot.areaName), note: slot.note, customers: areaRows });
        daysByDate.set(slot.date, halves);
        continue;
      }
      if (slot.kind === "with_area") {
        // The Training Manager's An area (owner, 2026-10-24): done when any rep of the area logged a visit with her that day.
        const keys = withRepDone.get(managerHrId);
        const areaRows = (slot.dmVisit?.areas ?? []).map((area): ManagerReportCustomer => {
          const done = area.seatIds.some((seatId) => keys?.has(`dmany|${seatId}|${slot.date}`) ?? false);
          const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
          countRows.push({ outcome, gone: false, evidenceKey: managerEvidenceKey({ kind: slot.kind, repSeatId: null, date: slot.date, customerId: null, managerCustomerId: null, areaSeatId: area.seatId }) });
          return { key: null, name: area.areaName, own: false, flagLabel: null, outcome, outcomeLabel: managerOutcomeLabel(outcome), place: null };
        });
        const halves = daysByDate.get(slot.date) ?? [];
        halves.push({ half: slot.half, kind: slot.kind, kindLabel: managerSlotKindLabel(slot.kind), title: `Area · ${slot.areaName ?? "an area"}`, note: slot.note, customers: areaRows });
        daysByDate.set(slot.date, halves);
        continue;
      }
      if (slot.kind === "single_visit" && (customersBySlot.get(slot.slotId) ?? []).length === 0) {
        // The area alone (owner, 2026-11-01). A visit to a named customer of another half-day is that half-day's.
        const answers = visitsAnsweringAnArea(visits, managerHrId, slot.date);
        for (const visit of answers) plannedKeys.add(`${visit.visitDate}|${visit.customerId ? `c:${visit.customerId}` : `m:${visit.managerCustomerId}`}`);
        const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done: answers.length > 0, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
        countRows.push({ outcome, gone: false, evidenceKey: managerEvidenceKey({ kind: slot.kind, repSeatId: null, date: slot.date, customerId: null, managerCustomerId: null, areaSeatId: slot.areaSeatId }) });
        const halves = daysByDate.get(slot.date) ?? [];
        halves.push({
          half: slot.half,
          kind: slot.kind,
          kindLabel: managerSlotKindLabel(slot.kind),
          title: `Single visit · ${slot.areaName ?? "an area"}`,
          note: slot.note,
          customers: [{ key: null, name: slot.areaName ?? "An area", own: false, flagLabel: null, outcome, outcomeLabel: managerOutcomeLabel(outcome), place: answers[0]?.placeText ?? null }],
        });
        daysByDate.set(slot.date, halves);
        continue;
      }
      if (slot.kind === "with_rep" && (slot.scopeRegionCode || (customersBySlot.get(slot.slotId) ?? []).length === 0)) {
        // With a rep that names the rep, never a customer — the Training Manager's, or one whose customers were
        // optional (owner, 2026-11-01): one visit of his naming the planner that day answers it.
        const repName = slot.repHrId ? nameOf(repNames, slot.repHrId) : "a vacant territory";
        const done = Boolean(slot.repSeatId) && (withRepDone.get(managerHrId)?.has(`dmany|${slot.repSeatId}|${slot.date}`) ?? false);
        const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
        countRows.push({
          outcome,
          gone: false,
          evidenceKey: managerEvidenceKey({ kind: slot.kind, repSeatId: slot.repSeatId, date: slot.date, customerId: null, managerCustomerId: null, repAlone: true }),
        });
        const halves = daysByDate.get(slot.date) ?? [];
        halves.push({
          half: slot.half,
          kind: slot.kind,
          kindLabel: managerSlotKindLabel(slot.kind),
          title: `With ${repName}`,
          note: slot.note,
          customers: [{ key: null, name: repName, own: false, flagLabel: null, outcome, outcomeLabel: managerOutcomeLabel(outcome), place: null }],
        });
        daysByDate.set(slot.date, halves);
        continue;
      }
      if (slot.kind === "with_senior") {
        // Everyone he planned to go with (owner, 2026-11-17: one or more). A rep's chain visit answers the area only
        // when it names him AND every one of them — the half-day he planned, not part of it.
        const seniorPeople = managerSeniorPeople(slot.seniorVisit);
        const seniorHrIds = seniorPeople.map((person) => person.hrId);
        const keys = withRepDone.get(managerHrId);
        // The doctors he named on it are optional (owner, 2026-10-27); a visit he logged to one of them answers
        // the area that doctor is in, and is a planned visit, never an unplanned one.
        const visitedSeats = new Set<string>();
        for (const row of customersBySlot.get(slot.slotId) ?? []) {
          const key = `${slot.date}|${row.customerId ? `c:${row.customerId}` : `m:${row.managerCustomerId}`}`;
          plannedKeys.add(key);
          if (row.sourceSeatId && visitedBy.get(managerHrId)?.has(key)) visitedSeats.add(row.sourceSeatId);
        }
        const areaRows = (slot.seniorVisit?.areas ?? []).map((area): ManagerReportCustomer => {
          const done =
            area.seatIds.some((seatId) => visitedSeats.has(seatId)) ||
            (seniorPeople.length > 0 &&
              area.seatIds.some((seatId) => oneVisitNamesEveryone(keys, seatId, slot.date, seniorHrIds)));
          const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
          countRows.push({ outcome, gone: false, evidenceKey: managerEvidenceKey({ kind: slot.kind, repSeatId: null, date: slot.date, customerId: null, managerCustomerId: null, areaSeatId: area.seatId, seniorHrIds }) });
          return { key: null, name: area.areaName, own: false, flagLabel: null, outcome, outcomeLabel: managerOutcomeLabel(outcome), place: null };
        });
        const halves = daysByDate.get(slot.date) ?? [];
        halves.push({
          half: slot.half,
          kind: slot.kind,
          kindLabel: managerSlotKindLabel(slot.kind),
          title: managerSeniorPeopleTitle(
            seniorPeople.map((person) => ({ name: nameOf(repNames, person.hrId), title: person.title })),
            slot.areaName,
          ),
          note: slot.note,
          customers: areaRows,
        });
        daysByDate.set(slot.date, halves);
        continue;
      }
      const customers = (customersBySlot.get(slot.slotId) ?? []).map((row): ManagerReportCustomer => {
        let done = false;
        let place: string | null = null;
        if (slot.kind === "with_rep" && row.customerId && slot.repSeatId) {
          done = withRepDone.get(managerHrId)?.has(`${slot.repSeatId}|${slot.date}|${row.customerId}`) ?? false;
        } else if (slot.kind === "single_visit") {
          const key = `${slot.date}|${row.customerId ? `c:${row.customerId}` : `m:${row.managerCustomerId}`}`;
          plannedKeys.add(key);
          const visit = visitedBy.get(managerHrId)?.get(key);
          done = visit !== undefined;
          place = visit?.placeText ?? null;
        }
        const outcome = managerOutcome({ kind: slot.kind, date: slot.date, done, cairoToday: viewer.cairoToday, visitDay: viewer.visitDay });
        // Every row is listed; `countManagerOutcomes` decides what it adds to the counts (a customer who has left
        // the list adds nothing, and one visit answers a customer once however many halves he is ticked in).
        countRows.push({
          outcome,
          gone: row.gone,
          evidenceKey: managerEvidenceKey({
            kind: slot.kind,
            repSeatId: slot.repSeatId,
            date: slot.date,
            customerId: row.customerId,
            managerCustomerId: row.managerCustomerId,
          }),
        });
        return {
          key: planCustomerKey(row.customerId, row.managerCustomerId),
          name: row.name,
          own: row.managerCustomerId !== null,
          flagLabel: row.gone ? managerCustomerFlagLabel("dropped") : null,
          outcome,
          outcomeLabel: managerOutcomeLabel(outcome),
          place,
        };
      });
      const activity = managerAdminActivityLabel(slot.activityType) ?? "Admin";
      const title =
        slot.kind === "with_rep"
          ? `With ${slot.repHrId ? nameOf(repNames, slot.repHrId) : "a vacant territory"}`
          : slot.kind === "admin"
            ? activity
            : `Single visit · ${slot.areaName ?? "an area"}`;
      const halves = daysByDate.get(slot.date) ?? [];
      halves.push({ half: slot.half, kind: slot.kind, kindLabel: managerSlotKindLabel(slot.kind), title, note: slot.note, customers });
      daysByDate.set(slot.date, halves);
    }
    const unplanned = visits
      .filter((visit) => visit.managerHrId === managerHrId && listedApart(visit))
      .filter((visit) => !plannedKeys.has(`${visit.visitDate}|${visit.customerId ? `c:${visit.customerId}` : `m:${visit.managerCustomerId}`}`))
      .map((visit): ManagerReportUnplanned => ({
        date: visit.visitDate,
        dateText: formatPhoenixLongDate(visit.visitDate),
        name: customerName.get(String(visit.customerId ?? visit.managerCustomerId)) ?? "Customer",
        own: visit.managerCustomerId !== null,
        place: visit.placeText,
      }))
      .sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
    const summary: ManagerPlanSummary = { ...countManagerOutcomes(countRows), unplanned: unplanned.length };
    reports.set(managerHrId, {
      managerHrId,
      status: plan?.status ?? null,
      statusLine: managerPlanStatusLine({
        status: plan?.status ?? null,
        managerName: nameOf(names, managerHrId),
        firstName: plan?.firstApproverHrId ? personName(plan.firstApproverHrId) : null,
        secondName: plan?.secondApproverHrId ? personName(plan.secondApproverHrId) : null,
        deciderName: plan?.decidedByHrId ? personName(plan.decidedByHrId) : null,
        byAdministrator: plan?.decidedByRole === "administrator",
        hrAcknowledged: plan?.hrAcknowledgedAt != null,
        passed: managerWeekPassed(weekStart, viewer.cairoToday),
      }),
      summary,
      summaryText: managerPlanSummaryText(summary),
      days: [...daysByDate.entries()].map(([date, halves]) => ({ date, dateText: formatPhoenixLongDate(date), halves })),
      unplanned,
    });
  }
  return reports;
}

/** GET: one week of a district manager's plan against what happened — his own, or one a reader picked. */
export async function loadManagerPlanReport(
  viewer: PhoenixCrmViewer,
  raw: { week: unknown; manager: unknown; test: unknown },
): Promise<ManagerReportView> {
  const isTest = readWorldFor(viewer, raw.test);
  const reader = resolveManagerPlanReader(viewer, raw.manager);
  const weeks = managerReportWeeks(viewer.cairoToday);
  const asked = typeof raw.week === "string" && raw.week.trim() ? raw.week.trim() : null;
  const weekStart = asked ?? fieldWeekStart(viewer.cairoToday);
  if (!weeks.includes(weekStart)) throw validationError("Choose one of the weeks shown. Reload the page.");

  const choices = managerPlanChoices(viewer, reader);
  const pickIds = (choices ?? []).map((entry) => entry.hrId);
  // He is listed first when he plans a week too.
  const selfHrId = personKey(viewer.hrId);
  const chosen = reader.managerHrId;
  const all = dedupeIds([...pickIds, chosen]);
  const writers = new Map(all.map((hrId) => [hrId, managerPlanWriterFor(viewer, hrId)]));
  const names = await loadPeopleNames(all);
  const reports = await computeManagerReports(viewer, all, weekStart, isTest, names);

  return {
    isTest,
    mode: reader.mode,
    weekStart,
    weeks: weeks.map((week) => ({ weekStart: week, name: reportWeekName(week, viewer.cairoToday) })),
    managers: choices
      ? choices
          .map((entry) => ({
            hrId: entry.hrId,
            name: nameOf(names, entry.hrId),
            place: managerPlace(entry.seat, entry.kind, entry.jobTitle),
            summaryText: reports.get(entry.hrId)?.summaryText ?? managerPlanSummaryText({ planned: 0, done: 0, notDone: 0, unplanned: 0 }),
          }))
          .sort(
            (left, right) =>
              Number(right.hrId === selfHrId) - Number(left.hrId === selfHrId) || left.place.localeCompare(right.place) || left.name.localeCompare(right.name),
          )
      : null,
    manager: chosen
      ? { hrId: chosen, name: nameOf(names, chosen), place: managerPlace(writers.get(chosen)?.seat ?? null, writers.get(chosen)?.kind ?? "dm", writers.get(chosen)?.jobTitle) }
      : null,
    report: chosen ? (reports.get(personKey(chosen) ?? chosen) ?? null) : null,
  };
}
