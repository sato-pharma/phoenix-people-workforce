/**
 * Phoenix CRM — the district manager's weekly plan: the board he plans on, one half-day saved at a time,
 * the send to his RSM/NSM and their decisions, and his ask to edit a week already sent. The rules, with
 * no I/O, are manager-plan-rules.ts; who may do what is manager-plan-reach.ts.
 *
 * Owner, 2026-10-16: "exactly like the numbered form that the medical reps use … instead of the doctors,
 * the medical reps appear, and the bricks they are going to today." For each half-day he picks a rep and
 * ticks that rep's own customers for it (Mark all), or Admin, or a Single visit in an area of his
 * district. The rep's customers are read from the rep's OWN plan for that day and half — a rep who has
 * not sent his week shows his draft, marked not sent; a rep with no plan is skipped.
 *
 * 🔴 THE REP NEVER SEES IT AND IS NEVER TOLD. Every notice here goes to the district manager or to the
 * person deciding his week (`ManagerPlanNotice`), never to a rep.
 *
 * 🔴 WIDENED (owner, 2026-10-17) to the regional and national sales managers and the product managers:
 * "the only difference is that he first choose the region or the district manager, then the areas of this
 * district manager appear." Their board loads ONE scope at a time — a district manager's seat, or a
 * product manager's whole line — named by the screen (`scope`), and each half-day stores the scope it was
 * planned in. Their weeks go to the manager on their HR record, then the CEO, and HR acknowledges by
 * itself (`managerApproversFor`, the transition's stamp).
 *
 * Every read and write is in ONE world: `is_test` on every query, the test world being the test accounts'.
 */

import { logError } from "@/lib/observability/log";
import { addDaysIso } from "@/lib/crm/dates";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { formatPhoenixDateTime, formatPhoenixLongDate } from "@/lib/i18n/format";
import { logWarning } from "@/lib/observability/log";
import { fieldWeekDays, fieldWeekStart, isIsoDay, planDeadlinePassed, weeklyPlanDueOn } from "@/lib/phoenix-crm/calendar";
import {
  findManagerPlanScope,
  flagManagerCustomer,
  freeSingleVisitHalves,
  halfOfListType,
  isManagerAskLive,
  isManagerDayOpen,
  isManagerPlanStatus,
  isManagerPlanWeek,
  managerAdminActivities,
  managerAdminActivityLabel,
  managerCustomerFlagLabel,
  managerAskStage,
  managerDayHalves,
  managerPlanConversationOpen,
  managerPlanConversationView,
  managerPlannerTitle,
  managerPlanStage,
  managerPlanStatusLabel,
  managerPlanStatusLine,
  managerPlanOpeningWeek,
  managerPlanWeekName,
  managerPlanWeeks,
  isSeatlessPlannerKind,
  managerScopeKey,
  managerScopeTerritories,
  managerSlotKindLabel,
  managerSlotKinds,
  managerDmVisitTitle,
  managerSeniorTitle,
  managerSeniorVisitTitle,
  managerSeniorPeopleTitle,
  managerSeniorPeople,
  joinPeopleNames,
  plannedVisitsAfterResave,
  repDayState,
  isManagerWeekEndedUndecided,
  managerPlanWithYou,
  managerSlotScopeError,
  managerWeekDays,
  managerWeekPassed,
  managerWeekState,
  MANAGER_PLAN_REASON_MAX,
  nextManagerPlanStatus,
  parseManagerSlotDraft,
  managerCustomersOptional,
  GROUP_PRODUCT_MANAGER_PLAN_ROLE,
  repHalfKey,
  seniorOffersForScope,
  returnStageOfApproved,
  type ManagerCustomerFlag,
  type ManagerHalf,
  type ManagerPlanConversationView,
  type ManagerPlannerKind,
  type ManagerPlanScope,
  type ManagerPlanStage,
  type ManagerPlanStatus,
  type ManagerPlanWriter,
  type ManagerSeniorOffer,
  type ManagerSlotKind,
  type ManagerWeekState,
} from "@/lib/phoenix-crm/manager-plan-rules";
import { isPlanDaySent, planDueLabel } from "@/lib/phoenix-crm/plan-rules";
import { managerChain, personKey, territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { canEnterMissedRecords, regionalReportWorlds, testModeFor, worldFor, type PhoenixCrmViewer, type TestWorldRead } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import {
  assertManagerPlanWriter,
  managerAskDeciderRole,
  managerDistrictSeats,
  managerPlace,
  managerPlanDeciderRole,
  managerPlanSeatOf,
  managerPlanWriterFor,
  notYourManagerPlanStep,
  resolveManagerPlanReader,
  seniorPlanSeatOf,
  type ManagerPlanDeciderRole,
} from "@/lib/phoenix-crm/server/manager-plan-reach";
import { assertFieldCoachingReportsFiled } from "@/lib/coaching/rep-development/plan-gate-reader";
import { assertAdminWorkHalfFits, assertAdminWorkWeekSends } from "@/lib/phoenix-crm/server/manager-admin-work-cap";
import { assertSingleVisitPlanFits, loadLoggedSingleVisitHalves, plannedSingleVisitHalves } from "@/lib/phoenix-crm/server/manager-single-visit-cap";
import { managerApproversFor, managerWriterScopes } from "@/lib/phoenix-crm/server/manager-plan-writers";
import { districtManagerDayOn, loadDistrictManagerWeeks, mergeDistrictManagerWeeks, type DistrictManagerDay, type DistrictManagerWeek } from "@/lib/phoenix-crm/server/manager-dm-day";
import { loadApprovedSingleVisitDates } from "@/lib/phoenix-crm/server/manager-single-visit-day-rows";
import {
  EDIT_ASK_COLUMNS,
  editAskRowOf,
  loadEditAskRow,
  loadEditAsks,
  loadManagerPlanRow,
  loadManagerSlotCustomers,
  loadManagerSlotRows,
  loadWeekPlanRows,
  MANAGER_PLAN_COLUMNS,
  managerPlanRowOf,
  type ManagerEditAskRow,
  type ManagerPlanRow,
  type ManagerSlotCustomerRow,
  type ManagerSlotRow,
} from "@/lib/phoenix-crm/server/manager-plan-rows";
import { loadOldCrmRepWeeks, type OldCrmRep } from "@/lib/phoenix-crm/server/manager-old-crm-weeks";
import { dmPlansInPhoenixCrm } from "@/lib/phoenix-crm/server/manager-plan-switch";
import { notifyPhoenixCrm, type ManagerPlanNotice } from "@/lib/phoenix-crm/server/notifications";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { loadPeopleNames, nameOf, type PeopleNames } from "@/lib/phoenix-crm/server/people";
import { loadPlanDayFacts, PLAN_DAY_COLUMNS } from "@/lib/phoenix-crm/server/plan-day-status";
import { loadPlanHolidays } from "@/lib/phoenix-crm/server/plan-holidays";
import { ITEM_COLUMNS, loadPlanItemRows } from "@/lib/phoenix-crm/server/plans";
import { customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function record(raw: unknown): Row {
  return (raw && typeof raw === "object" ? raw : {}) as Row;
}

function dayOf(value: unknown): string | null {
  const text = textOrNull(value);
  return text ? text.slice(0, 10) : null;
}

export {
  EDIT_ASK_COLUMNS,
  editAskRowOf,
  loadEditAskRow,
  loadManagerPlanRow,
  loadManagerSlotCustomers,
  loadManagerSlotRows,
  MANAGER_PLAN_COLUMNS,
  managerPlanRowOf,
};
export type { ManagerEditAskRow, ManagerPlanRow, ManagerSlotCustomerRow, ManagerSlotRow };

// ── The reps' own days ──────────────────────────────────────────────────────────────────────────

/**
 * A customer of a rep's own day, as the district manager ticks him. `customerId` is null for a contact of
 * a rep's OLD-CRM plan who is not on the rep's Phoenix list: he shows, and cannot be ticked.
 */
export type RepDayCustomer = {
  customerId: string | null;
  name: string;
  grade: string | null;
  speciality: string | null;
  brickName: string | null;
  zone: string | null;
  listType: "AM" | "PM";
};

/**
 * sent — his week is with his manager or approved; not_sent — a draft or returned week; old_crm — he has no
 * Phoenix plan but filed this week in the old CRM (owner, 2026-10-17); no_plan — none at all.
 */
export type RepWeekState = "sent" | "not_sent" | "old_crm" | "no_plan";

export type RepWeek = {
  seatId: string;
  state: RepWeekState;
  /** "<seat>|<date>|<half>" → the customers of that half, in the order he planned them. */
  halves: Map<string, RepDayCustomer[]>;
  /** The old-CRM plan the halves were read from (state old_crm only): the vendor's plan id and approval status. */
  oldCrm: { crmPlanId: number; status: number | null } | null;
  /** The days of a SENT week that are back with the rep (a week returned for one day); `repDayState` reads them as not sent. */
  notSentDays?: ReadonlySet<string>;
};


/**
 * Each rep's own week — his plan's status and his customers by day and half — for these seats.
 *
 * `oldCrmReps` names the reps (seat and HR id) whose old-CRM plan may stand in when Phoenix holds none:
 * a rep with a customer on a Phoenix plan is always read from it, and only a rep with no Phoenix plan at
 * all is read from iReports360. The real world only — the test world holds no vendor data.
 */
export async function loadRepWeeks(
  seatIds: ReadonlyArray<string>,
  weekStart: string,
  isTest: boolean,
  oldCrmReps: ReadonlyArray<OldCrmRep> = [],
): Promise<Map<string, RepWeek>> {
  const weeks = new Map<string, RepWeek>();
  for (const seatId of seatIds) weeks.set(seatId, { seatId, state: "no_plan", halves: new Map(), oldCrm: null });
  if (seatIds.length === 0) return weeks;
  // Each 100-seat part is its own read, so the parts run side by side (performance brief, 2026-10-23): a
  // national manager's week used to wait on them one after another. Concatenated in the same order.
  const planRows: Row[] = (
    await Promise.all(
      chunk(dedupeIds(seatIds), 100).map((part) =>
        fetchAllRowsKeyset<Row>(
          () =>
            getSupabaseAdmin()
              .from("phoenix_crm_plans")
              .select(`id, seat_id, ${PLAN_DAY_COLUMNS}`)
              .in("seat_id", part)
              .eq("week_start", weekStart)
              .eq("is_test", isTest),
          { cursorColumn: "id", cursorOf: (row) => String(row.id) },
        ),
      ),
    )
  ).flat();
  // 🔴 Asked day by day (`isPlanDaySent`), never off the status column: a week returned for ONE day reads
  // `returned`, yet its other days are still sent. The week is "sent" while any day of it is, and the day
  // that is back with the rep is kept apart for `repDayState`.
  const dayFacts = await loadPlanDayFacts(planRows, isTest);
  const weekDays = fieldWeekDays(weekStart);
  const seatOfPlan = new Map<string, string>();
  for (const row of planRows) {
    const seatId = textOrNull(row.seat_id);
    const planId = textOrNull(row.id);
    if (!seatId || !planId) continue;
    seatOfPlan.set(planId, seatId);
    const week = weeks.get(seatId);
    if (!week) continue;
    const facts = dayFacts.get(planId);
    const notSent = facts ? weekDays.filter((date) => !isPlanDaySent({ ...facts, date })) : weekDays;
    week.state = notSent.length < weekDays.length ? "sent" : "not_sent";
    week.notSentDays = week.state === "sent" && notSent.length > 0 ? new Set(notSent) : undefined;
  }
  const items = await loadPlanItemRows([...seatOfPlan.keys()], ITEM_COLUMNS);
  const counted = new Set<string>();
  for (const item of items) {
    const seatId = seatOfPlan.get(String(item.plan_id));
    const date = dayOf(item.plan_date);
    const half = halfOfListType(item.list_type);
    const customerId = textOrNull(item.customer_id);
    if (!seatId || !date || !half || !customerId || item.list_type === "Pharmacy") continue;
    const customer = record(item.customer);
    const status = textOrNull(customer.status);
    if (status !== "active" && status !== "pending") continue;
    const place = record(item.place);
    const key = repHalfKey(seatId, date, half);
    if (counted.has(`${key}|${customerId}`)) continue;
    counted.add(`${key}|${customerId}`);
    const week = weeks.get(seatId);
    if (!week) continue;
    const list = week.halves.get(key) ?? [];
    list.push({
      customerId,
      name: textOrNull(customer.name) ?? "Customer",
      grade: textOrNull(customer.grade),
      speciality: customerKindText(textOrNull(customer.customer_type), textOrNull(customer.speciality)),
      brickName: textOrNull(place.brick_name),
      zone: textOrNull(place.zone),
      listType: half,
    });
    week.halves.set(key, list);
  }
  // A plan row that holds no customer at all is, to him, a rep with no plan (owner: "skipped normally").
  for (const week of weeks.values()) {
    if (week.state !== "no_plan" && week.halves.size === 0) week.state = "no_plan";
  }
  // A rep with no Phoenix plan who filed the week in the old CRM shows that plan instead (owner, 2026-10-17).
  const withoutPlan = oldCrmReps.filter((rep) => weeks.get(rep.seatId)?.state === "no_plan");
  if (withoutPlan.length > 0) {
    for (const old of (await loadOldCrmRepWeeks({ reps: withoutPlan, weekStart, isTest })).values()) {
      const week = weeks.get(old.seatId);
      if (!week || old.halves.size === 0) continue;
      week.state = "old_crm";
      week.halves = old.halves;
      week.oldCrm = { crmPlanId: old.crmPlanId, status: old.status };
    }
  }
  return weeks;
}

/** The reps among these seats who have someone in them — the ones whose old-CRM plan can stand in. */
function oldCrmRepsOf(entries: ReadonlyArray<{ seatId: string | null; hrId: string | null | undefined }>): OldCrmRep[] {
  const seen = new Map<string, OldCrmRep>();
  for (const entry of entries) {
    if (!entry.seatId || !personKey(entry.hrId)) continue;
    seen.set(entry.seatId, { seatId: entry.seatId, hrId: String(entry.hrId) });
  }
  return [...seen.values()];
}

/** The bricks of a half, in the order they first appear — where the rep is going. */
function bricksOf(customers: ReadonlyArray<RepDayCustomer>): string[] {
  const seen = new Set<string>();
  for (const customer of customers) {
    const brick = customer.brickName ?? customer.zone;
    if (brick) seen.add(brick);
  }
  return [...seen];
}

// ── The board ───────────────────────────────────────────────────────────────────────────────────

export type ManagerBoardRep = {
  seatId: string;
  hrId: string;
  name: string;
  territoryName: string;
  /** His week as a whole: sent, a draft not sent, or no plan. */
  weekState: RepWeekState;
};

/** One area to make single visits in. `vacant`: nobody holds it, and its list is the previous rep's (owner, 2026-10-19). */
export type ManagerBoardArea = { seatId: string; areaName: string; repName: string | null; vacant: boolean; territoryName: string };

export type ManagerBoardRepHalf = {
  seatId: string;
  half: ManagerHalf;
  weekState: RepWeekState;
  bricks: string[];
  customers: RepDayCustomer[];
};

export type ManagerBoardSlotCustomer = {
  customerId: string | null;
  managerCustomerId: string | null;
  name: string;
  grade: string | null;
  speciality: string | null;
  /** On Manager's own list. */
  own: boolean;
  flag: ManagerCustomerFlag | null;
  flagLabel: string | null;
  /** With my manager or product manager: the ticked area this doctor was planned in; null on every other kind. */
  areaSeatId: string | null;
};

export type ManagerBoardSlot = {
  half: ManagerHalf;
  kind: ManagerSlotKind | null;
  kindLabel: string | null;
  /** "With Ahmed Ali · 6 customers", "Training", "Single visit · Nasr City · 3 customers". */
  summary: string | null;
  repSeatId: string | null;
  repName: string | null;
  activityType: string | null;
  activityLabel: string | null;
  areaSeatId: string | null;
  areaName: string | null;
  /** With a district manager: the areas he ticked (one seat per area, as `areas` offers them). Empty otherwise. */
  areaSeatIds: string[];
  /** With a district manager: the district manager he goes with; null on a vacant district and every other kind. */
  dmName: string | null;
  /** With my manager or product manager: the first person a district manager goes with, and how the picker titled them. */
  seniorHrId: string | null;
  seniorName: string | null;
  seniorTitle: string | null;
  /** With my manager or product manager: EVERYONE he goes with, the first person first (owner, 2026-11-17). Empty otherwise; absent on an older payload. */
  seniorHrIds?: string[];
  /** Their names, in the same order — the week at a glance counts each person apart. Absent on an older payload. */
  seniorNames?: string[];
  /** With a district manager, or with my manager or product manager: each ticked area by name, a vacant one marked. */
  tickedAreas: Array<{ seatId: string; name: string; vacant: boolean }>;
  /** The scope the half-day was planned in — a regional, national or product manager's only. */
  scopeKey: string | null;
  /** "Delta (1) · Pedia — Nermeen Adel", or "Any rep in Pedia (no district manager)". */
  scopeName: string | null;
  note: string | null;
  customers: ManagerBoardSlotCustomer[];
};

/** One choice of the scope picker a regional, national or product manager plans a half-day in. */
export type ManagerBoardScope = {
  key: string;
  dmSeatId: string | null;
  lineCode: string;
  lineName: string | null;
  /** "Delta (1) · Pedia — Nermeen Adel"; a vacant district reads "no district manager". */
  name: string;
  /** The district manager on the seat; null for a vacant district and for a whole line. */
  dmName: string | null;
  /** "Delta (1) · Pedia"; null for a whole line. */
  place: string | null;
  /** The heading it sits under: the line (a product manager), the regional manager's region (an NSM), or none. */
  group: string | null;
  /** The Training Manager's region (owner, 2026-10-24); null for every other scope. */
  regionCode: string | null;
};

export type ManagerBoardDay = {
  date: string;
  dateText: string;
  holiday: string | null;
  halves: ManagerHalf[];
  editable: boolean;
  /** Before Cairo today: greyed and labelled "Passed" on the day step, and skipped by Next. */
  passed: boolean;
  slots: ManagerBoardSlot[];
  /** Each rep's own customers for each half of the day; a rep with nothing that half is absent. */
  repHalves: ManagerBoardRepHalf[];
  /**
   * With a district manager (owner, 2026-11-08): the district manager's own plan for this date — the one the
   * chosen scope names, and every one a saved With a district manager half-day names. Empty for a district
   * manager's and the Training Manager's board.
   */
  districtManagerDays: DistrictManagerDay[];
  /** A regional sales manager's board only (owner, 2026-11-08, Dr. Hany Saad): each rep seat's neutral Chain visit and "On leave" lines. Never a block. */
  repNotes?: Record<string, string[]>;
};

export type ManagerBoardPlan = {
  planId: string | null;
  status: ManagerPlanStatus | null;
  statusLabel: string;
  statusLine: string;
  version: number | null;
  dueText: string;
  /** When it was sent, in Cairo — null for a draft or a week not started. */
  sentText: string | null;
  /** Not sent and past Thursday 23:55 Cairo: the board says so beside the due date. */
  overdue: boolean;
  submittedLate: boolean | null;
  returnedDay: string | null;
  decisionNote: string | null;
  state: ManagerWeekState;
  /** His latest ask to edit this week, and how it stands. */
  editAsk: {
    requestId: string;
    status: ManagerEditAskRow["status"];
    reason: string;
    decisionNote: string | null;
    /** Who the open ask waits on now: his regional manager, then the NSM above him. */
    waitingOnName: string | null;
  } | null;
  /** Who it goes to, or went to: his RSM/NSM, then the second approver where there is one. */
  firstApproverName: string | null;
  secondApproverName: string | null;
  /** HR acknowledged the approved week by itself — a regional, national or product manager's only. */
  hrAcknowledged: boolean;
  /** The week's conversation; null until the week has been sent (owner, 2026-11-01). */
  conversation: ManagerPlanConversationView | null;
};

export type ManagerPlanBoardView = {
  isTest: boolean;
  mode: "own" | "pick";
  canWrite: boolean;
  /** The Super Admin may delete this week's plan as if it never happened (owner, 2026-10-23). */
  adminDeletes: boolean;
  weekStart: string;
  /**
   * The weeks he may plan. `coming` is the week after this one (its Send button says so); `statusLabel` is
   * that week's own state, so the week step shows where both stand, not only the one on screen.
   */
  weeks: Array<{ weekStart: string; name: string; coming: boolean; statusLabel: string | null }>;
  /** "pick" mode: every manager to choose from. Null in "own" mode. */
  managers: Array<{ hrId: string; name: string; place: string }> | null;
  manager: { hrId: string; name: string; place: string } | null;
  /** What the manager on the board plans as; null until one is chosen. */
  writer: { kind: ManagerPlannerKind; title: string } | null;
  /** The scopes he picks a half-day in — empty for a district manager, who plans his own district. */
  scopes: ManagerBoardScope[];
  /** The scope whose reps and areas `reps`, `areas` and each day's `repHalves` hold; null for a district manager. */
  scope: string | null;
  plan: ManagerBoardPlan | null;
  reps: ManagerBoardRep[];
  areas: ManagerBoardArea[];
  activities: Array<{ key: string; label: string }>;
  /** The half-day kinds this planner is offered — With a district manager for everyone but a district manager. */
  slotKinds: Array<{ key: ManagerSlotKind; label: string }>;
  /** A national sales manager or the Group Product Manager (owner, 2026-11-01): customers optional, and AM and PM said to be. */
  customersOptional: boolean;
  /**
   * The With a manager or product manager picker (`managerSeniorOffers`): a district manager's from the organogram
   * above HIS seat and his line's product managers; a regional, national or product manager's narrowed to the
   * district on show (`seniorOffersForScope`), empty until he picks one. Empty for the Training Manager.
   */
  seniors: Array<ManagerSeniorOffer & { name: string }>;
  days: ManagerBoardDay[];
  /**
   * A district manager's single-visit half-days of his FREE day this week, counted as the save counts them —
   * his planned ones AND the halves of visits he has already logged, less those on a date his managers
   * approved. Null for every other planner.
   */
  singleVisitHalvesUsed: number | null;
  /** The dates of this week his managers approved as another day of single visits (owner, 2026-10-20). */
  singleVisitDaysApproved: string[] | null;
  /** The district managers' own weeks could not be read, so `districtManagerDays` is empty for a reason that is not theirs. */
  districtManagerPlanUnread: boolean;
};

export { managerPlace };

function slotSummary(input: {
  kind: ManagerSlotKind;
  repName: string | null;
  activityLabel: string | null;
  areaName: string | null;
  scopeName: string | null;
  dmName?: string | null;
  seniorName?: string | null;
  seniorTitle?: string | null;
  /** Everyone a with-my-manager half-day goes with, by name and title; read before `seniorName` when present. */
  seniorPeople?: ReadonlyArray<{ name: string | null; title: string | null }>;
  count: number;
  regionScoped?: boolean;
}): string {
  const customers = `${input.count} customer${input.count === 1 ? "" : "s"}`;
  const scope = input.scopeName ? ` · ${input.scopeName}` : "";
  // The Training Manager's With a rep names the rep and the region, never customers (owner, 2026-10-24).
  if (input.kind === "with_rep" && input.regionScoped) return `With ${input.repName ?? "a rep"}${scope}`;
  // A half-day may name none where its customers are optional (owner, 2026-11-01), so a count shows only when it names some.
  const named = input.count > 0 ? ` · ${customers}` : "";
  if (input.kind === "with_rep") return `With ${input.repName ?? "a rep"}${named}${scope}`;
  if (input.kind === "with_area") return `Area · ${input.areaName ?? "an area"}${scope}`;
  if (input.kind === "with_dm") return managerDmVisitTitle(input.dmName ?? null, input.areaName);
  // The doctors are optional on it (owner, 2026-10-27), so a count shows only when he named some.
  if (input.kind === "with_senior") return `${input.seniorPeople && input.seniorPeople.length > 0 ? managerSeniorPeopleTitle(input.seniorPeople, input.areaName) : managerSeniorVisitTitle(input.seniorName ?? null, input.seniorTitle ?? null, input.areaName)}${input.count > 0 ? ` · ${input.count} customer${input.count === 1 ? "" : "s"}` : ""}`;
  if (input.kind === "admin") return input.activityLabel ?? "Admin";
  return `Single visit · ${input.areaName ?? "an area"}${named}${scope}`;
}

/**
 * 🔴 WHO A PLANNER MAY GO WITH ON A "WITH A MANAGER OR PRODUCT MANAGER" HALF-DAY — from the organogram, the
 * people a rep's chain visit offers (`loadDoubleVisitOffers`):
 * - a district manager (owner, 2026-10-23: "follow organogram"): the occupied manager seats above his seat,
 *   nearest first, then the product managers of his line;
 * - a regional manager (owner, 2026-10-25): the national sales manager above him, then the line's product managers;
 * - a national sales manager: the regional managers below him, then the line's product managers;
 * - a product manager: the regional and national managers of each of his lines — never another product manager.
 * Never the planner himself; the Training Manager is offered nobody. A regional, national or product manager's
 * list is narrowed to the district he picks (`seniorOffersForScope`).
 */
export async function managerSeniorOffers(viewer: Pick<PhoenixCrmViewer, "org">, writer: ManagerPlanWriter): Promise<ManagerSeniorOffer[]> {
  if (writer.kind === "tm") return [];
  const self = personKey(writer.hrId);
  const seen = new Set<string>(self ? [self] : []);
  const offers: ManagerSeniorOffer[] = [];
  const offerSeat = (hrId: string | null | undefined, seat: OrgSeat) => {
    const key = personKey(hrId);
    if (!key || seen.has(key)) return;
    seen.add(key);
    offers.push({ hrId: key, role: "manager", title: managerSeniorTitle(seat.tier), lineCode: seat.lineCode ?? null, seatId: seat.seatId, tier: seat.tier });
  };
  // Lazily, as scope-product-managers.ts reads it: visit-asks.ts sits above this module's readers.
  const offerProductManagers = async (seat: Pick<OrgSeat, "lineCode" | "lineName">) => {
    const { loadLineProductManagers } = await import("@/lib/phoenix-crm/server/visit-asks");
    for (const manager of await loadLineProductManagers(seat)) {
      const key = personKey(manager.hrId);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      offers.push({ hrId: key, role: "product_manager", title: manager.role || "Product Manager", lineCode: seat.lineCode ?? null, seatId: null, tier: null });
    }
  };
  if (writer.kind === "pm") {
    // The regional, then national, managers of each of his two lines — never under "Others".
    const seats = [...viewer.org.seats.values()]
      .filter((seat) => (seat.tier === "RSM" || seat.tier === "NSM") && !seat.isOtherPseudoDm && Boolean(seat.lineCode) && writer.lineCodes.includes(seat.lineCode ?? ""))
      .sort((left, right) => (left.lineCode ?? "").localeCompare(right.lineCode ?? "") || (left.tier === right.tier ? left.seatId.localeCompare(right.seatId) : left.tier === "RSM" ? -1 : 1));
    for (const seat of seats) offerSeat(seat.occupantHrId, seat);
    return offers;
  }
  if (!writer.seat) return [];
  if (writer.kind === "nsm") {
    const regions = [...viewer.org.seats.values()]
      .filter((seat) => seat.tier === "RSM" && seat.seatId !== writer.seat?.seatId && seat.path.includes(writer.seat?.seatId ?? ""))
      .sort((left, right) => left.seatId.localeCompare(right.seatId));
    for (const seat of regions) offerSeat(seat.occupantHrId, seat);
  } else {
    for (const member of managerChain(viewer.org, writer.seat.seatId)) offerSeat(member.hrId, member.seat);
  }
  await offerProductManagers(writer.seat);
  return offers;
}

function decidedByAdministrator(role: string | null): boolean {
  return role === "administrator";
}

function emptyView(viewer: PhoenixCrmViewer, isTest: boolean, mode: "own" | "pick", weekStart: string): ManagerPlanBoardView {
  return {
    isTest,
    mode,
    canWrite: false,
    adminDeletes: canEnterMissedRecords(viewer),
    weekStart,
    weeks: managerPlanWeeks(viewer.cairoToday).map((week) => ({
      weekStart: week,
      name: managerPlanWeekName(week, viewer.cairoToday),
      coming: week !== fieldWeekStart(viewer.cairoToday),
      statusLabel: null,
    })),
    managers: null,
    manager: null,
    writer: null,
    scopes: [],
    scope: null,
    plan: null,
    reps: [],
    areas: [],
    activities: managerAdminActivities("dm"),
    slotKinds: [...managerSlotKinds("dm")],
    customersOptional: false,
    seniors: [],
    days: [],
    singleVisitHalvesUsed: null,
    singleVisitDaysApproved: null,
    districtManagerPlanUnread: false,
  };
}

/** The scope a request names — "dm:<seat>" or "line:<code>" — if it is one of the planner's. */
function scopeFromParam(scopes: ReadonlyArray<ManagerPlanScope>, raw: unknown): ManagerPlanScope | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  return scopes.find((scope) => scope.key === text) ?? null;
}

/** "Delta (1) · Pedia — Nermeen Adel", "Cairo · Pedia — no district manager", "Any rep in Pedia (no district manager)". */
function scopeName(
  viewer: Pick<PhoenixCrmViewer, "org">,
  scope: { dmSeatId: string | null; lineCode: string | null; regionCode?: string | null },
  names: PeopleNames,
): string {
  if (scope.regionCode) return regionNameOf(viewer.org, scope.regionCode);
  const seat = scope.dmSeatId ? viewer.org.seats.get(scope.dmSeatId) : undefined;
  if (seat) {
    const dm = personKey(seat.occupantHrId);
    return `${managerPlace(seat)} — ${dm ? nameOf(names, dm) : "no district manager"}`;
  }
  const lineName = [...viewer.org.seats.values()].find((entry) => entry.lineCode === scope.lineCode && entry.lineName)?.lineName ?? "the line";
  return `Any rep in ${lineName} (no district manager)`;
}

/** A region's name as the organogram spells it (the Training Manager's scope). */
function regionNameOf(org: PhoenixCrmViewer["org"], regionCode: string): string {
  return org.territories.find((seat) => seat.regionCode === regionCode && seat.regionName)?.regionName ?? regionCode;
}

/** The planner's scopes as the picker shows them, grouped under the line or the regional manager's region. */
function scopeChoices(
  viewer: Pick<PhoenixCrmViewer, "org">,
  writer: ManagerPlanWriter,
  scopes: ReadonlyArray<ManagerPlanScope>,
  names: PeopleNames,
): ManagerBoardScope[] {
  return scopes.map((scope) => {
    const seat = scope.dmSeatId ? viewer.org.seats.get(scope.dmSeatId) : undefined;
    const dm = personKey(seat?.occupantHrId);
    return {
      key: scope.key,
      dmSeatId: scope.dmSeatId,
      lineCode: scope.lineCode,
      lineName: scope.lineName,
      name: scopeName(viewer, scope, names),
      dmName: dm ? nameOf(names, dm) : null,
      place: seat ? managerPlace(seat) : null,
      group: writer.kind === "pm" ? scope.lineName : scope.regionHrId ? `${nameOf(names, scope.regionHrId)}'s region` : null,
      regionCode: scope.regionCode ?? null,
    };
  });
}

/** The board for one manager, one week and — for a regional, national or product manager — one scope. */
async function buildBoard(
  viewer: PhoenixCrmViewer,
  isTest: boolean,
  reader: { mode: "own" | "pick"; canWrite: boolean; managers: Array<{ hrId: string; kind: ManagerPlannerKind; seat: OrgSeat | null; jobTitle?: string | null }>; managerHrId: string | null },
  weekStart: string,
  scopeParam: unknown = null,
): Promise<ManagerPlanBoardView> {
  const view = emptyView(viewer, isTest, reader.mode, weekStart);
  const pickNames = reader.mode === "pick" ? await loadPeopleNames(reader.managers.map((entry) => entry.hrId)) : new Map<string, string>();
  if (reader.mode === "pick") {
    view.managers = reader.managers
      .map((entry) => ({ hrId: entry.hrId, name: nameOf(pickNames, entry.hrId), place: managerPlace(entry.seat, entry.kind, entry.jobTitle) }))
      .sort((left, right) => left.place.localeCompare(right.place) || left.name.localeCompare(right.name));
  }
  const managerHrId = reader.managerHrId;
  if (!managerHrId) return view;
  const writer = managerPlanWriterFor(viewer, managerHrId);
  if (!writer) throw notFoundError("This manager does not plan a week here now. Reload the page.");

  const scopes = await managerWriterScopes(viewer, writer);
  const chosen = scopeFromParam(scopes, scopeParam);
  const district = writer.kind === "dm" ? managerDistrictSeats(viewer, managerHrId) : chosen ? managerScopeTerritories(viewer.org, chosen, managerHrId) : [];
  const team = district.filter((entry) => Boolean(personKey(entry.occupantHrId)));
  const weekEnd = addDaysIso(weekStart, 5);

  const [holidays, planRows, seniorOffers, otherWeekRows] = await Promise.all([
    loadPlanHolidays(weekStart, weekEnd),
    loadWeekPlanRows([managerHrId], weekStart, isTest),
    managerSeniorOffers(viewer, writer),
    Promise.all(
      view.weeks
        .filter((entry) => entry.weekStart !== weekStart)
        .map(async (entry) => [entry.weekStart, (await loadWeekPlanRows([managerHrId], entry.weekStart, isTest))[0] ?? null] as const),
    ),
  ]);
  const plan = planRows[0] ?? null;
  const weekRows = new Map(otherWeekRows);
  view.weeks = view.weeks.map((entry) => ({
    ...entry,
    statusLabel: managerPlanStatusLabel((entry.weekStart === weekStart ? plan : weekRows.get(entry.weekStart))?.status ?? null, {
      weekStart: entry.weekStart,
      cairoToday: viewer.cairoToday,
    }),
  }));
  // A sent week carries its own approvers, so they are worked out (an `employees` read for everyone but a
  // district manager) only for a draft or a week not started.
  const [slots, asks, approvers] = await Promise.all([
    plan ? loadManagerSlotRows([plan.planId]) : Promise.resolve([] as ManagerSlotRow[]),
    plan ? loadEditAsks([plan.planId]) : Promise.resolve([] as ManagerEditAskRow[]),
    !plan || plan.status === "draft" ? managerApproversFor(viewer.org, writer) : Promise.resolve({ firstHrId: null, secondHrId: null }),
  ]);
  // The district managers a senior manager goes with (owner, 2026-11-08): the chosen district's and every one a
  // saved With a district manager half-day names, read beside the reps' weeks. A failed read is said on the
  // board (`districtManagerPlanUnread`), never shown as "nothing planned".
  const dmWeekSeats = writer.kind === "dm" || writer.kind === "tm" ? [] : [chosen?.dmSeatId ?? null, ...slots.filter((slot) => slot.kind === "with_dm").map((slot) => slot.scopeDmSeatId)];
  // A regional sales manager's test board reads his district managers' REAL weeks and its own test ones beside them
  // (owner, 2026-11-09, `regionalReportWorlds`); every other board reads its own world.
  const dmWorlds = writer.kind === "rsm" ? regionalReportWorlds({ isTestPersona: isTest }) : [isTest];
  const dmWeeksRead = Promise.all(
    dmWorlds.map((world) => loadDistrictManagerWeeks({ org: viewer.org, dmSeatIds: dmWeekSeats, weekStart, cairoToday: viewer.cairoToday, isTest: world })),
  ).then(
    (parts) => mergeDistrictManagerWeeks(parts),
    (error: unknown) => {
      view.districtManagerPlanUnread = true;
      logWarning("Phoenix CRM could not read the district managers' own weeks for a senior manager's board", {
        labels: { event: "phoenix_crm_manager_plan_dm_day_unread" },
        error,
        context: { managerHrId, weekStart },
      });
      return [] as DistrictManagerWeek[];
    },
  );
  // The reps' own weeks: the chosen scope's, and every rep a saved half-day already names — so a ticked
  // customer is still flagged when the board shows another district.
  const repSeatIds = dedupeIds([...team.map((entry) => entry.seatId), ...slots.map((slot) => slot.repSeatId)]);
  const [slotCustomers, repWeeks, loggedSingleVisitHalves, approvedSingleVisitDates] = await Promise.all([
    loadManagerSlotCustomers(slots.map((slot) => slot.slotId)),
    loadRepWeeks(repSeatIds, weekStart, isTest, oldCrmRepsOf([...team.map((entry) => ({ seatId: entry.seatId, hrId: entry.occupantHrId })), ...slots.map((slot) => ({ seatId: slot.repSeatId, hrId: slot.repHrId }))])),
    writer.kind === "dm" ? loadLoggedSingleVisitHalves({ managerHrId, weekStart, isTest }) : Promise.resolve(null),
    writer.kind === "dm" ? loadApprovedSingleVisitDates({ managerHrId, weekStart, isTest }) : Promise.resolve(null),
  ]);
  const dmWeeks = await dmWeeksRead;
  const scopeSeatOccupants = [...scopes, ...slots.map((slot) => ({ dmSeatId: slot.scopeDmSeatId }))].map((scope) =>
    scope.dmSeatId ? viewer.org.seats.get(scope.dmSeatId)?.occupantHrId : null,
  );
  const names = await loadPeopleNames([
    managerHrId,
    ...team.map((entry) => entry.occupantHrId),
    ...district.map((entry) => entry.occupantHrId),
    ...scopeSeatOccupants,
    ...scopes.map((scope) => scope.regionHrId),
    approvers.firstHrId,
    approvers.secondHrId,
    plan?.firstApproverHrId,
    plan?.secondApproverHrId,
    plan?.decidedByHrId,
    plan?.firstDecidedByHrId,
    asks[0]?.approverHrId,
    asks[0]?.secondApproverHrId,
    ...slots.map((slot) => slot.repHrId),
    ...slots.map((slot) => slot.dmVisit?.dmHrId),
    ...slots.flatMap((slot) => managerSeniorPeople(slot.seniorVisit).map((person) => person.hrId)),
    ...seniorOffers.map((offer) => offer.hrId),
  ]);
  view.writer = { kind: writer.kind, title: managerPlannerTitle(writer.kind, writer.jobTitle) };
  // A regional, national or product manager sees the people of the district he chose (owner, 2026-10-25).
  const seniorsHere = writer.kind === "dm" ? seniorOffers : chosen?.dmSeatId ? seniorOffersForScope(seniorOffers, chosen) : [];
  view.seniors = seniorsHere.map((offer) => ({ ...offer, name: nameOf(names, offer.hrId) }));
  view.scopes = scopeChoices(viewer, writer, scopes, names);
  view.scope = chosen?.key ?? null;
  view.activities = managerAdminActivities(writer.kind);
  view.slotKinds = [...managerSlotKinds(writer.kind)];
  view.customersOptional = plansCustomersOptional(viewer, writer);
  // The count the save refuses by: the plan's single-visit halves and the visits he has already logged, less
  // those on a date his managers approved — an approved date is paid for by its approval.
  const approvedDates = approvedSingleVisitDates ?? new Set<string>();
  view.singleVisitHalvesUsed = loggedSingleVisitHalves ? freeSingleVisitHalves(new Set([...plannedSingleVisitHalves(slots), ...loggedSingleVisitHalves]), approvedDates).size : null;
  view.singleVisitDaysApproved = approvedSingleVisitDates ? [...approvedSingleVisitDates].sort() : null;

  const latestAsk = asks[0] ?? null;
  // An ask is open at either of its two steps: with the regional manager, then with the NSM above him.
  // 🔴 ...and only on a week that is still a sent one: an ask left open on a returned week decides nothing.
  const editAsked = latestAsk ? isManagerAskLive(latestAsk.status, plan?.status ?? null) : false;
  const askWaitingOn = latestAsk && editAsked ? (latestAsk.status === "pending" ? latestAsk.approverHrId : latestAsk.status === "first_approved" ? latestAsk.secondApproverHrId : null) : null;
  const state = managerWeekState({ weekStart, cairoToday: viewer.cairoToday, status: plan?.status ?? null, editAsked });
  const canWrite = reader.mode === "own" && reader.canWrite && managerHrId === viewer.hrId;

  view.canWrite = canWrite && state === "plan";
  view.manager = { hrId: managerHrId, name: nameOf(names, managerHrId), place: managerPlace(writer.seat, writer.kind, writer.jobTitle) };
  const firstApprover = plan && plan.status !== "draft" ? plan.firstApproverHrId : approvers.firstHrId;
  const secondApprover = plan && plan.status !== "draft" ? plan.secondApproverHrId : approvers.secondHrId;
  view.plan = {
    planId: plan?.planId ?? null,
    status: plan?.status ?? null,
    statusLabel: managerPlanStatusLabel(plan?.status ?? null, { weekStart, cairoToday: viewer.cairoToday }),
    statusLine: managerPlanStatusLine({
      status: plan?.status ?? null,
      managerName: nameOf(names, managerHrId),
      firstName: firstApprover ? nameOf(names, firstApprover) : null,
      secondName: secondApprover ? nameOf(names, secondApprover) : null,
      deciderName: plan?.decidedByHrId ? nameOf(names, plan.decidedByHrId) : null,
      byAdministrator: decidedByAdministrator(plan?.decidedByRole ?? null),
      hrAcknowledged: plan?.hrAcknowledgedAt != null,
      self: managerHrId === viewer.hrId,
      passed: managerWeekPassed(weekStart, viewer.cairoToday),
    }),
    version: plan?.version ?? null,
    dueText: planDueLabel(plan?.dueOn ?? weeklyPlanDueOn(weekStart)),
    sentText: plan && plan.status !== "draft" && plan.submittedAt ? formatPhoenixDateTime(plan.submittedAt) : null,
    overdue: (!plan || plan.status === "draft") && planDeadlinePassed(plan?.dueOn ?? weeklyPlanDueOn(weekStart)),
    submittedLate: plan?.submittedLate ?? null,
    returnedDay: plan?.returnedDay ?? null,
    decisionNote: plan?.status === "returned" ? plan.decisionNote : null,
    state,
    editAsk: latestAsk
      ? {
          requestId: latestAsk.requestId,
          status: latestAsk.status,
          reason: latestAsk.reason,
          decisionNote: latestAsk.decisionNote,
          waitingOnName: askWaitingOn ? nameOf(names, askWaitingOn) : null,
        }
      : null,
    firstApproverName: firstApprover ? nameOf(names, firstApprover) : null,
    secondApproverName: secondApprover ? nameOf(names, secondApprover) : null,
    hrAcknowledged: plan?.hrAcknowledgedAt != null,
    conversation:
      plan && managerPlanConversationOpen(plan)
        ? managerPlanConversationView({
            planId: plan.planId,
            isTest,
            managerName: nameOf(names, managerHrId),
            approverNames: [plan.firstApproverHrId ? nameOf(names, plan.firstApproverHrId) : null, plan.secondApproverHrId ? nameOf(names, plan.secondApproverHrId) : null],
            self: managerHrId === viewer.hrId,
          })
        : null,
  };

  view.reps = team
    .map((entry) => ({
      seatId: entry.seatId,
      hrId: entry.occupantHrId ?? "",
      name: nameOf(names, entry.occupantHrId),
      territoryName: territoryName(entry),
      weekState: repWeeks.get(entry.seatId)?.state ?? ("no_plan" as RepWeekState),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  // One row an area, under its first territory. An area is vacant only when EVERY territory of it is (a region
  // or line scope can hold a vacant one beside a held one), and a held one names its rep — as `tickedAreas` asks.
  const areaSeats = new Map<string, Array<(typeof district)[number]>>();
  for (const entry of district) {
    const key = entry.areaCode ?? entry.areaName ?? entry.seatId;
    areaSeats.set(key, [...(areaSeats.get(key) ?? []), entry]);
  }
  view.areas = [...areaSeats.values()]
    .map((group) => {
      const entry = group[0]!;
      const held = group.find((seat) => personKey(seat.occupantHrId)) ?? null;
      return {
        seatId: entry.seatId,
        areaName: entry.areaName ?? territoryName(entry),
        repName: held?.occupantHrId ? nameOf(names, held.occupantHrId) : null,
        vacant: held === null,
        territoryName: territoryName(entry),
      };
    })
    .sort((left, right) => left.areaName.localeCompare(right.areaName));

  const customersBySlot = new Map<string, ManagerSlotCustomerRow[]>();
  for (const row of slotCustomers) {
    const list = customersBySlot.get(row.slotId) ?? [];
    list.push(row);
    customersBySlot.set(row.slotId, list);
  }
  const slotByKey = new Map(slots.map((slot) => [`${slot.date}|${slot.half}`, slot]));
  // The regional sales manager's board says, beside each rep, who else is with that rep that day and whether the
  // rep is on leave (owner, 2026-11-08). Loaded here, not at the top: the reader imports this file. A failed read is
  // logged and the board carries on without it — it is information, never a reason he cannot plan.
  const regionalNotes =
    writer.kind === "rsm" && team.length > 0
      ? await import("@/lib/phoenix-crm/server/manager-plan-bookings")
          .then(({ loadRegionalBoardNotes }) => loadRegionalBoardNotes({ plannerHrId: managerHrId, repSeats: team, viewer, weekStart, worlds: regionalReportWorlds({ isTestPersona: isTest }) }))
          .catch((error: unknown) => {
            logError("Phoenix CRM: the regional board's rep notes could not be read", {
              error,
              labels: { event: "phoenix_crm_regional_board_notes_unread" },
            });
            return null;
          })
      : null;

  view.days = managerWeekDays(weekStart, writer.kind).map((date): ManagerBoardDay => {
    const holiday = holidays.get(date) ?? null;
    const halves = managerDayHalves(date, holiday, writer.kind);
    const editable = view.canWrite && isManagerDayOpen({ date, cairoToday: viewer.cairoToday, returnedDay: plan?.status === "returned" ? plan.returnedDay : null, holiday, kind: writer.kind });
    const daySlots = halves.map((half): ManagerBoardSlot => {
      const slot = slotByKey.get(`${date}|${half}`) ?? null;
      if (!slot) {
        return {
          half,
          kind: null,
          kindLabel: null,
          summary: null,
          repSeatId: null,
          repName: null,
          activityType: null,
          activityLabel: null,
          areaSeatId: null,
          areaName: null,
          areaSeatIds: [],
          dmName: null,
          seniorHrIds: [],
          seniorHrId: null,
          seniorName: null,
          seniorTitle: null,
          tickedAreas: [],
          scopeKey: null,
          scopeName: null,
          note: null,
          customers: [],
        };
      }
      const repWeek = slot.repSeatId ? repWeeks.get(slot.repSeatId) : undefined;
      const onRepDay = new Set(
        (slot.repSeatId ? repWeek?.halves.get(repHalfKey(slot.repSeatId, date, half)) : undefined)?.flatMap((entry) => (entry.customerId ? [entry.customerId] : [])) ?? [],
      );
      const customers = (customersBySlot.get(slot.slotId) ?? []).map((row): ManagerBoardSlotCustomer => {
        const flag =
          slot.kind === "with_rep" && row.customerId
            ? flagManagerCustomer({ onRepDay: onRepDay.has(row.customerId), repWeekSent: repDayState(repWeek, date) === "sent" || repWeek?.state === "old_crm" })
            : null;
        return {
          customerId: row.customerId,
          managerCustomerId: row.managerCustomerId,
          name: row.name,
          grade: row.grade,
          speciality: row.speciality,
          own: row.managerCustomerId !== null,
          flag,
          flagLabel: flag ? managerCustomerFlagLabel(flag) : null,
          areaSeatId:
            slot.kind === "with_senior" && row.sourceSeatId
              ? (slot.seniorVisit?.areas.find((area) => area.seatIds.includes(row.sourceSeatId as string))?.seatId ?? null)
              : null,
        };
      });
      const repName = slot.repHrId ? nameOf(names, slot.repHrId) : slot.repSeatId ? "No rep in this territory" : null;
      const activityLabel = managerAdminActivityLabel(slot.activityType);
      const hasScope = slot.scopeLineCode !== null || slot.scopeRegionCode !== null;
      const slotScopeName = hasScope ? scopeName(viewer, { dmSeatId: slot.scopeDmSeatId, lineCode: slot.scopeLineCode, regionCode: slot.scopeRegionCode }, names) : null;
      const dmName = slot.dmVisit?.dmHrId ? nameOf(names, slot.dmVisit.dmHrId) : null;
      const seniorHrId = slot.seniorVisit?.seniorHrId ?? null;
      const seniorName = seniorHrId ? nameOf(names, seniorHrId) : null;
      const seniorTitle = slot.seniorVisit?.title ?? null;
      const seniorPeople = managerSeniorPeople(slot.seniorVisit);
      return {
        half,
        kind: slot.kind,
        kindLabel: managerSlotKindLabel(slot.kind),
        summary: slotSummary({
          kind: slot.kind,
          repName,
          activityLabel,
          areaName: slot.areaName,
          scopeName: slotScopeName,
          dmName,
          seniorName,
          seniorTitle,
          seniorPeople: seniorPeople.map((person) => ({ name: nameOf(names, person.hrId), title: person.title })),
          count: customers.length,
          regionScoped: slot.scopeRegionCode !== null,
        }),
        repSeatId: slot.repSeatId,
        repName,
        activityType: slot.activityType,
        activityLabel,
        areaSeatId: slot.areaSeatId,
        areaName: slot.areaName,
        areaSeatIds: (slot.dmVisit ?? slot.seniorVisit)?.areas.map((area) => area.seatId) ?? [],
        dmName,
        seniorHrId,
        seniorName: seniorPeople.length > 1 ? joinPeopleNames(seniorPeople.map((person) => nameOf(names, person.hrId))) : seniorName,
        seniorTitle: seniorPeople.length > 1 ? null : seniorTitle,
        seniorHrIds: seniorPeople.map((person) => person.hrId),
        seniorNames: seniorPeople.map((person) => nameOf(names, person.hrId)),
        // Vacant as the organogram reads now: no territory of the area has a rep on it.
        tickedAreas: ((slot.dmVisit ?? slot.seniorVisit)?.areas ?? []).map((area) => ({
          seatId: area.seatId,
          name: area.areaName,
          vacant: area.seatIds.every((seatId) => !personKey(viewer.org.seats.get(seatId)?.occupantHrId)),
        })),
        scopeKey: hasScope ? managerScopeKey(slot.scopeDmSeatId, slot.scopeLineCode ?? "", slot.scopeRegionCode) : null,
        scopeName: slotScopeName,
        note: slot.note,
        customers,
      };
    });
    const repHalves: ManagerBoardRepHalf[] = [];
    for (const half of halves) {
      for (const rep of team) {
        const week = repWeeks.get(rep.seatId);
        const customers = week?.halves.get(repHalfKey(rep.seatId, date, half)) ?? [];
        if (!week || week.state === "no_plan" || customers.length === 0) continue;
        repHalves.push({ seatId: rep.seatId, half, weekState: repDayState(week, date), bricks: bricksOf(customers), customers });
      }
    }
    const seatOf = (seatId: string) => viewer.org.seats.get(seatId);
    const districtManagerDays = dmWeeks.map((week) => districtManagerDayOn(week, date, seatOf));
    const repNotes = regionalNotes?.get(date)?.repNotes;
    return {
      date,
      dateText: formatPhoenixLongDate(date),
      holiday,
      halves,
      editable,
      passed: date < viewer.cairoToday,
      slots: daySlots,
      repHalves,
      districtManagerDays,
      ...(repNotes ? { repNotes } : {}),
    };
  });

  return view;
}

/**
 * GET: one week of one manager's plan — his own, or the one a reader above him picked. A regional,
 * national or product manager's board also names the scope (`scope`, "dm:<seat>" or "line:<code>") whose
 * reps and areas it carries; one he may not pick is read as none.
 */
export async function loadManagerPlanBoard(
  viewer: PhoenixCrmViewer,
  raw: { week: unknown; manager: unknown; test: unknown; scope?: unknown },
): Promise<ManagerPlanBoardView> {
  const isTest = testModeFor(viewer, raw.test);
  const reader = resolveManagerPlanReader(viewer, raw.manager);
  const asked = typeof raw.week === "string" && raw.week.trim() ? raw.week.trim() : null;
  const weekStart = asked ?? (await openingWeekFor(viewer, reader.managerHrId, isTest));
  if (!isManagerPlanWeek(weekStart, viewer.cairoToday)) throw validationError("Choose one of the weeks shown. Reload the page.");
  return buildBoard(viewer, isTest, reader, weekStart, raw.scope ?? null);
}

/** The week a board opens on when the request names none (`managerPlanOpeningWeek`). */
async function openingWeekFor(viewer: PhoenixCrmViewer, managerHrId: string | null, isTest: boolean): Promise<string> {
  const weeks = managerPlanWeeks(viewer.cairoToday);
  if (!managerHrId || weeks.length < 2) return weeks[weeks.length - 1];
  const statuses = new Map(
    await Promise.all(weeks.map(async (week) => [week, (await loadWeekPlanRows([managerHrId], week, isTest))[0]?.status ?? null] as const)),
  );
  return managerPlanOpeningWeek(viewer.cairoToday, (week) => statuses.get(week) ?? null);
}

/**
 * One manager's week as a READER sees it — the Approvals Hub's page. The caller has proved the viewer may
 * open it (manager-plan-hub.ts); nothing here is writable, and any week may be read, including one that
 * has passed.
 */
export async function loadManagerPlanBoardFor(viewer: PhoenixCrmViewer, managerHrId: string, weekStart: string, isTest: boolean): Promise<ManagerPlanBoardView> {
  return buildBoard(viewer, isTest, { mode: "pick", canWrite: false, managers: [], managerHrId }, weekStart);
}

/**
 * A district manager whose team has not started in Phoenix CRM keeps the legacy form (owner, 2026-10-16:
 * Mohamed Alaa until his team starts), so his week is never filed in both places; so does a regional or
 * national sales manager with no live team below him. A product manager files BOTH (owner, 2026-10-17 —
 * the no-weekly-plan deduction still reads his legacy form), so he is never refused here. A TEST- login
 * keeps its whole world, as everywhere in the module.
 */
async function assertPlansHere(viewer: PhoenixCrmViewer, writer: ManagerPlanWriter): Promise<void> {
  // The Training Manager files both too (owner, 2026-10-24) — her legacy form is the one the deduction reads.
  if (viewer.isTestPersona || isSeatlessPlannerKind(writer.kind)) return;
  if (await dmPlansInPhoenixCrm(viewer.hrId, { org: viewer.org, cairoToday: viewer.cairoToday })) return;
  // The legacy Weekly Plan form refuses every write since 14 Nov 2026 (`LEGACY_PLANS_CLOSED`), so he is never sent there.
  throw forbiddenError("Your team has not started in Phoenix CRM yet, so there is no week for you to plan here. It opens when your team starts.");
}

// ── One half-day saved ──────────────────────────────────────────────────────────────────────────

function expectedVersionOf(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(number) && number >= 1 ? number : null;
}

/**
 * The rep customers a single visit names: every one must sit on a territory of the half-day's district —
 * his own, or the scope he picked for it — in his world.
 */
async function assertDistrictCustomers(
  customerIds: ReadonlyArray<string>,
  districtSeatIds: ReadonlySet<string>,
  isTest: boolean,
  outside: string,
): Promise<void> {
  if (customerIds.length === 0) return;
  const rows = await fetchAllRowsKeyset<Row>(
    () => getSupabaseAdmin().from("phoenix_crm_customers").select("id, seat_id, is_test").in("id", dedupeIds(customerIds)),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  const found = new Map(rows.map((row) => [String(row.id), row]));
  for (const id of customerIds) {
    const row = found.get(id);
    if (!row || row.is_test !== isTest) throw conflictError("A customer you chose is no longer on the list. Reload the page and choose again.");
    if (!districtSeatIds.has(String(row.seat_id ?? ""))) throw forbiddenError(outside);
  }
}

/**
 * With a rep, a NEW tick must sit on that rep's own half-day — the screen offers nothing else, and this is
 * the server's half of it, because a request need not come from the screen. A customer he ticked there
 * before the rep dropped him stays (owner, 2026-10-16: the row is kept and shown flagged), so the
 * customers already on this half-day with this same rep pass.
 */
async function assertOnTheRepsHalf(input: {
  managerHrId: string;
  repSeatId: string;
  /** The rep's HR id, so a rep who works in the old CRM is read from his old plan too. */
  repHrId: string | null;
  date: string;
  half: ManagerHalf;
  customerIds: ReadonlyArray<string>;
  isTest: boolean;
}): Promise<void> {
  if (input.customerIds.length === 0) return;
  const weekStart = fieldWeekStart(input.date);
  const [repWeeks, planRows] = await Promise.all([
    loadRepWeeks([input.repSeatId], weekStart, input.isTest, oldCrmRepsOf([{ seatId: input.repSeatId, hrId: input.repHrId }])),
    loadWeekPlanRows([input.managerHrId], weekStart, input.isTest),
  ]);
  const onHalf = new Set(
    (repWeeks.get(input.repSeatId)?.halves.get(repHalfKey(input.repSeatId, input.date, input.half)) ?? []).flatMap((entry) => (entry.customerId ? [entry.customerId] : [])),
  );
  const kept = new Set<string>();
  const plan = planRows[0] ?? null;
  if (plan) {
    const slot = (await loadManagerSlotRows([plan.planId])).find(
      (row) => row.date === input.date && row.half === input.half && row.kind === "with_rep" && row.repSeatId === input.repSeatId,
    );
    if (slot) {
      for (const row of await loadManagerSlotCustomers([slot.slotId])) if (row.customerId) kept.add(row.customerId);
    }
  }
  for (const id of input.customerIds) {
    if (!onHalf.has(id) && !kept.has(id)) {
      throw conflictError(`A customer you ticked is not on the rep's ${input.half} list for this day. Reload the page and tick again.`);
    }
  }
}

/** Whether this planner's customers are optional. The role tells a Group Product Manager from a Product Manager. */
function plansCustomersOptional(viewer: Pick<PhoenixCrmViewer, "role">, writer: ManagerPlanWriter): boolean {
  return managerCustomersOptional(writer.kind, viewer.role === GROUP_PRODUCT_MANAGER_PLAN_ROLE);
}

/**
 * POST: set, change or clear ONE half-day of his own week. The screen sends the plan version it showed;
 * the database refuses the save when another screen moved the week first. Answers with the board as it
 * now stands.
 */
export async function saveManagerPlanSlot(viewer: PhoenixCrmViewer, raw: unknown): Promise<ManagerPlanBoardView> {
  const body = record(raw);
  const writer = assertManagerPlanWriter(viewer);
  await assertPlansHere(viewer, writer);
  const isTest = testModeFor(viewer, body.test);
  const parsed = parseManagerSlotDraft(body, { customersOptional: plansCustomersOptional(viewer, writer) });
  if (!parsed.ok) throw validationError(parsed.error);
  const draft = parsed.value;

  // The half-day's scope must be one of HIS (a district manager's is his own district, and Office is never his).
  const scopes = await managerWriterScopes(viewer, writer);
  const scopeError = managerSlotScopeError(writer.kind, draft, scopes);
  if (scopeError) throw validationError(scopeError);
  const scope = findManagerPlanScope(scopes, { dmSeatId: draft.scopeDmSeatId, lineCode: draft.scopeLineCode, regionCode: draft.scopeRegionCode });
  const own = writer.kind === "dm";

  const holidays = await loadPlanHolidays(draft.date, draft.date);
  if (!managerDayHalves(draft.date, holidays.get(draft.date) ?? null, writer.kind).includes(draft.half)) {
    throw validationError(holidays.get(draft.date) ? `${holidays.get(draft.date)} is a public holiday, so it holds no plan.` : "This half-day is not one of your working half-days.");
  }

  // The territories this half-day may name: his own district, or the scope he picked for it.
  const district = own ? managerDistrictSeats(viewer, viewer.hrId) : scope ? managerScopeTerritories(viewer.org, scope, viewer.hrId) : [];
  let repSeat: OrgSeat | null = null;
  let areaSeat: OrgSeat | null = null;
  if (draft.kind === "with_rep") {
    repSeat = district.find((entry) => entry.seatId === draft.repSeatId && Boolean(personKey(entry.occupantHrId))) ?? null;
    if (!repSeat) {
      throw forbiddenError(
        own ? "Choose one of the reps of your own team." : writer.kind === "tm" ? "Choose one of the reps of the region you chose." : "Choose one of the reps of the district manager you chose.",
      );
    }
    await assertOnTheRepsHalf({
      managerHrId: viewer.hrId,
      repSeatId: repSeat.seatId,
      repHrId: repSeat.occupantHrId ?? null,
      date: draft.date,
      half: draft.half,
      customerIds: draft.customers.flatMap((entry) => ("customerId" in entry ? [entry.customerId] : [])),
      isTest,
    });
  }
  if (draft.kind === "single_visit") {
    areaSeat = district.find((entry) => entry.seatId === draft.areaSeatId) ?? null;
    if (!areaSeat) throw forbiddenError(own ? "Choose an area of your own district." : "Choose an area of the district manager you chose.");
    await assertDistrictCustomers(
      draft.customers.flatMap((entry) => ("customerId" in entry ? [entry.customerId] : [])),
      new Set(district.map((entry) => entry.seatId)),
      isTest,
      own ? "A single visit names customers of your own district only." : "A single visit names customers of the district you chose only.",
    );
  }

  // With a district manager (owner, 2026-10-23): the areas he ticked, each one of the chosen district manager's,
  // vacant ones included. An area is offered as ONE seat (`areas`), so every territory of that area is kept with
  // it — a chain visit on any of them answers the area.
  let dmVisit: { dm_hr_id: string | null; areas: Array<{ seat_id: string; area_code: string | null; area_name: string; seat_ids: string[] }> } | null = null;
  if (draft.kind === "with_dm") {
    const areaKey = (seat: OrgSeat) => seat.areaCode ?? seat.areaName ?? seat.seatId;
    const areas = draft.areaSeatIds.map((seatId) => {
      const seat = district.find((entry) => entry.seatId === seatId);
      if (!seat) throw forbiddenError("Choose the areas of the district manager you chose.");
      return {
        seat_id: seat.seatId,
        area_code: seat.areaCode ?? null,
        area_name: seat.areaName ?? territoryName(seat),
        seat_ids: district.filter((entry) => areaKey(entry) === areaKey(seat)).map((entry) => entry.seatId),
      };
    });
    const dmSeat = scope?.dmSeatId ? viewer.org.seats.get(scope.dmSeatId) : undefined;
    dmVisit = { dm_hr_id: personKey(dmSeat?.occupantHrId) ?? null, areas };
  }

  // With my manager or product manager (owner, 2026-10-23: "follow organogram"): people offered from the organogram
  // above HIS seat and his line's product managers, and areas of his own district. One OR MORE of them (owner,
  // 2026-11-17: Mohamed Eleiwa goes with Hany Saad and Ali Mohamed together) — the first in the list's own order is
  // `senior_hr_id`, the shape every reader of "the manager" has always had; `people` holds everyone.
  let seniorVisit: {
    senior_hr_id: string;
    role: ManagerSeniorOffer["role"];
    title: string;
    people: Array<{ hr_id: string; role: ManagerSeniorOffer["role"]; title: string }>;
    areas: Array<{ seat_id: string; area_code: string | null; area_name: string; seat_ids: string[] }>;
  } | null = null;
  if (draft.kind === "with_senior") {
    // A regional, national or product manager's list is the district's he picked (owner, 2026-10-25).
    const offers = seniorOffersForScope(await managerSeniorOffers(viewer, writer), own ? null : scope);
    const asked = draft.seniorHrIds.length > 0 ? draft.seniorHrIds : [draft.seniorHrId];
    const askedKeys = new Set(asked.map((hrId) => personKey(hrId)).filter((key): key is string => Boolean(key)));
    // Nearest first, as the list offers them — never in the order the phone happened to send.
    const chosen = offers.filter((entry) => askedKeys.has(entry.hrId));
    const offer = chosen.length === askedKeys.size ? chosen[0] : undefined;
    if (!offer) {
      throw forbiddenError(
        own ? "Choose your own manager or a product manager of your line, as the list shows them. Reload the page." : "Choose a manager or product manager of the district you chose, as the list shows them. Reload the page.",
      );
    }
    const areaKey = (seat: OrgSeat) => seat.areaCode ?? seat.areaName ?? seat.seatId;
    const areas = draft.areaSeatIds.map((seatId) => {
      const seat = district.find((entry) => entry.seatId === seatId);
      if (!seat) throw forbiddenError(own ? "Choose areas of your own district." : "Choose the areas of the district manager you chose.");
      return {
        seat_id: seat.seatId,
        area_code: seat.areaCode ?? null,
        area_name: seat.areaName ?? territoryName(seat),
        seat_ids: district.filter((entry) => areaKey(entry) === areaKey(seat)).map((entry) => entry.seatId),
      };
    });
    seniorVisit = {
      senior_hr_id: offer.hrId,
      role: offer.role,
      title: offer.title,
      people: chosen.map((entry) => ({ hr_id: entry.hrId, role: entry.role, title: entry.title })),
      areas,
    };
    // The doctors are optional (owner, 2026-10-27) and each one is on a territory of an area he ticked.
    await assertDistrictCustomers(
      draft.customers.flatMap((entry) => ("customerId" in entry ? [entry.customerId] : [])),
      new Set(areas.flatMap((area) => area.seat_ids)),
      isTest,
      "Choose customers of the areas you ticked only.",
    );
  }
  // An area (owner, 2026-10-24): the Training Manager's half-day in one area of her region — every rep territory
  // of that area, in every line, kept with it, so a visit with her on any of them answers the area.
  if (draft.kind === "with_area") {
    const areaKey = (seat: OrgSeat) => seat.areaCode ?? seat.areaName ?? seat.seatId;
    areaSeat = district.find((entry) => entry.seatId === draft.areaSeatId) ?? null;
    if (!areaSeat) throw forbiddenError("Choose an area of the region you chose.");
    const picked = areaSeat;
    dmVisit = {
      dm_hr_id: null,
      areas: [
        {
          seat_id: picked.seatId,
          area_code: picked.areaCode ?? null,
          area_name: picked.areaName ?? territoryName(picked),
          seat_ids: district.filter((entry) => areaKey(entry) === areaKey(picked)).map((entry) => entry.seatId),
        },
      ],
    };
  }
  const tickedAreas = draft.kind === "with_area" ? null : (dmVisit?.areas ?? seniorVisit?.areas ?? null);

  // A district manager's single visits are one day a week at most — two half-days (owner, 2026-10-19).
  if (draft.kind === "single_visit" && own) {
    await assertSingleVisitPlanFits({ managerHrId: viewer.hrId, weekStart: fieldWeekStart(draft.date), date: draft.date, half: draft.half, isTest });
  }

  // A district manager's admin work: one day a week, two a calendar month, each with its paragraph (owner, 2026-12-09).
  await assertAdminWorkHalfFits({
    plannerKind: writer.kind,
    managerHrId: viewer.hrId,
    weekStart: fieldWeekStart(draft.date),
    date: draft.date,
    half: draft.half,
    kind: draft.kind,
    activityType: draft.activityType,
    note: draft.note,
    isTest,
  });

  // The planned visits he already logged on this half-day, read BEFORE the save rewrites its slot (`relinkPlannedVisits`).
  const loggedOnHalf = await loadPlannedVisitsOfHalf({ managerHrId: viewer.hrId, date: draft.date, half: draft.half, isTest });

  const saved = record(await callPhoenixCrm<Row>("phoenix_crm_save_manager_plan_slot", {
    p: {
      manager_hr_id: viewer.hrId,
      manager_seat_id: writer.seat?.seatId ?? null,
      planner_kind: writer.kind,
      line_code: isSeatlessPlannerKind(writer.kind) ? null : (writer.seat?.lineCode ?? null),
      actor_hr_id: viewer.hrId,
      plan_date: draft.date,
      half: draft.half,
      kind: draft.kind,
      rep_seat_id: repSeat?.seatId ?? null,
      rep_hr_id: repSeat?.occupantHrId ?? null,
      activity_type: draft.activityType,
      area_seat_id: areaSeat?.seatId ?? null,
      area_code: areaSeat ? (areaSeat.areaCode ?? areaSeat.seatId) : null,
      area_name: areaSeat ? (areaSeat.areaName ?? territoryName(areaSeat)) : tickedAreas ? tickedAreas.map((area) => area.area_name).join(", ") : null,
      dm_visit: dmVisit,
      senior_visit: seniorVisit,
      scope_dm_seat_id: own || writer.kind === "tm" ? null : (scope?.dmSeatId ?? null),
      scope_line_code: own || writer.kind === "tm" ? null : (scope?.lineCode ?? null),
      // The Training Manager's region rides only on her With a rep and An area (the database refuses it elsewhere).
      scope_region_code: writer.kind === "tm" && (draft.kind === "with_rep" || draft.kind === "with_area") ? (scope?.regionCode ?? null) : null,
      note: draft.note,
      customers: draft.customers.map((entry) => ("customerId" in entry ? { customer_id: entry.customerId } : { manager_customer_id: entry.managerCustomerId })),
      expected_version: expectedVersionOf(body.expectedVersion),
      is_test: isTest,
    },
  }));

  await relinkPlannedVisits({
    managerHrId: viewer.hrId,
    date: draft.date,
    half: draft.half,
    slotId: textOrNull(saved.slot_id),
    kind: draft.kind,
    customerKeys: draft.customers.map((entry) => ("customerId" in entry ? `c:${entry.customerId}` : `m:${entry.managerCustomerId}`)),
    visits: loggedOnHalf,
  });

  // The board answers in the scope the screen is showing (it sends it, since a waiting half-day of another
  // day may be the one saved), or else the one this half-day was planned in — so the screen stays where he was.
  return buildBoard(viewer, isTest, resolveManagerPlanReader(viewer, viewer.hrId), fieldWeekStart(draft.date), textOrNull(body.scope) ?? scope?.key ?? null);
}

/** A planned visit he logged on the half-day being saved: its customer, and the kind of half it was logged on. */
type LoggedPlannedVisit = { id: string; customerKey: string | null; kind: ManagerSlotKind };

/**
 * The PLANNED visits he has already logged on one half-day, each with the kind of half it was logged on — read
 * BEFORE the save, because the save deletes the slot row and the kind goes with it. A visit an earlier save
 * already left without a slot reads as a single visit, as every reader takes it. A failed read is logged and
 * answers none: the save never waits on it.
 */
async function loadPlannedVisitsOfHalf(input: { managerHrId: string; date: string; half: ManagerHalf; isTest: boolean }): Promise<LoggedPlannedVisit[]> {
  try {
    const visits = await fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_manager_visits")
          .select("id, customer_id, manager_customer_id, plan_slot_id")
          .eq("manager_hr_id", input.managerHrId)
          .eq("visit_date", input.date)
          .eq("half", input.half)
          .eq("is_unplanned", false)
          .eq("is_test", input.isTest),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
    const slotIds = dedupeIds(visits.map((visit) => textOrNull(visit.plan_slot_id)));
    const withSenior = new Set<string>();
    if (slotIds.length > 0) {
      const slots = await fetchAllRowsKeyset<Row>(
        () => getSupabaseAdmin().from("phoenix_crm_manager_plan_slots").select("id, kind").in("id", slotIds),
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      );
      for (const slot of slots) if (slot.kind === "with_senior") withSenior.add(String(slot.id));
    }
    return visits.map((visit) => {
      const customerId = textOrNull(visit.customer_id);
      const ownId = textOrNull(visit.manager_customer_id);
      return {
        id: String(visit.id),
        customerKey: customerId ? `c:${customerId}` : ownId ? `m:${ownId}` : null,
        kind: withSenior.has(textOrNull(visit.plan_slot_id) ?? "") ? "with_senior" : "single_visit",
      };
    });
  } catch (error) {
    logWarning("Phoenix CRM could not read a manager's logged visits before re-saving the half-day", {
      labels: { event: "phoenix_crm_manager_visit_relink_failed" },
      error,
      context: { managerHrId: input.managerHrId, date: input.date, half: input.half },
    });
    return [];
  }
}

/**
 * The save writes a half-day afresh — the old slot row is deleted and a new one inserted — so every visit
 * he had already logged against it is left with `plan_slot_id` null by the foreign key (`on delete set
 * null`) while still marked planned. `plannedVisitsAfterResave` decides each one: a visit whose customer the
 * saved half still lists, on the same kind of half, goes to the new slot; every other one — the half was
 * cleared of it, or became another kind — is an unplanned single visit from now on, so the report lists it
 * and a visit made alone never reads as one made with a manager. An unplanned visit was never read, so it
 * stays as it is. A failure here is logged and nothing more: the half-day itself is already saved.
 */
async function relinkPlannedVisits(input: {
  managerHrId: string;
  date: string;
  half: ManagerHalf;
  slotId: string | null;
  /** Null when he cleared the half-day. */
  kind: ManagerSlotKind | null;
  customerKeys: ReadonlyArray<string>;
  visits: ReadonlyArray<LoggedPlannedVisit>;
}): Promise<void> {
  if (input.visits.length === 0) return;
  const { keep, unplanned } = plannedVisitsAfterResave({ kind: input.kind, customerKeys: input.slotId ? input.customerKeys : [], visits: input.visits });
  const table = () => getSupabaseAdmin().from("phoenix_crm_manager_visits");
  const results = await Promise.all([
    keep.length > 0 ? table().update({ plan_slot_id: input.slotId }).in("id", keep).eq("manager_hr_id", input.managerHrId) : null,
    unplanned.length > 0 ? table().update({ plan_slot_id: null, is_unplanned: true }).in("id", unplanned).eq("manager_hr_id", input.managerHrId) : null,
  ]);
  for (const result of results) {
    if (!result?.error) continue;
    logWarning("Phoenix CRM could not re-link a district manager's visits to the re-saved half-day", {
      labels: { event: "phoenix_crm_manager_visit_relink_failed" },
      error: result.error,
      context: { managerHrId: input.managerHrId, date: input.date, half: input.half },
    });
  }
}

// ── Send, approve, return ───────────────────────────────────────────────────────────────────────

export type ManagerPlanTransitionResult = {
  planId: string;
  status: ManagerPlanStatus;
  version: number;
  weekStart: string;
};

function noteOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length > MANAGER_PLAN_REASON_MAX) throw validationError(`Keep the note under ${MANAGER_PLAN_REASON_MAX} characters.`);
  return text.length > 0 ? text : null;
}

/**
 * The seat a notice about this plan is filed on: the seat the plan was filed on, or his seat now. A
 * product manager's week has none — he sits on no seat — and its notices go out without one.
 */
function noticeSeat(viewer: Pick<PhoenixCrmViewer, "org">, plan: Pick<ManagerPlanRow, "managerSeatId" | "managerHrId" | "plannerKind">): OrgSeat | null {
  if (isSeatlessPlannerKind(plan.plannerKind)) return null;
  const filed = plan.managerSeatId ? viewer.org.seats.get(plan.managerSeatId) : undefined;
  if (filed) return filed;
  return plan.plannerKind === "dm" ? managerPlanSeatOf(viewer, plan.managerHrId) : seniorPlanSeatOf(viewer, plan.managerHrId);
}

export async function tellManagerPlan(viewer: Pick<PhoenixCrmViewer, "org">, plan: ManagerPlanRow, notice: Omit<ManagerPlanNotice, "kind" | "seat" | "managerHrId" | "weekStart" | "planId" | "plannerKind">, isTest: boolean): Promise<void> {
  const seat = noticeSeat(viewer, plan);
  if (!seat && !isSeatlessPlannerKind(plan.plannerKind)) return;
  await notifyPhoenixCrm(
    { kind: "manager_plan", seat, plannerKind: plan.plannerKind, managerHrId: plan.managerHrId, weekStart: plan.weekStart, planId: plan.planId, ...notice },
    isTest,
  );
}

/**
 * POST: send his week (submit), or decide it (approve, return — the week or ONE day). The send is his
 * alone; a decision belongs to the approver stored on the row for its stage, or the Administrator in his
 * place. The approvers are read from the organogram at the send and stored on the row, so a week already
 * sent keeps going to the people it was sent to.
 */
export async function transitionManagerPlan(
  viewer: PhoenixCrmViewer,
  raw: unknown,
  read?: TestWorldRead,
): Promise<ManagerPlanTransitionResult> {
  const body = record(raw);
  const action = body.action;
  if (action !== "submit" && action !== "approve" && action !== "return") throw validationError("Choose Send, Approve or Return.");
  const planId = textOrNull(body.planId);
  if (!planId) throw validationError("This plan could not be read. Reload the page.");
  // The Super Admin's "Test accounts" tab asks for the test world by name (owner, 2026-10-22).
  const isTest = worldFor(viewer, body.test, read);
  const plan = await loadManagerPlanRow(planId, isTest);
  if (!plan) throw notFoundError("This plan is no longer there. Reload the page.");
  const note = noteOf(body.note);
  // Every send and decision names the version its screen showed, so a page left open on an older week
  // is refused rather than deciding the week as it stands now.
  const expectedVersion = expectedVersionOf(body.version);
  if (expectedVersion === null) throw validationError("This plan could not be read. Reload the page.");

  if (action === "submit") {
    const writer = assertManagerPlanWriter(viewer);
    await assertPlansHere(viewer, writer);
    if (plan.managerHrId !== viewer.hrId) throw forbiddenError("Only the manager who owns this week can send it.");
    // The admin work limits and paragraphs are read again at the send, as the PM / AM caps are for a rep (owner, 2026-12-09).
    await assertAdminWorkWeekSends({ plannerKind: writer.kind, managerHrId: viewer.hrId, planId: plan.planId, weekStart: plan.weekStart, isTest });
    // Every Field Coaching Report owed by the weeks before this one is submitted first (owner, 13 Dec 2026):
    // a District Manager only, from the first week of 2027, never a test account (rep-development/plan-gate.ts).
    await assertFieldCoachingReportsFiled({ plannerKind: writer.kind, managerHrId: viewer.hrId, weekStart: plan.weekStart, isTest });
    const approvers = await managerApproversFor(viewer.org, writer);
    const result = record(
      await callPhoenixCrm<Row>("phoenix_crm_manager_plan_transition", {
        p: {
          plan_id: plan.planId,
          action: "submit",
          actor_hr_id: viewer.hrId,
          actor_role: "manager",
          first_approver_hr_id: approvers.firstHrId,
          second_approver_hr_id: approvers.secondHrId,
          expected_version: expectedVersion,
          is_test: isTest,
        },
      }),
    );
    if (approvers.firstHrId) {
      await tellManagerPlan(
        viewer,
        plan,
        {
          step: "waiting",
          recipientHrId: approvers.firstHrId,
          actorHrId: viewer.hrId,
          recordId: plan.planId,
          version: Number(result.version ?? plan.version),
          note: null,
          customerName: null,
          byAdministrator: false,
          late: result.submitted_late === true,
        },
        isTest,
      );
    }
    return { planId: plan.planId, status: isManagerPlanStatus(result.status) ? result.status : "submitted", version: Number(result.version ?? plan.version), weekStart: plan.weekStart };
  }

  // 🔴 A sent week whose Thursday passed undecided has ended (owner, 2026-11-08): nobody approves it any more —
  // not from a page left open, and not from a direct call. The database refuses it too (`phoenix_crm:week_passed`).
  if (action === "approve" && isManagerWeekEndedUndecided(plan.status, plan.weekStart, viewer.cairoToday)) {
    throw conflictError("This week ended before it was approved, so nobody can approve it now. Reload the page.");
  }

  // A decision. The stage is the row's own: whose turn it is now, or — to return a week already
  // approved — the last approver's.
  const hasSecond = plan.secondApproverHrId !== null;
  const stage: ManagerPlanStage | null =
    action === "return" && plan.status === "approved" ? returnStageOfApproved(hasSecond) : managerPlanStage(plan.status);
  if (!stage || nextManagerPlanStatus({ action, status: plan.status, stage, hasSecond }) === null) {
    throw conflictError("This week has already moved on. Reload the page.");
  }
  const role: ManagerPlanDeciderRole | null = managerPlanDeciderRole(viewer, {
    stage,
    firstApproverHrId: plan.firstApproverHrId,
    secondApproverHrId: plan.secondApproverHrId,
    isTest,
  });
  if (!role) throw notYourManagerPlanStep(plan.status);
  const day = textOrNull(body.day);
  if (day !== null && (action !== "return" || !isIsoDay(day))) throw validationError("Choose a day of the week to return.");
  if (action === "return" && !note) throw validationError("Write what should change, so the manager knows.");

  const result = record(
    await callPhoenixCrm<Row>("phoenix_crm_manager_plan_transition", {
      p: {
        plan_id: plan.planId,
        action,
        actor_hr_id: viewer.hrId,
        actor_role: role,
        stage,
        note,
        day,
        expected_version: expectedVersion,
        is_test: isTest,
      },
    }),
  );
  const status: ManagerPlanStatus = isManagerPlanStatus(result.status) ? result.status : plan.status;
  const version = Number(result.version ?? plan.version);
  const byAdministrator = role === "administrator";

  if (status === "first_approved" && plan.secondApproverHrId) {
    await tellManagerPlan(
      viewer,
      plan,
      { step: "waiting", recipientHrId: plan.secondApproverHrId, actorHrId: viewer.hrId, recordId: plan.planId, version, note: null, customerName: null, byAdministrator, late: plan.submittedLate === true },
      isTest,
    );
  } else if (status === "approved") {
    await tellManagerPlan(
      viewer,
      plan,
      { step: "approved", recipientHrId: plan.managerHrId, actorHrId: viewer.hrId, recordId: plan.planId, version, note, customerName: null, byAdministrator },
      isTest,
    );
    // Each manager or product manager a district manager's approved week goes WITH is told (owner, 2026-10-24).
    if (plan.plannerKind === "dm") {
      for (const pick of managerPlanWithYou(plan.managerHrId, await loadManagerSlotRows([plan.planId]))) {
        await tellManagerPlan(
          viewer,
          plan,
          { step: "with_you", recipientHrId: pick.recipientHrId, actorHrId: viewer.hrId, recordId: plan.planId, version, note: null, customerName: null, byAdministrator, withYou: pick.halves },
          isTest,
        );
      }
    }
  } else if (status === "returned") {
    await tellManagerPlan(
      viewer,
      plan,
      { step: "returned", recipientHrId: plan.managerHrId, actorHrId: viewer.hrId, recordId: plan.planId, version, note, customerName: null, byAdministrator, returnedDay: day },
      isTest,
    );
  }
  return { planId: plan.planId, status, version, weekStart: plan.weekStart };
}

// ── His ask to edit a week already sent ─────────────────────────────────────────────────────────

/**
 * POST: he asks to edit a week he sent (owner, 2026-10-16: a rep who sends AFTER him is caught this way,
 * and his RSM/NSM approves the reopening). 🔴 After a regional manager agrees, the national sales manager
 * above him approves the reopening too (owner, 2026-10-17, "Week + edit asks + removals") — the second
 * approver is stored on the ask, as on the week, and the week sent again goes RSM → NSM as before.
 */
export async function raiseManagerPlanEdit(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ requestId: string; planId: string }> {
  const body = record(raw);
  const writer = assertManagerPlanWriter(viewer);
  const isTest = testModeFor(viewer, body.test);
  const planId = textOrNull(body.planId);
  if (!planId) throw validationError("This plan could not be read. Reload the page.");
  const plan = await loadManagerPlanRow(planId, isTest);
  if (!plan || plan.managerHrId !== viewer.hrId) throw notFoundError("This plan is no longer there. Reload the page.");
  const reason = noteOf(body.reason);
  if (!reason || reason.length < 3) throw validationError("Write why you need to change the week.");
  const approvers = await managerApproversFor(viewer.org, writer);
  const approverHrId = approvers.firstHrId;
  const result = record(
    await callPhoenixCrm<Row>("phoenix_crm_raise_manager_plan_edit", {
      p: {
        plan_id: plan.planId,
        actor_hr_id: viewer.hrId,
        approver_hr_id: approverHrId,
        second_approver_hr_id: approvers.secondHrId,
        reason,
        is_test: isTest,
      },
    }),
  );
  const requestId = String(result.request_id ?? "");
  if (approverHrId && requestId) {
    await tellManagerPlan(
      viewer,
      plan,
      { step: "edit_waiting", recipientHrId: approverHrId, actorHrId: viewer.hrId, recordId: requestId, version: 1, note: reason, customerName: null, byAdministrator: false },
      isTest,
    );
  }
  return { requestId, planId: plan.planId };
}

/**
 * POST: the holder of the ask's step — his regional manager first, then the national sales manager stored
 * on the ask — or the Administrator in place of either, reopens the week (or passes it on) or refuses the
 * ask. The step is the ask's own status, and the page names the step it showed, so a page left open on a
 * step already decided is refused rather than deciding the next one unread.
 */
export async function decideManagerPlanEdit(
  viewer: PhoenixCrmViewer,
  raw: unknown,
  read?: TestWorldRead,
): Promise<{ requestId: string; status: string; planStatus: string }> {
  const body = record(raw);
  const decision = body.decision;
  if (decision !== "reopen" && decision !== "refuse") throw validationError("Choose Reopen or Refuse.");
  const requestId = textOrNull(body.requestId);
  if (!requestId) throw validationError("This ask could not be read. Reload the page.");
  const isTest = worldFor(viewer, body.test, read);
  const ask = await loadEditAskRow(requestId);
  if (!ask || ask.isTest !== isTest) throw notFoundError("This ask to edit is no longer there. Reload the page.");
  const stage = managerAskStage(ask.status);
  if (!stage || (body.stage !== undefined && body.stage !== stage)) throw conflictError("This ask has already moved on. Reload the page.");
  const role = managerAskDeciderRole(viewer, { stage, approverHrId: ask.approverHrId, secondApproverHrId: ask.secondApproverHrId, isTest });
  if (!role) {
    throw forbiddenError(
      stage === "second"
        ? "This ask is waiting for its second approver, who decides this step."
        : "This ask is decided by the manager it was sent to.",
    );
  }
  const note = noteOf(body.note);
  if (decision === "refuse" && !note) throw validationError("Write why the week stays as it was sent.");
  const expectedVersion = expectedVersionOf(body.version);
  if (expectedVersion === null) throw validationError("This ask could not be read. Reload the page.");
  const result = record(
    await callPhoenixCrm<Row>("phoenix_crm_decide_manager_plan_edit", {
      p: {
        request_id: requestId,
        decision,
        actor_hr_id: viewer.hrId,
        actor_role: role,
        stage,
        note,
        expected_version: expectedVersion,
        is_test: isTest,
      },
    }),
  );
  const plan = await loadManagerPlanRow(ask.planId, isTest);
  if (plan && result.status === "first_approved" && ask.secondApproverHrId) {
    // The regional manager agreed: the national sales manager decides next. The district manager is told
    // nothing yet — his own requests list says who it waits on.
    await tellManagerPlan(
      viewer,
      plan,
      {
        step: "edit_waiting",
        recipientHrId: ask.secondApproverHrId,
        actorHrId: viewer.hrId,
        recordId: requestId,
        version: ask.version + 1,
        note: ask.reason,
        customerName: null,
        byAdministrator: role === "administrator",
        secondStep: true,
      },
      isTest,
    );
  } else if (plan) {
    await tellManagerPlan(
      viewer,
      plan,
      {
        step: decision === "reopen" ? "edit_reopened" : "edit_refused",
        recipientHrId: ask.managerHrId,
        actorHrId: viewer.hrId,
        recordId: requestId,
        version: ask.version + 1,
        note,
        customerName: null,
        byAdministrator: role === "administrator",
      },
      isTest,
    );
  }
  return { requestId, status: String(result.status ?? ""), planStatus: String(result.plan_status ?? "") };
}

/**
 * The daily pass: an ask to edit nobody answered before its week ended is closed, and the district
 * manager is told — in-app and by Telegram, never the phone, never email (the rep's expiry's rule). The
 * rows are chosen in SQL, against the database's own Cairo day. Never throws for a single notice.
 */
export async function runManagerPlanEditExpiry(): Promise<{ expired: number; told: number }> {
  const result = record(await callPhoenixCrm<Row>("phoenix_crm_expire_manager_plan_edit_requests", { p: {} }));
  const expired = Array.isArray(result.expired) ? result.expired.map(record) : [];
  if (expired.length === 0) return { expired: 0, told: 0 };
  logWarning("Phoenix CRM closed district-manager asks to edit a week that had passed", {
    labels: { event: "phoenix_crm_manager_plan_edit_expired", count: String(expired.length) },
  });
  const org = await loadPhoenixCrmOrg();
  let told = 0;
  for (const row of expired) {
    const managerHrId = personKey(textOrNull(row.manager_hr_id));
    const requestId = textOrNull(row.request_id);
    const planId = textOrNull(row.plan_id);
    const isTest = row.is_test === true;
    if (!managerHrId || !requestId || !planId) continue;
    const plan = await loadManagerPlanRow(planId, isTest);
    if (!plan) continue;
    await tellManagerPlan(
      { org },
      plan,
      { step: "edit_expired", recipientHrId: managerHrId, actorHrId: null, recordId: requestId, version: 0, note: null, customerName: null, byAdministrator: false },
      isTest,
    );
    told += 1;
  }
  return { expired: expired.length, told };
}
