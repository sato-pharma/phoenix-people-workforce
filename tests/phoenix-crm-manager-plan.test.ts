import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

import { owesAWeeklyPlan } from "../src/lib/daily-deductions/no-weekly-plan-select.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { PHOENIX_CRM_EMAIL_EVENT_TYPES, PHOENIX_CRM_PUSH_BLOCKED_EVENT_TYPES } from "../src/lib/notifications/phoenix-crm-channel-guard.ts";
import { fieldWeekStart, weekdayOfIsoDay } from "../src/lib/phoenix-crm/calendar.ts";
import { buildPlanVsActual, type ManagerDayPlan } from "../src/lib/phoenix-crm/manager-day-plan.ts";
import type { ManagerDayVisit } from "../src/lib/phoenix-crm/manager-visit-detail.ts";
import type { ManagerSlotKind } from "../src/lib/phoenix-crm/manager-plan-rules.ts";
import { crmGetWithin, crmPostWithin } from "../src/components/phoenix-crm/api.ts";
import { newPlanSaveTurn, planAnswerFits, runPlanSave, savePlanHalvesInOrder, type PlanSaveIo, type PlanSaveState } from "../src/lib/phoenix-crm/manager-plan-save-run.ts";
import { runManagerPlanEditExpiry } from "../src/lib/phoenix-crm/server/manager-plans.ts";
import {
  ceoHrIdOf,
  countManagerOutcomes,
  countsAsDmsVisitWithSenior,
  countsAsPlannersVisitWithPeer,
  MANAGER_PEER_SLOT_LABEL,
  seniorOffersForScope,
  countsAsPlannersVisitWithDm,
  countsAsPlannersVisitWithRep,
  managerSeniorTitle,
  managerSeniorVisitTitle,
  managerNextHold,
  managerSlotKinds,
  parseManagerDmVisit,
  parseManagerSeniorVisit,
  DM_SINGLE_VISIT_HALF_DAYS_MAX,
  isManagerAskLive,
  managerEvidenceKey,
  managerCustomersOptional,
  visitsAnsweringAnArea,
  managerVisitWindow,
  dmPlansInPhoenixCrmFor,
  dmSingleVisitCapError,
  dmSingleVisitLimitLine,
  DM_SINGLE_VISIT_EXTRA_DAYS_MAX,
  freeSingleVisitHalves,
  isSingleVisitDayAskLive,
  singleVisitDayAskError,
  singleVisitDayAskStatusLabel,
  flagManagerCustomer,
  halfOfListType,
  isManagerDayOpen,
  isManagerPlanSent,
  legacyStyleApprovers,
  managerAdminActivities,
  managerDayHalves,
  managerPlanDaysLabel,
  managerWeekDays,
  managerWorksSaturday,
  managerOutcome,
  managerOwnVisitClosed,
  managerPlanApprovers,
  managerPlannerTitle,
  managerPlanScopes,
  managerPlanSeats,
  managerPlanWriterOf,
  managerScopeTerritories,
  managerSlotScopeError,
  PRODUCT_MANAGER_PLAN_LINES,
  PRODUCT_MANAGER_PLAN_ROLES,
  seniorPlanSeats,
  singleVisitHalfKey,
  singleVisitHalfOfHour,
  managerPlanStatusLine,
  managerPlanSummaryText,
  managerPlanOpeningWeek,
  managerPlanWeeks,
  managerWeekPassed,
  managerWeekState,
  isManagerWeekEndedUndecided,
  managerPlanStatusLabel,
  MANAGER_WEEK_ENDED_LABEL,
  managerAskStage,
  matchCustomerName,
  sameCustomerName,
  MANAGER_CUSTOMER_ADDRESS_MAX,
  MANAGER_OWN_VISIT_ON_VACANT_LINE,
  MANAGER_OWN_VISIT_ON_VACANT_NOTE,
  MANAGER_OWN_VISIT_ON_VACANT_SAVED,
  missingManagerCustomerField,
  nextManagerPlanStatus,
  parseManagerSlotDraft,
  vacantVisitPlaceError,
  visitPlaceText,
  managerPlanConversationAudience,
  managerPlanConversationOpen,
  managerPlanConversationView,
  managerPlanWithYou,
  joinPeopleNames,
  managerSeniorPeople,
  managerSeniorPeopleTitle,
  holdsPlannedDoctors,
  type ManagerPlanStatus,
} from "../src/lib/phoenix-crm/manager-plan-rules.ts";
import {
  MANAGER_VISIT_DETAIL_FIXED_OTHER,
  MANAGER_VISIT_DETAIL_MAX,
  managerVisitDetailEditable,
  parseManagerVisitDetail,
} from "../src/lib/phoenix-crm/manager-visit-detail-rules.ts";
import { isVacantTerritory, managerAreaChoices } from "../src/lib/phoenix-crm/server/manager-customers.ts";
import { oldCrmHalfOf, oldCrmPlanOf } from "../src/lib/phoenix-crm/old-crm-plan-rules.ts";
import { oldCrmWeekIsArchive } from "../src/lib/phoenix-crm/server/manager-old-crm-weeks.ts";
import { vendorSyncRetiredOn } from "../src/lib/crm/cutover.ts";
import { buildOrgIndex, heldManagerSeats, ownTerritories, personKey, territoriesInScope, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { accessRegistry } from "../src/lib/security/access-registry.ts";
import { askSteps } from "../src/lib/phoenix-crm/server/manager-plan-hub.ts";
import { managerQueuePlace } from "../src/lib/phoenix-crm/server/manager-plan-queue.ts";
import { managerPlanRowOf } from "../src/lib/phoenix-crm/server/manager-plan-rows.ts";
import {
  assertManagerPlanWriter,
  managerAskDeciderRole,
  managerDistrictSeats,
  managerPlace,
  managerPlanChoices,
  managerPlanDeciderRole,
  managerPlanReach,
  managerPlanWriter,
  managerPlanWriterFor,
  managerTeamSeats,
  mayOpenManagerRecord,
  readsManagerPlanOf,
  resolveManagerPlanReader,
} from "../src/lib/phoenix-crm/server/manager-plan-reach.ts";
import { managerHalfDayText, managerHalfLegacyType } from "../src/lib/phoenix-crm/server/manager-plan-readers.ts";
import { managerPlanDeliveries } from "../src/lib/phoenix-crm/server/notifications.ts";
import { VISIT_REPORT_FIELDS } from "../src/lib/phoenix-crm/visit-report-fields.ts";

/**
 * Phoenix CRM — the district manager's weekly plan (owner, 2026-10-16, five rounds in chat).
 *
 * His week is the rep's numbered form inverted: each half-day is WITH A REP (ticking that rep's own
 * customers), ADMIN (one of the seven activities) or a SINGLE VISIT (an area of his district). It is
 * approved by his RSM or NSM in the Approvals Hub, PD-0001's district managers then by A-12,
 * and the Administrator may act in place of either. The rep never sees it.
 *
 * What this file pins:
 *   1. the rules — the weeks, the field day's halves, the three kinds read strictly, the chain with its
 *      second stage, the state machine, the flags on a ticked customer, the outcome, the name match;
 *   2. WHO reads, writes and decides — a rep is refused; the district manager writes his own; the acting
 *      district manager who also holds a rep seat plans both, and her own rep seat is never one of "her
 *      reps"; his RSM/NSM, SFE, the CEO and the Super Admin read; the Administrator decides in place;
 *   3. the database half — RLS on every table, the service role only, `is_test` in the week key, a
 *      Thursday a morning and never a Friday, no foreign key to the rep's plan items;
 *   4. nothing outside the module reads the tables, and nothing reads his visits into a KPI;
 *   5. no email, ever, and the Hub counts each week once;
 *   6. the legacy form refuses a switched district manager, his Plans tab goes and his calendar stays;
 *   7. the old "My own visit" is closed for a district manager;
 *   8. the review fixes of 17 Oct 2026 — a with-a-rep half-day is Field and never a Double Visit, a new
 *      tick sits on the rep's own half, a title that still owes the legacy plan keeps it, a re-saved
 *      half-day keeps its visits, only a sent week is judged, every decision names what it read, and the
 *      screens keep a dropped rep's customers and their pickers on screen;
 *   9. after a regional manager agrees, the national sales manager above him approves his ask to edit a
 *      week and his ask to remove a customer too (owner, 2026-10-17, "Week + edit asks + removals") — each
 *      step decided only by its holder, the Hub filing it by its step, and the database never letting who
 *      decides close a two-step ask at the first approval;
 *  10. the plan widened to the regional, national and product managers (owner, 2026-10-17: "Now do the same
 *      for the product managers and the national sales managers and the regional manager") — the four
 *      kinds of writer, the scope each picks first, the "as today" approvers with HR's automatic
 *      acknowledgement on every week but a district manager's, Office for everyone but a district
 *      manager, the product managers filing both forms, the attendance office days, the report's product
 *      manager slot, the Hub's two feeds, and the routes every writer reaches with `read`.
 */

// ── The organogram the matrix runs on ───────────────────────────────────────────────────────────

function seat(overrides: Partial<OrgSeat> & Pick<OrgSeat, "seatId" | "tier" | "path">): OrgSeat {
  return {
    parentSeatId: overrides.path.length > 1 ? overrides.path[overrides.path.length - 2] : null,
    occupantHrId: null,
    lineCode: "anti_infective",
    lineName: "Anti Infective",
    areaName: null,
    regionName: null,
    seatLabel: null,
    ...overrides,
  };
}

const CEO = seat({ seatId: "SEAT-CEO", tier: "CEO", path: ["SEAT-CEO"], occupantHrId: "B-2", lineCode: null, lineName: null });
const NSM = seat({ seatId: "SEAT-AIF-NSM", tier: "NSM", path: ["SEAT-CEO", "SEAT-AIF-NSM"], occupantHrId: "B-900" });
const DM1 = seat({ seatId: "SEAT-AIF-DM-D1", tier: "DM", path: [...NSM.path, "SEAT-AIF-DM-D1"], occupantHrId: "B-12", regionName: "Delta (1)" });
const D11 = seat({ seatId: "SEAT-AIF-REP-D11", tier: "REP", path: [...DM1.path, "SEAT-AIF-REP-D11"], occupantHrId: "B-7", areaName: "Menoufia 1" });
const D12 = seat({ seatId: "SEAT-AIF-REP-D12", tier: "REP", path: [...DM1.path, "SEAT-AIF-REP-D12"], occupantHrId: null, areaName: "Menoufia 2" });
const DM2 = seat({ seatId: "SEAT-AIF-DM-D2", tier: "DM", path: [...NSM.path, "SEAT-AIF-DM-D2"], occupantHrId: "B-76", regionName: "Delta (2)" });
const D21 = seat({ seatId: "SEAT-AIF-REP-D21", tier: "REP", path: [...DM2.path, "SEAT-AIF-REP-D21"], occupantHrId: "B-21", areaName: "Mansoura" });
// The acting district manager, as production holds her: her acting seat, and her own rep seat UNDER it.
const ADM = seat({ seatId: "SEAT-AIF-ADM-UE-1", tier: "ACTING_DM", path: [...NSM.path, "SEAT-AIF-ADM-UE-1"], occupantHrId: "B-1", regionName: "Upper Egypt 1" });
const UE1 = seat({ seatId: "SEAT-AIF-REP-UE1", tier: "REP", path: [...ADM.path, "SEAT-AIF-REP-UE1"], occupantHrId: "B-1", areaName: "Minia 1" });
const UE2 = seat({ seatId: "SEAT-AIF-REP-UE2", tier: "REP", path: [...ADM.path, "SEAT-AIF-REP-UE2"], occupantHrId: null, areaName: "Minia 2" });
const UE9 = seat({ seatId: "SEAT-AIF-REP-UE9", tier: "REP", path: [...ADM.path, "SEAT-AIF-REP-UE9"], occupantHrId: "AI-0012", areaName: "Beni Suef" });
// Pedia, as production holds it: PD-0001 on the one regional seat, under A-12's national
// seat. A regional manager's approval goes on to the national sales manager above him, always.
const ABDELBAKY = seat({ seatId: "SEAT-PED-NSM", tier: "NSM", path: ["SEAT-CEO", "SEAT-PED-NSM"], occupantHrId: "A-12", lineCode: "pedia", lineName: "Pedia" });
const HAFEZ = seat({ seatId: "SEAT-PED-RSM", tier: "RSM", path: [...ABDELBAKY.path, "SEAT-PED-RSM"], occupantHrId: "PD-0001", lineCode: "pedia", lineName: "Pedia" });
const PDM = seat({ seatId: "SEAT-PED-DM-1", tier: "DM", path: [...HAFEZ.path, "SEAT-PED-DM-1"], occupantHrId: "PD-0040", lineCode: "pedia", lineName: "Pedia", regionName: "Alex" });
const P11 = seat({ seatId: "SEAT-PED-REP-11", tier: "REP", path: [...PDM.path, "SEAT-PED-REP-11"], occupantHrId: "PD-0041", lineCode: "pedia", lineName: "Pedia", areaName: "Smouha" });

const org = buildOrgIndex([CEO, NSM, DM1, D11, D12, DM2, D21, ADM, UE1, UE2, UE9, ABDELBAKY, HAFEZ, PDM, P11]);

/** Friday 16 October 2026: the coming week is the week of Saturday 17 October. */
const FRIDAY = "2026-10-16";

type ViewerOptions = { superAdmin?: boolean; sfe?: boolean; testPersona?: boolean; canCreate?: boolean; canApprove?: boolean; company?: boolean };

/** A viewer as resolvePhoenixCrmViewer builds one: the matrix grants and the organogram scope. */
function viewerFor(hrId: string, role: string, options: ViewerOptions = {}): PhoenixCrmViewer {
  const company = Boolean(options.superAdmin || options.sfe || options.company);
  const scope = company ? org.territories : territoriesInScope(org, hrId, "tree");
  return {
    hrId: personKey(hrId),
    role,
    isSuperAdmin: options.superAdmin ?? false,
    isSfeManager: options.sfe ?? false,
    isTestPersona: options.testPersona ?? false,
    basis: company ? "all" : "tree",
    canCreate: options.canCreate ?? true,
    canApprove: options.canApprove ?? true,
    canUpdate: options.superAdmin ?? false,
    org,
    config: { lineRollout: [] },
    cairoToday: FRIDAY,
    visitDay: FRIDAY,
    openLines: new Set(["anti_infective", "pedia"]),
    ownTerritories: ownTerritories(org, hrId),
    waitingTerritories: [],
    scopeTerritories: scope,
    waitingScopeTerritories: [],
    managerSeats: heldManagerSeats(org, hrId),
  } as unknown as PhoenixCrmViewer;
}

const rep = viewerFor("B-7", "Medical Rep", { canApprove: false });
const dm = viewerFor("B-12", "District Manager");
const otherDm = viewerFor("B-76", "District Manager");
const actingDm = viewerFor("B-1", "District Manager");
const nsm = viewerFor("B-900", "National Sales Manager", { canCreate: false });
const hafez = viewerFor("PD-0001", "Regional Manager", { canCreate: false });
const ceo = viewerFor("B-2", "CEO", { company: true, canCreate: false, canApprove: false });
const sfe = viewerFor("B-300", "SFE Manager", { sfe: true, canCreate: false });
const owner = viewerFor("B-10", "Super Admin", { superAdmin: true });
const testNsm = viewerFor("B-900", "National Sales Manager", { canCreate: false, testPersona: true });

function source(path: string): string {
  return stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
}

/** One top-level function's body: from its declaration to the next top-level `export` or `function`. */
function functionBody(text: string, declaration: string): string {
  const start = text.indexOf(declaration);
  assert.ok(start >= 0, `${declaration} must exist`);
  const rest = text.slice(start + declaration.length);
  const next = rest.search(/\n(export |async function |function )/);
  return next >= 0 ? rest.slice(0, next) : rest;
}

function filesUnder(dir: string): string[] {
  const root = new URL(`../${dir}/`, import.meta.url);
  const out: string[] = [];
  const walk = (relative: string) => {
    for (const entry of readdirSync(new URL(relative, root), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const next = relative ? join(relative, entry.name) : entry.name;
      if (entry.isDirectory()) walk(`${next.replace(/\\/g, "/")}/`);
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(`${dir}/${next.replace(/\\/g, "/")}`);
    }
  };
  walk("");
  return out;
}

const MANAGER_TABLES = [
  "phoenix_crm_manager_plans",
  "phoenix_crm_manager_customers",
  "phoenix_crm_manager_plan_slots",
  "phoenix_crm_manager_plan_customers",
  "phoenix_crm_manager_plan_events",
  "phoenix_crm_manager_plan_edit_requests",
  "phoenix_crm_manager_visits",
] as const;

const MANAGER_FUNCTIONS = [
  "phoenix_crm_save_manager_plan_slot",
  "phoenix_crm_manager_plan_transition",
  "phoenix_crm_raise_manager_plan_edit",
  "phoenix_crm_decide_manager_plan_edit",
  "phoenix_crm_expire_manager_plan_edit_requests",
  "phoenix_crm_request_manager_customer_removal",
  "phoenix_crm_decide_manager_customer_removal",
  "phoenix_crm_merge_duplicate_customer",
] as const;

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

export async function runPhoenixCrmManagerPlanTests(): Promise<void> {
  // ── 1. The rules ──────────────────────────────────────────────────────────────────────────────

  // One week: the coming Saturday's. On a Thursday the week he is in still has its morning, so it is
  // offered too (sent late, stamped late); on the Friday it is gone.
  assert.deepEqual(managerPlanWeeks(FRIDAY), ["2026-10-17"], "on a Friday only the coming week is offered");
  assert.deepEqual(managerPlanWeeks("2026-10-15"), ["2026-10-10", "2026-10-17"], "on the Thursday the week he is in is still offered, beside the coming one");
  // The week the board opens on (owner, 2026-10-31): the week he is in while it is sent and the coming one
  // is not started — B-119 met an empty coming week on Saturday and could not find his approved one.
  const SATURDAY = "2026-10-31";
  const opens = (statuses: Record<string, ManagerPlanStatus>) => managerPlanOpeningWeek(SATURDAY, (week) => statuses[week] ?? null);
  assert.equal(opens({ "2026-10-31": "approved" }), "2026-10-31", "an approved week he is in, nothing started next: it opens on his week");
  assert.equal(opens({ "2026-10-31": "submitted" }), "2026-10-31", "a sent week he is in counts as well");
  assert.equal(opens({ "2026-10-31": "approved", "2026-11-07": "draft" }), "2026-11-07", "once he starts the coming week it opens there");
  assert.equal(opens({ "2026-10-31": "draft" }), "2026-11-07", "a week he is in that was never sent does not hold the board");
  assert.equal(opens({}), "2026-11-07", "nothing anywhere: the coming week, as before");
  // A returned week opens first (owner, 2026-11-01): "What to change" and the conversation are on it and nowhere else.
  assert.equal(opens({ "2026-10-31": "returned" }), "2026-10-31", "a returned week he is in opens first, nothing started next");
  assert.equal(opens({ "2026-10-31": "returned", "2026-11-07": "draft" }), "2026-10-31", "and it still opens first with the coming week started");
  assert.equal(opens({ "2026-10-31": "approved", "2026-11-07": "returned" }), "2026-11-07", "a returned coming week opens as well");
  assert.equal(managerPlanOpeningWeek(FRIDAY, () => "returned"), "2026-10-17", "a week with no day left is not offered, returned or not");
  assert.equal(managerPlanOpeningWeek(FRIDAY, () => "approved"), "2026-10-17", "on a Friday only the coming week is offered");
  assert.equal(managerWeekState({ weekStart: "2026-10-17", cairoToday: FRIDAY, status: null, editAsked: false }), "plan");
  assert.equal(managerWeekState({ weekStart: "2026-10-17", cairoToday: FRIDAY, status: "submitted", editAsked: false }), "sent");
  assert.equal(managerWeekState({ weekStart: "2026-10-17", cairoToday: FRIDAY, status: "approved", editAsked: true }), "asked");
  assert.equal(managerWeekState({ weekStart: "2026-10-03", cairoToday: FRIDAY, status: null, editAsked: false }), "closed", "a week that has passed is closed");
  assert.equal(managerWeekState({ weekStart: "2026-10-24", cairoToday: FRIDAY, status: null, editAsked: false }), "closed", "never a week after the coming one");

  // The field day's halves: Saturday to Wednesday AM and PM, Thursday a morning, never a Friday, a holiday nothing.
  assert.deepEqual(managerDayHalves("2026-10-17", null, "dm"), ["AM", "PM"], "Saturday holds a morning and an evening");
  assert.deepEqual(managerDayHalves("2026-10-22", null, "dm"), ["AM"], "Thursday holds a morning only");
  assert.deepEqual(managerDayHalves("2026-10-23", null, "dm"), [], "Friday holds nothing");
  assert.deepEqual(managerDayHalves("2026-10-18", "Armed Forces Day", "dm"), [], "a public holiday holds nothing");

  // A product manager, the Group Product Manager included, and the Training Manager work Sunday to Thursday (owner, 2026-11-01).
  for (const kind of ["pm", "tm"] as const) {
    assert.equal(managerWorksSaturday(kind), false, `${kind} does not work Saturday`);
    assert.deepEqual(managerDayHalves("2026-10-17", null, kind), [], `Saturday holds nothing for ${kind}`);
    assert.deepEqual(managerDayHalves("2026-10-18", null, kind), ["AM", "PM"], `Sunday is a full day for ${kind}`);
    assert.deepEqual(managerDayHalves("2026-10-22", null, kind), ["AM"], `Thursday stays a morning for ${kind}, by his choice`);
    assert.deepEqual(managerDayHalves("2026-10-23", null, kind), [], `Friday holds nothing for ${kind}`);
    assert.deepEqual(managerWeekDays("2026-10-17", kind), ["2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22"], `${kind}'s week is Sunday to Thursday`);
    assert.equal(isManagerDayOpen({ kind, date: "2026-10-17", cairoToday: FRIDAY, returnedDay: null, holiday: null }), false, `Saturday is never open for ${kind}`);
    assert.equal(managerPlanDaysLabel(kind), "Sunday to Thursday", `the Day step says so for ${kind}`);
  }
  for (const kind of ["dm", "rsm", "nsm"] as const) {
    assert.equal(managerWorksSaturday(kind), true, `${kind} keeps Saturday`);
    assert.deepEqual(managerDayHalves("2026-10-17", null, kind), ["AM", "PM"], `Saturday stays on ${kind}'s plan`);
    assert.deepEqual(managerWeekDays("2026-10-17", kind), ["2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22"], `${kind}'s week is Saturday to Thursday`);
    assert.equal(isManagerDayOpen({ kind, date: "2026-10-17", cairoToday: FRIDAY, returnedDay: null, holiday: null }), true, `Saturday is open for ${kind}`);
    assert.equal(managerPlanDaysLabel(kind), "Saturday to Thursday", `the Day step says so for ${kind}`);
  }
  const workingDaysServer = source("src/lib/phoenix-crm/server/manager-plans.ts");
  assert.match(workingDaysServer, /view\.days = managerWeekDays\(weekStart, writer\.kind\)/, "the board shows the planner's own days");
  assert.match(workingDaysServer, /managerDayHalves\(draft\.date, holidays\.get\(draft\.date\) \?\? null, writer\.kind\)/, "the save refuses a day the planner does not work, whatever the screen sent");
  assert.match(source("src/components/phoenix-crm/manager-plan-board.tsx"), /description: managerPlanDaysLabel\(view\.writer\?\.kind \?\? null\)/, "the Day step names the planner's own days");
  assert.equal(isManagerDayOpen({ kind: "dm", date: "2026-10-23", cairoToday: FRIDAY, returnedDay: null, holiday: null }), false, "a Friday is never open");
  assert.equal(isManagerDayOpen({ kind: "dm", date: "2026-10-15", cairoToday: FRIDAY, returnedDay: null, holiday: null }), false, "a day that has passed is never open");
  assert.equal(isManagerDayOpen({ kind: "dm", date: "2026-10-19", cairoToday: FRIDAY, returnedDay: "2026-10-20", holiday: null }), false, "while one day is returned, only that day opens");
  assert.equal(isManagerDayOpen({ kind: "dm", date: "2026-10-20", cairoToday: FRIDAY, returnedDay: "2026-10-20", holiday: null }), true);

  // The three kinds, read strictly: each carries its own fields and nothing else.
  const withRep = parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: D11.seatId, customers: [{ customerId: UUID_A }, { customerId: UUID_A }] });
  assert.ok(withRep.ok, "with a rep and one of his customers is a valid half-day");
  if (withRep.ok) {
    assert.equal(withRep.value.customers.length, 1, "the same customer ticked twice is kept once");
    assert.equal(withRep.value.areaSeatId, null, "with a rep carries no area");
    assert.equal(withRep.value.activityType, null, "with a rep carries no activity");
  }
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "with_rep", customers: [{ customerId: UUID_A }] }).ok, false, "with a rep names the rep");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: D11.seatId, customers: [] }).ok, false, "with a rep ticks at least one customer, or Mark all");
  assert.equal(
    parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: D11.seatId, customers: [{ managerCustomerId: UUID_B }] }).ok,
    false,
    "with a rep, the customers are the rep's own — never Manager's own list",
  );
  const admin = parseManagerSlotDraft({ date: "2026-10-17", half: "PM", kind: "admin", activityType: "meeting", customers: [{ customerId: UUID_A }], note: "  Cycle   meeting " });
  assert.ok(admin.ok, "admin with one of the seven activities is valid");
  if (admin.ok) {
    assert.deepEqual(admin.value.customers, [], "an admin half-day holds no customer");
    assert.equal(admin.value.note, "Cycle meeting", "the note is trimmed and its spaces folded");
  }
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "PM", kind: "admin", activityType: "golf" }).ok, false, "admin names one of the seven activities");
  const single = parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "single_visit", areaSeatId: D12.seatId, customers: [{ customerId: UUID_A }, { managerCustomerId: UUID_B }] });
  assert.ok(single.ok, "a single visit in a vacant area, with a rep-list customer and one of his own, is valid");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "single_visit", customers: [{ customerId: UUID_A }] }).ok, false, "a single visit names the area");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "single_visit", areaSeatId: D12.seatId, customers: [] }).ok, false, "a single visit names at least one customer");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "single_visit", areaSeatId: D12.seatId, customers: [{ customerId: UUID_A, managerCustomerId: UUID_B }] }).ok, false, "a customer is one list's or the other's, never both");
  const cleared = parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: null });
  assert.ok(cleared.ok && cleared.value.kind === null, "a null kind clears the half-day");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "Noon", kind: "admin", activityType: "meeting" }).ok, false, "AM or PM, nothing else");

  // The chain: his RSM/NSM; after a regional manager, the national sales manager above him — never skipped.
  const plain = managerPlanApprovers(org, DM1.seatId);
  assert.equal(plain.first?.hrId, personKey("B-900"), "a district manager's first approver is the manager above his seat");
  assert.equal(plain.secondHrId, null, "and with no regional manager above him he has no second stage");
  const hanys = managerPlanApprovers(org, PDM.seatId);
  assert.equal(hanys.first?.hrId, personKey("PD-0001"), "Hafez Shehata approves first for his district managers");
  assert.equal(personKey(hanys.secondHrId), personKey("A-12"), "then Abdelbaky Merna Abdelbaky");
  {
    // The rule is the SEAT, not a named pair: a regional manager on another line, with nobody listed for him.
    const cnsNsm = seat({ seatId: "SEAT-CNS-NSM", tier: "NSM", path: ["SEAT-CEO", "SEAT-CNS-NSM"], occupantHrId: "B-122", lineCode: "cns", lineName: "CNS" });
    const cnsRsm = seat({ seatId: "SEAT-CNS-RSM", tier: "RSM", path: [...cnsNsm.path, "SEAT-CNS-RSM"], occupantHrId: "B-501", lineCode: "cns", lineName: "CNS" });
    const cnsDm = seat({ seatId: "SEAT-CNS-DM-9", tier: "DM", path: [...cnsRsm.path, "SEAT-CNS-DM-9"], occupantHrId: "B-502", lineCode: "cns", lineName: "CNS" });
    const filled = managerPlanApprovers(buildOrgIndex([CEO, cnsNsm, cnsRsm, cnsDm]), cnsDm.seatId);
    assert.equal(filled.first?.hrId, personKey("B-501"), "a new regional manager approves first");
    assert.equal(filled.secondHrId, personKey("B-122"), "and the national sales manager above him always approves after him");
    const nsmEmpty = managerPlanApprovers(buildOrgIndex([CEO, { ...cnsNsm, occupantHrId: null }, cnsRsm, cnsDm]), cnsDm.seatId);
    assert.equal(nsmEmpty.secondHrId, personKey("B-2"), "an empty national seat passes the second step up to the CEO, never closes the week at one approval");
    const rsmEmpty = managerPlanApprovers(buildOrgIndex([CEO, cnsNsm, { ...cnsRsm, occupantHrId: null }, cnsDm]), cnsDm.seatId);
    assert.equal(rsmEmpty.first?.hrId, personKey("B-122"), "an empty regional seat passes the first step up to the national sales manager");
    assert.equal(rsmEmpty.secondHrId, null, "who then approves alone — there is no regional approval to follow");
  }
  {
    // The database closes a week at the first approval ONLY when no second approver was stored on send —
    // never by who decides, so the Administrator acting for the regional manager still passes it on.
    const migration = stripSqlComments(readFileSync(new URL("../supabase/migrations/20261017000000_phoenix_crm_manager_plan.sql", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
    const approveBranch = migration.slice(migration.indexOf("elsif v_action = 'approve' then"), migration.indexOf("v_event := case when v_plan.status = 'first_approved'"));
    assert.ok(approveBranch.length > 0, "the approve branch is read");
    assert.ok(
      approveBranch.includes("set status = case when pl.second_approver_hr_id is null then 'approved' else 'first_approved' end"),
      "the first approval passes a two-stage week on, whoever decides it",
    );
    assert.ok(!/\b(?:if|when)\s+v_role\b/.test(approveBranch), "no decider's role closes a two-stage week at the first approval");
  }

  // The state machine the screen offers buttons from.
  assert.equal(nextManagerPlanStatus({ action: "submit", status: "draft", stage: null, hasSecond: false }), "submitted");
  assert.equal(nextManagerPlanStatus({ action: "submit", status: "returned", stage: null, hasSecond: false }), "submitted", "a returned week is sent again");
  assert.equal(nextManagerPlanStatus({ action: "submit", status: "submitted", stage: null, hasSecond: false }), null, "a sent week is not sent twice");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "submitted", stage: "first", hasSecond: false }), "approved", "one stage: the first approval closes it");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "submitted", stage: "first", hasSecond: true }), "first_approved", "two stages: the first approval passes it on");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "first_approved", stage: "second", hasSecond: true }), "approved");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "first_approved", stage: "first", hasSecond: true }), null, "the first approver never decides the second stage");
  assert.equal(nextManagerPlanStatus({ action: "return", status: "submitted", stage: "first", hasSecond: false }), "returned");
  assert.equal(nextManagerPlanStatus({ action: "return", status: "first_approved", stage: "second", hasSecond: true }), "returned");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "approved", stage: "first", hasSecond: false }), null, "an approved week is never approved again");
  assert.equal(nextManagerPlanStatus({ action: "approve", status: "approved", stage: "second", hasSecond: true }), null, "nor at its second stage");
  // An approved week still opens the decision panel for its last approver — to return it — so the panel
  // offers Approve only where the state machine does; it had offered Approve on an approved week, and the
  // press could only answer "This week has already moved on" (owner's screenshot, 2026-10-26).
  assert.ok(
    functionBody(source("src/lib/phoenix-crm/server/manager-plan-hub.ts"), "async function planDetail(").includes(
      'canApprove: nextManagerPlanStatus({ action: "approve", status: plan.status, stage, hasSecond }) !== null,',
    ),
    "the Hub opens Approve from the state machine",
  );
  const planActions = source("src/components/approvals-hub/manager-plan-decision-actions.tsx");
  assert.equal(planActions.split('open("approve")').length - 1, 1, "the panel has one Approve button");
  assert.match(planActions, /\{target\.canApprove \? \(\s*<button type="button" onClick=\{\(\) => open\("approve"\)\}/, "the panel shows it only when Approve is open");
  assert.ok(source("src/components/approvals-hub/manager-plan-request-detail.tsx").includes("canApprove: detail.canApprove,"), "the page passes it to the panel");

  // The status names the person it waits on; the Administrator's decision says so.
  assert.equal(managerPlanStatusLine({ status: "submitted", firstName: "Hafez Shehata" }), "Waiting for Hafez Shehata to approve");
  assert.equal(managerPlanStatusLine({ status: "first_approved", secondName: "Abdelbaky Merna Abdelbaky" }), "Waiting for Abdelbaky Merna Abdelbaky to approve");
  assert.equal(managerPlanStatusLine({ status: "approved", deciderName: "Hafez Shehata", byAdministrator: true }), "Approved by the Administrator");
  assert.equal(managerPlanStatusLine({ status: "returned", managerName: "Merna Abdelbaky" }), "Waiting for Merna Abdelbaky to edit and resend");
  // His own board says "you" (owner walk, 2026-10-28: "Drafted by A-8" on A-8's own board).
  assert.equal(managerPlanStatusLine({ status: "draft", managerName: "Ragab Sheeba", self: true }), "Drafted by you");
  assert.equal(managerPlanStatusLine({ status: "returned", managerName: "Ragab Sheeba", self: true }), "Waiting for you to edit and resend");
  assert.equal(managerPlanStatusLine({ status: null, managerName: "Ragab Sheeba", self: true }), "Not started — you draft it");
  assert.ok(source("src/lib/phoenix-crm/server/manager-plans.ts").includes("self: managerHrId === viewer.hrId,"), "only when the reader is that manager");
  // A week that passed with no plan can no longer be drafted — the rep's weekly plan's own words (the
  // production smoke test, 2026-10-29). A week that passed WITH a plan keeps its own words.
  assert.equal(managerPlanStatusLine({ status: null, managerName: "Ragab Sheeba", passed: true }), "Never planned — the week has passed");
  assert.equal(managerPlanStatusLine({ status: null, managerName: "Ragab Sheeba", self: true, passed: true }), "Never planned — the week has passed");
  assert.equal(managerPlanStatusLine({ status: "approved", deciderName: "Hafez Shehata", passed: true }), "Approved by Hafez Shehata");
  assert.equal(managerPlanStatusLine({ status: "draft", managerName: "Ragab Sheeba", passed: true }), "Drafted by Ragab Sheeba");
  assert.equal(managerWeekPassed("2026-10-17", "2026-10-22"), false, "a week is not passed on its own Thursday");
  assert.equal(managerWeekPassed("2026-10-17", "2026-10-23"), true, "it is the day after");
  assert.ok(source("src/lib/phoenix-crm/server/manager-plans.ts").includes("passed: managerWeekPassed(weekStart, viewer.cairoToday),"), "the board tells the composer a week has passed");
  assert.ok(source("src/lib/phoenix-crm/server/manager-plan-report.ts").includes("passed: managerWeekPassed(weekStart, viewer.cairoToday),"), "so does the report's Last week");

  // 🔴 A SENT WEEK WHOSE THURSDAY PASSED UNDECIDED WAITS ON NOBODY (owner, 2026-11-08). PD-0012's re-sent
  // week of 31 October ended on Thursday 5 November undecided; on 8 November it still sat in PD-0001's list as
  // waiting on him, and its page had no Approve button (the database refuses every step: week_passed) and no reason.
  assert.equal(isManagerWeekEndedUndecided("submitted", "2026-10-31", "2026-11-05"), false, "not on its own Thursday");
  assert.equal(isManagerWeekEndedUndecided("submitted", "2026-10-31", "2026-11-06"), true, "a sent week ended undecided the day after");
  assert.equal(isManagerWeekEndedUndecided("first_approved", "2026-10-31", "2026-11-08"), true, "so does one still at the second step");
  for (const status of ["approved", "returned", "draft", null]) {
    assert.equal(isManagerWeekEndedUndecided(status, "2026-10-31", "2026-11-08"), false, `a ${status ?? "missing"} week is not one waiting on a decision`);
  }
  assert.equal(isManagerWeekEndedUndecided("submitted", null, "2026-11-08"), false, "a week with no start date is never called ended");
  assert.equal(managerPlanStatusLabel("submitted", { weekStart: "2026-10-31", cairoToday: "2026-11-08" }), MANAGER_WEEK_ENDED_LABEL, "its label never says Waiting");
  assert.equal(managerPlanStatusLabel("submitted", { weekStart: "2026-11-07", cairoToday: "2026-11-08" }), "Waiting for approval", "a live week still waits");
  assert.equal(managerPlanStatusLabel("submitted"), "Waiting for approval", "and a caller with no week keeps the old words");
  assert.equal(managerPlanStatusLine({ status: "submitted", firstName: "Hafez Shehata", passed: true }), MANAGER_WEEK_ENDED_LABEL, "his board never says Waiting for Hafez Shehata either");
  assert.equal(managerPlanStatusLine({ status: "first_approved", secondName: "Abdelbaky Merna Abdelbaky", passed: true }), MANAGER_WEEK_ENDED_LABEL);
  assert.equal(managerPlanStatusLine({ status: "submitted", firstName: "Hafez Shehata" }), "Waiting for Hafez Shehata to approve");
  {
    const queue = source("src/lib/phoenix-crm/server/manager-plan-queue.ts");
    assert.ok(
      queue.includes("if (sameKey(plan.managerHrId, me) || isManagerWeekEndedUndecided(plan.status, plan.weekStart, cairoToday)) continue;"),
      "an ended week is in no approver's queue, so no badge, Needs You or bell counts it",
    );
    assert.ok(
      queue.includes("if (isManagerWeekEndedUndecided(plan.status, plan.weekStart, cairoToday)) continue;\n    const stage = managerPlanStage(plan.status);\n    if (!stage) continue;\n    out.push({\n      kind: \"plan\","),
      "nor in the Super Admin's open-items list",
    );
    const hub = source("src/lib/phoenix-crm/server/manager-plan-hub.ts");
    assert.ok(hub.includes("endedUndecidedOnText: endedUndecided ? formatPhoenixLongDate(addDaysIso(plan.weekStart, 5)) : null,"), "the week's page is told the day it ended");
    assert.ok(hub.includes("statusLabel: managerPlanStatusLabel(plan.status, { weekStart: plan.weekStart, cairoToday: viewer.cairoToday }),"), "and labels it ended");
    assert.ok(
      source("src/components/approvals-hub/manager-plan-request-detail.tsx").includes(") : detail.endedUndecidedOnText ? ("),
      "and says why there is no button where the button would be",
    );
    assert.ok(
      source("src/lib/approvals-hub/service.ts").includes("isManagerWeekEndedUndecided(row.status, row.weekStart, cairoToday)"),
      "the company and second-approver feeds label it ended too",
    );
  }
  // The area list a with-manager half reads is the one his own scope reaches.
  assert.ok(source("src/lib/phoenix-crm/server/manager-customers.ts").includes("areaListReach(viewer, writer, raw.scope)"), "the area list is read for the half's scope");
  assert.ok(source("src/components/phoenix-crm/manager-plan-board.tsx").includes("crmUrl(AREA, { area: listArea, scope: view.scope, test })"), "and the board asks for it with that scope");

  // A ticked customer, read against the rep's own day: a rep's draft is "not sent"; a dropped one is flagged, never removed.
  assert.equal(flagManagerCustomer({ onRepDay: true, repWeekSent: true }), null);
  assert.equal(flagManagerCustomer({ onRepDay: true, repWeekSent: false }), "not_sent");
  assert.equal(flagManagerCustomer({ onRepDay: false, repWeekSent: true }), "dropped");
  assert.equal(flagManagerCustomer({ onRepDay: false, repWeekSent: false }), "dropped", "a customer the rep no longer has is dropped, sent or not");
  assert.equal(halfOfListType("Pharmacy"), "PM", "a pharmacy on the rep's day falls in the evening");
  assert.equal(halfOfListType("AM"), "AM");

  // Planned against actual. A day closes for its visits at 02:00 Cairo the next morning.
  assert.equal(managerOutcome({ kind: "admin", date: "2026-10-14", done: false, cairoToday: FRIDAY, visitDay: FRIDAY }), "not_checkable", "admin is never checkable");
  assert.equal(managerOutcome({ kind: "with_rep", date: "2026-10-14", done: true, cairoToday: FRIDAY, visitDay: FRIDAY }), "done");
  assert.equal(managerOutcome({ kind: "with_rep", date: "2026-10-14", done: false, cairoToday: FRIDAY, visitDay: FRIDAY }), "not_done");
  assert.equal(
    managerOutcome({ kind: "single_visit", date: "2026-10-15", done: false, cairoToday: FRIDAY, visitDay: "2026-10-15" }),
    "open",
    "at 01:00 on Friday, Thursday's visits are still being logged, so Thursday is not yet a miss",
  );
  assert.equal(managerOutcome({ kind: "single_visit", date: "2026-10-18", done: false, cairoToday: FRIDAY, visitDay: FRIDAY }), "ahead");
  assert.equal(managerPlanSummaryText({ planned: 12, done: 9, notDone: 3, unplanned: 0 }), "Planned 12 · done 9");
  assert.equal(managerPlanSummaryText({ planned: 12, done: 9, notDone: 3, unplanned: 2 }), "Planned 12 · done 9 · 2 unplanned", "unplanned visits are named apart");

  // A typed customer: the match is OFFERED, exact first; namesakes are real, so both come back.
  const candidates = [
    { id: "a", name: "Ahmed Samir", source: "rep" as const },
    { id: "b", name: "ahmed  samir", source: "own" as const },
    { id: "c", name: "Ahmed Samir Abdelbaky", source: "rep" as const },
    { id: "d", name: "Mona Fathy", source: "rep" as const },
  ];
  assert.deepEqual(matchCustomerName("Ahmed Samir", candidates).map((entry) => entry.id), ["a", "b", "c"], "both namesakes, then the longer name");
  assert.deepEqual(matchCustomerName("   ", candidates), [], "an empty name matches nothing");
  // Whole words under four letters (code review, 23 Dec 2026): a customer stored under a letter or two is inside almost any typed name.
  const shortNames = [
    { id: "s", name: "A", source: "rep" as const },
    { id: "t", name: "Abdelbaky", source: "own" as const },
    { id: "u", name: "Samir", source: "rep" as const },
  ];
  assert.deepEqual(matchCustomerName("Ahmed Samir Abdelbaky", shortNames).map((entry) => entry.id), ["t", "u"], "a short stored name is offered as a whole word of the typed one, and a single letter is not");
  assert.deepEqual(matchCustomerName("Khalil Hoseiny", shortNames), [], "Abdelbaky inside Khalil is nobody");
  assert.deepEqual(matchCustomerName("د. علي حسن", [{ id: "v", name: "د/ علي", source: "rep" as const }]).map((entry) => entry.id), ["v"], "a real three-letter name is offered");
  // The add asks before a second one (owner walk, 2026-10-28: مستشفى أشمون العام went on two lists).
  assert.equal(sameCustomerName("مستشفى أشمون العام", "مستشفي اشمون العام"), true, "one hospital, spelt two ways");
  assert.equal(sameCustomerName("مستشفى أشمون العام", "مستشفى أشمون"), false, "a longer name is offered, never refused");
  assert.equal(sameCustomerName("  ", "  "), false, "an empty name is nobody");
  {
    const form = source("src/components/phoenix-crm/manager-customer-form.tsx");
    assert.ok(form.includes("const same = found.filter((match) => sameCustomerName(match.name, name));"), "the save looks the name up itself");
    assert.ok(form.includes("onClick={() => void add(true)}"), "and only his word adds a second one");
    const server = source("src/lib/phoenix-crm/server/manager-customers.ts");
    assert.ok(server.includes("if (body.differentCustomer !== true) {"), "the server holds the same line");
  }

  // ── 2. Who plans, reads, writes and decides ───────────────────────────────────────────────────

  assert.deepEqual(managerPlanSeats(org, "B-12").map((entry) => entry.seatId), [DM1.seatId], "a district manager plans on his DM seat");
  assert.deepEqual(managerPlanSeats(org, "B-1").map((entry) => entry.seatId), [ADM.seatId], "the acting district manager plans on her acting seat");
  assert.deepEqual(managerPlanSeats(org, "B-7"), [], "a rep has no plan seat");

  assert.equal(managerPlanReach(rep), null, "a rep never reaches a district manager's plan");
  assert.throws(() => resolveManagerPlanReader(rep, null), /manager's weekly plan is read by/, "a rep is refused by name");
  assert.throws(() => assertManagerPlanWriter(rep), /Only a district, regional, national or product manager, or the Training Manager, plans/);

  assert.deepEqual(managerPlanReach(dm), { mode: "own", canWrite: true, managers: [] }, "the district manager plans his own week");
  assert.equal(assertManagerPlanWriter(dm).seat?.seatId, DM1.seatId);
  assert.equal(assertManagerPlanWriter(dm).kind, "dm", "a district manager plans as one");
  assert.throws(() => resolveManagerPlanReader(otherDm, "B-12"), /opens only the weekly plans of their own seat/, "another district manager is refused");
  assert.equal(readsManagerPlanOf(otherDm, "B-12"), false);

  // Nosiba's shape: an acting district manager who also holds a rep seat files BOTH weeks, and her own rep
  // seat is never one of "her reps". Its area stays in her district for a single visit; so does a vacant one.
  assert.equal(assertManagerPlanWriter(actingDm).seat?.seatId, ADM.seatId, "the acting district manager plans her manager week");
  assert.ok(actingDm.ownTerritories.some((entry) => entry.seatId === UE1.seatId), "and she still holds her own rep seat for her rep week");
  assert.deepEqual(managerTeamSeats(actingDm, "B-1").map((entry) => entry.seatId), [UE9.seatId], "her reps: the occupied seats of her district, never her own");
  assert.deepEqual(
    managerDistrictSeats(actingDm, "B-1").map((entry) => entry.seatId).sort(),
    [UE2.seatId, UE9.seatId].sort(),
    "her district's areas include the vacant seat and never her own rep seat",
  );

  // Since 2026-10-17 the NSM plans a week of his own too, and still reads the district managers below him.
  const nsmReach = managerPlanReach(nsm);
  assert.equal(nsmReach?.mode, "own", "the NSM plans his own week");
  assert.equal(nsmReach?.canWrite, true, "and writes it with read alone — his grants are read and approve");
  assert.deepEqual(nsmReach?.managers.map((entry) => entry.hrId).sort(), [personKey("B-1"), personKey("B-12"), personKey("B-76")].sort(), "his own line's district managers, never Pedia's");
  assert.equal(assertManagerPlanWriter(nsm).kind, "nsm");
  assert.equal(readsManagerPlanOf(nsm, "B-12"), true, "and opens a district manager's week below him");
  assert.equal(resolveManagerPlanReader(nsm, "B-12").canWrite, false, "but never writes it");
  assert.equal(readsManagerPlanOf(hafez, "PD-0040"), true, "Hafez reads his district manager's week");
  assert.equal(readsManagerPlanOf(hafez, "B-12"), false, "and no other line's");

  for (const [name, viewer] of [["the CEO", ceo], ["SFE", sfe], ["the Super Admin", owner]] as const) {
    const reach = managerPlanReach(viewer);
    assert.equal(reach?.mode, "pick", `${name} reads any district manager's week`);
    assert.ok(reach?.managers.some((entry) => entry.hrId === personKey("PD-0040")), `${name} reaches every line`);
    assert.equal(reach?.canWrite, false, `${name} never writes one`);
  }
  assert.throws(() => assertManagerPlanWriter(owner), /./, "the Super Admin plans no district manager's week");

  // Deciding: the holder stored on the row at send, the Administrator in place of either, never across worlds.
  const firstStep = { stage: "first" as const, firstApproverHrId: personKey("B-900"), secondApproverHrId: null, isTest: false };
  assert.equal(managerPlanDeciderRole(nsm, firstStep), "first", "the stored first approver decides the first stage");
  assert.equal(managerPlanDeciderRole(dm, firstStep), null, "the district manager never decides his own week");
  assert.equal(managerPlanDeciderRole(owner, firstStep), "administrator", "the Administrator acts in place of the holder");
  assert.equal(managerPlanDeciderRole(testNsm, firstStep), null, "a test account never decides a real week");
  const secondStep = { stage: "second" as const, firstApproverHrId: personKey("PD-0001"), secondApproverHrId: personKey("A-12"), isTest: false };
  assert.equal(managerPlanDeciderRole(hafez, secondStep), null, "Hafez never decides Abdelbaky's stage");
  assert.equal(managerPlanDeciderRole(viewerFor("A-12", "National Sales Manager", { canCreate: false }), secondStep), "second", "Abdelbaky decides the second stage");

  // The old "My own visit" is closed for a district manager and an acting one, and stays for a rep, an RSM and an NSM.
  assert.equal(managerOwnVisitClosed(org, "B-12"), true);
  assert.equal(managerOwnVisitClosed(org, "B-1"), true);
  assert.equal(managerOwnVisitClosed(org, "B-7"), false);
  assert.equal(managerOwnVisitClosed(org, "B-900"), false);

  // The switch: only once his own team is live.
  assert.equal(dmPlansInPhoenixCrmFor(managerPlanSeats(org, "B-12"), (entry) => entry.seatId === DM1.seatId), true, "a live team plans in Phoenix CRM");
  assert.equal(dmPlansInPhoenixCrmFor(managerPlanSeats(org, "B-12"), () => false), false, "a team not yet started keeps the legacy form");
  assert.equal(dmPlansInPhoenixCrmFor(managerPlanSeats(org, "B-7"), () => true), false, "a rep is never switched");

  // ── 3. The database half ─────────────────────────────────────────────────────────────────────

  const sql = stripSqlComments(readFileSync(new URL("../supabase/migrations/20261017000000_phoenix_crm_manager_plan.sql", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  for (const table of MANAGER_TABLES) {
    assert.ok(sql.includes(`alter table public.${table} enable row level security;`), `${table} has RLS on`);
    assert.ok(sql.includes(`revoke all on table public.${table} from public, anon, authenticated;`), `${table} is revoked from the browser roles`);
    assert.ok(sql.includes(`grant all on table public.${table} to service_role;`), `${table} is the service role's`);
  }
  assert.equal(/grant [^;]* to (anon|authenticated)\b/i.test(sql), false, "nothing in the migration is granted to a browser role");
  for (const fn of MANAGER_FUNCTIONS) {
    const at = sql.indexOf(`create or replace function public.${fn}(p jsonb)`);
    assert.ok(at >= 0, `${fn} is created`);
    assert.match(sql.slice(at, at + 200), /security definer/, `${fn} is SECURITY DEFINER`);
    assert.ok(sql.includes(`revoke execute on function public.${fn}(jsonb) from public, anon, authenticated;`), `${fn} is revoked from the browser roles`);
    assert.ok(sql.includes(`grant execute on function public.${fn}(jsonb) to service_role;`), `${fn} is the service role's`);
  }
  assert.match(sql, /on public\.phoenix_crm_manager_plans \(manager_hr_id, week_start, is_test\)/, "one week per manager per world");
  assert.match(sql, /check \(extract\(isodow from week_start\) = 6\)/, "a week starts on a Saturday");
  assert.match(sql, /check \(plan_date between week_start and week_start \+ 5\)/, "a half-day falls Saturday to Thursday — never the Friday");
  assert.match(sql, /check \(not \(extract\(isodow from plan_date\) = 4 and half = 'PM'\)\)/, "Thursday holds a morning only");
  assert.equal(/references public\.phoenix_crm_plan_items/.test(sql), false, "no foreign key to the rep's plan items — his own save rewrites them");

  // ── 4. Nothing outside the module reads the tables, and his visits never reach a KPI ─────────
  // Its own registration since 26 Oct 2026: runPhoenixCrmManagerPlanSourceTests in
  // phoenix-crm-manager-plan-source.test.ts, which scripts/check-contracts.mjs runs before a push.

  // ── 5. No email, and the Hub counts each week once ───────────────────────────────────────────

  assert.deepEqual(PHOENIX_CRM_EMAIL_EVENT_TYPES.filter((type) => type.startsWith("manager_")), [], "the district manager's plan emails nobody (owner, 2026-11-06)");
  assert.ok(PHOENIX_CRM_PUSH_BLOCKED_EVENT_TYPES.includes("manager_plan_edit_expired"), "the expired ask goes in-app and by Telegram only");
  const policy = source("src/lib/notifications/policy.ts");
  const managerPolicies = policy.split("\n").filter((line) => /"phoenix_crm\.manager_(plan|list)_[a-z_]+":/.test(line));
  assert.equal(managerPolicies.length, 13, "thirteen manager-plan notices are registered — the two Conflict Request notices of Managers' plans (2026-12-13) included");
  for (const line of managerPolicies) assert.equal(line.includes("\"email\""), false, `never email: ${line.trim().slice(0, 60)}`);
  const inApp = source("src/lib/notifications/in-app.ts");
  for (const key of ["manager_plan_waiting", "manager_plan_edit_waiting", "manager_list_removal_waiting"]) {
    assert.match(inApp, new RegExp(`"phoenix_crm:${key}": \\{ domain: "plan"`), `${key} archives through the Hub's plan domain, never phoenixCrmPlan`);
  }

  const hub = source("src/lib/approvals-hub/service.ts");
  assert.match(functionBody(hub, "export async function getPlanApprovalsForResponder("), /loadManagerPlanQueue\(/, "the Hub's one queue merges the manager weeks");
  assert.equal(/loadManagerPlanQueue|manager-plan-queue/.test(functionBody(source("src/lib/weekly-planning/service.ts"), "export async function getPlansAwaitingAction(")), false, "the view-as inbox's legacy read does not count them a second time");
  for (const crmCounter of ["src/lib/phoenix-crm/server/overview.ts", "src/lib/phoenix-crm/server/needs-you.ts", "src/lib/phoenix-crm/server/decision-queues.ts"]) {
    assert.equal(/manager-plan-queue|loadManagerPlanQueue/.test(source(crmCounter)), false, `${crmCounter} never counts a manager week — Needs You would count it twice`);
  }

  // ── 6. The legacy form, the nav and the old address ──────────────────────────────────────────

  const legacy = source("src/lib/weekly-planning/service.ts");
  // DR-02 (owner, 14 Nov 2026): the legacy form is closed for EVERYONE, not only a switched manager —
  // tests/weekly-plans-one-store.test.ts pins every writer. These keep the switched manager's view.
  assert.match(functionBody(legacy, "export async function createEmployeePlan("), /assertLegacyPlansOpen\(\);/, "a switched district manager cannot create a legacy plan");
  assert.match(functionBody(legacy, "export async function updateEmployeePlan("), /assertLegacyPlansOpen\(\);/, "nor revise or send one");
  assert.match(functionBody(legacy, "function plansInPhoenixCrm("), /return LEGACY_PLANS_CLOSED;/, "everyone plans in Phoenix CRM now");
  assert.match(functionBody(legacy, "export async function getEmployeePlansWorkspace("), /movedToPhoenixCrm = employee \? plansInPhoenixCrm\(\) : false;[\s\S]*employee &&\s*!movedToPhoenixCrm &&/, "the legacy workspace offers him no new plan");

  const navArgs = ["District Manager", "District Manager", "Anti Infective", "Sales", "B-12", false, false, true, false, false, false] as const;
  // The nav no longer takes the plan-switch answer at all (2026-10-23): legacy or switched, a district
  // manager gets the same tabs, so there is one call and no switch argument for it to ignore.
  const managerNav = resolveEmployeePortalNavVisibility(...navArgs);
  assert.equal(managerNav.showPlansTab, true, "a district manager, legacy or switched, KEEPS the Plans tab — it is his history now (owner, 2026-10-17)");
  assert.equal(managerNav.showPlanningCalendarTab, true, "and keeps the Planning Calendar");

  // His history, read only (owner, 2026-10-17: "make it unhidden, but make them not able to submit … only
  // able to see their historical plans"): the page shows PlansHistory, never the builder, to a switched
  // manager opening his own plans, and nothing on this form writes for him.
  const plansPage = source("app/employee-portals/plans/page.tsx");
  assert.equal(/redirect\(`\$\{PHOENIX_CRM_PORTAL_PATH\}/.test(plansPage), false, "the old address no longer bounces a switched manager away");
  assert.match(plansPage, /if \(ownPlans && \(!selectedPlanId \|\| ownPlans\.some\([\s\S]*?return <OwnPlanHistory/, "a switched manager opening the page gets the history view");
  assert.match(plansPage, /reviewsSomeoneElse = workspace\.plans\.some\([\s\S]*?!hrIdsMatch\(plan\.employeeHrId, access\.hrId\)/, "a link to someone else's plan still opens the review workspace");
  const history = source("src/components/employee-portal/plans-history.tsx");
  for (const writer of ["<Button", "<input", "<textarea", "<select", "runAction", "createEmployeePlan", "submitPlan", "fetch("]) {
    assert.equal(history.includes(writer), false, `the history view holds no ${writer} — it cannot write`);
  }
  assert.match(functionBody(legacy, "export async function getEmployeePlansWorkspace("), /loadOwnPlanRows\(employee\.hrId\)/, "his history is every plan he filed, not only the company-wide window");
  for (const writer of ["export async function cancelEmployeePlan(", "export async function requestEditEmployeePlan(", "export async function submitVisitDetails("]) {
    assert.match(functionBody(legacy, writer), /assertLegacyPlansOpen\(\);/, `${writer} refuses a switched manager`);
  }

  // ── 7. The old "My own visit" is refused for a district manager ──────────────────────────────

  const visits = source("src/lib/phoenix-crm/server/visits.ts");
  assert.match(
    functionBody(visits, "export async function saveVisit("),
    /enteredAs === "manager" && visit\.kind === "single" && \(await managerOwnVisitClosedNow\(viewer\)\)/,
    "the server refuses a district manager's single visit under a rep's seat",
  );
  // …but only once he plans in Phoenix CRM: one still on the legacy form (PD-0012 until his
  // team starts) has no "My single visits" to log in instead, so he keeps "My own visit".
  const closedNow = functionBody(source("src/lib/phoenix-crm/server/manager-plan-switch.ts"), "export async function managerOwnVisitClosedNow(");
  assert.match(closedNow, /if \(!managerOwnVisitClosed\(viewer\.org, viewer\.hrId\)\) return false;/, "the seat test comes first");
  assert.match(closedNow, /return dmPlansInPhoenixCrm\(viewer\.hrId, \{[^}]*\}\)\.catch\(\(\) => false\);/, "then the switch, and an unreadable answer keeps the option open");
  // The form reads the same switch the save does — once, on the form's one wave (2026-10-24).
  assert.match(
    functionBody(source("src/lib/phoenix-crm/server/visits.ts"), "export async function loadVisitForm("),
    /enteredAs === "manager" \? managerOwnVisitClosedNow\(viewer\) : Promise\.resolve\(false\),/,
    "the form asks the switch the save asks",
  );
  assert.match(
    source("src/lib/phoenix-crm/server/visits.ts"),
    /ownVisitClosed: enteredAs === "manager" && managerOwnVisitClosed,/,
    "the form shows the option closed only where the save would refuse it",
  );
  assert.match(source("src/components/phoenix-crm/visit-log-form.tsx"), /form\.ownVisitClosed/, "the form shows the option closed");

  // ── 8. The review fixes of 17 Oct 2026 ───────────────────────────────────────────────────────

  // A half-day with a rep is Field, never a Double Visit: only the rep's own logged visit naming him is one.
  assert.equal(managerHalfLegacyType("with_rep", null), "Field", "with a rep reads as Field on every calendar");
  assert.equal(managerHalfLegacyType("single_visit", null), "Field");
  assert.equal(managerHalfLegacyType("admin", "travel"), "Travel");
  assert.equal(/"Double Visit"/.test(source("src/lib/phoenix-crm/server/manager-plan-readers.ts")), false, "the adapter has no Double Visit to hand any screen");
  const planField = VISIT_REPORT_FIELDS.find((field) => field.key === "doubleVisitPlan");
  assert.equal(planField?.label, "Manager's plan with the rep", "the visit report names the plan for what it is, and keeps its key for saved layouts");

  // A NEW tick with a rep sits on that rep's own half-day; one already on this half-day with this rep stays.
  const plans = source("src/lib/phoenix-crm/server/manager-plans.ts");
  const saveSlot = functionBody(plans, "export async function saveManagerPlanSlot(");
  assert.match(saveSlot, /if \(draft\.kind === "with_rep"\) \{[\s\S]*?await assertOnTheRepsHalf\(\{/, "the server checks a with-a-rep tick, not only the screen");
  const onHalf = functionBody(plans, "async function assertOnTheRepsHalf(");
  assert.match(onHalf, /repHalfKey\(input\.repSeatId, input\.date, input\.half\)/, "against the rep's own day and half");
  assert.match(onHalf, /row\.kind === "with_rep" && row\.repSeatId === input\.repSeatId/, "a customer kept from the same rep's half-day passes");
  assert.match(onHalf, /if \(!onHalf\.has\(id\) && !kept\.has\(id\)\) \{\s*throw conflictError\(/, "anything else is refused");

  // Re-saving a half-day settles the visits he already logged that day, after the save and whatever kind the half became.
  // What it writes is run against the stand-in in phoenix-crm-manager-plan-review-fixes.test.ts.
  assert.match(saveSlot, /callPhoenixCrm<Row>\("phoenix_crm_save_manager_plan_slot"[\s\S]*?await settlePlannedVisitsOfDay\(\{/, "every save settles them");

  // Every send and decision names the version its screen showed; the removal names the ask it read.
  const transition = functionBody(plans, "export async function transitionManagerPlan(");
  assert.match(transition, /const expectedVersion = expectedVersionOf\(body\.version\);\s*if \(expectedVersion === null\) throw validationError\(/, "a week is never decided unread");
  assert.equal(/expectedVersionOf\(body\.version\) \?\? /.test(transition), false, "never the version as it stands now");
  const decideEdit = functionBody(plans, "export async function decideManagerPlanEdit(");
  assert.match(decideEdit, /if \(expectedVersion === null\) throw validationError\(/, "an edit ask is never decided unread");
  assert.equal(/expectedVersionOf\(body\.version\) \?\? /.test(decideEdit), false);
  const decideRemoval = functionBody(source("src/lib/phoenix-crm/server/manager-customers.ts"), "export async function decideManagerCustomerRemoval(");
  assert.match(decideRemoval, /if \(!requestedAt \|\| requestedAt !== row\.removalRequestedAt\) \{\s*throw conflictError\(/, "a re-raised removal ask is never decided on the old one's page");
  assert.match(source("src/components/approvals-hub/manager-plan-decision-actions.tsx"), /body = \{\s*id: target\.customerId,\s*requestedAt: target\.requestedAt,/, "the Hub sends the ask it showed");

  // A title that still owes the legacy weekly plan keeps the legacy form — the no-weekly-plan charge reads it.
  assert.equal(owesAWeeklyPlan("Product Manager"), true);
  assert.equal(owesAWeeklyPlan("District Sales Manager"), false, "today's district managers owe no legacy plan");
  const switchSource = source("src/lib/phoenix-crm/server/manager-plan-switch.ts");
  assert.match(
    functionBody(switchSource, "export async function dmPlansInPhoenixCrm("),
    /if \(seats\.length === 0\) return seniorPlansInPhoenixCrm\(org, hrId, options\.cairoToday\);[\s\S]*?const \[owes, live\] = await Promise\.all\(\[owesTheLegacyWeeklyPlan\(hrId\), loadLiveTeamSeatIdsForDisplay\(options\.cairoToday\)\]\);\s*if \(owes\) return false;/,
    "a seat holder whose title owes the legacy plan is never switched off it",
  );
  assert.match(
    functionBody(switchSource, "async function seniorPlansInPhoenixCrm("),
    /if \(seats\.length === 0\) return false;\s*const \[owes, live\] = await Promise\.all\(\[owesTheLegacyWeeklyPlan\(hrId\), loadLiveTeamSeatIdsForDisplay\(cairoToday\)\]\);\s*if \(owes\) return false;/,
    "nor is a regional or national seat holder whose title owes it",
  );
  assert.match(functionBody(switchSource, "async function owesTheLegacyWeeklyPlan("), /owesAWeeklyPlan\(row\.job_title\)/, "read from the job title, exactly as the charge reads it");

  // Only a sent week is judged; a draft or a returned week lists its visits apart.
  assert.equal(isManagerPlanSent("draft"), false);
  assert.equal(isManagerPlanSent("returned"), false);
  assert.equal(isManagerPlanSent("submitted"), true);
  // The full report and the landing card's counts-only summaries share ONE body (2026-11-30), so the rule is
  // read there, and both doors must reach it — neither may judge a week the other would not.
  const reportFile = source("src/lib/phoenix-crm/server/manager-plan-report.ts");
  assert.match(functionBody(reportFile, "export async function computeManagerReports("), /return buildManagerReports\(/, "the full report is the shared body's");
  assert.match(functionBody(reportFile, "export async function computeManagerWeekSummaries("), /buildManagerReports\(/, "so is the landing card's summary");
  const report = functionBody(reportFile, "async function buildManagerReports(");
  assert.match(report, /loadManagerSlotRows\(planRows\.filter\(\(plan\) => isManagerPlanSent\(plan\.status\)\)/, "an unsent week's half-days are neither planned nor missed");
  assert.match(report, /visit\.managerHrId === managerHrId && listedApart\(visit\)/, "and its visits are still shown, apart — as is a visit whose half-day is gone");

  // The board: a rep whose half emptied stays selectable while his ticks remain, and Mark all needs a customer.
  const board = source("src/components/phoenix-crm/manager-plan-board.tsx");
  const withRepPart = functionBody(board, "function WithRepPart(");
  assert.match(withRepPart, /const disabled = !canEdit \|\| \(!view\.customersOptional && nothingToTick && rep\.seatId !== keptSeatId\);/, "the rep he already ticked customers of stays selectable");
  assert.match(withRepPart, /\{chosen \|\| dropped\.length > 0 \? \(/, "the dropped customers are shown even when the rep's half is empty");
  assert.match(withRepPart, /disabled=\{tickable\.length === 0\}/, "Mark all is off when the rep has nobody on that half he can tick");
  assert.match(board, /useEffect\(\(\) => \(\) => onHidden\(\), \[\]\);/, "an edit made just before the board leaves the screen is sent on the way out");

  // The Team tab's pickers stay on screen while the next report or list loads.
  const team = source("src/components/phoenix-crm/manager-plan-team.tsx");
  assert.match(functionBody(team, "export function ManagerPlansSection("), /const pickers = view \?\? chosenFrom;/, "the week and manager pickers survive a pick");
  assert.match(functionBody(team, "export function ManagerOwnListSection("), /if \(!chosenFrom \|\| !chosenFrom\.managers\) return loading;/, "so does the own-list picker");

  // The visit form never pre-picks a Double visit on a territory with no rep to go with.
  const visitForm = source("src/components/phoenix-crm/visit-log-form.tsx");
  assert.match(
    visitForm,
    /useState<PhoenixCrmVisitKind \| null>\(\s*form\.enteredAs === "rep" \? null : form\.ownVisitClosed && enteringManagerHasRep\(form\) && !form\.ownVisitVacant \? "double" : "single",?\s*\)/,
    "Double is pre-picked for a manager only where a rep is there to go with — never one who left — and nothing is pre-picked for a rep",
  );

  // His own visit log asks for no photo.
  assert.equal(/\bphoto/i.test(source("src/lib/phoenix-crm/server/manager-visits.ts")), false, "a district manager's single visit takes no photo");

  // ── 9. After a regional manager, the NSM approves his asks too (owner, 2026-10-17) ────────────

  // "Week + edit asks + removals": his ask to reopen a sent week and his ask to take a customer off his
  // own list follow the week — the regional manager first, then the national sales manager stored on it.
  assert.equal(managerAskStage("pending"), "first", "an open ask waits on its first approver");
  assert.equal(managerAskStage("removal_pending"), "first");
  assert.equal(managerAskStage("first_approved"), "second", "after the regional manager agrees, it waits on the NSM above him");
  assert.equal(managerAskStage("removal_first_approved"), "second");
  for (const closed of ["reopened", "refused", "expired", "removed", "active", null]) {
    assert.equal(managerAskStage(closed), null, `an ask that is ${String(closed)} waits on nobody`);
  }

  const abdelbaky = viewerFor("A-12", "National Sales Manager", { canCreate: false });
  const askFirst = { stage: "first" as const, approverHrId: personKey("PD-0001"), secondApproverHrId: personKey("A-12"), isTest: false };
  const askSecond = { ...askFirst, stage: "second" as const };
  assert.equal(managerAskDeciderRole(hafez, askFirst), "first", "the regional manager decides the first step of the ask");
  assert.equal(managerAskDeciderRole(abdelbaky, askFirst), null, "the NSM never takes the regional manager's step");
  assert.equal(managerAskDeciderRole(abdelbaky, askSecond), "second", "the NSM decides the second step");
  assert.equal(managerAskDeciderRole(hafez, askSecond), null, "and the regional manager never decides it");
  assert.equal(managerAskDeciderRole(owner, askFirst), "administrator", "the Administrator acts in place of either holder");
  assert.equal(managerAskDeciderRole(owner, askSecond), "administrator");
  assert.equal(managerAskDeciderRole(nsm, { stage: "first", approverHrId: personKey("B-900"), secondApproverHrId: null, isTest: false }), "first", "with no regional manager, the NSM decides alone");
  assert.equal(managerAskDeciderRole(testNsm, { stage: "first", approverHrId: personKey("B-900"), secondApproverHrId: null, isTest: false }), null, "never across worlds");

  // The Hub's queue files each open item by its own step: the regional manager's turn, then the NSM's.
  assert.equal(managerQueuePlace("PD-0001", "first", "PD-0001", "A-12"), "awaiting", "the first step is the regional manager's turn");
  assert.equal(managerQueuePlace("A-12", "first", "PD-0001", "A-12"), "upcoming", "and is coming to the NSM");
  assert.equal(managerQueuePlace("A-12", "second", "PD-0001", "A-12"), "awaiting", "once the regional manager agrees it is the NSM's turn");
  assert.equal(managerQueuePlace("PD-0001", "second", "PD-0001", "A-12"), null, "and off the regional manager's list");
  assert.equal(managerQueuePlace("A-12", null, "PD-0001", "A-12"), null, "a closed ask waits on nobody");
  const queue = source("src/lib/phoenix-crm/server/manager-plan-queue.ts");
  assert.match(functionBody(queue, "async function loadOpenEditAsks("), /\.in\("status", \["pending", "first_approved"\]\)/, "an ask is open at either step");
  assert.match(functionBody(queue, "async function loadOpenRemovals("), /\.in\("status", \["removal_pending", "removal_first_approved"\]\)/, "so is a removal");
  const queueBody = functionBody(queue, "export async function loadManagerPlanQueue(");
  assert.match(queueBody, /managerQueuePlace\(me, stage, ask\.approverHrId, ask\.secondApproverHrId\)/, "an ask is filed by its own step");
  assert.match(queueBody, /managerQueuePlace\(me, stage, textOrNull\(row\.removal_approver_hr_id\), textOrNull\(row\.removal_second_approver_hr_id\)\)/, "and so is a removal");
  assert.match(
    functionBody(hub, "export async function getSecondApproverPlanRequests("),
    /fetchCrmManagerPlanRequestItems\(access, access\.hrId\)/,
    "the NSM's feed is every week stored with him as its second approver — the seat, never a named pair",
  );

  // The tracker: both steps from the moment it is asked, and a closed ask never shows a step it never reached.
  const stepNames = new Map<string, string>([
    ["PD-0040", "Mostafa Kamel"],
    ["PD-0001", "Hafez Shehata"],
    ["A-12", "Abdelbaky Merna Abdelbaky"],
  ]);
  const asked = {
    askedLabel: "Asked to edit",
    askerHrId: "PD-0040",
    askedAt: "2026-10-17T08:00:00Z",
    status: "open" as const,
    approverHrId: "PD-0001",
    secondApproverHrId: "A-12" as string | null,
    firstDecidedByHrId: null as string | null,
    firstDecidedRole: null as string | null,
    firstDecidedAt: null as string | null,
    decidedByHrId: null as string | null,
    decidedRole: null as string | null,
    decidedAt: null as string | null,
  };
  const trackOf = (track: Parameters<typeof askSteps>[0]) => askSteps(track, stepNames).map((step) => `${step.label}: ${step.who} (${step.state})`);
  assert.deepEqual(
    trackOf(asked),
    ["Asked to edit: Mostafa Kamel (done)", "Manager approval: Hafez Shehata (current)", "Second approval: Abdelbaky Merna Abdelbaky (waiting)"],
    "both steps show from the moment it is asked",
  );
  assert.deepEqual(trackOf({ ...asked, secondApproverHrId: null }), ["Asked to edit: Mostafa Kamel (done)", "Manager approval: Hafez Shehata (current)"], "one step where no regional manager sits above him");
  const agreed = { ...asked, status: "first_approved" as const, firstDecidedByHrId: "PD-0001", firstDecidedRole: "first", firstDecidedAt: "2026-10-17T09:00:00Z" };
  assert.deepEqual(trackOf(agreed).slice(1), ["Manager approval: Hafez Shehata (done)", "Second approval: Abdelbaky Merna Abdelbaky (current)"], "the regional manager agreed; the NSM decides now");
  assert.equal(askSteps({ ...agreed, firstDecidedRole: "administrator" }, stepNames)[1]?.who, "The Administrator", "a step the Administrator took says so");
  const done = { ...agreed, status: "approved" as const, decidedByHrId: "A-12", decidedRole: "second", decidedAt: "2026-10-17T10:00:00Z" };
  assert.deepEqual(trackOf(done).slice(1), ["Manager approval: Hafez Shehata (done)", "Second approval: Abdelbaky Merna Abdelbaky (done)"]);
  assert.deepEqual(
    trackOf({ ...asked, status: "refused", decidedByHrId: "PD-0001", decidedRole: "first", decidedAt: "2026-10-17T09:00:00Z" }).slice(1),
    ["Manager approval: Hafez Shehata (refused)"],
    "a refusal at the first step closes it there, and the second step is never drawn as still to come",
  );
  assert.deepEqual(
    trackOf({ ...agreed, status: "refused", decidedByHrId: "A-12", decidedRole: "second", decidedAt: "2026-10-17T10:00:00Z" }).slice(1),
    ["Manager approval: Hafez Shehata (done)", "Second approval: Abdelbaky Merna Abdelbaky (refused)"],
    "a refusal at the second step leaves the first step done",
  );
  assert.deepEqual(trackOf({ ...agreed, status: "expired", decidedRole: "system", decidedAt: "2026-10-23T00:00:00Z" }).slice(1), [
    "Manager approval: Hafez Shehata (done)",
    "Second approval: Abdelbaky Merna Abdelbaky (closed)",
  ]);

  // The NSM is told when the regional manager agrees — a notice of its own, naming who agreed first.
  const notice = {
    kind: "manager_plan" as const,
    seat: PDM,
    managerHrId: "PD-0040",
    recordId: UUID_A,
    planId: UUID_B,
    weekStart: "2026-10-17",
    note: "A rep sent after me",
    customerName: null,
    byAdministrator: false,
  };
  for (const step of ["edit_waiting", "removal_waiting"] as const) {
    const [toHafez] = managerPlanDeliveries({ ...notice, step, recipientHrId: "PD-0001", actorHrId: "PD-0040", version: 1 }, stepNames);
    const [toAli] = managerPlanDeliveries({ ...notice, step, recipientHrId: "A-12", actorHrId: "PD-0001", version: 2, secondStep: true }, stepNames);
    assert.ok(toHafez && toAli, `${step} is delivered at both steps`);
    assert.equal(toHafez.message.includes("approved it first"), false, `${step}: the regional manager reads a plain ask`);
    assert.ok(toAli.message.includes("Hafez Shehata approved it first; it needs your approval too."), `${step}: the NSM reads who agreed first`);
    assert.deepEqual(toAli.recipients, ["A-12"], `${step}: the second notice goes to the NSM alone`);
    assert.notEqual(toHafez.idempotencyKey, toAli.idempotencyKey, `${step}: the second notice is never swallowed as a repeat of the first`);
  }

  // The server: the ask stores the second approver, a step is decided only by its holder, and the page
  // names the step it showed.
  assert.match(functionBody(plans, "export async function raiseManagerPlanEdit("), /second_approver_hr_id: approvers\.secondHrId,/, "his ask to edit stores the NSM above a regional manager");
  const customers = source("src/lib/phoenix-crm/server/manager-customers.ts");
  assert.match(functionBody(customers, "export async function requestManagerCustomerRemoval("), /second_approver_hr_id: approvers\.secondHrId,/, "so does his ask to remove a customer");
  for (const [name, body] of [["the edit ask", decideEdit], ["the removal", decideRemoval]] as const) {
    assert.match(body, /if \(!stage \|\| \(body\.stage !== undefined && body\.stage !== stage\)\) throw conflictError\(/, `${name}: a page left open on a step already taken is refused`);
    assert.match(body, /managerAskDeciderRole\(viewer, \{ stage, approverHrId: [a-z]+\.approverHrId, secondApproverHrId: [a-z]+\.secondApproverHrId, isTest \}\)/, `${name}: only that step's holder decides it`);
    assert.match(body, /secondStep: true,/, `${name}: the NSM is told when the regional manager agrees`);
  }
  const actions = source("src/components/approvals-hub/manager-plan-decision-actions.tsx");
  assert.equal(actions.split("stage: target.stage ?? undefined").length - 1, 3, "the Hub sends the step it showed, for the ask, the removal and the day of single visits");

  // The database: the step never depends on who decides, the code running before it keeps working, and an
  // ask nobody finished deciding closes with its week at either step.
  const asksSql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261017120000_phoenix_crm_manager_asks_second_approval.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  const sqlFunction = (fn: string): string => {
    const start = asksSql.indexOf(`create or replace function public.${fn}(p jsonb)`);
    assert.ok(start >= 0, `${fn} is replaced`);
    return asksSql.slice(start, asksSql.indexOf("\n$$;", start));
  };
  for (const fn of [
    "phoenix_crm_raise_manager_plan_edit",
    "phoenix_crm_decide_manager_plan_edit",
    "phoenix_crm_expire_manager_plan_edit_requests",
    "phoenix_crm_request_manager_customer_removal",
    "phoenix_crm_decide_manager_customer_removal",
  ]) {
    assert.match(sqlFunction(fn).slice(0, 200), /security definer/, `${fn} is SECURITY DEFINER`);
    assert.ok(asksSql.includes(`revoke execute on function public.${fn}(jsonb) from public, anon, authenticated;`), `${fn} is revoked from the browser roles`);
    assert.ok(asksSql.includes(`grant execute on function public.${fn}(jsonb) to service_role;`), `${fn} is the service role's`);
  }
  assert.equal(/grant [^;]* to (anon|authenticated)\b/i.test(asksSql), false, "nothing is granted to a browser role");
  const decideEditSql = sqlFunction("phoenix_crm_decide_manager_plan_edit");
  assert.ok(
    decideEditSql.includes("v_stage := coalesce(v_stage, case when v_request.status = 'first_approved' then 'second' else 'first' end);"),
    "a caller that names no step decides the step the ask waits on — the code running before this deploy keeps working",
  );
  assert.ok(decideEditSql.includes("(v_role = 'first' and v_stage <> 'first') or (v_role = 'second' and v_stage <> 'second')"), "a holder decides only his own step");
  assert.ok(decideEditSql.includes("elsif v_stage = 'first' and v_request.second_approver_hr_id is not null then"), "the first approval passes it on whenever a second approver is stored");
  assert.ok(decideEditSql.indexOf("if v_decision = 'refuse' then") < decideEditSql.indexOf("elsif v_stage = 'first'"), "a refusal at either step closes the ask");
  const decideRemovalSql = sqlFunction("phoenix_crm_decide_manager_customer_removal");
  assert.ok(decideRemovalSql.includes("v_stage := coalesce(v_stage, case when v_row.status = 'removal_first_approved' then 'second' else 'first' end);"));
  assert.ok(decideRemovalSql.includes("if v_decision = 'approve' and v_stage = 'first' and v_row.removal_second_approver_hr_id is not null then"), "the customer stays on the list until the NSM approves too");
  for (const [name, text] of [["the edit ask", decideEditSql], ["the removal", decideRemovalSql]] as const) {
    assert.equal(
      /\b(?:if|elsif|when)\b[^\n]*v_role\s*(?:=|<>|!=|is distinct from|is not distinct from)\s*'administrator'/.test(text),
      false,
      `${name}: no decider's role closes a two-step ask at the first approval`,
    );
  }
  assert.ok(sqlFunction("phoenix_crm_expire_manager_plan_edit_requests").includes("where r.status in ('pending', 'first_approved')"), "an ask closes with its week at either step");
  assert.ok(asksSql.includes("on public.phoenix_crm_manager_plan_edit_requests (plan_id) where status in ('pending', 'first_approved');"), "one ask open per week, at either step");
  assert.ok(asksSql.includes("(status <> 'first_approved' or (second_approver_hr_id is not null and first_decided_at is not null))"), "an ask waits on a second step only when one was stored");

  // ── 10. The regional, national and product managers plan here too (owner, 2026-10-17) ─────────

  // Production's shape on 17 Oct 2026: PD-0001's region of three under A-12, Ali's own
  // districts beside it (Cairo vacant but live, one vacant and not started), the line's "Others" bucket,
  // and the Anti Infective and CNS lines with their own national sales managers.
  const ped = (seatId: string, overrides: Partial<OrgSeat> & Pick<OrgSeat, "tier" | "path">): OrgSeat =>
    seat({ seatId, lineCode: "pedia", lineName: "Pedia", ...overrides });
  const wNsm = ped("W-PED-NSM", { tier: "NSM", path: ["SEAT-CEO", "W-PED-NSM"], occupantHrId: "A-12" });
  const wRsm = ped("W-PED-RSM", { tier: "RSM", path: [...wNsm.path, "W-PED-RSM"], occupantHrId: "PD-0001" });
  const wAlex = ped("W-PED-DM-ALEX", { tier: "DM", path: [...wRsm.path, "W-PED-DM-ALEX"], occupantHrId: "PD-0040", regionName: "Alex-BHR" });
  const wDelta1 = ped("W-PED-DM-D1", { tier: "DM", path: [...wRsm.path, "W-PED-DM-D1"], occupantHrId: "PD-0050", regionName: "Delta (1)" });
  const wDelta2 = ped("W-PED-DM-D2", { tier: "DM", path: [...wRsm.path, "W-PED-DM-D2"], occupantHrId: "PD-0060", regionName: "Delta (2)" });
  const wGiza = ped("W-PED-DM-GIZA", { tier: "DM", path: [...wNsm.path, "W-PED-DM-GIZA"], occupantHrId: "PD-0070", regionName: "Giza" });
  const wCairo = ped("W-PED-DM-CAIRO", { tier: "DM", path: [...wNsm.path, "W-PED-DM-CAIRO"], occupantHrId: null, regionName: "Cairo" });
  const wDark = ped("W-PED-DM-DARK", { tier: "DM", path: [...wNsm.path, "W-PED-DM-DARK"], occupantHrId: null, regionName: "Not started" });
  const wOthers = ped("W-PED-OTHERS", { tier: "DM", path: [...wNsm.path, "W-PED-OTHERS"], occupantHrId: null, isOtherPseudoDm: true });
  const wAlexRep = ped("W-PED-REP-ALEX", { tier: "REP", path: [...wAlex.path, "W-PED-REP-ALEX"], occupantHrId: "PD-0041" });
  const wCairoRep = ped("W-PED-REP-CAIRO", { tier: "REP", path: [...wCairo.path, "W-PED-REP-CAIRO"], occupantHrId: "PD-0081" });
  const wOthersRep = ped("W-PED-REP-OTHERS", { tier: "REP", path: [...wOthers.path, "W-PED-REP-OTHERS"], occupantHrId: null });
  const wAifNsm = seat({ seatId: "W-AIF-NSM", tier: "NSM", path: ["SEAT-CEO", "W-AIF-NSM"], occupantHrId: "B-900" });
  const wAifDm = seat({ seatId: "W-AIF-DM", tier: "DM", path: [...wAifNsm.path, "W-AIF-DM"], occupantHrId: "B-12", regionName: "Delta (1)" });
  const wAifRep = seat({ seatId: "W-AIF-REP", tier: "REP", path: [...wAifDm.path, "W-AIF-REP"], occupantHrId: "B-7" });
  const wCnsNsm = seat({ seatId: "W-CNS-NSM", tier: "NSM", path: ["SEAT-CEO", "W-CNS-NSM"], occupantHrId: "B-122", lineCode: "cns", lineName: "CNS" });
  const wCnsDm = seat({ seatId: "W-CNS-DM", tier: "DM", path: [...wCnsNsm.path, "W-CNS-DM"], occupantHrId: "B-502", lineCode: "cns", lineName: "CNS" });
  const wide = buildOrgIndex([
    CEO, wNsm, wRsm, wAlex, wDelta1, wDelta2, wGiza, wCairo, wDark, wOthers, wAlexRep, wCairoRep, wOthersRep, wAifNsm, wAifDm, wAifRep, wCnsNsm, wCnsDm,
  ]);
  const liveExceptDark = (entry: OrgSeat) => entry.seatId !== wDark.seatId;

  // The four kinds. A district manager seat comes first, then a national or regional seat, then the
  // product managers' role — A-9, the Marketing Manager, is not one of them.
  const asKind = (hrId: string, productManager = false) => managerPlanWriterOf(wide, hrId, { productManager })?.kind ?? null;
  assert.equal(asKind("PD-0001"), "rsm", "Hafez Shehata plans as the regional sales manager");
  assert.equal(asKind("A-12"), "nsm", "Abdelbaky Merna Abdelbaky as a national sales manager");
  assert.equal(asKind("B-900"), "nsm");
  assert.equal(asKind("B-122"), "nsm", "the CNS national sales manager too");
  assert.equal(asKind("PD-0040"), "dm", "a district manager stays a district manager");
  assert.equal(asKind("PD-0040", true), "dm", "whatever else he holds");
  assert.equal(asKind("B-155", true), "pm", "a product manager plans by the role");
  assert.equal(asKind("B-155"), null, "and nobody plans by a role that is not one of the two");
  assert.equal(asKind("PD-0041"), null, "a rep never plans a manager's week");
  assert.equal(asKind("B-2"), null, "the CEO plans none");
  assert.deepEqual([...PRODUCT_MANAGER_PLAN_ROLES].sort(), ["Group Product Manager", "Product Manager"], "Ragab and Ahmed's two roles, never the Marketing Manager's");
  const pmWriter = managerPlanWriterOf(wide, "B-155", { productManager: true });
  assert.equal(pmWriter?.seat, null, "a product manager's week sits on no seat");
  assert.deepEqual(pmWriter?.lineCodes, ["pedia", "anti_infective"], "and spans his two lines — never CNS");
  assert.deepEqual([...PRODUCT_MANAGER_PLAN_LINES], ["pedia", "anti_infective"]);
  assert.deepEqual(seniorPlanSeats(wide, "B-155"), [], "a product manager holds no regional or national seat, so nothing ever switches his legacy form off");
  assert.equal(managerPlannerTitle("rsm"), "Regional sales manager");
  assert.equal(managerPlannerTitle("pm"), "Product manager", "a planner no longer on the roster falls back to the plain word");
  // 🔴 A product manager is called what his HR record says (owner, 2026-11-01: A-8 read "Product manager").
  const titledRoster = [
    { hrId: personKey("B-155") ?? "", managerHrId: null, jobTitle: "Group Product Manager" },
    { hrId: "B-777", managerHrId: null, jobTitle: "  " },
  ];
  const titled = managerPlanWriterFor({ org: wide, productManagers: titledRoster }, "B-155");
  assert.equal(titled?.kind, "pm");
  assert.equal(managerPlannerTitle("pm", titled?.jobTitle), "Group Product Manager", "the plan board and the Approvals Hub print her HR title");
  assert.equal(managerPlace(null, "pm", titled?.jobTitle), "Group Product Manager", "and so does every picker that places her");
  assert.equal(managerPlace(null, "pm"), "Product manager");
  const ownWriter = managerPlanWriter({ org: wide, hrId: "B-155", plansAsProductManager: true, productManagers: titledRoster });
  assert.equal(ownWriter?.jobTitle, "Group Product Manager", "her own writer, which places her first in her own pick list, carries it too");
  const blankTitle = managerPlanWriterFor({ org: wide, productManagers: titledRoster }, "B-777");
  assert.equal(managerPlannerTitle("pm", blankTitle?.jobTitle), "Product manager", "a blank HR title never prints an empty line");
  assert.equal(managerPlannerTitle("dm", "Group Product Manager"), "District manager", "a seat's title stays the seat's");
  assert.ok(source("src/lib/phoenix-crm/server/manager-plan-writers.ts").includes("manager_hr_id, job_title"), "the roster reads the title off the HR record");
  for (const [file, call] of [
    ["src/lib/phoenix-crm/server/manager-plans.ts", "managerPlannerTitle(writer.kind, writer.jobTitle)"],
    ["src/lib/phoenix-crm/server/manager-plans.ts", "managerPlace(writer.seat, writer.kind, writer.jobTitle)"],
    ["src/lib/phoenix-crm/server/manager-plans.ts", "managerPlace(entry.seat, entry.kind, entry.jobTitle)"],
    ["src/lib/phoenix-crm/server/manager-customers.ts", "managerPlace(entry.seat, entry.kind, entry.jobTitle)"],
    ["src/lib/phoenix-crm/server/manager-plan-report.ts", "managerPlace(entry.seat, entry.kind, entry.jobTitle)"],
    ["src/lib/phoenix-crm/server/manager-plan-hub.ts", "managerPlannerTitle(plan.plannerKind, managerPlanWriterFor(viewer, plan.managerHrId)?.jobTitle)"],
  ] as const) {
    assert.ok(source(file).includes(call), `${file} prints a product manager's HR title: ${call}`);
  }

  // The scope he picks first. A district manager picks none; PD-0001 his three; Ali every district below him,
  // PD-0001's grouped under PD-0001's region; a product manager a line, then its districts or "any rep".
  const scopesOf = (hrId: string, productManager = false, live = liveExceptDark) => {
    const writer = managerPlanWriterOf(wide, hrId, { productManager });
    assert.ok(writer, `${hrId} plans a week`);
    return managerPlanScopes(wide, writer, live);
  };
  assert.deepEqual(scopesOf("PD-0040"), [], "a district manager's scope is his own district");
  const hafezScopes = scopesOf("PD-0001");
  assert.deepEqual(hafezScopes.map((entry) => entry.dmSeatId), [wAlex.seatId, wDelta1.seatId, wDelta2.seatId], "Hafez picks among his three district managers");
  assert.ok(hafezScopes.every((entry) => entry.regionSeatId === null), "his own region is never a group inside his own picker");
  const aliScopes = scopesOf("A-12");
  assert.deepEqual(
    aliScopes.map((entry) => entry.dmSeatId),
    [wAlex.seatId, wCairo.seatId, wDelta1.seatId, wDelta2.seatId, wGiza.seatId],
    "Abdelbaky picks every district below him: the vacant one whose team is live, never one not started, never Others",
  );
  assert.deepEqual(
    aliScopes.filter((entry) => entry.regionSeatId === wRsm.seatId).map((entry) => entry.dmSeatId),
    [wAlex.seatId, wDelta1.seatId, wDelta2.seatId],
    "Hafez's three are grouped under PD-0001's region",
  );
  assert.equal(aliScopes.find((entry) => entry.dmSeatId === wDelta1.seatId)?.regionHrId, personKey("PD-0001"));
  assert.equal(aliScopes.find((entry) => entry.dmSeatId === wCairo.seatId)?.dmHrId, null, "a vacant district names no district manager");
  assert.equal(
    scopesOf("A-12", false, () => true).some((entry) => entry.dmSeatId === wOthers.seatId),
    false,
    "the per-line Others bucket is never a district, live or not",
  );
  const pmScopes = scopesOf("B-155", true);
  assert.deepEqual(
    pmScopes.map((entry) => entry.key),
    [
      `dm:${wAlex.seatId}`, `dm:${wCairo.seatId}`, `dm:${wDelta1.seatId}`, `dm:${wDelta2.seatId}`, `dm:${wGiza.seatId}`, "line:pedia",
      `dm:${wAifDm.seatId}`, "line:anti_infective",
    ],
    "a product manager picks Pedia or Anti Infective, then its district managers or any rep in the line",
  );
  assert.equal(pmScopes.some((entry) => entry.lineCode === "cns"), false, "never CNS");
  assert.deepEqual(
    managerScopeTerritories(wide, { dmSeatId: null, lineCode: "pedia" }, "B-155").map((entry) => entry.seatId),
    [wAlexRep.seatId, wCairoRep.seatId],
    "any rep in the line: every Pedia territory, a vacant district's included, never one under Others",
  );
  assert.deepEqual(managerScopeTerritories(wide, { dmSeatId: wCairo.seatId, lineCode: "pedia" }, "A-12").map((entry) => entry.seatId), [wCairoRep.seatId]);

  // A half-day carries the scope it was planned in, checked against who plans it; Admin carries none.
  const scoped = parseManagerSlotDraft({
    date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: wAlexRep.seatId, customers: [{ customerId: UUID_A }], scopeDmSeatId: wAlex.seatId, scopeLineCode: "pedia",
  });
  assert.ok(scoped.ok && scoped.value.scopeDmSeatId === wAlex.seatId && scoped.value.scopeLineCode === "pedia", "a with-a-rep half-day keeps its district manager");
  const office = parseManagerSlotDraft({ date: "2026-10-17", half: "PM", kind: "admin", activityType: "office", scopeDmSeatId: wAlex.seatId, scopeLineCode: "pedia" });
  assert.ok(office.ok && office.value.activityType === "office" && office.value.scopeDmSeatId === null, "Office is an Admin half-day, and Admin carries no scope");
  assert.equal(parseManagerSlotDraft({ date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: wAlexRep.seatId, customers: [{ customerId: UUID_A }], scopeDmSeatId: wAlex.seatId }).ok, false, "a district manager's seat always names its line");
  const officeHalf = { kind: "admin" as const, activityType: "office" as const, scopeDmSeatId: null, scopeLineCode: null };
  assert.match(managerSlotScopeError("dm", officeHalf, []) ?? "", /Office is not one of a district manager's half-days/, "Office is refused a district manager");
  for (const kind of ["rsm", "nsm", "pm"] as const) assert.equal(managerSlotScopeError(kind, officeHalf, []), null, `Office is a ${kind} planner's`);
  const withRepHalf = (scopeDmSeatId: string | null, scopeLineCode: string | null) => ({ kind: "with_rep" as const, activityType: null, scopeDmSeatId, scopeLineCode });
  assert.match(managerSlotScopeError("dm", withRepHalf(wAlex.seatId, "pedia"), []) ?? "", /your own district/, "a district manager's half-day names no other district");
  assert.match(managerSlotScopeError("rsm", withRepHalf(null, null), hafezScopes) ?? "", /Choose the district manager first/);
  assert.equal(managerSlotScopeError("rsm", withRepHalf(wDelta1.seatId, "pedia"), hafezScopes), null, "Hafez plans in his own region");
  assert.match(managerSlotScopeError("rsm", withRepHalf(wGiza.seatId, "pedia"), hafezScopes) ?? "", /Choose one of the district managers shown/, "and never in Abdelbaky's Giza");
  assert.equal(managerSlotScopeError("pm", withRepHalf(null, "pedia"), pmScopes), null, "a product manager may skip the district manager");
  assert.ok(managerSlotScopeError("pm", withRepHalf(null, "cns"), pmScopes), "but never into CNS");
  assert.equal(managerAdminActivities("dm").some((entry) => entry.key === "office"), false, "a district manager's board offers no Office");
  for (const kind of ["rsm", "nsm", "pm"] as const) assert.equal(managerAdminActivities(kind)[0]?.key, "office", `the ${kind} board offers Office first`);

  // "As today, HR auto acknowledge": his own manager, then the CEO; one step when that manager IS the CEO.
  assert.equal(ceoHrIdOf(wide), personKey("B-2"));
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "PD-0001", managerHrId: "A-12", ceoHrId: "B-2" }), { firstHrId: personKey("A-12"), secondHrId: personKey("B-2") }, "Hafez → Abdelbaky → the CEO");
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "B-900", managerHrId: "B-2", ceoHrId: "B-2" }), { firstHrId: personKey("B-2"), secondHrId: null }, "a national sales manager → the CEO, in one step");
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "B-156", managerHrId: "B-155", ceoHrId: "B-2" }), { firstHrId: personKey("B-155"), secondHrId: personKey("B-2") }, "Ahmed → Ragab → the CEO");
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "B-155", managerHrId: "B-150", ceoHrId: "B-2" }), { firstHrId: personKey("B-150"), secondHrId: personKey("B-2") }, "Ragab → Hossam → the CEO");
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "B-155", managerHrId: null, ceoHrId: "B-2" }), { firstHrId: personKey("B-2"), secondHrId: null }, "no manager on record → the CEO alone");
  assert.deepEqual(legacyStyleApprovers({ plannerHrId: "B-155", managerHrId: "b-155", ceoHrId: "B-2" }), { firstHrId: personKey("B-2"), secondHrId: null }, "never his own approver");
  const writers = source("src/lib/phoenix-crm/server/manager-plan-writers.ts");
  const approversFor = functionBody(writers, "export async function managerApproversFor(");
  assert.match(approversFor, /if \(writer\.kind === "dm" && writer\.seat\) \{\s*const approvers = managerPlanApprovers\(org, writer\.seat\.seatId\);/, "a district manager keeps his seat chain");
  assert.match(approversFor, /return legacyStyleApprovers\(\{ plannerHrId: writer\.hrId, managerHrId: await managerOfRecord\(writer\.hrId\), ceoHrId: ceoHrIdOf\(org\) \}\);/, "everyone else goes where the legacy plan goes");
  assert.match(
    functionBody(writers, "async function managerOfRecord("),
    /const present = rows\.length > 0 && !rows\.some\(/,
    "a manager of record who has left, or who has no employees row at all, is skipped and the week goes on to the CEO",
  );
  assert.match(functionBody(writers, "async function readRoleRoster("), /byPerson\.get\(hrId\)/, "two spellings of one product or training manager's id plan once");
  assert.match(writers, /Date\.now\(\) - lastGood\.readAt <= LAST_GOOD_ROSTER_MAX_AGE_MS \? lastGood\.roster : null/, "the last good roster stands in for a short failure only, never for ever");
  for (const [name, text] of [
    ["the week", functionBody(plans, "export async function transitionManagerPlan(")],
    ["the edit ask", functionBody(plans, "export async function raiseManagerPlanEdit(")],
    ["the removal", functionBody(source("src/lib/phoenix-crm/server/manager-customers.ts"), "export async function requestManagerCustomerRemoval(")],
  ] as const) {
    assert.ok(text.includes("managerApproversFor(viewer.org, writer)") || text.includes("managerApproversFor(viewer.org, writer),"), `${name} asks the one approver rule`);
  }

  // The database: the kind defaults to a district manager's, a seat is required unless a product manager,
  // Office is refused a district manager, and HR acknowledges every approved week but a district manager's.
  const widerSql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261017213000_phoenix_crm_manager_plan_wider_writers.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.ok(widerSql.includes("add column if not exists planner_kind text not null default 'dm',"), "every week so far reads as a district manager's");
  assert.ok(widerSql.includes("check (planner_kind in ('dm', 'rsm', 'nsm', 'pm'))"));
  assert.ok(widerSql.includes("check (planner_kind = 'pm' or manager_seat_id is not null)"), "a seat is required unless a product manager");
  assert.ok(widerSql.includes("and (hr_acknowledged_at is null or planner_kind <> 'dm')"), "the table itself refuses an HR acknowledgement on a district manager's week");
  assert.match(widerSql, /if v_activity = 'office' and v_planner = 'dm' then\s*raise exception 'phoenix_crm:manager_plan_bad_kind';/, "the save refuses Office for a district manager");
  assert.ok(widerSql.includes("if v_action = 'approve' and v_plan.status = 'approved' and v_plan.planner_kind <> 'dm' then"), "the closing approval of any other week is acknowledged by HR");
  assert.ok(widerSql.includes("values (v_plan.id, 'hr_acknowledged', v_hr_ack, 'system', v_plan.status, v_plan.status, v_plan.version);"), "and the tracker reads that acknowledgement as an event");
  for (const fn of ["phoenix_crm_save_manager_plan_slot", "phoenix_crm_manager_plan_transition"]) {
    const at = widerSql.indexOf(`create or replace function public.${fn}(p jsonb)`);
    assert.ok(at >= 0, `${fn} is replaced`);
    assert.match(widerSql.slice(at, at + 200), /security definer/, `${fn} stays SECURITY DEFINER`);
    assert.ok(widerSql.includes(`revoke execute on function public.${fn}(jsonb) from public, anon, authenticated;`), `${fn} stays revoked from the browser roles`);
    assert.ok(widerSql.includes(`grant execute on function public.${fn}(jsonb) to service_role;`), `${fn} stays the service role's`);
  }
  assert.equal(/grant [^;]* to (anon|authenticated)\b/i.test(widerSql), false, "nothing is granted to a browser role");
  const hubSource = source("src/lib/phoenix-crm/server/manager-plan-hub.ts");
  assert.match(hubSource, /if \(plan\.plannerKind !== "dm"\) \{\s*steps\.push\(\{\s*label: "HR acknowledgement",\s*who: "HR, automatically",/, "the tracker shows HR's step on every week but a district manager's");

  // Who reads whom: Ali reads PD-0001's week; a product manager's week is read by the manager on his record.
  assert.equal(readsManagerPlanOf(abdelbaky, "PD-0001"), true, "Abdelbaky reads the regional manager's week below him");
  assert.equal(readsManagerPlanOf(hafez, "A-12"), false, "and never the other way up");
  const roster = [{ hrId: personKey("B-155"), managerHrId: personKey("B-150") }, { hrId: personKey("B-156"), managerHrId: personKey("B-155") }];
  const asPlanner = (hrId: string, role: string, plansAsProductManager: boolean) =>
    ({ ...viewerFor(hrId, role, { canCreate: false }), plansAsProductManager, productManagers: roster }) as unknown as PhoenixCrmViewer;
  const ahmed = asPlanner("B-156", "Product Manager", true);
  const ragab = asPlanner("B-155", "Group Product Manager", true);
  const hossam = asPlanner("B-150", "Marketing Manager", false);
  assert.equal(assertManagerPlanWriter(ahmed).kind, "pm", "Ahmed plans his own week");
  assert.equal(managerPlanReach(ahmed)?.canWrite, true, "with read alone");
  assert.equal(readsManagerPlanOf(ragab, "B-156"), true, "Ragab reads Ahmed's week");
  assert.equal(readsManagerPlanOf(ahmed, "B-155"), false, "Ahmed never reads Ragab's");
  assert.equal(readsManagerPlanOf(hossam, "B-155"), true, "Hossam reads Ragab's");
  assert.equal(managerPlanReach(hossam)?.canWrite, false, "and plans none of his own");
  assert.throws(() => assertManagerPlanWriter(hossam), /Only a district, regional, national or product manager, or the Training Manager, plans/);
  assert.equal(managerPlanDeciderRole(ceo, { stage: "second", firstApproverHrId: "A-12", secondApproverHrId: personKey("B-2"), isTest: false }), "second", "the CEO decides the step stored on the week, with read alone");
  assert.match(
    functionBody(source("src/lib/phoenix-crm/server/manager-plan-reach.ts"), "export function assertManagerPlanWriter("),
    /if \(writer\.kind === "dm" && !viewer\.canCreate\) throw forbiddenError\(/,
    "a district manager still needs create; the other kinds plan by their seat or role",
  );

  // The Team tab's choices: himself first when he plans too, then everyone he reads; none with nobody to choose.
  const nsmChoices = managerPlanChoices(nsm, managerPlanReach(nsm) ?? { mode: "own", managers: [] });
  assert.equal(nsmChoices?.[0]?.hrId, personKey("B-900"), "an NSM who plans sees his own week first");
  assert.equal(nsmChoices?.[0]?.kind, "nsm");
  assert.deepEqual(nsmChoices?.slice(1).map((entry) => entry.hrId).sort(), [personKey("B-1"), personKey("B-12"), personKey("B-76")].sort(), "then the district managers below him");
  assert.equal(managerPlanChoices(dm, managerPlanReach(dm) ?? { mode: "own", managers: [] }), null, "a district manager with nobody below has nothing to choose");
  const ceoChoices = managerPlanChoices(ceo, managerPlanReach(ceo) ?? { mode: "pick", managers: [] });
  assert.ok(ceoChoices && ceoChoices.length > 0 && ceoChoices.every((entry) => entry.hrId !== personKey("B-2")), "the CEO picks among everyone, never himself");
  for (const file of ["src/lib/phoenix-crm/server/manager-plan-report.ts", "src/lib/phoenix-crm/server/manager-customers.ts"]) {
    assert.match(source(file), /managerPlanChoices\(viewer, /, `${file} lists its managers through the one rule`);
  }

  // The switch: a regional or national seat switches with the first live team below it; a product
  // manager never does, and plans here beside his legacy form.
  const weekHere = functionBody(switchSource, "export async function plansManagerWeekHere(");
  assert.match(weekHere, /if \(isSeatlessPlannerKind\(writer\.kind\)\) return true;\s*return dmPlansInPhoenixCrm\(/, "a product manager's and the Training Manager's board always opens; everyone else's with the switch");
  assert.match(
    functionBody(switchSource, "async function seniorPlansInPhoenixCrm("),
    /seats\.some\(\(seat\) => seatHasLiveTeamBelow\(org\.seats, seat\.seatId, live\)\)/,
    "a live team below the seat switches it",
  );
  assert.match(
    source("src/lib/phoenix-crm/live-team-rules.ts"),
    /liveSeatId !== seatId && seats\.get\(liveSeatId\)\?\.path\.includes\(seatId\)/,
    "…through the one shared rule: a team BELOW the seat, never the seat's own",
  );

  // Attendance: a switched regional or national manager is judged by the Office half-days of the new
  // plan; a product manager still by the legacy form he still files.
  const officeDays = source("src/lib/attendance/plan-office-days.ts");
  assert.match(officeDays, /statuses: \["approved"\],/, "only an approved week sets an office day");
  assert.match(officeDays, /if \(halfDay\.plannerKind !== "rsm" && halfDay\.plannerKind !== "nsm"\) continue;/, "the new plan is read for the switched seat holders alone");
  // Each half is one WEEKLY entry; the resolver (plan-office-resolution.ts) makes any Office half of
  // the governing plan an office day, and names the half when only one is Office (owner, 2026-10-19);
  // a Meeting half beside an Office half counts as office too, so it is read as well.
  assert.match(
    officeDays,
    /addEntry\(hrId, halfDay\.date, \{\s*kind: "weekly",\s*isOffice: halfDay\.kind === "admin" && halfDay\.activityType === "office",\s*isMeeting: halfDay\.kind === "admin" && halfDay\.activityType === "meeting",\s*slot: halfDay\.half === "AM" \? "am" : "pm",\s*\}\);/,
    "a manager's Phoenix CRM half-day is read as a weekly plan entry for its own half",
  );
  assert.equal(managerHalfLegacyType("admin", "office"), "Office", "every calendar reads an Office half-day as the legacy Office");

  // The report: a product manager stands with a rep in the visit's own product manager slot.
  assert.equal(countsAsPlannersVisitWithRep({ kind: "product_manager", managerHrId: null, seniorHrId: null, productManagerHrId: "b-155" }, "B-155"), true, "the rep's visit naming the product manager counts for him");
  assert.equal(countsAsPlannersVisitWithRep({ kind: "chain", managerHrId: "PD-0001", seniorHrId: null, productManagerHrId: "b-155" }, "B-155"), true, "and so does a chain visit that names him");
  assert.equal(countsAsPlannersVisitWithRep({ kind: "single", managerHrId: null, seniorHrId: null, productManagerHrId: "b-155" }, "B-155"), false, "a visit of a kind that cannot carry a product manager does not count for him");
  assert.equal(countsAsPlannersVisitWithRep({ kind: "single", managerHrId: "B-155", seniorHrId: null, productManagerHrId: null }, "B-155"), false, "a single visit in the manager slot is still no double visit");
  assert.equal(countsAsPlannersVisitWithRep({ kind: "double", managerHrId: "PD-0001", seniorHrId: null, productManagerHrId: null }, "PD-0001"), true);
  assert.match(source("src/lib/phoenix-crm/server/manager-plan-report.ts"), /readBy\("product_manager_hr_id", part\),/, "the report reads that slot");

  // The Hub: the District Manager tab carries district managers' weeks only; Company Plans the others'.
  assert.ok(hub.includes('fetchCrmManagerPlanRequestItems(access, null, "dm")'), "the district managers' feed");
  assert.ok(hub.includes('fetchCrmManagerPlanRequestItems(access, null, "others")'), "the regional, national and product managers' weeks on Company Plans");
  assert.ok(hub.includes('(row.plannerKind === "dm") === (kinds === "dm")'), "split by the week's own kind");

  // The routes: every writer reaches them with read — the writer rule decides, never the create grant.
  const routeFiles = filesUnder("app/api/phoenix-crm/manager-plans").filter((file) => file.endsWith("/route.ts"));
  // The seventeenth: the marks on each doctor he plans with, a GET (owner, 2026-10-23). The eighteenth: the week's conversation, a GET and a POST (owner, 2026-11-01).
  // The nineteenth: "Show visit times" on each customer he plans with, a GET (owner, 2026-11-05). The twentieth: the
  // week as Excel, a GET with two doors — the board's and the Approvals Hub's (owner, 2026-11-09, the premium pass).
  // The twenty-first to the twenty-third: Managers' plans, a GET, and the Conflict Request and its answer, two POSTs
  // (owner, 2026-12-13, A-9's "Plan alignment").
  assert.equal(routeFiles.length, 23, "the twenty-three manager-plan routes");
  for (const file of routeFiles) {
    const text = source(file);
    assert.match(text, /assertPermission\(access, "phoenix_crm", "read"\)/, `${file} asks read`);
    assert.equal(/assertPermission\(access, "phoenix_crm", "(create|approve|update)"\)/.test(text), false, `${file} never asks a grant only a district manager holds`);
  }
  const registry = source("src/lib/security/access-registry.ts").split("\n").filter((line) => line.includes('pattern: "/api/phoenix-crm/manager-plans'));
  assert.equal(registry.length, 29, "twenty-nine declarations across the twenty-three routes");
  for (const line of registry) assert.ok(line.includes('permission: { resource: "phoenix_crm", action: "read" }'), `declared on read: ${line.trim().slice(0, 120)}`);

  // 🔴 `read` at the door makes the SERVICE the gate: a Medical Rep holds `read` too. So each of the ten
  // mutating POSTs names the function it ends in, and that function holds the writer check or the stored
  // approver's. A new manager-plan POST with no row here fails — it cannot copy the `read` door without
  // declaring the gate behind it (the registry's own permission audit cannot tell the two apart).
  const writerGate = /assertManagerPlanWriter\(viewer\)/;
  const dayAsksFile = "src/lib/phoenix-crm/server/manager-single-visit-days.ts";
  const plansFile = "src/lib/phoenix-crm/server/manager-plans.ts";
  const customersFile = "src/lib/phoenix-crm/server/manager-customers.ts";
  const sharingFile = "src/lib/phoenix-crm/server/manager-plan-sharing.ts";
  // One function serves the send AND the decision, so each of those rows is held to ITS OWN branch, and
  // the check must stand before that branch's write — not merely somewhere in the function.
  const gates: Array<{ route: string; service: string; file: string; gate: RegExp[]; branch?: [string, string] }> = [
    { route: "/api/phoenix-crm/manager-plans", service: "saveManagerPlanSlot", file: plansFile, gate: [writerGate] },
    {
      route: "/api/phoenix-crm/manager-plans/submit",
      service: "transitionManagerPlan",
      file: plansFile,
      gate: [writerGate],
      branch: ['if (action === "submit") {', "callPhoenixCrm"],
    },
    {
      route: "/api/phoenix-crm/manager-plans/decide",
      service: "transitionManagerPlan",
      file: plansFile,
      gate: [/managerPlanDeciderRole\(viewer/],
      branch: ["const hasSecond", "callPhoenixCrm"],
    },
    { route: "/api/phoenix-crm/manager-plans/edit-requests", service: "raiseManagerPlanEdit", file: plansFile, gate: [writerGate] },
    { route: "/api/phoenix-crm/manager-plans/edit-requests/decide", service: "decideManagerPlanEdit", file: plansFile, gate: [/managerAskDeciderRole\(viewer/] },
    { route: "/api/phoenix-crm/manager-plans/customers", service: "addManagerCustomer", file: customersFile, gate: [writerGate] },
    { route: "/api/phoenix-crm/manager-plans/customers/match", service: "matchManagerCustomer", file: customersFile, gate: [writerGate] },
    { route: "/api/phoenix-crm/manager-plans/customers/locate", service: "locateManagerCustomer", file: customersFile, gate: [writerGate] },
    { route: "/api/phoenix-crm/manager-plans/customers/removal", service: "requestManagerCustomerRemoval", file: customersFile, gate: [writerGate] },
    { route: "/api/phoenix-crm/manager-plans/customers/removal/decide", service: "decideManagerCustomerRemoval", file: customersFile, gate: [/managerAskDeciderRole\(viewer/] },
    { route: "/api/phoenix-crm/manager-plans/visits", service: "logManagerVisit", file: "src/lib/phoenix-crm/server/manager-visits.ts", gate: [writerGate] },
    // His ask for a second or third day of single visits (owner, 2026-10-20).
    { route: "/api/phoenix-crm/manager-plans/single-visit-days", service: "askSingleVisitDay", file: dayAsksFile, gate: [writerGate, /writer\.kind !== "dm"/] },
    { route: "/api/phoenix-crm/manager-plans/single-visit-days/decide", service: "decideSingleVisitDay", file: dayAsksFile, gate: [/managerAskDeciderRole\(viewer/] },
    // The week's conversation (owner, 2026-11-01): whoever opens that week in the Approvals Hub, nobody else.
    { route: "/api/phoenix-crm/manager-plans/conversation", service: "postManagerPlanConversation", file: "src/lib/phoenix-crm/server/manager-plan-conversation.ts", gate: [/openConversationWeek\(viewer/] },
    // The Conflict Request (owner, 2026-12-13): only a planner of the circle sends one; only its two people touch it after.
    { route: "/api/phoenix-crm/manager-plans/conflicts", service: "raiseManagerPlanConflict", file: sharingFile, gate: [/sharedPlansViewer\(viewer\)/, /access !== "planner"/] },
    { route: "/api/phoenix-crm/manager-plans/conflicts/answer", service: "answerManagerPlanConflict", file: sharingFile, gate: [/row\.toHrId !== me && row\.fromHrId !== me/, /row\.toHrId !== me\) throw forbiddenError/] },
  ];
  const registeredPosts = accessRegistry
    .filter((entry) => entry.pattern.startsWith("/api/phoenix-crm/manager-plans") && entry.methods.includes("POST"))
    .map((entry) => entry.pattern)
    .sort();
  assert.deepEqual(registeredPosts, gates.map((row) => row.route).sort(), "every manager-plan POST declares the service gate behind its read door");
  for (const { route, service, file, gate, branch } of gates) {
    assert.ok(source(`app${route}/route.ts`).includes(`await ${service}(viewer`), `POST ${route} ends in ${service}`);
    const whole = functionBody(source(file), `export async function ${service}(`);
    let body = whole;
    if (branch) {
      const start = whole.indexOf(branch[0]);
      assert.ok(start >= 0, `${service} (POST ${route}) still opens its branch with ${branch[0]}`);
      const end = whole.indexOf(branch[1], start + branch[0].length);
      assert.ok(end > start, `${service} (POST ${route}) still writes through ${branch[1]} inside that branch`);
      body = whole.slice(start, end);
    }
    for (const check of gate) assert.match(body, check, `${service} (POST ${route}) holds its writer or approver check before its write`);
  }

  // The board: the scope picker, the half-day override, and the HR line on a non-district manager's send.
  assert.match(board, /function ScopePicker\(/, "the board picks the district manager first");
  assert.match(board, /const word = byRegion \? "region" : "district manager";[\s\S]*\{`Another \$\{word\} for this half`\}/, "once per day, a half on request");
  assert.match(board, /Once it is approved, HR acknowledges it automatically\./, "the send step names HR's automatic acknowledgement");

  // ── A district manager's single visits: one day a week, two half-days (owner, 2026-10-19) ─────

  assert.equal(DM_SINGLE_VISIT_HALF_DAYS_MAX, 2, "one full day of single visits a week is two half-days");
  const twoUsed = new Set([singleVisitHalfKey("2026-10-24", "AM"), singleVisitHalfKey("2026-10-26", "PM")]);
  assert.equal(dmSingleVisitCapError(new Set(), singleVisitHalfKey("2026-10-24", "AM"), "plan"), null, "an empty week takes one");
  assert.equal(dmSingleVisitCapError(new Set([...twoUsed].slice(0, 1)), singleVisitHalfKey("2026-10-26", "PM"), "plan"), null, "the second half-day still fits, on another date too");
  assert.match(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-29", "AM"), "plan") ?? "", /two half-days/, "the third half-day is refused");
  assert.match(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-24", "PM"), "plan") ?? "", /one day of single visits/, "the other half of a date already used still counts as a new half-day");
  assert.match(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-27", "PM"), "visit") ?? "", /cannot be logged/, "a visit that opens a third half-day is refused");
  assert.equal(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-26", "PM"), "visit"), null, "a half-day the week already spends on single visits is no new one");
  assert.equal(singleVisitHalfOfHour(11), "AM", "before noon is the morning");
  assert.equal(singleVisitHalfOfHour(12), "PM", "from noon is the afternoon");
  // A visit logged after midnight is filed on the day before (the 2-hour visit-day cutoff), so it is that
  // day's evening — read as a morning it opened a phantom half-day and hid the button (owner, 2026-10-20).
  assert.equal(singleVisitHalfOfHour(0), "PM", "00:08 belongs to the previous day's afternoon, never its morning");
  assert.equal(singleVisitHalfOfHour(1), "PM", "01:59 too");
  assert.equal(singleVisitHalfOfHour(2), "AM", "from the cutoff on, the new day's morning");
  assert.equal(/\b(he|his|him|doctors?|accounts?)\b/i.test(dmSingleVisitCapError(twoUsed, "x|AM", "plan") ?? ""), false, "the words say you and customers, never he or doctors");

  const capSource = source("src/lib/phoenix-crm/server/manager-single-visit-cap.ts");
  assert.match(functionBody(source("src/lib/phoenix-crm/server/manager-plans.ts"), "export async function saveManagerPlanSlot("), /draft\.kind === "single_visit" && own\) \{\s*await assertSingleVisitPlanFits\(/, "a district manager's plan save asks the limit");
  assert.match(functionBody(source("src/lib/phoenix-crm/server/manager-visits.ts"), "export async function logManagerVisit("), /slotId === null && writer\.kind === "dm"\) \{\s*await assertSingleVisitLogFits\(/, "an unplanned visit he logs asks the limit");
  assert.match(capSource, /\.from\("phoenix_crm_manager_visits"\)[\s\S]*singleVisitHalfOfHour\(cairoHourOf\(visit\.created_at\)\)/, "the visits he logged count, an unplanned one by the Cairo half it was logged in");
  assert.match(capSource, /slot\.kind === "single_visit"\) used\.add/, "the single-visit half-days of his plan count");

  // His two screens show the count the save and the log refuse by — the plan's halves AND the logged
  // visits' — never the plan alone, which said "1 of 2" while the save refused (owner, 2026-10-19).
  assert.equal(
    dmSingleVisitLimitLine(1),
    "One day of single visits a week needs no approval, which is two half-days. This week holds 1 of 2. A second or third day needs your managers' approval first.",
  );
  assert.equal(
    dmSingleVisitLimitLine(2, 1),
    "One day of single visits a week needs no approval, which is two half-days. This week holds 2 of 2. 1 more day is approved by your managers.",
  );
  assert.match(dmSingleVisitLimitLine(2, 2), /2 more days are approved by your managers\.$/);
  assert.match(functionBody(capSource, "export async function loadSingleVisitHalvesUsed("), /plannedSingleVisitHalves\([\s\S]*loadLoggedSingleVisitHalves\(input\)/, "the limit counts through the two functions the screens read");
  assert.match(
    functionBody(source("src/lib/phoenix-crm/server/manager-plans.ts"), "async function buildBoard("),
    /writer\.kind === "dm" \? loadLoggedSingleVisitHalves\(\{ managerHrId, weekStart, isTest \}\)[\s\S]*view\.singleVisitHalvesUsed = loggedSingleVisitHalves \? freeSingleVisitHalves\(new Set\(\[\.\.\.plannedSingleVisitHalves\(slots\), \.\.\.loggedSingleVisitHalves\]\), approvedDates\)\.size : null;/,
    "the board's count is the plan's single-visit halves together with the visits he has logged, less his approved dates",
  );
  const planBoard = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(planBoard, /dmSingleVisitLimitLine\(view\.singleVisitHalvesUsed, view\.singleVisitDaysApproved\?\.length \?\? 0\)/, "the board shows the server's count");
  assert.equal(/entry\.kind === "single_visit"\)\.length/.test(planBoard), false, "the board never counts the plan's halves alone");
  assert.match(
    functionBody(source("src/lib/phoenix-crm/server/manager-visits.ts"), "export async function loadManagerToday("),
    /writer\.kind === "dm" \? loadSingleVisitAllowance\(\{ managerHrId: viewer\.hrId, weekStart, date: day, isTest \}\) : Promise\.resolve\(null\)/,
    "My single visits reads a district manager's allowance, and nobody else's",
  );
  assert.match(capSource, /unplannedFitsNow: dmSingleVisitCapError\(used, singleVisitHalfKey\(input\.date, halfNow\(\)\), "visit", approvedDates\) === null/, "whether an unplanned visit fits now is the log's own test");
  const singleVisitsScreen = source("src/components/phoenix-crm/manager-single-visits.tsx");
  assert.match(singleVisitsScreen, /dmSingleVisitLimitLine\(view\.singleVisitLimit\.used, view\.singleVisitLimit\.approvedDays\)/, "My single visits shows the count before he finds a customer");
  assert.match(singleVisitsScreen, /logging \|\| phoneOnly \? null : view\.singleVisitLimit\?\.unplannedFitsNow === false \? \(/, "a full week offers no unplanned log to be refused after the form");
  assert.match(singleVisitsScreen, /<CrmNote tone="warn">\s*Log an unplanned customer is closed for now/, "and says so where the button would be, so it never reads as a missing button (owner, 2026-10-20)");

  // ── A save whose answer was lost (production, 24 Oct 2026, Osama PD-0012) ───────────────────────
  //
  // His phone's connection dropped the answers of two saves that had LANDED, so the board kept the old
  // version and the next save was refused as "changed on another screen" — raised against his own save.

  // The order of the saves is `runPlanSave`, run below; here, what the board hands it.
  const saveFlow = functionBody(planBoard, "  function saveWaiting(");
  assert.match(planBoard, /const MAY_HAVE_SAVED = new Set\(\["offline", "failed", "internal_error", "statement_timeout"\]\);/, "the answers a landed save can get, the rep board's own list");
  assert.match(saveFlow, /mayHaveLanded: \(error\) => MAY_HAVE_SAVED\.has\(errorCodeOf\(error\) \?\? ""\)/, "a save that may have landed leaves the week's version unknown");
  assert.match(saveFlow, /savesNothing\(waitingDate, waitingHalf, waiting, savedSlot,/, "a half-day the lost save already wrote is not sent again");
  const sendFlow = functionBody(planBoard, "function SendStep(");
  assert.match(
    sendFlow,
    /const current = latestPlan\(\) \?\? plan;[\s\S]*?\{ planId: current\.planId, version: current\.version, test \}/,
    "Send carries the week as the save it just made left it, never the version drawn before that save",
  );
  assert.equal(/\{ planId: plan\.planId, version: plan\.version, test \}/.test(sendFlow), false, "never the stale one");

  // ── Next never walks past a half-day that is not saved (production, 1 Nov 2026, A-8) ────
  //
  // No save of her Wednesday ever reached the server: Next walked on from a half-day still missing something,
  // and she met the day on Send with nothing planned.

  const wednesday = { dayText: "Wed 4 Nov", half: "AM" as const };
  assert.deepEqual(
    managerNextHold({ ...wednesday, problem: "tick at least one of the district manager's areas", chosenScopeName: "Hafez Shehata", dayHasAPlan: true }),
    {
      once: false,
      message: "Wed 4 Nov AM is not saved yet: tick at least one of the district manager's areas. Finish it, or press Clear this half-day to leave it empty.",
    },
    "a half-day missing something stops Next every time, and says what is missing",
  );
  const onlyTheManager = managerNextHold({ ...wednesday, problem: null, chosenScopeName: "Hafez Shehata", dayHasAPlan: false });
  assert.equal(onlyTheManager?.once, true, "a day with only its district manager chosen stops Next once, since a half-day may go empty");
  assert.match(onlyTheManager?.message ?? "", /You chose Hafez Shehata for Wed 4 Nov, but not what you do\. Nothing of this day is saved yet\./, "and says nothing of the day is saved");
  assert.equal(managerNextHold({ ...wednesday, problem: null, chosenScopeName: "Hafez Shehata", dayHasAPlan: true }), null, "the other half holds a plan: this half may go empty");
  assert.equal(managerNextHold({ ...wednesday, problem: null, chosenScopeName: null, dayHasAPlan: false }), null, "a day he chose nothing on walks on");

  const nextFlow = functionBody(planBoard, "  function goNext(");
  assert.ok(nextFlow.includes("const hold = nextHold();"), "Next asks what stops it");
  assert.match(nextFlow, /if \(hold && !\(hold\.once && nextWarnedDay === day\.date\)\) \{\s*setNextHeldAt\(key\);/, "and stays on the half-day");
  assert.ok(
    nextFlow.indexOf("const hold = nextHold();") < nextFlow.indexOf("const halfIndex = day.halves.indexOf(currentHalf);"),
    "before it walks anywhere",
  );
  assert.ok(nextFlow.includes("void saveWaiting();"), "a half-day that can be saved goes as he presses, and a failed save is tried again");
  assert.match(functionBody(planBoard, "function HalfStep("), /nextHoldMessage \? <CrmNote tone="warn">\{nextHoldMessage\}<\/CrmNote> : null/, "the reason is on the page, right above the button");

  // The count itself moved into `managerSendTally` (2026-11-09, the premium pass), so the Send step and the week at a
  // glance read one module: the board hands it each typed half's kind and problem, the lib decides.
  assert.match(sendFlow, /return waiting \? \{ kind: waiting\.kind, problem: problemOf\(waiting\) \} : null;/, "Send hands the count each typed half's problem");
  assert.match(
    source("src/lib/phoenix-crm/manager-week-glance.ts"),
    /if \(waiting\) return waiting\.kind !== null && !waiting\.problem;/,
    "Send counts a half-day still missing something as not planned",
  );
  assert.match(sendFlow, /problem \? `Not saved: \$\{problem\}`/, "and names what is missing on its row");
  assert.match(sendFlow, /onClick=\{\(\) => onOpenHalf\(day\.date, half\)\}/, "with the way back to it");
  assert.match(sendFlow, /disabled=\{waitingProblems\.length > 0 \|\|/, "and nothing is sent until it is finished or cleared");
  assert.match(functionBody(planBoard, "  async function chooseWeek("), /if \(next === view\?\.weekStart\) \{\s*weekAsked\.current = null;\s*setStep\(2\);\s*return;\s*\}/, "pressing the week on screen drops nothing he chose");

  // The saves themselves: how they run is `managerPlanSaveRunTests`; the board's part is the timer, the refs and the limits.
  assert.match(saveFlow, /again: \(\) => setSaveNudge\(/, "a timer that fired during a save is armed again");
  assert.match(planBoard, /PLAN_AUTOSAVE_DELAY_MS\);\s*return \(\) => window\.clearTimeout\(timer\);\s*\}, \[drafts, saveNudge\]\);/, "the timer listens for that");
  assert.match(planBoard, /const weekRef = useRef<string \| null>\(null\);\s*useEffect\(\(\) => \{\s*weekRef\.current = week;\s*\}, \[week\]\);/, "the week he picked is kept for a save that finishes after it");
  assert.match(saveFlow, /if \(fits\.isTheWeek\) viewRef\.current = answer;\s*if \(fits\.draw\) board\.replace\(answer\);\s*else board\.reload\(\);/, "every answer, the read before a save too, takes the screen by the one rule");
  assert.match(planBoard, /expectedVersion: held\?\.plan\?\.version \?\? null, scope:/, "a half-day carries its own week's version");
  assert.equal(/crmPost<|crmGet</.test(saveFlow), false, "🔴 no request of a save goes without a time limit, or Send waits behind it for ever");
  assert.equal(saveFlow.split("VISIT_SAVE_TIMEOUT_MS").length - 1, 3, "the read, the save and the flush, each with its limit");
  const weekFlow = functionBody(planBoard, "  async function chooseWeek(");
  assert.ok(weekFlow.indexOf("await saveWaiting({ wait: true })") > 0 && weekFlow.indexOf("!saved || Object.keys(draftsRef.current).length > 0) return;") < weekFlow.indexOf("setDrafts({})"), "🔴 the other week opens, and the half-days go, only once they are saved");
  await managerPlanSaveRunTests();
  // Send pressed while an autosave is on its way waits for it; it is never read as a failed save.
  assert.match(sendFlow, /!\(await saveWaiting\(\{ wait: true \}\)\)/, "Send waits for the save on its way");
  // The daily pass that closes asks to edit: the asks are already closed before anyone is told, so each is its own attempt.
  let orgReads = 0;
  const asks: StandIn = {
    failReads: { phoenix_crm_manager_plans: (seen) => (seen.params.toString().includes("plan-b") && (orgReads += 1) > 0 ? { body: { message: "down" }, status: 400 } : null) },
    rpc: {
      phoenix_crm_expire_manager_plan_edit_requests: () => ({ expired: ["a", "b", "c"].map((id) => ({ is_test: true, manager_hr_id: `ZZ-${id}`, plan_id: `plan-${id}`, request_id: `ask-${id}` })) }),
    },
    tables: {
      au_v_org_tree: [],
      phoenix_crm_manager_plans: ["a", "b", "c"].map((id) => ({ id: `plan-${id}`, is_test: true, manager_hr_id: `ZZ-${id}`, planner_kind: "dm", status: "approved", version: 1, week_start: "2026-12-12" })),
    },
  };
  await withPostgrestStandIn(asks, async () => {
    assert.deepEqual(await runManagerPlanEditExpiry(), { expired: 3, told: 2 }, "one failed read never leaves the managers after it untold, and the pass says one was not told");
  });
  assert.ok(orgReads > 0, "the second ask's read did fail");
  assert.match(
    source("app/api/cron/phoenix-crm-plan-reminder/route.ts"),
    /if \(managerPlanEdits\.told < managerPlanEdits\.expired\) \{\s*logError\([^)]*event: "cron_step_failed"/,
    "and the daily job reports that step as failed",
  );

  // ── The second and third day: his managers approve one named date (owner, 2026-10-20) ──────────

  assert.equal(DM_SINGLE_VISIT_EXTRA_DAYS_MAX, 2, "the second and the third day, at most");
  const approved = new Set(["2026-10-27"]);
  assert.equal(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-27", "AM"), "plan", approved), null, "an approved date takes a single visit after the free day is spent");
  assert.equal(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-27", "PM"), "visit", approved), null, "on both its halves, logged as well as planned");
  assert.match(dmSingleVisitCapError(twoUsed, singleVisitHalfKey("2026-10-28", "AM"), "plan", approved) ?? "", /until your managers approve another day/, "a date not approved is still refused, and the words say how to ask");
  const spentOnApproved = new Set([...twoUsed, singleVisitHalfKey("2026-10-27", "AM"), singleVisitHalfKey("2026-10-27", "PM")]);
  assert.equal(freeSingleVisitHalves(spentOnApproved, approved).size, 2, "an approved date's half-days never spend the free day");
  assert.equal(
    dmSingleVisitCapError(new Set([singleVisitHalfKey("2026-10-27", "AM"), singleVisitHalfKey("2026-10-27", "PM")]), singleVisitHalfKey("2026-10-24", "AM"), "plan", approved),
    null,
    "with the approved day used, the free day is still whole",
  );

  // The ask: a field day of this week or the coming one, from today on, never a holiday, one ask a date,
  // two a week.
  const asking = { cairoToday: "2026-10-20", holiday: null, heldDates: new Set<string>() };
  assert.equal(singleVisitDayAskError({ ...asking, date: "2026-10-21" }), null, "tomorrow may be asked");
  assert.equal(singleVisitDayAskError({ ...asking, date: "2026-10-20" }), null, "so may today");
  assert.match(singleVisitDayAskError({ ...asking, date: "2026-10-19" }) ?? "", /has passed/, "never a day gone");
  assert.match(singleVisitDayAskError({ ...asking, date: "2026-10-23" }) ?? "", /field day/, "never a Friday");
  assert.match(singleVisitDayAskError({ ...asking, date: "2026-11-07" }) ?? "", /this week or the coming one/, "never past the coming week");
  assert.match(singleVisitDayAskError({ ...asking, date: "2026-10-21", holiday: "Armed Forces Day" }) ?? "", /public holiday/, "never a holiday");
  assert.match(singleVisitDayAskError({ ...asking, date: "2026-10-21", heldDates: new Set(["2026-10-21"]) }) ?? "", /already asked/, "one ask a date");
  assert.match(
    singleVisitDayAskError({ ...asking, date: "2026-10-22", heldDates: new Set(["2026-10-20", "2026-10-21"]) }) ?? "",
    /two more days of single visits at most/,
    "two asked or approved a week at most",
  );
  assert.equal(singleVisitDayAskError({ ...asking, date: "2026-10-24", heldDates: new Set(["2026-10-20", "2026-10-21"]) }), null, "the coming week counts its own two");
  assert.equal(isSingleVisitDayAskLive("pending", "2026-10-21", "2026-10-21"), true, "an ask is live on its own day");
  assert.equal(isSingleVisitDayAskLive("first_approved", "2026-10-20", "2026-10-21"), false, "and closed once the day passed");
  assert.equal(isSingleVisitDayAskLive("approved", "2026-10-22", "2026-10-21"), false, "a decided ask waits on nobody");
  assert.equal(singleVisitDayAskStatusLabel("pending", "Hafez Shehata", true), "Waiting for Hafez Shehata");
  assert.equal(singleVisitDayAskStatusLabel("first_approved", "Abdelbaky Hoseiny", false), "Closed when the day passed");

  // The server: a district manager asks, the approvers come from the organogram and are stored on the ask,
  // a step is decided only by its holder, and the limit reads the approved dates on every path.
  const dayAsks = source(dayAsksFile);
  const askBody = functionBody(dayAsks, "export async function askSingleVisitDay(");
  assert.match(askBody, /managerApproversFor\(viewer\.org, writer\)/, "the ask goes to the regional manager, then the NSM above him — or the NSM alone");
  assert.match(askBody, /second_approver_hr_id: approvers\.secondHrId,/, "the second approver is stored on the ask");
  assert.match(askBody, /singleVisitDayAskError\(/, "the ask is checked before it is sent");
  assert.doesNotMatch(askBody, /Write why you need another day/, "writing why is optional (owner, 2026-10-20: \"make writing why optional\")");
  const decideDay = functionBody(dayAsks, "export async function decideSingleVisitDay(");
  assert.match(decideDay, /if \(!stage \|\| \(body\.stage !== undefined && body\.stage !== stage\)\) throw conflictError\(/, "a page left open on a step already taken is refused");
  assert.match(decideDay, /managerAskDeciderRole\(viewer, \{ stage, approverHrId: ask\.approverHrId, secondApproverHrId: ask\.secondApproverHrId, isTest \}\)/, "only that step's holder decides it");
  assert.match(decideDay, /secondStep: true,/, "the NSM is told when the regional manager agrees");
  assert.match(decideDay, /if \(decision === "refuse" && !note\) throw validationError\(/, "a refusal carries a note");
  for (const fn of ["assertSingleVisitPlanFits", "assertSingleVisitLogFits", "loadSingleVisitAllowance"]) {
    assert.match(functionBody(capSource, `export async function ${fn}(`), /loadWeekSingleVisits\(input\)/, `${fn} reads the approved dates with the half-days`);
  }
  assert.match(capSource, /loadApprovedSingleVisitDates\(input\)/, "the approved dates are read from the asks");
  assert.match(source("app/api/cron/phoenix-crm-plan-reminder/route.ts"), /singleVisitDays = await runSingleVisitDayExpiry\(\);/, "an ask nobody decided closes with its day");
  assert.ok(PHOENIX_CRM_PUSH_BLOCKED_EVENT_TYPES.includes("manager_single_visit_day_expired"), "the expired ask goes in-app and by Telegram only");

  // Who is told: the approver, the NSM after the regional manager, and the district manager — never a rep.
  const dayNotice = {
    kind: "manager_plan" as const,
    seat: null,
    plannerKind: "dm" as const,
    managerHrId: "PD-0040",
    recordId: "11111111-1111-1111-1111-111111111111",
    planId: null,
    weekStart: "2026-10-17",
    note: "Launch week at the Alexandria hospitals",
    customerName: null,
    byAdministrator: false,
    visitDate: "2026-10-21",
  };
  const [waitingDay] = managerPlanDeliveries({ ...dayNotice, step: "single_visit_day_waiting", recipientHrId: "PD-0001", actorHrId: "PD-0040", version: 1 }, stepNames);
  assert.equal(waitingDay?.eventType, "manager_single_visit_day_waiting");
  assert.deepEqual(waitingDay?.recipients, ["PD-0001"], "the ask goes to its approver alone");
  assert.match(waitingDay?.message ?? "", /as another day of single visits this week/, "the approver reads the day and what it is for");
  const [decidedDay] = managerPlanDeliveries({ ...dayNotice, step: "single_visit_day_decided", recipientHrId: "PD-0040", actorHrId: "A-12", version: 3, approved: true }, stepNames);
  assert.equal(decidedDay?.eventType, "manager_single_visit_day_decided");
  assert.match(decidedDay?.title ?? "", /is approved for single visits$/, "the district manager reads the answer");
  const [expiredDay] = managerPlanDeliveries({ ...dayNotice, step: "single_visit_day_expired", recipientHrId: "PD-0040", actorHrId: null, version: 0 }, stepNames);
  assert.equal(expiredDay?.eventType, "manager_single_visit_day_expired");

  // ── The weekly-plan audit, group C (owner, 2026-10-18) ──────────────────────────────────────────

  // C1 — an ask to edit is live only while its week is still a sent one.
  for (const planStatus of ["submitted", "first_approved", "approved"] as const) {
    assert.equal(isManagerAskLive("pending", planStatus), true, `an ask waiting on the first step is live on a ${planStatus} week`);
    assert.equal(isManagerAskLive("first_approved", planStatus), true, `an ask waiting on the second step is live on a ${planStatus} week`);
  }
  for (const planStatus of ["returned", "draft", null, undefined] as const) {
    assert.equal(isManagerAskLive("pending", planStatus), false, `an ask still open on a ${String(planStatus)} week decides nothing`);
    assert.equal(isManagerAskLive("first_approved", planStatus), false, `a second-step ask on a ${String(planStatus)} week decides nothing`);
  }
  for (const closed of ["reopened", "refused", "expired", "removal_pending", "removal_first_approved", null, ""]) {
    assert.equal(isManagerAskLive(closed, "approved"), false, `${String(closed)} is not an open edit ask`);
  }

  // The Hub's readers all ask it, so a week returned under an ask never reaches a queue, a badge or a Reopen.
  const queueSource = source("src/lib/phoenix-crm/server/manager-plan-queue.ts");
  assert.match(functionBody(queueSource, "async function loadOpenEditAsks("), /isManagerAskLive\(ask\.status, weeks\.get\(ask\.planId\)\)/, "the queue drops an open ask whose week is no longer a sent one");
  assert.match(functionBody(queueSource, "export async function loadManagerOwnRequests("), /isManagerAskLive\(ask\.status, weekStatuses\.get\(ask\.planId\)\)/, "his own requests do not show it as still waiting");
  assert.match(functionBody(source("src/lib/phoenix-crm/server/manager-plans.ts"), "async function buildBoard("), /isManagerAskLive\(latestAsk\.status, plan\?\.status \?\? null\)/, "the board does not say a returned week has an ask waiting");
  assert.match(functionBody(source("src/lib/phoenix-crm/server/manager-plan-hub.ts"), "async function planDetail("), /isManagerAskLive\(ask\.status, plan\.status\)/, "the Hub detail offers no decision on such an ask");
  for (const file of ["manager-plan-queue.ts", "manager-plan-rows.ts"]) {
    assert.equal(/notifications\/(in-app|phoenix-crm-)/.test(stripComments(source(`src/lib/phoenix-crm/server/${file}`))), false, `${file} still imports no notice sender (the import cycle)`);
  }

  // The database half of C1 and C2: one migration replaces exactly two functions and writes no row.
  const closesSql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261018234000_phoenix_crm_manager_plan_ask_closes_with_its_week.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
  const fnText = (sql: string, fn: string): string => {
    const start = sql.indexOf(`create or replace function public.${fn}(p jsonb)`);
    assert.ok(start >= 0, `${fn} is defined`);
    const end = sql.indexOf("\n$$;", start);
    assert.ok(end > start, `${fn} ends in $$;`);
    return sql.slice(start, end + 4);
  };
  const stripped = (text: string, ...cuts: RegExp[]): string => cuts.reduce((rest, cut) => rest.replace(cut, ""), text);

  const newTransition = fnText(closesSql, "phoenix_crm_manager_plan_transition");
  const closeBlock = /if v_action in \('submit', 'return'\) then\s+with closed as \([\s\S]*?from closed c;\s+end if;/;
  const block = newTransition.match(closeBlock)?.[0] ?? "";
  assert.ok(block !== "", "the transition closes the asks of the week it returns or re-sends");
  const blockSql = squash(block);
  assert.match(blockSql, /update public\.phoenix_crm_manager_plan_edit_requests r set status = 'expired', decided_at = now\(\), decided_by_hr_id = null, decided_role = 'system',/, "the ask closes as expired, by the system, exactly like the expiry pass");
  assert.match(blockSql, /where r\.plan_id = v_plan\.id and r\.status in \('pending', 'first_approved'\)/, "only an ask still open on THIS week is closed");
  assert.match(blockSql, /'edit_expired', 'SYSTEM', 'system', v_plan\.status, v_plan\.status, v_plan\.version/, "each closed ask writes the same event the expiry pass writes");
  assert.ok(blockSql.includes("'week_returned'") && blockSql.includes("'week_sent_again'"), "and the event says which of the two closed it");
  const closePos = newTransition.indexOf(block);
  assert.ok(closePos > newTransition.indexOf("insert into public.phoenix_crm_manager_plan_events"), "it runs in the same call, after the week's own event");
  assert.ok(closePos < newTransition.indexOf("'hr_acknowledged'"), "and before the HR acknowledgement step, so one transaction holds all of it");

  // Nothing else in either function moved: take the new text away and the live predecessor is left, to the character.
  const wider = stripSqlComments(readFileSync(new URL("../supabase/migrations/20261017213000_phoenix_crm_manager_plan_wider_writers.sql", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.equal(squash(stripped(newTransition, closeBlock)), squash(fnText(wider, "phoenix_crm_manager_plan_transition")), "the transition is the wider-writers function plus the close block and nothing else");

  const newDecide = fnText(closesSql, "phoenix_crm_decide_manager_plan_edit");
  assert.match(newDecide, /hr_acknowledged_at = null,\s+hr_acknowledged_by_hr_id = null,\s+version = pl\.version \+ 1,/, "a reopen clears HR's automatic acknowledgement of the approval it undoes");
  assert.equal(
    squash(stripped(newDecide, /hr_acknowledged_at = null,\s+hr_acknowledged_by_hr_id = null,\s+/)),
    squash(fnText(stripSqlComments(readFileSync(new URL("../supabase/migrations/20261017120000_phoenix_crm_manager_asks_second_approval.sql", import.meta.url), "utf8")).replace(/\r\n/g, "\n"), "phoenix_crm_decide_manager_plan_edit")),
    "the decision is the second-approval function plus the two cleared columns and nothing else",
  );
  const outsideBodies = closesSql.replace(/create or replace function[\s\S]*?\n\$\$;/g, "");
  assert.equal(/\b(insert|update|delete|alter|drop|truncate|create table|create index)\b/i.test(outsideBodies), false, "outside the two functions the migration changes no row, table or index");
  assert.equal((closesSql.match(/create or replace function/g) ?? []).length, 2, "it replaces exactly two functions");
  for (const fn of ["phoenix_crm_manager_plan_transition", "phoenix_crm_decide_manager_plan_edit"]) {
    const text = fnText(closesSql, fn);
    assert.match(text.slice(0, 250), /security definer/, `${fn} stays SECURITY DEFINER`);
    assert.match(text.slice(0, 250), /set search_path to 'public'/, `${fn} keeps its fixed search path`);
    assert.ok(closesSql.includes(`revoke execute on function public.${fn}(jsonb) from public, anon, authenticated;`), `${fn} stays revoked from the browser roles`);
    assert.ok(closesSql.includes(`grant execute on function public.${fn}(jsonb) to service_role;`), `${fn} stays the service role's`);
  }
  assert.equal(/grant [^;]* to (anon|authenticated)\b/i.test(closesSql), false, "nothing is granted to a browser role");
  assert.equal(closesSql.includes("phoenix_crm_manager_visits"), false, "the migration reads and writes no visit");

  // C2 — the stamp is read only on an approved week, so a reopened or returned one can never read as acknowledged.
  const planRaw = { id: "p-1", manager_hr_id: "B-155", week_start: "2026-10-24", hr_acknowledged_at: "2026-10-26T08:00:00Z" };
  assert.equal(managerPlanRowOf({ ...planRaw, status: "approved" })?.hrAcknowledgedAt, "2026-10-26T08:00:00Z", "an approved week keeps its acknowledgement");
  for (const status of ["draft", "submitted", "first_approved", "returned"]) {
    assert.equal(managerPlanRowOf({ ...planRaw, status })?.hrAcknowledgedAt, null, `a ${status} week reads as not acknowledged`);
  }

  // C3 — a Friday visit is outside no week: the limit and the report read one window, Saturday through Friday.
  assert.deepEqual(managerVisitWindow("2026-10-17"), { from: "2026-10-17", to: "2026-10-23" }, "the window is seven days from the Saturday");
  assert.equal(weekdayOfIsoDay(managerVisitWindow("2026-10-17").to), 5, "and ends on the Friday");
  assert.equal(fieldWeekStart("2026-10-23"), "2026-10-17", "that Friday belongs to the field week the window opens");
  assert.equal(fieldWeekStart("2026-10-24"), "2026-10-24", "and the next Saturday opens the next window");
  const reportSource = source("src/lib/phoenix-crm/server/manager-plan-report.ts");
  for (const [name, text] of [["the cap", capSource], ["the report", reportSource]] as const) {
    assert.ok(text.includes("managerVisitWindow(") && text.includes("managerVisitWindow,"), `${name} reads its visits over the shared window`);
    assert.equal(/addDaysIso\([^)]*,\s*5\)/.test(stripComments(text)), false, `${name} does not hand-roll a Thursday-ending visit window`);
  }
  assert.match(reportSource, /loadManagerVisits\(managers, managerVisitWindow\(weekStart\), isTest\)/, "the report's visits are read over it");
  assert.match(reportSource, /const weekEnd = managerVisitWindow\(weekStart\)\.to;/, "and so are the visits a rep logged with a manager");
  assert.match(capSource, /\.gte\("visit_date", visitDays\.from\)\s*\.lte\("visit_date", visitDays\.to\)/, "the limit's visits too");
  assert.equal(/export function managerVisitWindow/.test(source("src/lib/phoenix-crm/server/manager-visits.ts")), false, "there is one window, not a second one beside it");
  assert.equal(weekdayOfIsoDay("2026-10-23"), 5, "Friday is still not a planning day");

  // C4 and C5 — the report's counts: a customer who left the list is listed but owed nothing, and one visit answers a customer once.
  const row = (outcome: "done" | "not_done" | "open" | "ahead" | "not_checkable", evidenceKey: string | null, gone = false) => ({ outcome, gone, evidenceKey });
  assert.deepEqual(countManagerOutcomes([]), { planned: 0, done: 0, notDone: 0 }, "an empty week counts nothing");
  assert.deepEqual(
    countManagerOutcomes([row("done", "a"), row("not_done", "b"), row("open", "c"), row("ahead", "d"), row("not_checkable", null)]),
    { planned: 4, done: 1, notDone: 1 },
    "done, not done, open and ahead are planned; an admin half-day is counted nowhere",
  );
  assert.deepEqual(countManagerOutcomes([row("not_done", "a", true), row("done", "b", true), row("open", "c", true), row("done", "d")]), { planned: 1, done: 1, notDone: 0 }, "a customer who left the list is in none of the three counts, however his row reads");
  assert.deepEqual(countManagerOutcomes([row("done", "own|2026-10-26|c:1"), row("done", "own|2026-10-26|c:1")]), { planned: 1, done: 1, notDone: 0 }, "the same customer in both halves of one day, visited, is one done");
  assert.deepEqual(countManagerOutcomes([row("not_done", "own|2026-10-26|c:1"), row("not_done", "own|2026-10-26|c:1")]), { planned: 1, done: 0, notDone: 1 }, "and unvisited is one missed, never two");
  assert.deepEqual(countManagerOutcomes([row("done", "own|2026-10-26|c:1"), row("done", "own|2026-10-27|c:1")]), { planned: 2, done: 2, notDone: 0 }, "the same customer on two different days is two visits");
  assert.deepEqual(countManagerOutcomes([row("done", "own|2026-10-26|c:1"), row("done", "own|2026-10-26|c:2")]), { planned: 2, done: 2, notDone: 0 }, "two customers in one day are two visits");
  assert.deepEqual(countManagerOutcomes([row("open", null), row("open", null)]), { planned: 2, done: 0, notDone: 0 }, "rows that can share no evidence are never merged");
  assert.deepEqual(countManagerOutcomes([row("done", "k", true), row("done", "k")]), { planned: 1, done: 1, notDone: 0 }, "a gone row does not use up the key a live row counts under");

  const evidence = (kind: "with_rep" | "single_visit" | "admin", over: Partial<{ repSeatId: string | null; customerId: string | null; managerCustomerId: string | null }> = {}) =>
    managerEvidenceKey({ kind, repSeatId: "S-1", date: "2026-10-26", customerId: "c1", managerCustomerId: null, ...over });
  assert.equal(evidence("single_visit"), evidence("single_visit"), "a customer's single visit has one key however many halves he is in");
  assert.notEqual(evidence("single_visit"), evidence("single_visit", { customerId: "c2" }), "another customer has another");
  assert.equal(evidence("single_visit", { customerId: null, managerCustomerId: "m1" }), "own|2026-10-26|m:m1", "Manager's own customer is keyed by himself");
  assert.equal(evidence("with_rep"), "rep|S-1|2026-10-26|c1", "a with-rep customer is keyed by seat, day and customer");
  assert.notEqual(evidence("with_rep"), evidence("with_rep", { repSeatId: "S-2" }), "a second rep's visit is another visit");
  assert.notEqual(evidence("with_rep"), evidence("single_visit"), "his own visit never answers a rep's");
  assert.equal(evidence("with_rep", { repSeatId: null }), null, "a with-rep row with no rep shares nothing");
  assert.equal(evidence("admin"), null, "an admin half-day shares nothing");
  assert.equal(evidence("single_visit", { customerId: null, managerCustomerId: null }), null, "and neither does a single visit with no customer");

  assert.match(reportSource, /\{ \.\.\.countManagerOutcomes\(countRows\), unplanned: unplanned\.length \}/, "the report counts through the one pure function");
  assert.equal(/summary\.(planned|done|notDone) \+= 1/.test(stripComments(reportSource)), false, "and no longer counts rows by hand");
  assert.match(reportSource, /gone: row\.gone,/, "a customer who left the list is handed to it as gone");
  assert.match(reportSource, /name: row\.name,\s+own: row\.managerCustomerId !== null,/, "while every row is still listed");

  // ── A rep still in the OLD CRM: his plan on the board (owner, 2026-10-17) ─────────────────────────
  // iReports360 was retired on 6 November 2026: the Team tab's approval of that week (a write into the
  // vendor) went with it, and its pins with it. The stored week still shows on the board.

  // The old plan names a day and no morning or afternoon, so a contact goes where his LIST puts him.
  assert.equal(oldCrmHalfOf({ matched: true, listType: "AM", speciality: "Cardiology" }), "AM", "an AM-list customer is the morning");
  assert.equal(oldCrmHalfOf({ matched: true, listType: "PM", speciality: "Cardiology" }), "PM", "a PM-list customer is the afternoon");
  assert.equal(oldCrmHalfOf({ matched: true, listType: "Pharmacy", speciality: "Pharmacy" }), null, "a pharmacy on the list is never planned with a rep");
  assert.equal(oldCrmHalfOf({ matched: false, listType: null, speciality: "Pharmacy" }), null, "an unmatched pharmacy is left out by its speciality");
  assert.equal(oldCrmHalfOf({ matched: false, listType: null, speciality: "Cardiology" }), "PM", "an unmatched customer shows in the afternoon, where the customers sit");

  // The plan a week stands on: the newest plan id, at the LOWEST status it carries.
  const oldEntries = [
    { crmPlanId: 27460, status: 1, id: "a" },
    { crmPlanId: 27500, status: 1, id: "b" },
    { crmPlanId: 27500, status: 0, id: "c" },
  ];
  const oldPlan = oldCrmPlanOf(oldEntries);
  assert.equal(oldPlan?.crmPlanId, 27500, "the newest plan of the week");
  assert.deepEqual(oldPlan?.entries.map((entry) => entry.id), ["b", "c"], "only its own rows");
  assert.equal(oldPlan?.status, 0, "a half-approved plan reads as waiting, never as signed");
  assert.equal(oldCrmPlanOf([]), null, "no rows, no plan");

  const boardServer = source("src/lib/phoenix-crm/server/manager-plans.ts");
  const loadRepWeeksBody = functionBody(boardServer, "export async function loadRepWeeks(");
  assert.match(loadRepWeeksBody, /oldCrmReps\.filter\(\(rep\) => weeks\.get\(rep\.seatId\)\?\.state === "no_plan"\)/, "only a rep with NO Phoenix plan is read from the old CRM");
  assert.match(loadRepWeeksBody, /week\.state = "old_crm"/, "his week is marked as the old CRM's");
  assert.match(boardServer, /repWeekSent: repDayState\(repWeek, date\) === "sent" \|\| repWeek\?\.state === "old_crm"/, "a plan filed in the old CRM is a filed plan, not a draft");
  assert.match(functionBody(boardServer, "async function assertOnTheRepsHalf("), /oldCrmRepsOf\(\[\{ seatId: input\.repSeatId, hrId: input\.repHrId \}\]\)/, "the server's tick check reads the old plan too");
  const oldWeeks = source("src/lib/phoenix-crm/server/manager-old-crm-weeks.ts");
  assert.match(oldWeeks, /if \(input\.isTest \|\| input\.reps\.length === 0\) return weeks;/, "the test world holds no vendor plan");
  // ARCHIVE ONLY since iReports360 was retired (6 Nov 2026): a week from the retirement day on is never read
  // from the old CRM — every rep plans in Phoenix — while an earlier week still shows the plan that was filed.
  const retiredOn = vendorSyncRetiredOn({ vendorSyncRetiredAt: "2026-11-06T01:16:00+00:00" });
  assert.equal(retiredOn, "2026-11-06", "the retirement day is the date of the retirement");
  assert.equal(
    vendorSyncRetiredOn({ vendorSyncRetiredAt: "2026-11-05T23:30:00+00:00" }),
    "2026-11-06",
    "the retirement day is CAIRO's date, as the views read it: 01:30 Cairo on 6 Nov is still 5 Nov in UTC",
  );
  assert.equal(oldCrmWeekIsArchive("2026-10-31", retiredOn), true, "a week begun before the retirement still shows the old plan");
  assert.equal(oldCrmWeekIsArchive("2026-11-07", retiredOn), false, "HEADLINE: a week after the retirement never reads the old CRM");
  assert.equal(oldCrmWeekIsArchive("2026-11-06", retiredOn), false, "the retirement day's own week is Phoenix's");
  assert.equal(oldCrmWeekIsArchive("2026-11-07", null), true, "no retirement on file: the old CRM still answers, as before");
  assert.match(oldWeeks, /if \(!\(await isOldCrmArchiveWeek\(input\.weekStart\)\)\) return weeks;/, "the loader asks before it reads the vendor");
  assert.match(oldWeeks, /own_contact_crm_id\.in\.\(\$\{list\}\),reference_contact_crm_id\.in\.\(\$\{list\}\)/, "a contact is matched through either id the carry-over kept");
  assert.match(oldWeeks, /\.in\("seat_id", \[\.\.\.seatIds\]\)/, "only on the rep's own seat");
  assert.match(oldWeeks, /customerId: customer \? String\(customer\.id\) : null/, "an unmatched contact shows and cannot be ticked");
  const planBoardDoor = source("src/lib/crm/plan-board.ts");
  // 🔴 The old plan of a rep in a STARTED team is hidden by the unified view (it anti-joins him from his
  // `counted_from`), so the read must come from the vendor's own rows: on 2026-10-18 the mirror held 22 reps'
  // weeks for 17 Oct and the view let 0 through, and the board greyed every one of them out.
  const weekEntriesBody = functionBody(planBoardDoor, "export async function getAgentsWeekPlanEntries(");
  assert.match(weekEntriesBody, /\.from\(CRM_PLAN_ENTRIES_TABLE\)[\s\S]*\.eq\("plan_kind", "weekly"\)/, "a rep's old plan is read from the vendor's own rows, weekly only");
  assert.equal(weekEntriesBody.includes("CRM_PLAN_ENTRIES_UNIFIED_VIEW"), false, "never through the counting view — it drops every rep of a started team");
  assert.equal(weekEntriesBody.includes('"source"'), false, "the raw table has no source column and holds no Phoenix plan");

  const boardScreen = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(boardScreen, /Not on the rep&apos;s Phoenix list/, "an unmatched customer says why it cannot be ticked");
  const oldCrmLines = boardScreen.split("\n").filter((line) => /old CRM/i.test(line));
  assert.equal(oldCrmLines.some((line) => /\bdoctors?\b/i.test(line)), false, "the old-CRM words say customers, never doctors");

  // ── The words on his screens ─────────────────────────────────────────────────────────────────

  for (const screen of ["src/components/approvals-hub/manager-plan-request-detail.tsx", "src/components/approvals-hub/manager-plan-decision-actions.tsx"]) {
    assert.equal(/\b(doctors?|accounts?)\b/i.test(source(screen)), false, `${screen} says customers, never doctors or accounts`);
  }
  // ── A customer he adds: only the name, grades and an area are needed; the area → brick drop-lists cascade ─
  // Owner, 2026-10-17: "must enter his speciality, his name, his phone number, and either fill the address,
  // brick and area manually, or capture the location and the capture fills these fields" — then, the same
  // night: "make all optional … make the area and brick drop-list cascading … make everything we did now optional".

  const baseCustomer = { name: "Samir Adel", areaChosen: true, grade: "A", potentialGrade: "AA" };
  assert.equal(missingManagerCustomerField(baseCustomer), null, "a name, a grade, a potential grade and an area are enough — the rest is optional");
  for (const [broken, pattern] of [
    [{ ...baseCustomer, name: null }, /name/],
    [{ ...baseCustomer, grade: null }, /grade/],
    [{ ...baseCustomer, potentialGrade: "ZZ" }, /potential grade/],
    [{ ...baseCustomer, areaChosen: false }, /area/],
  ] as const) {
    const lacking = missingManagerCustomerField(broken);
    assert.match(lacking ?? "", pattern, `a customer short of ${pattern} is refused`);
    assert.equal(/\b(he|his|him|doctors?|accounts?)\b/i.test(lacking ?? ""), false, "the sentence says customer, never he or doctor");
  }
  const customerRules = source("src/lib/phoenix-crm/manager-plan-rules.ts");
  assert.equal(/Write the customer's (speciality|phone)|Write the (address|brick)/.test(customerRules), false, "no rule asks for the speciality, the phone, the address or the brick");

  const customerServer = source("src/lib/phoenix-crm/server/manager-customers.ts");
  const addBody = functionBody(customerServer, "export async function addManagerCustomer(");
  assert.match(addBody, /missingManagerCustomerField\(\{ name, areaChosen: true, grade: body\.grade, potentialGrade: body\.potentialGrade \}\)/, "the add asks for the name, the grades and the area — nothing else");
  assert.match(addBody, /if \(lacking\) throw validationError\(lacking\);/, "a customer short of those is refused");
  assert.match(addBody, /pin_address: address,\s*pin_brick_id: brick\?\.id \?\? null,\s*pin_brick_name: brick\?\.name \?\? null,/, "the address he saw and the brick he picked are what is saved — or nothing");
  assert.equal(/pin_address: geography|pin_brick_id: geography|pin_brick_name: geography/.test(addBody), false, "the resolver never overwrites what he saw");
  assert.match(addBody, /\(await activeBricksOfArea\(area\.areaCode\)\)\.find\(\(entry\) => entry\.id === brickId\)/, "a brick must be one of the chosen area's own");
  assert.match(addBody, /Choose a brick of the area you chose\./, "a brick of another area is refused in plain words");
  const bricksOfArea = functionBody(customerServer, "async function activeBricksOfArea(");
  assert.match(bricksOfArea, /await loadBrickCentroids\(\)/, "the bricks come from the index the capture resolver reads, so the two never disagree");
  assert.match(bricksOfArea, /brick\.areaCode === areaCode/, "the bricks of ONE area");
  const areaBricksBody = functionBody(customerServer, "export async function loadAreaBricks(");
  assert.match(areaBricksBody, /district\.find\(\(seat\) => seat\.seatId === raw\.area\)[\s\S]*throw forbiddenError\(outsideReach\(writer\)\)/, "only an area of his own reach lists its bricks");
  const locateEntry = functionBody(customerServer, "export async function locateManagerCustomer(");
  assert.match(locateEntry, /await locateInReach\(district, fix, body\.areaSeatId\)/, "Add a customer's capture is read by the one shared reader");
  const locateBody = functionBody(customerServer, "export async function locateInReach(");
  assert.match(locateBody, /resolvePinGeography\(fix, territoryOfSeat\(chosen \?\? \{\}\)\)/, "the capture fills the fields from the same resolver the add uses");
  assert.match(locateBody, /const brickId = inReach && geography\.brickId \? geography\.brickId : null;/, "the capture offers a brick only when it sits in an area of his reach");
  assert.equal(/\.insert\(|\.update\(|\.delete\(/.test(locateEntry + locateBody), false, "locating a capture writes nothing");
  const locateRoute = source("app/api/phoenix-crm/manager-plans/customers/locate/route.ts");
  assert.match(locateRoute, /assertSameOriginMutation\(request\)[\s\S]*assertPermission\(access, "phoenix_crm", "read"\)[\s\S]*locateManagerCustomer\(viewer, body\)/, "same-origin, then the module grant, then the located fields");
  const bricksRoute = source("app/api/phoenix-crm/manager-plans/customers/bricks/route.ts");
  assert.match(bricksRoute, /export async function GET[\s\S]*assertPermission\(access, "phoenix_crm", "read"\)[\s\S]*loadAreaBricks\(viewer, \{ area: search\.get\("area"\) \}\)/, "the bricks of an area: the module grant, then his reach");

  const customerForm = source("src/components/phoenix-crm/manager-customer-form.tsx");
  assert.match(customerForm, /missingManagerCustomerField\(\{ name: name\.trim\(\) \|\| null, areaChosen: Boolean\(areaSeatId\), grade, potentialGrade \}\)/, "the form asks the same question before it sends");
  assert.match(customerForm, /\/api\/phoenix-crm\/manager-plans\/customers\/locate/, "Capture location fills the address, area and brick");
  assert.match(customerForm, /useCrmGet<ManagerAreaBricks>\(areaSeatId \? crmUrl\(BRICKS, \{ area: areaSeatId \}\) : null, "bricks"\)/, "the brick drop-list is read for the area chosen above it");
  assert.match(customerForm, /setAreaSeatId\(event\.target\.value\);\s*setBrickId\(""\);/, "a new area empties the brick: a brick belongs to one area");
  assert.match(customerForm, /setAreaSeatId\(found\.areaSeatId\);\s*setBrickId\(found\.brickId \?\? ""\);/, "the capture selects the area, then the brick in it");
  assert.match(customerForm, /<CrmSelect disabled=\{bricks\.loading \|\| brickList\.length === 0\} id=\{`\$\{idPrefix\}-brick`\}/, "the brick is a drop-list, not a typed word");
  assert.equal(/brickName/.test(customerForm), false, "the form no longer types a brick");
  assert.match(customerForm, /address: address\.trim\(\) \|\| null,\s*brickId: brickId \|\| null,/, "the address and the brick id go as they stand, or as nothing");
  for (const label of ["Phone", "Address", "Brick"]) {
    assert.match(customerForm, new RegExp(`label="${label}"`), `${label} carries no star: it is optional`);
  }
  // The type and the speciality are two pick-lists since 2026-11-19, drawn by CrmCustomerKindField; a clinic's
  // speciality is now required (the owner's "only clinics need one"), refused through customerKindProblem.
  assert.match(customerForm, /<CrmCustomerKindField[\s\S]*?kind="manager"/, "the type and speciality are picked from the manager's own lists");
  assert.match(source("src/components/phoenix-crm/speciality-field.tsx"), /label="Speciality"/, "the field is labelled Speciality");
  assert.match(customerForm, /label="Area \*"/, "the area stays chosen");
  assert.equal(/areas\.length > 1/.test(customerForm), false, "the area drop-list is always shown: the brick cascades from it");
  assert.equal(/\b(doctors?|accounts?)\b/i.test(customerForm), false, "the form says customers, never doctors or accounts");

  // ── A vacant area: named as an area, its list the previous rep's, and a visit there says where ───────
  // Owner, 2026-10-19: "make the vacant areas appear named as areas … when he chooses the vacant area he is able
  // to see the dr list of the previous rep", then "if the area is vacant make the district manager obligatory
  // either to fill the dr address by hand or to capture location and the address area and brick are auto
  // filled". He chose (multiple choice) that it binds the visit log only.

  assert.equal(vacantVisitPlaceError({ vacant: false, address: null, captured: false }), null, "outside a vacant area the address and the location stay optional");
  assert.match(
    vacantVisitPlaceError({ vacant: true, address: null, captured: false }) ?? "",
    /Type the customer's address, or press Capture location to fill in the address, area and brick\./,
    "a vacant area's visit with neither is refused, naming both ways out",
  );
  assert.match(vacantVisitPlaceError({ vacant: true, address: "   ", captured: false }) ?? "", /address/, "a blank address is no address");
  assert.equal(vacantVisitPlaceError({ vacant: true, address: "12 El Bahr St, Shebin El Kom", captured: false }), null, "a typed address is enough");
  assert.equal(vacantVisitPlaceError({ vacant: true, address: null, captured: true }), null, "a captured location is enough");

  const vacantChoices = managerAreaChoices(managerDistrictSeats(dm, "B-12"), new Map([["B-7", "Karim Adel"]]));
  assert.deepEqual(
    vacantChoices.map((entry) => [entry.areaName, entry.vacant, entry.repName]),
    [
      ["Menoufia 1", false, "Karim Adel"],
      ["Menoufia 2", true, null],
    ],
    "a vacant territory is offered by its AREA name, marked vacant — never dropped and never shown as a rep",
  );
  assert.equal(isVacantTerritory(D12), true, "a territory nobody holds is vacant");
  assert.equal(isVacantTerritory(D11), false, "a held territory is not");
  assert.equal(isVacantTerritory(null), false, "an unknown territory is not called vacant");

  const visitsServer = source("src/lib/phoenix-crm/server/manager-visits.ts");
  const logBody = functionBody(visitsServer, "export async function logManagerVisit(");
  assert.match(logBody, /vacant = isVacantTerritory\(viewer\.org\.seats\.get\(customerSeatId\)\);/, "vacant is read off the territory the customer is on today");
  assert.match(
    logBody,
    /const placeError = vacantVisitPlaceError\(\{ vacant, address, captured: pin\.lat !== undefined \}\);\s*if \(placeError\) throw validationError\(placeError\);/,
    "the save asks the same question the form asks",
  );
  assert.match(
    logBody,
    /await locateInReach\(reach, \{ lat, lon, accuracyMeters \}, chosen\.areaSeatId \?\? customerSeatId\)/,
    "the capture is read by the reader the form showed him, against the area he chose",
  );
  assert.match(logBody, /in_vacant_territory: vacant,/, "the visit records that its territory was vacant");
  const todayBody = functionBody(visitsServer, "export async function loadManagerToday(");
  assert.match(todayBody, /areas: managerAreaChoices\(reach, names\),/, "My single visits offers the areas he plans in, a vacant one among them");
  assert.match(functionBody(customerServer, "export async function loadAreaCustomers("), /vacant: seats\.every\(\(seat\) => isVacantTerritory\(seat\)\)/, "an area's list says when it is the previous rep's");
  assert.match(source("src/lib/phoenix-crm/server/manager-plans.ts"), /vacant: held === null,/, "the plan board marks a vacant area too");

  const vacantPlaceSql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261019103745_phoenix_crm_manager_visit_place.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.match(
    vacantPlaceSql,
    /add constraint phoenix_crm_manager_visits_vacant_place check \(not in_vacant_territory or address is not null or lat is not null\)/,
    "the database refuses a vacant area's visit that carries neither",
  );
  assert.match(vacantPlaceSql, /check \(address is null or char_length\(address\) between 1 and 300\)/, "the address's limit in the database");
  assert.equal(MANAGER_CUSTOMER_ADDRESS_MAX, 300, "the form's and the server's limit is the database's");

  const boardWords = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(boardWords, /note: entry\.vacant \? VACANT_AREA_NOTE : \(entry\.repName \?\? "No rep"\)/, "the plan board names a vacant area and says its list is the previous rep's");
  const singleVisits = source("src/components/phoenix-crm/manager-single-visits.tsx");
  assert.match(singleVisits, /<CrmChoice columns=\{3\} label="Choose an area" onChange=\{setAreaSeatId\} options=\{areaOptions\} value=\{areaSeatId\} \/>/, "My single visits opens on the areas");
  assert.match(singleVisits, /note: entry\.vacant \? VACANT_AREA_NOTE : \(entry\.repName \?\? "No rep"\)/, "a vacant area reads the same on both screens");
  assert.match(singleVisits, /vacantVisitPlaceError\(\{ vacant: logging\.vacant, address, captured: pin !== null \}\)/, "the form asks before it sends");
  assert.match(singleVisits, /if \(locationRequired && pin === null\) \{\s*setError\(SINGLE_VISIT_LOCATION_NEEDED\);\s*return;/, "a manager whose visits need the location is asked for it before anything is sent");
  assert.equal(/\bdoctors?\b/i.test(singleVisits), false, "My single visits says customers, never doctors");

  // ── The place block is the Add-a-customer screen's, on EVERY single visit (owner, 2026-10-20) ───
  // His words: the unplanned form "asks for a location or address and there is no place to write the
  // address … it should be as the screen when adding new customer". Before this the Address box existed
  // only on a vacant area's customer, and a customer of his OWN list was flatly "not vacant" — so the
  // area screen said an address was needed and the form that opened offered him nowhere to write one.
  const addForm = source("src/components/phoenix-crm/manager-customer-form.tsx");
  for (const field of [
    /<CrmField hint="Stand at the customer and press it: the address, area and brick are filled in for you\. Or fill them in below\.[^"]*" label="Location">/,
    /maxLength=\{MANAGER_CUSTOMER_ADDRESS_MAX\}/,
    /setAreaSeatId\(event\.target\.value\);\s*setBrickId\(""\);/,
  ]) {
    assert.match(addForm, field, "the Add a customer screen is the template this block copies");
    assert.match(singleVisits, field, "and the single-visit form wears the same field");
  }
  assert.match(
    singleVisits,
    /address: address\.trim\(\) \|\| null,\s*areaSeatId: areaSeatId \|\| null,\s*brickId: brickId \|\| null,/,
    "every single visit sends what it recorded — the address, the area and the brick, vacant area or not",
  );
  assert.equal(
    /\.\.\.\(logging\.vacant \? \{ address/.test(singleVisits),
    false,
    "the address is never sent only for a vacant area again — that is the defect he reported",
  );

  // ── A customer nobody has yet is added FROM the single-visit screen, the same way (owner, 2026-10-20) ──
  // His words, under "No customer of the districts you plan in goes by that name. Add the customer to
  // Manager's own list from Team first.": "make him able to create from the same screen the same way".
  const findBody = functionBody(singleVisits, "function FindCustomer(");
  assert.equal(/from Team first/.test(singleVisits), false, "the screen never sends him to Team to add a customer first");
  assert.match(findBody, /<ManagerCustomerForm[\s\S]*defaultName=\{name\.trim\(\)\}[\s\S]*onAdded=\{added\}/, "the Add-a-customer form opens right there, on the name he searched for");
  assert.match(findBody, /onPick\(ownLogging\(\{ \.\.\.customer, vacant: areas\.find\(\(entry\) => entry\.seatId === customer\.areaSeatId\)\?\.vacant === true \}\)\)/, "and the customer he added opens the visit log next, a vacant area's rule included");
  assert.match(findBody, /Add a new customer/, "the button says what it does");
  assert.match(source("src/components/phoenix-crm/manager-customer-form.tsx"), /const \[name, setName\] = useState\(defaultName \?\? ""\);/, "the shared form takes the name already typed");
  assert.match(
    singleVisits,
    /Where the customer is · \{locationRequired \? "the location is required" : logging\.vacant \? "one of the first two is needed" : "optional"\}/,
    "the block says which of the two readings it is: required in a vacant area, optional everywhere else",
  );
  assert.match(singleVisits, /const \[address, setAddress\] = useState\(logging\.address\);/, "it opens on the address already on file, not empty");
  assert.match(singleVisits, /const \[areaSeatId, setAreaSeatId\] = useState\(logging\.areaSeatId \?\? ""\);/, "and on the customer's own area, so the brick list is the right one");
  assert.match(
    functionBody(singleVisits, "function ownLogging("),
    /vacant: customer\.vacant,/,
    "a customer of Manager's own list carries his area's vacancy — flatly false was the bug",
  );

  // What the vacant-area visit was made to record is shown back (owner, 2026-10-19, multiple choice: "Show the
  // recorded place") — on his Visits tab and in the actual-versus-planned report.
  const placeOf = (input: Partial<Parameters<typeof visitPlaceText>[0]>) =>
    visitPlaceText({ address: null, areaName: null, brickName: null, captured: false, ...input });
  assert.equal(
    placeOf({ address: "12 El Bahr St, Shebin El Kom", areaName: "Menoufia 2", brickName: "Shebin 3", captured: true }),
    "12 El Bahr St, Shebin El Kom · Area: Menoufia 2 · Brick: Shebin 3",
    "a vacant area's visit reads its address, area and brick, in that order",
  );
  assert.equal(placeOf({ address: "  12 El Bahr St  " }), "12 El Bahr St", "a typed address alone reads as it stands");
  assert.equal(placeOf({ captured: true }), "Location captured · no address could be read from it", "a capture nothing was read from still says so");
  assert.equal(placeOf({}), null, "a visit that recorded nothing at all prints nothing");
  assert.equal(
    placeOf({ address: "12 El Bahr St", areaName: "Menoufia 1", brickName: "Shebin 1" }),
    "12 El Bahr St · Area: Menoufia 1 · Brick: Shebin 1",
    "a visit OUTSIDE a vacant area shows what it recorded too, now that every single visit can record it (owner, 2026-10-20)",
  );
  assert.match(visitsServer, /in_vacant_territory, address, area_name, brick_name";/, "the visit reader reads what the vacant visit recorded");
  assert.match(
    functionBody(visitsServer, "function visitRowOf("),
    /placeText: visitPlaceText\(\{\s*address: textOrNull\(row\.address\),/,
    "the place is read off whatever the visit recorded",
  );
  assert.match(
    logBody,
    /vacant = isVacantOwnListArea\(reach, viewer\.org\.seats\.get\(customerSeatId \?\? ""\)\);/,
    "a customer of Manager's own list answers the vacancy question off his whole area (saved for real in phoenix-crm-manager-plan-review-fixes.test.ts)",
  );
  assert.match(
    logBody,
    /const chosen = await resolveChosenPlace\(writer, reach, body\.areaSeatId, body\.brickId\);/,
    "the area and brick he chose are checked the way Add a customer checks them",
  );
  assert.match(
    logBody,
    /area_code: chosen\.areaCode \?\? located\?\.areaCode \?\? null,/,
    "what he chose wins over what the capture read — the capture only fills what he left empty",
  );
  assert.match(logBody, /in_vacant_territory: vacant,\s*address,\s*\.\.\.place,/, "and the address is stored on every single visit, beside the area and brick");
  assert.equal(/address: vacant \? address : null/.test(visitsServer), false, "the save never throws away an address again");
  assert.match(
    todayBody,
    /const visit = visitOf\.get\(row\.customerId \? `c:\$\{row\.customerId\}` : `m:\$\{row\.managerCustomerId\}`\);/,
    "a planned customer is matched to its own visit",
  );
  assert.match(todayBody, /logged: visit !== undefined,[\s\S]*?place: visit\?\.placeText \?\? null,/, "and carries that visit's place");
  assert.match(
    todayBody,
    /visitId: visit\?\.id \?\? null,\s*detailComment: visit\?\.detailComment \?\? null,\s*detailEditedAt: visit\?\.detailEditedAt \?\? null,/,
    "and its id and write-up, so the screen can reopen the visit he logged",
  );
  assert.match(todayBody, /vacant: visit\.inVacantTerritory,\s*place: visit\.placeText,/, "an unplanned visit says what it recorded, not what the territory is today");
  const reportServer = source("src/lib/phoenix-crm/server/manager-plan-report.ts");
  assert.match(reportServer, /done = visit !== undefined;\s*place = visit\?\.placeText \?\? null;/, "a done single visit in the report carries the place it recorded");
  assert.match(reportServer, /own: visit\.managerCustomerId !== null,\s*place: visit\.placeText,/, "so does a visit made without a plan");
  assert.match(singleVisits, /\{customer\.place \? <VisitPlace place=\{customer\.place\} \/> : null\}/, "the Visits tab shows it under the customer");
  const reportScreen = source("src/components/phoenix-crm/manager-plan-team.tsx");
  assert.match(reportScreen, /\{customer\.place \? <ReportVisitPlace place=\{customer\.place\} \/> : null\}/, "the report shows it under a planned customer");
  assert.match(reportScreen, /\{visit\.place \? <ReportVisitPlace place=\{visit\.place\} \/> : null\}/, "and under a visit made without a plan");

  // ── His own visit on a VACANT territory is filed, not refused (owner, 2026-10-19) ───────────────
  // "It is a vacant area. So he must submit it there single." Double and Chain both need a rep, so
  // closing "My own visit" there too left Add visit a dead end: the option stayed pre-picked, he filled
  // the form to step 4 of 4, and the save answered "choose Double visit or Chain visit" — with neither
  // of them pickable. It now goes where it belongs instead.

  assert.match(
    visits,
    /ownVisitVacant: enteredAs === "manager" && \(isVacantTerritory\(seat\) \|\| occupantLeft\) && managerOwnVisitClosed,/,
    "the option re-opens only where nobody holds the seat, and only where it was closed in the first place",
  );
  // 🔴 The form asks the SAVE's own question about a rep who left: the save files a manager's single visit
  // on such a seat under My single visits, so the option must be pickable there, or the form offers only a
  // Double or a Chain that would credit the leaver.
  const formBody = functionBody(visits, "export async function loadVisitForm(");
  assert.match(
    formBody,
    /enteredAs === "manager" && !isVacantTerritory\(seat\) && !isTest\s*\? everyOccupantLeft\(seatOccupants\(seat\), today\)/,
    "read exactly where the save reads it: a manager, a seat somebody holds, the real world — and everyone on it, so a handover seat with one rep still working is not left",
  );
  assert.match(formBody, /everyOccupantLeft\(seatOccupants\(seat\), today\)\.catch\(\(\) => false\)/, "and an unreadable answer leaves the option as it was, never fails the form");
  const saveBody = functionBody(visits, "export async function saveVisit(");
  assert.match(
    saveBody,
    /if \(isVacantTerritory\(seat\) \|\| occupantLeft\) return await fileAsOwnSingleVisit\(viewer, visitId, visit, isTest\);\s*throw validationError\(MANAGER_OWN_VISIT_CLOSED\);/,
    "a vacant territory routes the visit; every territory with a rep still refuses it",
  );
  assert.match(saveBody, /filedAsOwnSingleVisit: false,/, "an ordinary visit says it stayed on this territory");

  // ── A seat two people hold: the manager says which rep his double or chain visit was with ────────
  // A handover puts the rep serving notice and the new hire on one seat, and the organogram's one "rep" is
  // only the last of them it read — so a manager's double visit was always filed under that one, whoever
  // was at the door. The rule itself is pinned in tests/phoenix-crm-rules.test.ts; this is the wiring.
  assert.match(
    formBody,
    /seatReps: enteredAs === "manager" && otherReps\.length > 1 \? otherReps\.map\(\(hrId\) => \(\{ hrId, name: nameOf\(names, hrId\) \}\)\) : \[\],/,
    "the form names both people only to a manager, and only on a seat two of them hold",
  );
  assert.match(formBody, /\.\.\.territoryPeople\(viewer\.org, \[seat\]\), \.\.\.seatOccupants\(seat\),/, "and reads both their names, never an HR id on screen");
  assert.match(saveBody, /repHrId: enteredAs === "manager" \? visit\.repHrId : null,/, "the save hands his answer to the participant check, and never a rep's");
  const logForm = source("src/components/phoenix-crm/visit-log-form.tsx");
  assert.match(logForm, /const asksRep = seatReps\.length > 1 && \(kind === "double" \|\| kind === "chain"\);/, "asked only for a double or a chain, only where two hold the seat");
  assert.match(logForm, /if \(asksRep && chosenRep === null\) return \{ ok: false, problem: CHOOSE_THE_REP \};/, "Log visit waits for the answer, in the save's own sentence");
  assert.match(logForm, /repHrId: chosenRep\?\.hrId \?\? null,/, "and the answer travels with the visit");
  assert.match(logForm, /\{asksRep \? \(/, "the question is drawn only when it is asked");
  // His own place among the managers is found through `personKey`, never `===` on two HR ids.
  assert.match(
    formBody,
    /chain\.find\(\(member\) => personKey\(member\.hrId\) === personKey\(viewer\.hrId\)\)\?\.position/,
    "a login id that differs in case from the organogram's key still finds him",
  );

  const filedBody = functionBody(visits, "async function fileAsOwnSingleVisit(");
  assert.match(
    filedBody,
    /const slotId = await plannedSingleVisitSlotFor\(viewer, visit\.customerId, isTest\);/,
    "the half-day his own plan already holds is found FIRST — Add visit knows nothing about his week, and an unplanned filing would spend a half-day he planned",
  );
  assert.match(filedBody, /await logManagerVisit\(viewer, \{/, "there is ONE writer of his own single visits, and this hands over to it rather than copying its rules");
  assert.match(
    filedBody,
    /pin: \{ lat: visit\.lat, lon: visit\.lon, accuracyMeters: visit\.accuracyMeters \}/,
    "Add visit will not save without a reading, so the vacant place rule is already answered by the pin it sends",
  );
  assert.match(filedBody, /isUnplanned: slotId === null,/, "planned or not is his own plan's word");
  assert.match(filedBody, /filedAsOwnSingleVisit: true,/, "and the answer says where the visit went");

  const slotLookup = functionBody(visitsServer, "export async function plannedSingleVisitSlotFor(");
  assert.match(slotLookup, /slot\.date === day && holdsPlannedDoctors\(slot\.kind\)/, "only TODAY's half-days that hold planned doctors are looked at");
  assert.match(
    slotLookup,
    /held\.find\(\(row\) => !row\.gone && row\.customerId === customerId\)\?\.slotId \?\? null/,
    "a customer since dropped from the half-day is not a planned visit",
  );

  assert.match(
    visitForm,
    /form\.ownVisitVacant\s*\? \{ value: "single", label: "My own visit", note: MANAGER_OWN_VISIT_ON_VACANT_NOTE \}/,
    "the form offers My own visit on a vacant territory",
  );
  assert.match(visitForm, /\? MANAGER_OWN_VISIT_ON_VACANT_LINE/, "and says where the visit goes, instead of sending him to another screen");
  assert.ok(
    visitForm.includes('form.enteredAs === "manager" && form.ownVisitClosed && (form.ownVisitVacant || !enteringManagerHasRep(form)) ? ('),
    "🔴 the line is drawn on a leaver's seat too: what this record does not keep is said before he fills it in",
  );
  assert.ok(MANAGER_OWN_VISIT_ON_VACANT_LINE.startsWith("No rep is working on this territory now."), "in words that fit a vacant seat and a rep who left");
  assert.equal(MANAGER_OWN_VISIT_ON_VACANT_NOTE, "Filed under My single visits", "the option says where it lands before he picks it");
  assert.match(
    MANAGER_OWN_VISIT_ON_VACANT_LINE,
    /It keeps the products, your comment and where you were\./,
    "and the line says what this record keeps — his own visits table has no room for the pharmacy, the kept audio, the objection, the next step or what he left",
  );
  assert.match(MANAGER_OWN_VISIT_ON_VACANT_SAVED, /My single visits/, "after the save he is told where to look for it");

  const visitsTab = source("src/components/phoenix-crm/visits-tab.tsx");
  assert.match(visitsTab, /if \(visit\.filedAsOwnSingleVisit\) onOwnSingleVisitSaved\?\.\(\);/, "the Visits tab reloads My single visits, not the day it is showing");
  assert.match(
    visitsTab,
    /\{visit\.filedAsOwnSingleVisit \? <span className="mt-1 block">\{MANAGER_OWN_VISIT_ON_VACANT_SAVED\}<\/span> : null\}/,
    "and the saved note tells him so",
  );
  assert.match(
    source("src/components/phoenix-crm/phoenix-crm-app.tsx"),
    /onOwnSingleVisitSaved=\{\(\) => setOwnSingleVisitNonce\(\(current\) => current \+ 1\)\}/,
    "the sibling panel holding the visit is the one remounted",
  );

  // ── He writes up a visit he already logged (owner, 2026-10-23) ────────────────────────────────
  // The whole point of the write-up is that it adds a SECOND account and moves nothing else: the
  // products, the door comment and a vacant area's recorded place are what his own report reads.
  const mine = { managerHrId: "B-116", actorHrId: "b-116 " };
  assert.equal(managerVisitDetailEditable(mine).editable, true, "his own visit is his to write up, HR ids folded");
  const another = managerVisitDetailEditable({ managerHrId: "B-120", actorHrId: "B-116" });
  assert.equal(another.editable, false, "another manager's visit is not");
  assert.equal(another.editable === false && another.reason, MANAGER_VISIT_DETAIL_FIXED_OTHER, "and it is refused with a sentence, not silence");
  assert.equal(
    managerVisitDetailEditable({ managerHrId: null, actorHrId: "B-116" }).editable,
    false,
    "a visit with no manager on it is nobody's to write up",
  );

  const emptyWriteUp = parseManagerVisitDetail({ visitId: "3F2504E0-4F89-11D3-9A0C-0305E82C3301", detailComment: "   " });
  assert.equal(emptyWriteUp.ok && emptyWriteUp.value.detailComment, null, "an empty box clears the write-up rather than storing blanks");
  assert.equal(
    parseManagerVisitDetail({ visitId: "not-a-uuid", detailComment: "x" }).ok,
    false,
    "an unreadable visit id is refused before anything is written",
  );
  const tooLong = parseManagerVisitDetail({ visitId: "3F2504E0-4F89-11D3-9A0C-0305E82C3301", detailComment: "x".repeat(MANAGER_VISIT_DETAIL_MAX + 1) });
  assert.equal(tooLong.ok, false, "and an account over the limit is refused");
  const kept = parseManagerVisitDetail({
    visitId: "3F2504E0-4F89-11D3-9A0C-0305E82C3301",
    detailComment: " what came of it ",
    products: ["Tebofortin"],
    comment: "the door comment",
  });
  assert.equal(kept.ok && kept.value.detailComment, "what came of it", "the write-up is trimmed and kept");
  assert.equal(kept.ok && "products" in kept.value, false, "and nothing else travels with it — not the products");
  assert.equal(kept.ok && "comment" in kept.value, false, "and not the comment he typed at the door");

  const managerVisits = source("src/lib/phoenix-crm/server/manager-visits.ts");
  const writeUp = functionBody(managerVisits, "export async function saveManagerVisitDetail(");
  assert.match(writeUp, /managerVisitDetailEditable\(\{ managerHrId: textOrNull\(visit\.manager_hr_id\)/, "whose visit it is comes off the visit's OWN row, never the request");
  assert.match(
    writeUp,
    /\.update\(\{ detail_comment: entry\.detailComment, detail_edited_at: entry\.detailComment \? new Date\(\)\.toISOString\(\) : null \}\)/,
    "the save moves those two columns and no other",
  );
  assert.equal(/\.update\(\{[^}]*\bcomment:/.test(writeUp), false, "the door comment is never overwritten by the write-up");
  assert.equal(/\.update\(\{[^}]*\bproducts:/.test(writeUp), false, "and neither are the products");
  assert.match(writeUp, /return loadManagerToday\(viewer, \{ test: isTest \}\)/, "it answers with today's view, so the screen refreshes from the save");
  // The POST sweep above is the standard: `read` at the door makes the SERVICE the gate, because a Medical
  // Rep holds `read` too. The one PATCH is held to it here — the writer check, then whose visit it is, then
  // the write.
  assert.ok(
    writeUp.indexOf("assertManagerPlanWriter(viewer)") >= 0 &&
      writeUp.indexOf("assertManagerPlanWriter(viewer)") < writeUp.indexOf("managerVisitDetailEditable(") &&
      writeUp.indexOf("managerVisitDetailEditable(") < writeUp.indexOf(".update({"),
    "the writer check and the owner check both stand before the write",
  );
  assert.deepEqual(
    accessRegistry
      .filter((entry) => entry.pattern.startsWith("/api/phoenix-crm/manager-plans") && entry.methods.includes("PATCH"))
      .map((entry) => entry.pattern),
    ["/api/phoenix-crm/manager-plans/visits"],
    "and it is the only PATCH in the module, so the POST sweep above still covers every other write",
  );

  assert.match(
    source("app/api/phoenix-crm/manager-plans/visits/route.ts"),
    /export async function PATCH\(request: Request\)[\s\S]*assertSameOriginMutation\(request\)[\s\S]*saveManagerVisitDetail\(viewer, body\)/,
    "the write-up is its own verb on the visits route, behind the same-origin check",
  );
  assert.match(
    source("src/lib/security/access-registry.ts"),
    /methods: \["PATCH"\], pattern: "\/api\/phoenix-crm\/manager-plans\/visits"/,
    "and it is declared, or the required validate job refuses the route",
  );

  const writeUpScreen = source("src/components/phoenix-crm/manager-single-visits.tsx");
  assert.match(writeUpScreen, /customer\.detailComment \? VISIT_DETAIL_EDIT_AGAIN : VISIT_DETAIL_EDIT_PROMPT/, "the button wears the REP's own words for the same act");
  assert.match(writeUpScreen, /visitDetailEditedLine\(customer\.detailEditedAt, cairoStamp\)/, "the edited line is the rep's too, stamped in Cairo");
  assert.match(writeUpScreen, /crmPatch<ManagerTodayView>\(VISITS, \{ visitId: customer\.visitId, detailComment: text, test \}, "today"\)/, "and it sends only the write-up");
  assert.equal(/<VisitWriteUp/.test(writeUpScreen.slice(writeUpScreen.indexOf("Not planned"))), true, "an unplanned logged visit can be written up");
  assert.match(writeUpScreen, /\{customer\.logged \? \(\s*<VisitWriteUp/, "and a planned one only once it is logged");

  const writeUpMigration = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261023035106_manager_visit_detail_writeup.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.match(writeUpMigration, /add column if not exists detail_comment text/, "the column the write-up lands in");
  assert.match(writeUpMigration, /add column if not exists detail_edited_at timestamptz/, "and the stamp beside it");

  // ── With a district manager (owner, 2026-10-23: "add an option for him to visit with DM … also GPM or PM") ──
  assert.equal(managerSlotKinds("dm").some((entry) => entry.key === "with_dm"), false, "a district manager is never offered With a district manager");
  for (const kind of ["rsm", "nsm", "pm"] as const) {
    assert.equal(managerSlotKinds(kind).some((entry) => entry.key === "with_dm"), true, `the ${kind} is offered With a district manager`);
  }
  const withDm = (extra: Record<string, unknown>) =>
    parseManagerSlotDraft({ date: "2026-10-25", half: "AM", kind: "with_dm", scopeDmSeatId: "DM-1", scopeLineCode: "pedia", ...extra });
  const parsedDm = withDm({ areaSeatIds: ["T-1", "T-2", "T-1", " "] });
  assert.equal(parsedDm.ok, true, "a with-DM half-day with ticked areas parses");
  if (parsedDm.ok) {
    assert.deepEqual(parsedDm.value.areaSeatIds, ["T-1", "T-2"], "its areas are kept once each, blanks dropped");
    assert.deepEqual(parsedDm.value.customers, [], "and it names no customer");
    assert.equal(parsedDm.value.scopeDmSeatId, "DM-1", "it keeps the district manager he picked");
    assert.equal(managerSlotScopeError("dm", parsedDm.value, []), "With a district manager is not one of a district manager's half-days.", "the save refuses it to a district manager");
    const scopes = [{ key: "dm:DM-1", dmSeatId: "DM-1", lineCode: "pedia", lineName: "Pedia", dmHrId: "B-1", regionSeatId: null, regionHrId: null }];
    assert.equal(managerSlotScopeError("nsm", parsedDm.value, scopes), null, "and lets a national sales manager plan it in one of his districts");
    assert.equal(managerSlotScopeError("nsm", { ...parsedDm.value, scopeDmSeatId: "DM-9" }, scopes), "Choose one of the district managers shown. Reload the page.", "but not in a district that is not his");
  }
  assert.equal(withDm({ areaSeatIds: [] }).ok, false, "with no area ticked it is refused");
  assert.equal(withDm({ scopeDmSeatId: null, scopeLineCode: "pedia", areaSeatIds: ["T-1"] }).ok, false, "a whole line has no district manager to go with");
  assert.equal(withDm({ areaSeatIds: ["T-1"], customers: [{ customerId: "00000000-0000-4000-8000-000000000001" }] }).ok, false, "and it carries areas, never customers");

  const chain = { kind: "chain", managerHrId: "B-1", seniorHrId: "B-50", productManagerHrId: null };
  assert.equal(countsAsPlannersVisitWithDm(chain, "B-50", "B-1"), true, "a chain visit naming the district manager and the NSM answers the half-day");
  assert.equal(countsAsPlannersVisitWithDm({ ...chain, managerHrId: "B-2" }, "B-50", "B-1"), false, "a chain visit with ANOTHER district manager does not");
  assert.equal(countsAsPlannersVisitWithDm({ kind: "double", managerHrId: "B-1", seniorHrId: null }, "B-50", "B-1"), false, "a double visit without him does not");
  assert.equal(countsAsPlannersVisitWithDm({ kind: "chain", managerHrId: "B-1", seniorHrId: null, productManagerHrId: "B-70" }, "B-70", "B-1"), true, "a product manager on the chain visit answers his own");
  assert.equal(countsAsPlannersVisitWithDm({ ...chain, managerHrId: null }, "B-50", null), true, "a vacant district asks the visit for him alone");

  const dmVisit = parseManagerDmVisit({ dm_hr_id: "b-1", areas: [{ seat_id: "T-1", area_code: "A1", area_name: "Nasr City", seat_ids: ["T-1", "T-3"] }, { seat_id: "" }] });
  assert.deepEqual(dmVisit, { dmHrId: "B-1", areas: [{ seatId: "T-1", areaCode: "A1", areaName: "Nasr City", seatIds: ["T-1", "T-3"] }] }, "the stored areas read back, an unnamed one dropped");
  assert.equal(parseManagerDmVisit({ areas: [] }), null, "no area is no content");
  assert.equal(
    managerEvidenceKey({ kind: "with_dm", repSeatId: null, date: "2026-10-25", customerId: null, managerCustomerId: null, areaSeatId: "T-1" }),
    "dm|2026-10-25|T-1",
    "one area on one day is one thing to do, whichever half holds it",
  );

  const withDmMigration = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261023233000_phoenix_crm_manager_plan_with_dm.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.match(withDmMigration, /kind = 'with_dm' and scope_dm_seat_id is not null/, "the database holds a with-DM half-day to a district manager");
  assert.match(withDmMigration, /elsif v_kind = 'with_dm' then\s+if v_planner = 'dm' then\s+raise exception 'phoenix_crm:manager_plan_bad_kind'/, "and refuses one from a district manager");

  // ── With my manager or product manager (owner, 2026-10-23: "in district managers account … follow organogram") ──
  assert.equal(managerSlotKinds("dm").some((entry) => entry.key === "with_senior"), true, "a district manager is offered With my manager or product manager");
  // The regional, national and product managers plan it too (owner, 2026-10-25: "in weekly plan for nsm make an
  // option to dv with product manager … same to product manager option 2 double visit with nsm").
  for (const kind of ["rsm", "nsm", "pm"] as const) {
    const entry = managerSlotKinds(kind).find((slot) => slot.key === "with_senior");
    assert.equal(entry?.label, MANAGER_PEER_SLOT_LABEL, `the ${kind} is offered With a manager or product manager`);
    assert.equal(managerSlotKinds(kind).some((slot) => slot.key === "with_dm"), true, `and the ${kind} keeps With a district manager beside it`);
  }
  assert.equal(managerSlotKinds("tm").some((entry) => entry.key === "with_senior"), false, "the Training Manager is never offered it");
  const withSenior = (extra: Record<string, unknown>) => parseManagerSlotDraft({ date: "2026-10-25", half: "AM", kind: "with_senior", ...extra });
  const parsedSenior = withSenior({ seniorHrId: "b-60", areaSeatIds: ["T-1", "T-1", "T-2"] });
  assert.equal(parsedSenior.ok, true, "a with-senior half-day with a pick and ticked areas parses");
  if (parsedSenior.ok) {
    assert.equal(parsedSenior.value.seniorHrId, "B-60", "the pick is kept as a person key");
    assert.deepEqual(parsedSenior.value.areaSeatIds, ["T-1", "T-2"], "its areas once each");
    assert.equal(managerSlotScopeError("dm", parsedSenior.value, []), null, "a district manager plans it in his own district");
    assert.equal(managerSlotScopeError("nsm", parsedSenior.value, []), "Choose the district manager first.", "anyone else names the district first");
    assert.equal(managerSlotScopeError("tm", parsedSenior.value, []), "The Training Manager plans With a rep, An area or Admin.", "and the Training Manager never plans it");
  }
  const scopedSenior = withSenior({ seniorHrId: "B-70", areaSeatIds: ["T-1"], scopeDmSeatId: "DM-1", scopeLineCode: "pedia" });
  assert.equal(scopedSenior.ok, true, "a with-senior half-day naming a district parses");
  if (scopedSenior.ok) {
    assert.equal(scopedSenior.value.scopeDmSeatId, "DM-1", "and keeps the district manager seat");
    assert.equal(managerSlotScopeError("dm", scopedSenior.value, []), "Your half-days are planned in your own district.", "a district manager's carries no scope");
    const scope = { key: "dm:DM-1", dmSeatId: "DM-1", lineCode: "pedia", lineName: "Pedia", dmHrId: "B-1", regionSeatId: "RSM-1", regionHrId: "B-60", regionCode: null };
    assert.equal(managerSlotScopeError("nsm", scopedSenior.value, [scope] as never), null, "a national manager plans it in a district shown to him");
    assert.equal(managerSlotScopeError("pm", scopedSenior.value, []), "Choose one of the district managers shown. Reload the page.", "never in one he was not shown");
  }
  assert.equal(withSenior({ areaSeatIds: ["T-1"] }).ok, false, "with nobody picked it is refused");
  assert.equal(withSenior({ seniorHrId: "B-60", areaSeatIds: [] }).ok, false, "with no area ticked it is refused");
  // The doctors are optional (owner, 2026-10-27: "he is not required to choose. He may choose or he may press the next").
  const seniorWithDoctor = withSenior({ seniorHrId: "B-60", areaSeatIds: ["T-1"], customers: [{ customerId: "00000000-0000-4000-8000-000000000001" }] });
  assert.equal(seniorWithDoctor.ok, true, "since 2026-10-27 a with-senior half-day may name doctors of the areas' lists");
  if (seniorWithDoctor.ok) assert.equal(seniorWithDoctor.value.customers.length, 1, "and keeps them");
  assert.equal(
    withSenior({ seniorHrId: "B-60", areaSeatIds: ["T-1"], customers: [{ managerCustomerId: "00000000-0000-4000-8000-000000000002" }] }).ok,
    false,
    "but never one of his own list — that stays a single visit's",
  );
  assert.equal(holdsPlannedDoctors("with_senior"), true, "its doctors are planned visits");
  const seniorPart = functionBody(source("src/components/phoenix-crm/manager-plan-board.tsx"), "function WithSeniorPart(");
  assert.match(
    functionBody(seniorPart, "const toggleArea = "),
    /if \(!on\) \{\s*askDrop\(seatId\);\s*return;\s*\}\s*setPickedArea\(seatId\);/,
    "the area he ticks is the list he sees (owner, 2026-10-27: \"every area he stands on its list appears\"), and an untick asks first (the role walk, 2026-10-28)",
  );
  assert.match(seniorPart, /label="Show the list of"/, "and with several ticked he can step back to any one of them");
  assert.equal(holdsPlannedDoctors("single_visit"), true, "as a single visit's are");
  assert.equal(holdsPlannedDoctors("with_rep"), false, "a rep's day holds none of the manager's own");
  const visitsSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-visits.ts", import.meta.url), "utf8"));
  assert.doesNotMatch(visitsSource, /kind === "single_visit"/, "My single visits reads every half-day that holds planned doctors, not single visits only");
  assert.ok((visitsSource.match(/holdsPlannedDoctors\(/g) ?? []).length >= 3, "today's list, the slot a visit answers and the asked slot all use it");
  const plansSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-plans.ts", import.meta.url), "utf8"));
  assert.match(plansSource, /"Choose customers of the areas you ticked only\."/, "the save keeps the doctors inside the ticked areas");
  const seniorCapSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-single-visit-cap.ts", import.meta.url), "utf8"));
  assert.match(seniorCapSource, /with_senior/, "a visit logged on a with-senior half-day never counts against the single-visit cap");
  const seniorDoctorsMigration = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261027140000_phoenix_crm_manager_plan_with_senior_doctors.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  const seniorBranch = seniorDoctorsMigration.slice(seniorDoctorsMigration.indexOf("elsif v_kind = 'with_senior' then"));
  assert.doesNotMatch(
    seniorBranch.slice(0, seniorBranch.indexOf("\n  else\n")),
    /jsonb_array_length\(v_customers\) > 0/,
    "and the database no longer refuses its doctors",
  );

  const rideChain = { kind: "chain", managerHrId: "B-1", seniorHrId: "B-60", productManagerHrId: null };
  assert.equal(countsAsDmsVisitWithSenior(rideChain, "B-1", "B-60"), true, "a chain visit naming him and the regional manager he picked answers it");
  assert.equal(countsAsDmsVisitWithSenior({ ...rideChain, seniorHrId: "B-61" }, "B-1", "B-60"), false, "a chain visit with ANOTHER senior does not");
  assert.equal(countsAsDmsVisitWithSenior({ ...rideChain, managerHrId: "B-2" }, "B-1", "B-60"), false, "nor one with another district manager");
  assert.equal(countsAsDmsVisitWithSenior({ kind: "chain", managerHrId: "B-1", seniorHrId: null, productManagerHrId: "B-70" }, "B-1", "B-70"), true, "a product manager he picked answers it from her own slot");
  assert.equal(countsAsDmsVisitWithSenior({ kind: "double", managerHrId: "B-1", seniorHrId: "B-60" }, "B-1", "B-60"), false, "only a chain visit carries the three of them");

  assert.equal(managerSeniorTitle("RSM"), "Regional sales manager", "an RSM seat reads as a regional manager");
  assert.equal(managerSeniorTitle("NSM"), "National sales manager", "and an NSM seat as the national sales manager");
  assert.equal(managerSeniorVisitTitle("Hafez Shehata", "Regional sales manager", "Nasr City"), "With Hafez Shehata (Regional sales manager) · Nasr City", "the half-day in a line");
  const seniorVisit = parseManagerSeniorVisit({ senior_hr_id: "b-60", role: "manager", title: "Regional sales manager", areas: [{ seat_id: "T-1", area_name: "Nasr City", seat_ids: ["T-1"] }] });
  assert.equal(seniorVisit?.seniorHrId, "B-60", "the stored pick reads back");
  assert.equal(parseManagerSeniorVisit({ senior_hr_id: "B-60", areas: [] }), null, "no area is no content");
  assert.equal(
    managerEvidenceKey({ kind: "with_senior", repSeatId: null, date: "2026-10-25", customerId: null, managerCustomerId: null, areaSeatId: "T-1" }),
    "sr|2026-10-25|T-1",
    "one area on one day is one thing to do",
  );
  const offerSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-plans.ts", import.meta.url), "utf8"));
  assert.match(offerSource, /managerChain\(viewer\.org, writer\.seat\.seatId\)/, "the picker is the organogram above his own seat");
  assert.match(offerSource, /await offerProductManagers\(writer\.seat\)/, "plus his line's product managers");
  assert.match(
    offerSource,
    /writer\.kind === "pm"[\s\S]*?seat\.tier === "RSM" \|\| seat\.tier === "NSM"[\s\S]*?return offers;/,
    "a product manager is offered the line's managers and never another product manager",
  );

  // Who a regional, national or product manager may pick, narrowed to the district he chose (owner, 2026-10-25).
  const offers = [
    { hrId: "B-60", role: "manager" as const, title: "Regional sales manager", lineCode: "pedia", seatId: "RSM-1", tier: "RSM" },
    { hrId: "B-61", role: "manager" as const, title: "Regional sales manager", lineCode: "pedia", seatId: "RSM-2", tier: "RSM" },
    { hrId: "B-50", role: "manager" as const, title: "National sales manager", lineCode: "pedia", seatId: "NSM-1", tier: "NSM" },
    { hrId: "B-70", role: "product_manager" as const, title: "Product Manager", lineCode: "pedia", seatId: null, tier: null },
    { hrId: "B-80", role: "manager" as const, title: "National sales manager", lineCode: "cns", seatId: "NSM-2", tier: "NSM" },
  ];
  assert.deepEqual(
    seniorOffersForScope(offers, { lineCode: "pedia", regionSeatId: "RSM-1" }).map((offer) => offer.hrId),
    ["B-60", "B-50", "B-70"],
    "the district's own regional manager, the national manager and the line's product managers — never another region's or line's",
  );
  assert.deepEqual(
    seniorOffersForScope(offers, { lineCode: "pedia", regionSeatId: null }).map((offer) => offer.hrId),
    ["B-50", "B-70"],
    "a district with no regional seat offers no regional manager",
  );
  assert.equal(seniorOffersForScope(offers, null).length, offers.length, "a district manager's own list is never narrowed");

  const peerChain = { kind: "chain", managerHrId: "B-60", seniorHrId: "B-50", productManagerHrId: null };
  assert.equal(countsAsPlannersVisitWithPeer(peerChain, "B-50", "B-60"), true, "a chain visit naming the national and the regional manager answers the national manager's half-day");
  assert.equal(countsAsPlannersVisitWithPeer(peerChain, "B-60", "B-50"), true, "and the regional manager's");
  assert.equal(
    countsAsPlannersVisitWithPeer({ kind: "chain", managerHrId: "B-50", seniorHrId: null, productManagerHrId: "B-70" }, "B-70", "B-50"),
    true,
    "a product manager with the national manager",
  );
  assert.equal(countsAsPlannersVisitWithPeer({ ...peerChain, seniorHrId: "B-51" }, "B-50", "B-60"), false, "a visit without him does not");
  assert.equal(countsAsPlannersVisitWithPeer(peerChain, "B-50", "B-50"), false, "never himself");
  assert.equal(countsAsPlannersVisitWithPeer({ ...peerChain, kind: "double" }, "B-50", "B-60"), false, "only a chain visit carries them both");
  const peerReportSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-plan-report.ts", import.meta.url), "utf8"));
  assert.match(peerReportSource, /if \(peerKey && countsAsPlannersVisitWithPeer\(visit, manager, peerKey\)\) keys\.add\(/, "the report reads Done from that visit");
  assert.match(peerReportSource, /plan\.plannerKind === "rsm" \|\| plan\.plannerKind === "nsm" \|\| plan\.plannerKind === "pm"/, "for the regional, national and product managers");

  const withSeniorMigration = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261023233002_phoenix_crm_manager_plan_with_senior.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.match(withSeniorMigration, /kind = 'with_senior' and scope_dm_seat_id is null and scope_line_code is null/, "the database holds a with-senior half-day in his own district");
  assert.match(withSeniorMigration, /elsif v_kind = 'with_senior' then\s+if v_planner <> 'dm' then\s+raise exception 'phoenix_crm:manager_plan_bad_kind'/, "and refused one from anyone but a district manager");
  const peerMigration = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261025020000_phoenix_crm_manager_plan_double_visit_partners.sql", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  assert.match(
    peerMigration,
    /kind = 'with_senior'\s+and \(\(scope_dm_seat_id is null and scope_line_code is null\) or \(scope_dm_seat_id is not null and scope_line_code is not null\)\)/,
    "since 2026-10-25 the database holds one in his own district or in a district manager's, both or neither",
  );
  assert.match(
    peerMigration,
    /elsif v_kind = 'with_senior' then\s+if v_planner = 'tm' then\s+raise exception 'phoenix_crm:manager_plan_bad_kind';\s+end if;\s+if v_planner <> 'dm' and v_scope_seat is null then\s+raise exception 'phoenix_crm:bad_input'/,
    "refuses the Training Manager, and anyone but a district manager without a district",
  );
  assert.match(peerMigration, /v_kind is distinct from 'with_dm' and v_kind is distinct from 'with_senior'\)\) then/, "and lets its scope through");

  // The picked person's side (owner, 2026-10-24: "calendar + notice"). Who an approved week names, grouped
  // per person in date order, never the district manager himself and never another kind.
  const area = (name: string) => ({ seatId: `SEAT-${name}`, areaCode: name, areaName: name, seatIds: [`SEAT-${name}`] });
  const picked = managerPlanWithYou("PD-0012", [
    { kind: "with_senior", date: "2026-11-02", half: "PM", areaName: "Behira 1", seniorVisit: { seniorHrId: "PD-0001", role: "manager", title: "Regional sales manager", areas: [area("Behira 1")] } },
    { kind: "with_senior", date: "2026-10-31", half: "AM", areaName: "Alex Center", seniorVisit: { seniorHrId: "pd-0001", role: "manager", title: "Regional sales manager", areas: [area("Alex Center")] } },
    { kind: "with_senior", date: "2026-11-01", half: "AM", areaName: "Alex West", seniorVisit: { seniorHrId: "A-8", role: "product_manager", title: "Group Product Manager", areas: [area("Alex West")] } },
    { kind: "with_senior", date: "2026-11-01", half: "PM", areaName: "Alex East", seniorVisit: { seniorHrId: "PD-0012", role: "manager", title: null, areas: [area("Alex East")] } },
    { kind: "with_rep", date: "2026-11-03", half: "AM", areaName: null, seniorVisit: null },
  ]);
  assert.deepEqual(
    picked,
    [
      { recipientHrId: "PD-0001", halves: [{ date: "2026-10-31", half: "AM", areaName: "Alex Center" }, { date: "2026-11-02", half: "PM", areaName: "Behira 1" }] },
      { recipientHrId: "A-8", halves: [{ date: "2026-11-01", half: "AM", areaName: "Alex West" }] },
    ],
    "one notice per picked person, his half-days in date order, never the district manager himself",
  );

  const withYouNames = new Map<string, string>([["PD-0012", "Merna Abohussien"], ["PD-0001", "Hafez Shehata"]]);
  const withYouNotice = {
    kind: "manager_plan" as const,
    seat: PDM,
    managerHrId: "PD-0012",
    recordId: UUID_A,
    planId: UUID_B,
    weekStart: "2026-10-31",
    note: null,
    customerName: null,
    byAdministrator: false,
    step: "with_you" as const,
    recipientHrId: "PD-0001",
    actorHrId: "PD-0001",
    version: 3,
    withYou: picked[0].halves,
  };
  const [toPicked] = managerPlanDeliveries(withYouNotice, withYouNames);
  assert.ok(toPicked, "the picked manager is told");
  assert.equal(toPicked.eventType, "manager_plan_with_you");
  assert.deepEqual(toPicked.recipients, ["PD-0001"], "the notice goes to the picked person alone");
  assert.equal(toPicked.title, "Merna Abohussien planned 2 half-days with you");
  assert.ok(toPicked.message.includes("morning in"), "it names the morning");
  assert.ok(toPicked.message.includes("afternoon in"), "and the afternoon");
  assert.ok(toPicked.message.includes("Alex Center") && toPicked.message.includes("Behira 1"), "and each area");
  assert.equal(toPicked.path, "/employee-portals/plans/calendar", "it opens the planning calendar the half-day is on");
  const [toOther] = managerPlanDeliveries({ ...withYouNotice, recipientHrId: "A-8", withYou: picked[1].halves }, withYouNames);
  assert.notEqual(toPicked.idempotencyKey, toOther?.idempotencyKey, "two picked people are two notices, never one swallowed as a repeat");
  assert.deepEqual(managerPlanDeliveries({ ...withYouNotice, withYou: [] }, withYouNames), [], "a week that names nobody tells nobody");
  assert.match(
    functionBody(plans, "export async function transitionManagerPlan("),
    /status === "approved"[\s\S]*plan\.plannerKind === "dm"[\s\S]*managerPlanWithYou\(plan\.managerHrId, await loadManagerSlotRows\(\[plan\.planId\]\)\)[\s\S]*step: "with_you"/,
    "the picked people are told when the district manager's week is approved",
  );

  // Calendars name the person: the district manager's own line and the planning calendar read "With PD-0001".
  assert.equal(managerHalfDayText({ kind: "with_senior", activityLabel: null, areaName: "Alex Center" }, null, "Hafez Shehata"), "With Hafez Shehata · Alex Center");
  assert.equal(managerHalfDayText({ kind: "with_senior", activityLabel: null, areaName: "Alex Center" }, null), "With a manager or product manager · Alex Center");

  // ── With BOTH of his managers (owner, 2026-11-17: PD-0012 goes with PD-0001 and Ali PD-0012 together) ──
  const bothParsed = withSenior({ seniorHrIds: ["pd-0001", "A-12", "PD-0001"], areaSeatIds: ["T-1"] });
  assert.equal(bothParsed.ok, true, "a half-day with two managers parses");
  if (bothParsed.ok) {
    assert.deepEqual(bothParsed.value.seniorHrIds, ["PD-0001", "A-12"], "everyone he ticked, once each, as person keys");
    assert.equal(bothParsed.value.seniorHrId, "PD-0001", "and the first of them in the place every reader of 'the manager' reads");
  }
  const olderPage = withSenior({ seniorHrId: "PD-0001", areaSeatIds: ["T-1"] });
  assert.equal(olderPage.ok && olderPage.value.seniorHrIds.join(), "PD-0001", "a page that sends one person still saves him");
  assert.equal(withSenior({ seniorHrIds: [], areaSeatIds: ["T-1"] }).ok, false, "nobody ticked is still refused");
  const storedBoth = parseManagerSeniorVisit({
    senior_hr_id: "PD-0001",
    role: "manager",
    title: "Regional sales manager",
    people: [
      { hr_id: "PD-0001", role: "manager", title: "Regional sales manager" },
      { hr_id: "a-12", role: "manager", title: "National sales manager" },
    ],
    areas: [{ seat_id: "T-1", area_name: "Alex West", seat_ids: ["T-1"] }],
  });
  assert.deepEqual(
    managerSeniorPeople(storedBoth).map((person) => [person.hrId, person.title]),
    [["PD-0001", "Regional sales manager"], ["A-12", "National sales manager"]],
    "the stored half-day reads back both managers, nearest first",
  );
  assert.deepEqual(managerSeniorPeople(seniorVisit).map((person) => person.hrId), ["B-60"], "a half-day saved before then reads as its one person");
  const toldBoth = managerPlanWithYou("PD-0012", [{ kind: "with_senior", date: "2026-11-18", half: "AM", areaName: "Alex West", seniorVisit: storedBoth }]);
  assert.deepEqual(toldBoth.map((entry) => entry.recipientHrId), ["PD-0001", "A-12"], "BOTH managers are told when the week is approved");
  assert.equal(
    managerSeniorPeopleTitle([{ name: "Hafez Shehata", title: "Regional sales manager" }, { name: "Abdelbaky Merna", title: "National sales manager" }], "Alex West"),
    "With Hafez Shehata (Regional sales manager) and Abdelbaky Merna (National sales manager) · Alex West",
    "the half-day names both in one line",
  );
  assert.equal(managerSeniorPeopleTitle([{ name: "Hafez Shehata", title: "Regional sales manager" }], "Nasr City"), managerSeniorVisitTitle("Hafez Shehata", "Regional sales manager", "Nasr City"), "one person reads as it always did");
  assert.equal(joinPeopleNames(["Hafez Shehata", "Abdelbaky Merna", "Mai Adel"]), "Hafez Shehata, Abdelbaky Merna and Mai Adel");
  const everyoneReportSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-plan-report.ts", import.meta.url), "utf8"));
  assert.ok(everyoneReportSource.includes("oneVisitNamesEveryone(keys, seatId, slot.date, seniorHrIds)"), "a rep's chain visit answers the half only when ONE visit names every person he planned");
  const everyoneSaveSource = stripComments(readFileSync(new URL("../src/lib/phoenix-crm/server/manager-plans.ts", import.meta.url), "utf8"));
  assert.ok(everyoneSaveSource.includes("const offer = chosen.length === askedKeys.size ? chosen[0] : undefined;"), "the save refuses the whole half when anyone ticked is not on the list");
  assert.ok(everyoneSaveSource.includes("people: chosen.map((entry) => ({ hr_id: entry.hrId, role: entry.role, title: entry.title }))"), "and stores everyone he ticked");
  const everyoneBoardSource = readFileSync(new URL("../src/components/phoenix-crm/manager-plan-board.tsx", import.meta.url), "utf8");
  assert.ok(everyoneBoardSource.includes("<CrmCheck checked={draft.seniorHrIds.includes(senior.hrId)}"), "the board offers each manager as a tick box, never a one-of choice");

  // ── The week's conversation (owner, 2026-11-01) ───────────────────────────────────────────────

  // It opens at the first send and stays open: a reopened week keeps `submitted_at`, so the thread never vanishes.
  assert.equal(managerPlanConversationOpen({ submittedAt: null }), false, "a week never sent has nobody on its approval, so no conversation");
  assert.equal(managerPlanConversationOpen({ submittedAt: "2026-10-30T08:00:00.000Z" }), true, "once sent it is open, at any status after that");

  // The people in the approval window read and reply; the rule is the hub's own, so the two cannot disagree.
  assert.equal(mayOpenManagerRecord(rep, "B-12", []), false, "a rep never reads a manager's conversation");
  assert.equal(mayOpenManagerRecord(otherDm, "B-12", ["PD-0001"]), false, "nor another district manager who is not on its approval");
  assert.equal(mayOpenManagerRecord(otherDm, "B-12", ["B-76"]), true, "the approver stored on the week does, wherever he sits");
  assert.equal(mayOpenManagerRecord(hafez, "PD-0040", []), true, "the manager above him does");
  assert.equal(mayOpenManagerRecord(dm, "B-12", []), true, "and so does the manager himself");

  // Who is told: the manager, the approval, and anyone who has already written; never the writer, never twice.
  assert.deepEqual(
    managerPlanConversationAudience({ managerHrId: "PD-0012", approverHrIds: ["PD-0001", null, "PD-0001", "A-8"], authorHrIds: ["B-10", "PD-0012", null], actorHrId: "A-8" }),
    ["PD-0012", "PD-0001", "B-10"],
    "one notice per person, the manager first and the writer left out",
  );
  assert.deepEqual(
    managerPlanConversationAudience({ managerHrId: "PD-0012", approverHrIds: ["PD-0001"], authorHrIds: [], actorHrId: "PD-0012" }),
    ["PD-0001"],
    "the manager writing tells his approver and not himself",
  );

  // The thread names the people it tells, on both screens.
  const conversationOnBoard = managerPlanConversationView({ planId: UUID_B, isTest: false, managerName: "Merna Abohussien", approverNames: ["Hafez Shehata", null], self: true });
  assert.equal(conversationOnBoard.url, `/api/phoenix-crm/manager-plans/conversation?plan=${UUID_B}`, "the plan travels in the address the thread reads and posts to");
  assert.match(conversationOnBoard.note, /^You and Hafez Shehata are told of every message in-app, by Telegram and on the phone\./, "his own screen says You");
  assert.doesNotMatch(conversationOnBoard.note, /email/i, "and never promises an email");
  const conversationInHub = managerPlanConversationView({ planId: UUID_B, isTest: true, managerName: "Merna Abohussien", approverNames: ["Hafez Shehata", "Abdelbaky Merna Abdelbaky"], self: false });
  assert.ok(conversationInHub.url.endsWith("&test=true"), "a test week stays a test week");
  assert.match(conversationInHub.note, /^Merna Abohussien, Hafez Shehata and Abdelbaky Merna Abdelbaky are told/, "an approver reads every name");
  assert.match(managerPlanConversationView({ planId: UUID_B, isTest: false, managerName: "Merna Abohussien", approverNames: [], self: false }).note, /^Merna Abohussien is told/, "one person reads as one");

  // The notice: its own event type, the message in full, and every message its own notice.
  const conversationNotice = {
    kind: "manager_plan" as const,
    seat: PDM,
    managerHrId: "PD-0012",
    recordId: UUID_A,
    planId: UUID_B,
    weekStart: "2026-10-31",
    customerName: null,
    byAdministrator: false,
    step: "conversation" as const,
    recipientHrId: "PD-0012",
    actorHrId: "PD-0001",
    version: null,
    note: "Move Tuesday to the afternoon",
    messageId: "message-1",
  };
  const [toManager] = managerPlanDeliveries(conversationNotice, withYouNames);
  assert.ok(toManager, "the manager is told");
  assert.equal(toManager.eventType, "manager_plan_conversation");
  assert.deepEqual(toManager.recipients, ["PD-0012"]);
  assert.equal(toManager.title, "New message on your weekly plan", "the manager reads it as his own week");
  assert.ok(toManager.message.includes("Move Tuesday to the afternoon"), "the message is in the notice in full");
  assert.ok(!PHOENIX_CRM_EMAIL_EVENT_TYPES.includes("manager_plan_conversation"), "it never emails, as no Phoenix CRM notice of his week does");
  assert.ok(!PHOENIX_CRM_PUSH_BLOCKED_EVENT_TYPES.includes("manager_plan_conversation"), "and it reaches the phone, as the note on the thread promises");
  const [toApprover] = managerPlanDeliveries({ ...conversationNotice, recipientHrId: "PD-0001" }, withYouNames);
  assert.equal(toApprover?.title, "New message on Merna Abohussien's weekly plan", "an approver is told whose week it is");
  assert.equal(toApprover?.path, toManager.path, "both land on the one page holding the thread");
  assert.notEqual(toApprover?.idempotencyKey, toManager.idempotencyKey, "two people are two notices");
  const [second] = managerPlanDeliveries({ ...conversationNotice, messageId: "message-2" }, withYouNames);
  assert.notEqual(second?.idempotencyKey, toManager.idempotencyKey, "a second message is never swallowed as a repeat of the first");

  // The thread stands on both screens, closed behind its button on his board and open beside the decision.
  assert.match(source("src/components/phoenix-crm/manager-plan-board.tsx"), /<RecordConversationThread base=\{plan\.conversation\.url\}[^>]*startClosed/, "his board opens it from a button");
  assert.match(source("src/components/approvals-hub/manager-plan-request-detail.tsx"), /<RecordConversationThread\b/, "the approval window shows it");
  assert.doesNotMatch(source("src/lib/phoenix-crm/server/manager-plan-conversation.ts"), /conversations\/notify/, "never the shared notifier, which emails the thread");
  assert.match(
    readFileSync(join(process.cwd(), "supabase/migrations/20261101114105_record_conversation_manager_plans.sql"), "utf8"),
    /check \(module in \('direct_orders', 'marketing_requests', 'manager_plans'\)\)/,
    "the table accepts the week's messages, or every post would fail on its check",
  );

  // Owner, 2026-11-01: "group product manager can optional choose customers or can only choose the area without
  // custromers also she can optionally plan am and pm"; asked who, "rasha only and nsms".
  assert.equal(managerCustomersOptional("nsm", false), true, "a national sales manager's customers are optional");
  assert.equal(managerCustomersOptional("pm", true), true, "the Group Product Manager's customers are optional");
  assert.equal(managerCustomersOptional("pm", false), false, "a Product Manager still names them");
  assert.equal(managerCustomersOptional("rsm", false), false, "a regional manager still names them");
  assert.equal(managerCustomersOptional("dm", false), false, "a district manager still names them");
  assert.equal(managerCustomersOptional("tm", false), false, "the Training Manager keeps her own rule");
  assert.equal(managerCustomersOptional("rsm", true), false, "the role is read only for a product manager");

  const optionalRep = { date: "2026-10-17", half: "AM", kind: "with_rep", repSeatId: D11.seatId, customers: [] };
  const optionalArea = { date: "2026-10-17", half: "AM", kind: "single_visit", areaSeatId: D12.seatId, customers: [] };
  assert.equal(parseManagerSlotDraft(optionalRep, { customersOptional: true }).ok, true, "the rep alone saves where customers are optional");
  assert.equal(parseManagerSlotDraft(optionalArea, { customersOptional: true }).ok, true, "the area alone saves where customers are optional");
  assert.equal(parseManagerSlotDraft(optionalRep, { customersOptional: false }).ok, false, "the rep alone is refused everywhere else");
  assert.equal(parseManagerSlotDraft(optionalArea).ok, false, "the area alone is refused everywhere else");
  assert.equal(parseManagerSlotDraft({ ...optionalRep, repSeatId: undefined }, { customersOptional: true }).ok, false, "the rep is never optional");
  assert.equal(parseManagerSlotDraft({ ...optionalArea, areaSeatId: undefined }, { customersOptional: true }).ok, false, "the area is never optional");

  // AM only or PM only: a morning left empty with its afternoon ahead walks on; the day's last half still says so.
  const emptyMorning = { dayText: "Wednesday", half: "AM" as const, problem: null, chosenScopeName: "Hafez Shehata", dayHasAPlan: false };
  assert.equal(managerNextHold({ ...emptyMorning, leavesTheDay: false }), null, "a plan for the afternoon only meets no warning on the morning");
  assert.equal(managerNextHold({ ...emptyMorning, half: "PM", leavesTheDay: true })?.once, true, "leaving the whole day empty still warns once");
  assert.equal(
    managerNextHold({ ...emptyMorning, problem: "choose the rep", leavesTheDay: false })?.once,
    false,
    "an unfinished half is never walked past, whichever half it is",
  );

  // What each half-day that names no customer is answered by, and counted under.
  assert.equal(
    managerEvidenceKey({ kind: "with_rep", repSeatId: "S-1", date: "2026-10-26", customerId: null, managerCustomerId: null, repAlone: true }),
    "tmrep|S-1|2026-10-26",
    "the rep alone is one row, one visit of his answers it",
  );
  assert.equal(
    managerEvidenceKey({ kind: "with_rep", repSeatId: "S-1", date: "2026-10-26", customerId: null, managerCustomerId: null }),
    null,
    "a with-a-rep customer row with no customer is not evidence",
  );
  assert.equal(
    managerEvidenceKey({ kind: "single_visit", repSeatId: null, date: "2026-10-26", customerId: null, managerCustomerId: null, areaSeatId: "T-1" }),
    "ownarea|2026-10-26|T-1",
    "the area alone is one row, keyed by the area",
  );
  assert.equal(
    managerEvidenceKey({ kind: "single_visit", repSeatId: null, date: "2026-10-26", customerId: "c1", managerCustomerId: null, areaSeatId: "T-1" }),
    "own|2026-10-26|c:c1",
    "a named customer keeps his own key",
  );

  const loggedVisits = [
    { id: "on-the-day", managerHrId: "A-8", visitDate: "2026-10-26", isUnplanned: true },
    { id: "planned-elsewhere", managerHrId: "A-8", visitDate: "2026-10-26", isUnplanned: false },
    { id: "another-day", managerHrId: "A-8", visitDate: "2026-10-27", isUnplanned: true },
    { id: "another-person", managerHrId: "B-155", visitDate: "2026-10-26", isUnplanned: true },
  ];
  assert.deepEqual(
    visitsAnsweringAnArea(loggedVisits, "A-8", "2026-10-26").map((visit) => visit.id),
    ["on-the-day"],
    "the area alone is answered by what he logged off the plan that day, nobody else's and no other day's",
  );

  // The day page agrees with the report: the row is answered by a visit, and no visit reads "Not on the plan" beside it.
  const dayVisit = (over: Partial<ManagerDayVisit>) => ({ id: "v1", source: "own", kind: "single_visit", planned: false, bucket: "AM", loggedHalf: "AM", customerKey: "c:c1", customerName: "Dr. Mona", withPeople: [], ...over }) as unknown as ManagerDayVisit;
  const dayPlanOf = (kind: ManagerSlotKind, name: string): ManagerDayPlan => ({
    sent: true,
    statusLine: "Sent",
    halves: [{ half: "AM", kind, kindLabel: "Label", title: "Title", note: null, customers: [{ key: null, name, own: false, flagLabel: null, outcome: "done", outcomeLabel: "Done", place: null }] }],
  });
  const areaDay = buildPlanVsActual(dayPlanOf("single_visit", "Nasr City"), [dayVisit({ id: "v1" }), dayVisit({ id: "v2", customerKey: "c:c2", customerName: "Dr. Salma" })]);
  assert.equal(areaDay.rows.find((row) => row.plan)?.actual?.id, "v1", "the area's row shows the visit that answers it");
  assert.equal(areaDay.summary.unplanned, 0, "a second customer of the area is not an unplanned visit");
  assert.deepEqual(areaDay.rows.map((row) => row.outcomeLabel), ["Done", "On the plan"], "and it never reads Not on the plan");
  const repDay = buildPlanVsActual(dayPlanOf("with_rep", "Ahmed Abdelbaky"), [dayVisit({ id: "v3", source: "ride_along", withPeople: [{ name: "Ahmed Abdelbaky", role: "Rep" }] })]);
  assert.equal(repDay.rows.find((row) => row.plan)?.actual?.id, "v3", "the rep's row shows the visit with that rep");
  assert.equal(repDay.summary.unplanned, 0, "and that visit is not unplanned");
  const nobodyPlanned = buildPlanVsActual({ ...dayPlanOf("single_visit", "Nasr City"), halves: [] }, [dayVisit({ id: "v4" })]);
  assert.equal(nobodyPlanned.summary.unplanned, 1, "with no area on the plan, an off-plan visit stays unplanned");

  // The screens and the save carry the option, and it comes from the role, never from the request's body.
  const optionalBoard = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(optionalBoard, /!byRegion && !customersOptional && draft\.customers\.length === 0/, "the board lets the rep go alone");
  assert.match(optionalBoard, /!customersOptional && draft\.customers\.length === 0\) return "choose at least one customer"/, "the board lets the area go alone");
  assert.match(optionalBoard, /const problem = draftProblem\(waiting, choosesADistrict\(held\), plansARegion\(held\), held\?\.customersOptional === true, adminParagraphRequired\(held\)\)/, "the save loop asks with the same option as the screen, or the half-day reads Saving soon and never goes");
  assert.match(optionalBoard, /function draftProblem\(draft: HalfDraft, choosesDistrict: boolean, byRegion: boolean, customersOptional: boolean, adminParagraph: boolean\)/, "no caller of the check can leave the option out");
  assert.match(optionalBoard, /!view\.customersOptional && nothingToTick/, "a rep with nothing to tick stays pickable where the rep alone is enough");
  assert.match(optionalBoard, /leavesTheDay: day\.halves\.indexOf\(currentHalf\) === day\.halves\.length - 1/, "Next knows when it leaves the day");
  assert.match(optionalBoard, /AM and PM are each optional\. Plan one of them or both\./, "the screen says AM and PM are each optional");
  const optionalPlans = source("src/lib/phoenix-crm/server/manager-plans.ts");
  assert.match(optionalPlans, /parseManagerSlotDraft\(body, \{ customersOptional: plansCustomersOptional\(viewer, writer\) \}\)/, "the save decides it on the server");
  assert.match(optionalPlans, /viewer\.role === GROUP_PRODUCT_MANAGER_PLAN_ROLE/, "the role tells the Group Product Manager from a Product Manager");
  const optionalMigration = readFileSync(join(process.cwd(), "supabase/migrations/20261101132835_phoenix_crm_manager_plan_optional_customers.sql"), "utf8");
  assert.match(optionalMigration, /not in \('tm', 'nsm', 'pm'\)/, "the database refuses the empty half-day for everyone else");
}

/**
 * How the manager's plan saves its half-days, run and not read (code review, 23 Dec 2026): a week switched during a save, a
 * save that never answers, a save that fails, and a page closing with two half-days on it.
 */
async function managerPlanSaveRunTests(): Promise<void> {
  type Board = { scope: string | null; version: number; weekStart: string };
  const weekA = "2026-12-19";
  const weekB = "2026-12-26";

  /** A server that keeps one version a week and refuses a stale one, and a page in front of it. */
  function page(drafts: Record<string, string>) {
    const server = { [weekA]: 1, [weekB]: 7 } as Record<string, number>;
    const seen = {
      again: 0,
      drafts: { ...drafts },
      flushed: [] as Array<{ keys: string[]; version: number | undefined }>,
      log: [] as string[],
      reloads: 0,
      screen: { drawn: { scope: null, version: 1, weekStart: weekA } as Board, readOnItsWay: false, week: null as string | null },
      states: [] as PlanSaveState[],
    };
    let shown = seen.screen.drawn;
    const io: PlanSaveIo<Board, string> = {
      again: () => void (seen.again += 1),
      drafts: () => seen.drafts,
      failure: (key, error) => `${key ?? "read"}: ${(error as Error).message}`,
      flush: async (halves, held) => void seen.flushed.push({ keys: halves.map(([key]) => key), version: held?.version }),
      judge: (_key, draft) => (draft === "unfinished" ? "not_ready" : draft === "same" ? "nothing" : "send"),
      mayHaveLanded: (error) => (error as { code?: string }).code === "offline",
      movedElsewhere: (error) => (error as Error).message === "version",
      onState: (state) => void seen.states.push(state),
      post: async (key, _draft, held) => {
        seen.log.push(`${key}@${held?.weekStart}:${held?.version}`);
        if (held?.version !== server[held!.weekStart]) throw new Error("version");
        server[held!.weekStart]! += 1;
        return { ...held!, version: server[held!.weekStart]! };
      },
      readWeek: async (board) => {
        seen.log.push(`read ${board!.weekStart}`);
        return { ...board!, version: server[board!.weekStart]! };
      },
      reload: () => void (seen.reloads += 1),
      settle: (key, draft) => {
        if (seen.drafts[key] === draft) delete seen.drafts[key];
      },
      shown: () => shown,
      take: (answer) => {
        const fits = planAnswerFits(answer, { readOnItsWay: seen.screen.readOnItsWay, scope: null, week: seen.screen.week });
        if (fits.isTheWeek) shown = answer;
        if (fits.draw) seen.screen.drawn = answer;
        else seen.reloads += 1;
      },
    };
    return {
      io,
      pickWeek: (week: string) => {
        seen.screen.week = week;
        shown = { scope: null, version: server[week]!, weekStart: week };
        seen.screen.drawn = shown;
      },
      seen,
      server,
      turn: newPlanSaveTurn(),
    };
  }

  // Two half-days, one after the other, each with the version the one before it left.
  const plain = page({ am: "x", pm: "y" });
  assert.equal(await runPlanSave(plain.turn, {}, plain.io), true);
  assert.deepEqual([plain.seen.log, plain.seen.drafts, plain.seen.states.at(-1)], [[`am@${weekA}:1`, `pm@${weekA}:2`], {}, { kind: "saved" }]);

  // One not finished stays, and the run says something is still unsaved.
  const unfinished = page({ am: "unfinished", pm: "y" });
  assert.equal(await runPlanSave(unfinished.turn, {}, unfinished.io), false);
  assert.deepEqual([unfinished.seen.drafts, unfinished.seen.states.at(-1)], [{ am: "unfinished" }, { kind: "idle" }]);

  // 🔴 The week switched while the first half-day was on its way: the second still goes with its own week's version, and
  // neither answer takes the screen from the week he picked.
  const switched = page({ am: "x", pm: "y" });
  const post = switched.io.post;
  const run = runPlanSave(switched.turn, {}, {
    ...switched.io,
    post: async (key, draft, held) => {
      if (key === "am") switched.pickWeek(weekB);
      return post(key, draft, held);
    },
  });
  assert.equal(await run, true);
  assert.deepEqual(switched.seen.log, [`am@${weekA}:1`, `pm@${weekA}:2`]);
  assert.equal(switched.seen.screen.drawn.weekStart, weekB, "the week he picked keeps the screen");
  assert.equal(switched.io.shown()?.weekStart, weekB, "and its version is the one kept");

  // 🔴 The same for the read a lost answer makes before the next save.
  const lost = page({ am: "x" });
  lost.turn.versionUnknown = true;
  const readWeek = lost.io.readWeek;
  await runPlanSave(lost.turn, {}, {
    ...lost.io,
    readWeek: async (board) => {
      const fresh = await readWeek(board);
      lost.pickWeek(weekB);
      return fresh;
    },
  });
  assert.equal(lost.seen.screen.drawn.weekStart, weekB, "a read of the old week never draws it over the new one");
  assert.deepEqual([lost.seen.log, lost.turn.versionUnknown], [[`read ${weekA}`, `am@${weekA}:1`], false], "read first, then sent");

  // 🔴 A save that never answers: its time limit ends it, so Send behind it gets an answer instead of waiting for ever.
  const hung = page({ am: "x" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  try {
    const hangs: typeof hung.io = { ...hung.io, post: () => crmPostWithin<Board>("/x", {}, "board", 20), readWeek: () => crmGetWithin<Board>("/x", "board", 20) };
    const autosave = runPlanSave(hung.turn, {}, hangs);
    const send = runPlanSave(hung.turn, { wait: true }, hangs);
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const never = new Promise<string>((resolve) => (giveUp = setTimeout(() => resolve("still waiting"), 5_000)));
    const answers = await Promise.race([Promise.all([autosave, send]), never]);
    clearTimeout(giveUp);
    assert.deepEqual(answers, [false, false], "both are answered");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual([hung.seen.drafts, hung.turn.saving, hung.turn.versionUnknown], [{ am: "x" }, false, true], "the half-day stays, and the week is read before it is sent again");
  assert.equal(hung.seen.states.at(-1)?.kind, "failed");

  // Send behind a save that is fine waits, then sends only what is left.
  const behind = page({ am: "x" });
  const first = runPlanSave(behind.turn, {}, behind.io);
  behind.seen.drafts.pm = "typed while it saved";
  assert.deepEqual(await Promise.all([first, runPlanSave(behind.turn, { wait: true }, behind.io)]), [true, true]);
  assert.deepEqual([behind.seen.log, behind.seen.drafts], [[`am@${weekA}:1`, `pm@${weekA}:2`], {}], "the one typed meanwhile is saved, the first is not sent twice");

  // A timer that fires during a save does not wait: it is armed again when that save ends.
  const timer = page({ am: "x" });
  const busy = runPlanSave(timer.turn, {}, timer.io);
  assert.equal(await runPlanSave(timer.turn, {}, timer.io), false);
  await busy;
  assert.equal(timer.seen.again, 1);

  // 🔴 A failed save: his edit stays, nothing after it is sent, and the answer is no, so the other week does not open.
  const failed = page({ am: "x", pm: "y" });
  failed.server[weekA] = 5;
  assert.equal(await runPlanSave(failed.turn, { wait: true }, failed.io), false);
  assert.deepEqual([failed.seen.drafts, failed.seen.reloads, failed.seen.states.at(-1)], [{ am: "x", pm: "y" }, 1, { kind: "failed", message: "am: version" }]);
  assert.equal(failed.turn.versionUnknown, false, "a refusal is an answer: nothing was lost");

  // 🔴 The page closes with two half-days on it: one request holds both, and the week is read before the next save.
  const closing = page({ am: "x", pm: "y", sat: "unfinished", sun: "same" });
  await runPlanSave(closing.turn, { keepalive: true }, closing.io);
  assert.deepEqual(closing.seen.flushed, [{ keys: ["am", "pm"], version: 1 }]);
  assert.equal(closing.turn.versionUnknown, true);

  // The server saves them in order, each with the version the one before it left.
  const versions: unknown[] = [];
  const saved = await savePlanHalvesInOrder(["am", "pm"], 3, async (_half, version) => (versions.push(version), { version: Number(version) + 1 }), (board) => board.version);
  assert.deepEqual([versions, saved], [[3, 4], { version: 5 }]);
  const tried: string[] = [];
  await assert.rejects(
    savePlanHalvesInOrder(["am", "pm"], 3, async (half) => {
      tried.push(half);
      if (half === "am") throw new Error("refused");
      return { version: 4 };
    }, (board) => board.version),
    /refused/,
  );
  assert.deepEqual(tried, ["am", "pm"], "one refused half-day never costs the other");
  assert.match(source("app/api/phoenix-crm/manager-plans/route.ts"), /body\?\.halves === undefined \? await saveManagerPlanSlot\(viewer, body\) : await saveManagerPlanHalves\(viewer, body\)/);
}
