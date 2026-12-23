/**
 * Phoenix CRM — "Manager's own list" and the customers a district manager chooses for a single visit.
 *
 * Owner, 2026-10-16: "the district manager should have two lists. The list which is of all his medical
 * reps and a separate list that he did the single visits before." The two are NEVER merged: a customer
 * he adds himself lives in `phoenix_crm_manager_customers`, graded by him (A/B/C and the potential
 * grade), with NO validation step ("there will not be validation because they are managers"). Its
 * speciality, phone, address and brick are optional (owner, 2026-10-18): filled in by hand, or by Capture
 * location, whose address, area and brick are resolved here, server-side. The area and the brick are
 * cascading drop-lists over the region he plans in. A name he
 * types that is already on one of the lists is OFFERED first — namesakes are real, so he may still say it
 * is a different person. Taking a customer off his own list waits for his RSM/NSM's approval.
 *
 * Widened (owner, 2026-10-17) to the regional, national and product managers: each keeps a list of his
 * own the same way, its areas are every area he plans in (`managerWriterReach`), and a removal goes to the
 * people his week goes to (`managerApproversFor`).
 *
 * 🔴 NOTHING HERE TOUCHES A REP'S LIST. No row is written to `phoenix_crm_customers` or
 * `phoenix_crm_places`, and nothing in his own list counts in a rep's or the district's coverage, call
 * rate, frequency or target.
 */

import { loadBrickCentroids } from "@/lib/crm/brick-geo";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { parseCapturedFix, parseCustomerPhone } from "@/lib/phoenix-crm/entry-rules";
import {
  areaRepNames,
  isSeatlessPlannerKind,
  managerAskStage,
  managerScopeTerritories,
  managerWriterTerritories,
  matchCustomerName,
  missingManagerCustomerField,
  sameCustomerName,
  MANAGER_CUSTOMER_ADDRESS_MAX,
  MANAGER_PLAN_NOTE_MAX,
  MANAGER_PLAN_REASON_MAX,
  VACANT_LIST_LABEL,
  type ManagerPlanWriter,
  type NameCandidate,
} from "@/lib/phoenix-crm/manager-plan-rules";
import { compareFoldedNames } from "@/lib/phoenix-crm/name-fold";
import { customerKindProblem, splitCustomerKind } from "@/lib/phoenix-crm/speciality-list";
import { personKey, territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { testModeFor, worldFor, type PhoenixCrmViewer, type TestWorldRead } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { oneRowPerDoctor } from "@/lib/phoenix-crm/server/duplicate-customers";
import {
  assertManagerPlanWriter,
  managerAskDeciderRole,
  managerPlace,
  managerPlanChoices,
  managerPlanWriterFor,
  readsManagerPlanOf,
  resolveManagerPlanReader,
} from "@/lib/phoenix-crm/server/manager-plan-reach";
import { managerApproversFor, managerWriterReach, managerWriterScopes } from "@/lib/phoenix-crm/server/manager-plan-writers";
import { notifyPhoenixCrm } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { resolvePinGeography, territoryOfSeat } from "@/lib/phoenix-crm/server/place-location";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function record(raw: unknown): Row {
  return (raw && typeof raw === "object" ? raw : {}) as Row;
}

function cleanText(value: unknown, max: number, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw validationError(`${field} could not be read.`);
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length > max) throw validationError(`Keep ${field.toLowerCase()} under ${max} characters.`);
  return text.length > 0 ? text : null;
}

// ── Manager's own list ──────────────────────────────────────────────────────────────────────────

/** "removal_first_approved": his regional manager agreed, and the NSM above him decides next (owner, 2026-10-17). */
export type ManagerCustomerStatus = "active" | "removal_pending" | "removal_first_approved" | "removed";

export type ManagerCustomerView = {
  id: string;
  name: string;
  /** Where he calls on the customer — a clinic, a hospital, a contract (owner, 2026-11-19). */
  customerType: string | null;
  speciality: string | null;
  phone: string | null;
  contactNote: string | null;
  grade: string;
  potentialGrade: string;
  comment: string | null;
  areaSeatId: string | null;
  areaName: string | null;
  /** Where his captured location resolved, when he captured one: the address, then the brick. */
  address: string | null;
  brickName: string | null;
  hasPin: boolean;
  status: ManagerCustomerStatus;
  statusLabel: string;
  removalReason: string | null;
  removalDecisionNote: string | null;
};

const OWN_COLUMNS =
  "id, manager_hr_id, line_code, name, customer_type, speciality, phone, contact_note, grade, potential_grade, comment, area_seat_id, area_code, area_name, pin_lat, pin_lon, pin_address, pin_brick_name, status, removal_reason, removal_requested_at, removal_approver_hr_id, removal_second_approver_hr_id, removal_first_decided_at, removal_first_decided_by_hr_id, removal_first_decided_role, removal_decided_at, removal_decided_by_hr_id, removal_decided_role, removal_decision_note, is_test, created_at";

function statusLabelOf(status: ManagerCustomerStatus): string {
  if (status === "removal_pending") return "Waiting to come off the list";
  if (status === "removal_first_approved") return "Waiting for the second approval to come off the list";
  if (status === "removed") return "Off the list";
  return "On the list";
}

/** The fields a removal's deciders and the Hub read, beyond what Manager's own list shows. */
type ManagerCustomerRemoval = {
  managerHrId: string;
  approverHrId: string | null;
  secondApproverHrId: string | null;
  firstDecidedAt: string | null;
  firstDecidedByHrId: string | null;
  firstDecidedRole: string | null;
  decidedAt: string | null;
  decidedByHrId: string | null;
  decidedRole: string | null;
  isTest: boolean;
  removalRequestedAt: string | null;
};

function viewOf(row: ManagerCustomerView & ManagerCustomerRemoval): ManagerCustomerView {
  const {
    managerHrId: _manager,
    approverHrId: _approver,
    secondApproverHrId: _second,
    firstDecidedAt: _firstAt,
    firstDecidedByHrId: _firstBy,
    firstDecidedRole: _firstRole,
    decidedAt: _at,
    decidedByHrId: _by,
    decidedRole: _role,
    isTest: _test,
    removalRequestedAt: _requested,
    ...view
  } = row;
  return view;
}

function managerCustomerOf(raw: unknown): (ManagerCustomerView & ManagerCustomerRemoval) | null {
  const row = record(raw);
  const id = textOrNull(row.id);
  const managerHrId = personKey(textOrNull(row.manager_hr_id));
  const name = textOrNull(row.name);
  if (!id || !managerHrId || !name) return null;
  const status: ManagerCustomerStatus =
    row.status === "removal_pending" || row.status === "removal_first_approved" || row.status === "removed" ? row.status : "active";
  return {
    id,
    managerHrId,
    name,
    customerType: textOrNull(row.customer_type),
    speciality: textOrNull(row.speciality),
    phone: textOrNull(row.phone),
    contactNote: textOrNull(row.contact_note),
    grade: textOrNull(row.grade) ?? "",
    potentialGrade: textOrNull(row.potential_grade) ?? "",
    comment: textOrNull(row.comment),
    areaSeatId: textOrNull(row.area_seat_id),
    areaName: textOrNull(row.area_name),
    address: textOrNull(row.pin_address),
    brickName: textOrNull(row.pin_brick_name),
    hasPin: row.pin_lat !== null && row.pin_lat !== undefined,
    status,
    statusLabel: statusLabelOf(status),
    removalReason: textOrNull(row.removal_reason),
    removalRequestedAt: textOrNull(row.removal_requested_at),
    removalDecisionNote: textOrNull(row.removal_decision_note),
    approverHrId: personKey(textOrNull(row.removal_approver_hr_id)),
    secondApproverHrId: personKey(textOrNull(row.removal_second_approver_hr_id)),
    firstDecidedAt: textOrNull(row.removal_first_decided_at),
    firstDecidedByHrId: personKey(textOrNull(row.removal_first_decided_by_hr_id)),
    firstDecidedRole: textOrNull(row.removal_first_decided_role),
    decidedAt: textOrNull(row.removal_decided_at),
    decidedByHrId: personKey(textOrNull(row.removal_decided_by_hr_id)),
    decidedRole: textOrNull(row.removal_decided_role),
    isTest: row.is_test === true,
  };
}

/** His own list, in one world: every customer still on it (and those waiting to come off), by name. */
export async function loadManagerCustomers(managerHrId: string, isTest: boolean): Promise<ManagerCustomerView[]> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_manager_customers")
        .select(OWN_COLUMNS)
        .eq("manager_hr_id", managerHrId)
        .eq("is_test", isTest)
        .neq("status", "removed"),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  return rows
    .map(managerCustomerOf)
    .filter((row): row is NonNullable<ReturnType<typeof managerCustomerOf>> => row !== null)
    .map(viewOf)
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * The pins of these own-list customers, by id — the "Best order" button's read (owner, 15 Dec 2026), which keeps
 * every point on the server and sends the browser only an order. A customer with no pin carries nulls.
 */
export async function loadManagerCustomerPins(ids: ReadonlyArray<string>): Promise<Map<string, { lat: unknown; lon: unknown }>> {
  const pins = new Map<string, { lat: unknown; lon: unknown }>();
  for (const part of chunk(dedupeIds(ids), 100)) {
    const rows = await fetchAllRowsKeyset<Row>(
      () => getSupabaseAdmin().from("phoenix_crm_manager_customers").select("id, pin_lat, pin_lon").in("id", part),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
    for (const row of rows) pins.set(String(row.id), { lat: row.pin_lat, lon: row.pin_lon });
  }
  return pins;
}

/** One own-list customer by its id. */
export async function loadManagerCustomerRow(id: string) {
  const rows = await fetchAllRowsKeyset<Row>(
    () => getSupabaseAdmin().from("phoenix_crm_manager_customers").select(OWN_COLUMNS).eq("id", id),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  return rows.length > 0 ? managerCustomerOf(rows[0]) : null;
}

export type ManagerOwnListView = {
  isTest: boolean;
  mode: "own" | "pick";
  /** The managers to choose whose list — himself first when he keeps one too. Null when there is nobody to choose. */
  managers: Array<{ hrId: string; name: string; place: string }> | null;
  canWrite: boolean;
  manager: { hrId: string; name: string } | null;
  /** The areas he plans in, for Add a customer. */
  areas: Array<{ seatId: string; areaName: string }>;
  customers: ManagerCustomerView[];
  /** Who decides a removal: the first person his week goes to. */
  approverName: string | null;
};

/** May he change his own list on screen? A district manager needs `create`; the others plan by seat or role. */
function writesOwnList(viewer: PhoenixCrmViewer, writer: ManagerPlanWriter | null, asked: string): boolean {
  if (!writer || asked !== viewer.hrId || (viewer.isSuperAdmin && !viewer.isTestPersona)) return false;
  return writer.kind === "dm" ? viewer.canCreate : true;
}

/** GET: Manager's own list — his own, or the list of a manager a reader above him picked. */
export async function loadManagerOwnList(viewer: PhoenixCrmViewer, raw: { manager: unknown; test: unknown }): Promise<ManagerOwnListView> {
  const isTest = testModeFor(viewer, raw.test);
  const reader = resolveManagerPlanReader(viewer, raw.manager);
  // The managers to choose between — himself first when he keeps a list of his own too.
  const choices = managerPlanChoices(viewer, reader);
  const selfHrId = personKey(viewer.hrId);
  const pickNames = choices ? await loadPeopleNames(choices.map((entry) => entry.hrId)) : new Map<string, string>();
  const managers = choices
    ? choices
        .map((entry) => ({ hrId: entry.hrId, name: nameOf(pickNames, entry.hrId), place: managerPlace(entry.seat, entry.kind, entry.jobTitle) }))
        .sort(
          (left, right) =>
            Number(right.hrId === selfHrId) - Number(left.hrId === selfHrId) || left.place.localeCompare(right.place) || left.name.localeCompare(right.name),
        )
    : null;
  const asked = reader.managerHrId;
  if (!asked) return { isTest, mode: reader.mode, managers, canWrite: false, manager: null, areas: [], customers: [], approverName: null };
  if (!readsManagerPlanOf(viewer, asked)) throw forbiddenError("Manager's own list is read by that manager and the managers above.");
  const writer = managerPlanWriterFor(viewer, asked);
  const [approvers, reach] = writer
    ? await Promise.all([managerApproversFor(viewer.org, writer), managerWriterReach(viewer, writer)])
    : [null, [] as OrgSeat[]];
  const approverHrId = approvers?.firstHrId ?? null;
  const [customers, names] = await Promise.all([loadManagerCustomers(asked, isTest), loadPeopleNames([asked, approverHrId])]);
  return {
    isTest,
    mode: reader.mode,
    managers,
    canWrite: writesOwnList(viewer, writer, asked),
    manager: { hrId: asked, name: nameOf(names, asked) },
    areas: areasOf(reach),
    customers,
    approverName: approverHrId ? nameOf(names, approverHrId) : null,
  };
}

function areasOf(seats: ReadonlyArray<OrgSeat>): Array<{ seatId: string; areaName: string }> {
  const seen = new Set<string>();
  const out: Array<{ seatId: string; areaName: string }> = [];
  for (const seat of seats) {
    const key = seat.areaCode ?? seat.areaName ?? seat.seatId;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ seatId: seat.seatId, areaName: seat.areaName ?? territoryName(seat) });
  }
  return out.sort((left, right) => left.areaName.localeCompare(right.areaName));
}

// ── A single visit's customers: the area's rep list and his own ─────────────────────────────────

/**
 * One area he may make single visits in, by its AREA NAME. 🔴 A VACANT one is offered too, named as an area
 * like any other (owner, 2026-10-19: "make the vacant areas appear named as areas"), and choosing it opens
 * the list its seat still holds — the previous rep's, since a list belongs to the seat, not the person.
 */
export type ManagerAreaChoice = { seatId: string; areaName: string; repName: string | null; vacant: boolean };

/** The areas of these territories, one per area, by name — a vacant one marked, never dropped. */
export function managerAreaChoices(seats: ReadonlyArray<OrgSeat>, names: ReadonlyMap<string, string>): ManagerAreaChoice[] {
  const areas = new Map<string, OrgSeat[]>();
  for (const seat of seats) {
    const key = seat.areaCode ?? seat.areaName ?? seat.seatId;
    areas.set(key, [...(areas.get(key) ?? []), seat]);
  }
  const out: ManagerAreaChoice[] = [];
  for (const group of areas.values()) {
    // The area stands under its first territory, but it is vacant only when EVERY territory of it is: a region
    // or line scope can hold a vacant one beside a held one, and every held one names its rep.
    const first = group[0]!;
    const repName = areaRepNames(group, (hrId) => nameOf(names, hrId));
    out.push({ seatId: first.seatId, areaName: first.areaName ?? territoryName(first), repName, vacant: repName === null });
  }
  return out.sort((left, right) => left.areaName.localeCompare(right.areaName));
}

/**
 * The seat `managerAreaChoices` offers this seat's AREA under — one area holds several rep seats, and only
 * the first of them is listed, so a form that opened its area drop-list on the customer's own rep seat
 * would show a blank area (owner, 2026-10-20, the single-visit place block). Null when the seat is outside
 * his reach, or when nothing was asked.
 */
export function areaChoiceSeatOf(seats: ReadonlyArray<OrgSeat>, seatId: string | null | undefined): string | null {
  if (!seatId) return null;
  const seat = seats.find((entry) => entry.seatId === seatId) ?? null;
  if (!seat) return null;
  const key = seat.areaCode ?? seat.areaName ?? seat.seatId;
  return seats.find((entry) => (entry.areaCode ?? entry.areaName ?? entry.seatId) === key)?.seatId ?? seat.seatId;
}

/** A territory nobody holds: its list is the previous rep's, and a visit to one of its doctors records where he is. */
export function isVacantTerritory(seat: Pick<OrgSeat, "occupantHrId"> | null | undefined): boolean {
  return Boolean(seat) && !personKey(seat?.occupantHrId);
}

/**
 * 🔴 WHETHER A CUSTOMER OF MANAGER'S OWN LIST IS IN A VACANT AREA. He is filed under his AREA, which stands under its
 * first territory (`managerAreaChoices`), so the whole area answers: vacant only when every territory of it he reaches
 * is empty. Every form and every save asks this one question. A rep's customer is on a territory: `isVacantTerritory`.
 */
export function isVacantOwnListArea(reach: ReadonlyArray<OrgSeat>, seat: OrgSeat | null | undefined): boolean {
  if (!seat) return false;
  const areaKey = (entry: OrgSeat) => entry.areaCode ?? entry.areaName ?? entry.seatId;
  const area = reach.filter((entry) => areaKey(entry) === areaKey(seat));
  return (area.length > 0 ? area : [seat]).every((entry) => isVacantTerritory(entry));
}

export type AreaCustomer = {
  customerId: string;
  name: string;
  grade: string | null;
  speciality: string | null;
  listType: "AM" | "PM";
  seatId: string;
  /** The rep holding the territory; null when it is vacant. */
  repName: string | null;
  /** The territory is vacant: this is the previous rep's list, and a visit records an address or a location. */
  vacant: boolean;
};

/**
 * The customers of the rep lists of these seats — AM and PM, active or not validated yet; never a pharmacy.
 * A doctor entered twice on one rep's list comes back once (`oneRowPerDoctor`, owner 2026-10-28) — the
 * plan board's area list (single visit, With my manager), My single visits and the Add a customer match all read this.
 */
async function loadRepListCustomers(seatIds: ReadonlyArray<string>, isTest: boolean): Promise<Row[]> {
  const rows: Row[] = [];
  for (const part of chunk(dedupeIds(seatIds), 50)) {
    rows.push(
      ...(await fetchAllRowsKeyset<Row>(
        () =>
          getSupabaseAdmin()
            .from("phoenix_crm_customers")
            .select("id, seat_id, name, grade, speciality, list_type, status, created_at")
            .in("seat_id", part)
            .eq("is_test", isTest)
            .in("status", ["active", "pending"])
            .in("list_type", ["AM", "PM"]),
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      )),
    );
  }
  return oneRowPerDoctor(rows);
}

export type AreaCustomersView = {
  /** `vacant`: nobody holds the area, so `repList` is the previous rep's list. */
  area: { seatId: string; areaName: string; vacant: boolean } | null;
  repList: AreaCustomer[];
  ownList: ManagerCustomerView[];
};

/** "Choose an area of your own district." — or, for a manager who picks a scope, of the district he picked. */
function outsideReach(writer: ManagerPlanWriter): string {
  return writer.kind === "dm" ? "Choose an area of your own district." : "Choose an area of a district you plan in.";
}

/**
 * The territories the area list may read: his whole reach, or — a regional, national or product manager who
 * names the half's scope — that district's or line's only. Owner walk, 2026-10-28: a product manager's Pedia
 * day with one district manager listed the Anti Infective reps' doctors of the same area beside the Pedia
 * ones, so one hospital and one doctor showed twice. The area is matched within the scope, never across it.
 */
async function areaListReach(viewer: PhoenixCrmViewer, writer: ManagerPlanWriter, rawScope: unknown): Promise<OrgSeat[]> {
  if (writer.kind === "dm") return managerWriterReach(viewer, writer);
  const scopes = await managerWriterScopes(viewer, writer);
  const key = typeof rawScope === "string" ? rawScope.trim() : "";
  const scope = key ? (scopes.find((entry) => entry.key === key) ?? null) : null;
  if (key && !scope) throw forbiddenError("Choose a district or line you plan in.");
  return scope ? managerScopeTerritories(viewer.org, scope, writer.hrId) : managerWriterTerritories(viewer.org, writer, scopes);
}

/**
 * GET: the customers he chooses from for a single visit in one area he plans in — that area's rep lists
 * (every territory of the area, a vacant one included) and Manager's own list. His own only. `scope` is the
 * half's district or line (`managerScopeKey`); a district manager's is his own district and sends none.
 */
export async function loadAreaCustomers(viewer: PhoenixCrmViewer, raw: { area: unknown; test: unknown; scope?: unknown }): Promise<AreaCustomersView> {
  const writer = assertManagerPlanWriter(viewer);
  const isTest = testModeFor(viewer, raw.test);
  const district = await areaListReach(viewer, writer, raw.scope);
  const chosen = district.find((seat) => seat.seatId === raw.area) ?? null;
  if (!chosen) throw forbiddenError(outsideReach(writer));
  const areaKey = chosen.areaCode ?? chosen.areaName ?? chosen.seatId;
  const seats = district.filter((seat) => (seat.areaCode ?? seat.areaName ?? seat.seatId) === areaKey);
  const [rows, ownList, names] = await Promise.all([
    loadRepListCustomers(seats.map((seat) => seat.seatId), isTest),
    loadManagerCustomers(viewer.hrId, isTest),
    loadPeopleNames(seats.map((seat) => seat.occupantHrId)),
  ]);
  const repOf = new Map(seats.map((seat) => [seat.seatId, seat.occupantHrId ? nameOf(names, seat.occupantHrId) : null]));
  const vacantSeats = new Set(seats.filter((seat) => isVacantTerritory(seat)).map((seat) => seat.seatId));
  const repList = rows
    .flatMap((row): AreaCustomer[] => {
      const customerId = textOrNull(row.id);
      const seatId = textOrNull(row.seat_id);
      const listType = row.list_type === "AM" || row.list_type === "PM" ? row.list_type : null;
      if (!customerId || !seatId || !listType) return [];
      return [
        {
          customerId,
          name: textOrNull(row.name) ?? "Customer",
          grade: textOrNull(row.grade),
          speciality: textOrNull(row.speciality),
          listType,
          seatId,
          repName: repOf.get(seatId) ?? null,
          vacant: vacantSeats.has(seatId),
        },
      ];
    })
    .sort((left, right) => compareFoldedNames(left.name, right.name));
  return {
    area: { seatId: chosen.seatId, areaName: chosen.areaName ?? territoryName(chosen), vacant: seats.every((seat) => isVacantTerritory(seat)) },
    repList,
    ownList: ownList.filter((customer) => customer.status === "active"),
  };
}

// ── A name he typed: the match first ────────────────────────────────────────────────────────────

/** `vacant`: a doctor of a territory nobody holds — a rep list's, or one of his own list in a vacant area; `seatId` is that territory. */
export type CustomerMatch = NameCandidate & {
  detail: string;
  vacant: boolean;
  seatId: string | null;
  /** The seat the AREA drop-list lists this customer's area under — one seat per area (`areaChoiceSeatOf`). */
  areaSeatId: string | null;
};

/**
 * POST: the customers already on his reps' lists or his own list under the name he typed, so he can pick
 * the existing one rather than add a second (owner, 2026-10-16). Folded the way the duplicate board folds
 * names. An offer, never a decision: namesakes are real.
 */
export async function matchManagerCustomer(viewer: PhoenixCrmViewer, raw: unknown): Promise<CustomerMatch[]> {
  const writer = assertManagerPlanWriter(viewer);
  const body = record(raw);
  const isTest = testModeFor(viewer, body.test);
  const typed = cleanText(body.name, 200, "The name");
  if (!typed) return [];
  const district = await managerWriterReach(viewer, writer);
  return matchCustomerName(typed, await nameCandidates(viewer, district, isTest));
}

/** Every customer on his reps' lists and his own active list, as the match offers them. */
async function nameCandidates(viewer: PhoenixCrmViewer, district: ReadonlyArray<OrgSeat>, isTest: boolean): Promise<CustomerMatch[]> {
  const [rows, own, names] = await Promise.all([
    loadRepListCustomers(district.map((seat) => seat.seatId), isTest),
    loadManagerCustomers(viewer.hrId, isTest),
    loadPeopleNames(district.map((seat) => seat.occupantHrId)),
  ]);
  const seatById = new Map(district.map((seat) => [seat.seatId, seat]));
  return [
    ...rows.flatMap((row): CustomerMatch[] => {
      const id = textOrNull(row.id);
      const name = textOrNull(row.name);
      const seat = seatById.get(String(row.seat_id ?? ""));
      if (!id || !name || !seat) return [];
      const vacant = isVacantTerritory(seat);
      const whose = vacant ? VACANT_LIST_LABEL : `${seat.occupantHrId ? nameOf(names, seat.occupantHrId) : "No rep"}'s list`;
      const detail = [textOrNull(row.speciality), whose, seat.areaName].filter(Boolean).join(" · ");
      return [{ id, name, source: "rep", detail, vacant, seatId: seat.seatId, areaSeatId: areaChoiceSeatOf(district, seat.seatId) }];
    }),
    ...own
      .filter((customer) => customer.status === "active")
      .map((customer): CustomerMatch => ({
        id: customer.id,
        name: customer.name,
        source: "own",
        detail: [customer.speciality, "Manager's own list", customer.areaName].filter(Boolean).join(" · "),
        // His own list carries the area the customer is in, so it answers vacancy the way a rep seat does.
        // Flatly false left the form asking nothing for a customer the area screen demanded an address for.
        vacant: isVacantOwnListArea(district, viewer.org.seats.get(customer.areaSeatId ?? "")),
        seatId: customer.areaSeatId,
        areaSeatId: customer.areaSeatId,
      })),
  ];
}

// ── Adding one ──────────────────────────────────────────────────────────────────────────────────

const EGYPT = { latMin: 21.5, latMax: 32, lonMin: 24, lonMax: 37.5 };

/** The captured fix he sent, read and held to Egypt, or null when he sent none. */
function readCapturedFix(body: Row): { lat: number; lon: number; accuracyMeters: number | null } | null {
  const rawPin = record(body.pin);
  if (rawPin.lat === undefined && rawPin.lon === undefined) return null;
  const fix = parseCapturedFix(rawPin, "The location could not be read. Press Capture location again, or type the address, brick and area.");
  if (!fix.ok) throw validationError(fix.error);
  const { lat, lon, accuracyMeters } = fix.value;
  if (lat < EGYPT.latMin || lat > EGYPT.latMax || lon < EGYPT.lonMin || lon > EGYPT.lonMax) {
    throw validationError("This location is outside Egypt. Capture it again at the customer, or type the address, brick and area.");
  }
  return { lat, lon, accuracyMeters };
}

export type ManagerCustomerLocated = {
  address: string | null;
  /** The brick the capture fell in, when it is a brick of an area he plans in — the form selects it. */
  brickId: string | null;
  brickName: string | null;
  areaName: string | null;
  /** The area of his reach the capture fell in, when it fell in one of them; null leaves his choice as it is. */
  areaSeatId: string | null;
};

/** The bricks of one area he plans in — the second drop-list of the area → brick cascade. */
export type ManagerAreaBricks = { bricks: Array<{ id: string; name: string }> };

/**
 * The active bricks of one area code, by name. Read through the brick index the capture resolver already
 * uses (`loadBrickCentroids`: only bricks that still exist and are active, shared across requests for five
 * minutes), so the drop-list and the capture can never disagree about which bricks an area has.
 */
async function activeBricksOfArea(areaCode: string | null | undefined): Promise<Array<{ id: string; name: string }>> {
  if (!areaCode) return [];
  const seen = new Map<string, string>();
  for (const brick of await loadBrickCentroids()) {
    if (brick.areaCode === areaCode && !seen.has(brick.brickId)) seen.set(brick.brickId, brick.brickName ?? brick.brickId);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * GET: the bricks of one area he plans in, for the brick drop-list under the area drop-list (owner,
 * 2026-10-18: "based on his region make the area and brick drop-list cascading"). The area must be one of
 * his own reach — the district for a district manager, the districts he plans in for the others.
 */
export async function loadAreaBricks(viewer: PhoenixCrmViewer, raw: { area: unknown }): Promise<ManagerAreaBricks> {
  const writer = assertManagerPlanWriter(viewer);
  const district = await managerWriterReach(viewer, writer);
  const chosen = district.find((seat) => seat.seatId === raw.area) ?? null;
  if (!chosen) throw forbiddenError(outsideReach(writer));
  return { bricks: await activeBricksOfArea(chosen.areaCode) };
}

/**
 * POST: where a captured location is — the address, the area and the brick — so the form can fill them in
 * the moment he presses Capture location (owner, 2026-10-17: "capture the location and the capture fills
 * these fields"). The same resolver and the same territory the add itself uses, so what he sees filled in is
 * what the add would have resolved. The brick comes back only when it sits in an area of his reach, because
 * the form selects it from that area's drop-list. Writes nothing; whatever the capture could not read stays
 * as it was, for him to fill in or leave empty.
 */
export async function locateManagerCustomer(viewer: PhoenixCrmViewer, raw: unknown): Promise<ManagerCustomerLocated> {
  const writer = assertManagerPlanWriter(viewer);
  const body = record(raw);
  const fix = readCapturedFix(body);
  if (!fix) throw validationError("The location could not be read. Press Capture location again, or fill the address, area and brick in yourself.");
  const district = await managerWriterReach(viewer, writer);
  const { areaCode: _areaCode, ...located } = await locateInReach(district, fix, body.areaSeatId);
  return located;
}

/**
 * Where a captured fix is, read against the territories he plans in — the ONE reading behind Capture
 * location on Add a customer and on a single visit to a vacant area's doctor (owner, 2026-10-19), so what
 * the form fills in is what the save stores. `hintSeatId` is the territory he is working in, which breaks a
 * near tie between brick centres. The brick is kept only when it sits in an area of his reach.
 */
export async function locateInReach(
  district: ReadonlyArray<OrgSeat>,
  fix: { lat: number; lon: number; accuracyMeters: number | null },
  hintSeatId: unknown,
): Promise<ManagerCustomerLocated & { areaCode: string | null }> {
  const chosen = district.find((entry) => entry.seatId === hintSeatId) ?? null;
  const geography = await resolvePinGeography(fix, territoryOfSeat(chosen ?? {}));
  const inReach = geography.areaCode ? district.find((entry) => entry.areaCode === geography.areaCode) : undefined;
  const brickId = inReach && geography.brickId ? geography.brickId : null;
  return {
    address: geography.address,
    brickId,
    brickName: brickId ? geography.brickName : null,
    areaName: geography.areaName,
    areaSeatId: inReach?.seatId ?? null,
    areaCode: geography.areaCode,
  };
}

/** The area and brick a form sent back, checked the way Add a customer checks them. */
export type ChosenPlace = { areaCode: string | null; areaName: string | null; brickId: string | null; brickName: string | null; areaSeatId: string | null };

/**
 * The area of his reach he chose, and a brick of THAT area when he chose one — the area → brick cascade's
 * answer, checked on the server (owner, 2026-10-20: the single-visit form wears the same place block as
 * Add a customer, so it is checked by the same reading). Neither is required: an empty choice reads as
 * nothing chosen, and the capture's own reading fills the gaps.
 */
export async function resolveChosenPlace(writer: ManagerPlanWriter, district: ReadonlyArray<OrgSeat>, areaSeatId: unknown, brickId: unknown): Promise<ChosenPlace> {
  const empty: ChosenPlace = { areaCode: null, areaName: null, brickId: null, brickName: null, areaSeatId: null };
  const asked = typeof areaSeatId === "string" ? areaSeatId.trim() : "";
  const askedBrick = cleanText(brickId, 40, "The brick");
  if (!asked) {
    // A brick belongs to an area: without the area there is nothing to check it against.
    if (askedBrick) throw validationError("Choose the area the customer is in before the brick.");
    return empty;
  }
  const area = district.find((entry) => entry.seatId === asked) ?? null;
  if (!area) throw forbiddenError(outsideReach(writer));
  const brick = askedBrick ? ((await activeBricksOfArea(area.areaCode)).find((entry) => entry.id === askedBrick) ?? null) : null;
  if (askedBrick && !brick) throw validationError("Choose a brick of the area you chose.");
  return {
    areaCode: area.areaCode ?? null,
    areaName: area.areaName ?? territoryName(area),
    brickId: brick?.id ?? null,
    brickName: brick?.name ?? null,
    areaSeatId: area.seatId,
  };
}

/**
 * POST: a customer he adds to his own list. The name, the grade and the potential grade and an area of his
 * region are what it needs, and the customer's type — a clinic or a polyclinic also its speciality (owner,
 * 2026-11-19: "only clinics need one", which replaces the 2026-10-18 "optional" for a clinic's speciality);
 * the phone, the address and the brick are all OPTIONAL (owner, 2026-10-18: "make everything we did optional"), as are a contact note and a comment. The brick is one of the
 * chosen area's own bricks, picked from the drop-list, never typed. NO accuracy gate and no photo ("he is a
 * manager, not a rep at a door"). Never a validation step.
 *
 * What he saw is what is saved: the address he sees (typed, or filled in by Capture location) is stored as
 * it stands, and the brick is the one he picked. Typed or captured, they live in `pin_address`,
 * `pin_brick_id` and `pin_brick_name` (a row with no `pin_lat` was filled in by hand).
 */
export async function addManagerCustomer(viewer: PhoenixCrmViewer, raw: unknown): Promise<ManagerCustomerView> {
  const writer = assertManagerPlanWriter(viewer);
  const body = record(raw);
  const isTest = testModeFor(viewer, body.test);
  const name = cleanText(body.name, 200, "The name");
  // Picked from the two lists, or an "Other" text — folded into the list names they spell, and kept apart
  // (owner, 2026-11-19). A form one release behind sends no type; its speciality still decides the pair.
  const kind = splitCustomerKind({ customerType: cleanText(body.customerType, 120, "The type"), speciality: cleanText(body.speciality, 120, "The speciality") });
  const kindProblem = customerKindProblem({ ...kind, listType: null });
  if (kindProblem && (kind.customerType || "customerType" in body)) throw validationError(kindProblem);
  const speciality = kind.speciality;
  const address = cleanText(body.address, MANAGER_CUSTOMER_ADDRESS_MAX, "The address");
  const brickId = cleanText(body.brickId, 40, "The brick");
  const contactNote = cleanText(body.contactNote, 300, "The contact note");
  const comment = cleanText(body.comment, MANAGER_PLAN_NOTE_MAX, "The comment");
  const phone = parseCustomerPhone(body.phone);
  if (!phone.ok) throw validationError(phone.error);
  const lacking = missingManagerCustomerField({ name, areaChosen: true, grade: body.grade, potentialGrade: body.potentialGrade });
  if (lacking) throw validationError(lacking);
  const district = await managerWriterReach(viewer, writer);
  const area = district.find((entry) => entry.seatId === body.areaSeatId) ?? null;
  if (!area) throw validationError(writer.kind === "dm" ? "Choose the area of your district the customer is in." : "Choose the area the customer is in.");
  const brick = brickId ? ((await activeBricksOfArea(area.areaCode)).find((entry) => entry.id === brickId) ?? null) : null;
  if (brickId && !brick) throw validationError("Choose a brick of the area you chose.");
  // The same name already on a list is asked about before a second one is saved (owner walk, 2026-10-28).
  // The form asks first; this holds when the save went before its look-up came back.
  if (body.differentCustomer !== true) {
    const same = (await nameCandidates(viewer, district, isTest)).filter((candidate) => sameCustomerName(candidate.name, name));
    if (same.length > 0) {
      throw conflictError(`${same[0].name} is already on a list (${same.map((entry) => entry.detail).join("; ")}). Choose that one rather than adding the same customer twice.`);
    }
  }

  let pin: Row = {};
  const fix = readCapturedFix(body);
  if (fix) {
    const { lat, lon, accuracyMeters } = fix;
    const geography = await resolvePinGeography({ lat, lon, accuracyMeters }, territoryOfSeat(area));
    pin = {
      pin_lat: lat,
      pin_lon: lon,
      pin_accuracy_meters: accuracyMeters,
      pin_governorate: geography.governorate,
      pin_area_code: geography.areaCode,
      pin_area_name: geography.areaName,
      pin_brick_distance_km: geography.brickDistanceKm,
      pin_brick_lookup: geography.brickLookup,
      pinned_at: new Date().toISOString(),
    };
  }

  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_manager_customers")
    .insert({
      manager_hr_id: viewer.hrId,
      // A product manager sits on no seat: the customer carries the line of the area he is in.
      line_code: writer.seat?.lineCode ?? area.lineCode ?? null,
      name,
      customer_type: kind.customerType,
      speciality,
      phone: phone.value,
      contact_note: contactNote,
      grade: body.grade,
      potential_grade: body.potentialGrade,
      comment,
      area_seat_id: area.seatId,
      area_code: area.areaCode ?? null,
      area_name: area.areaName ?? territoryName(area),
      pin_address: address,
      pin_brick_id: brick?.id ?? null,
      pin_brick_name: brick?.name ?? null,
      ...pin,
      status: "active",
      created_by_hr_id: viewer.hrId,
      is_test: isTest,
    })
    .select(OWN_COLUMNS)
    .single();
  if (error) throw error;
  const added = managerCustomerOf(data);
  if (!added) throw conflictError("The customer could not be added. Reload the page and try again.");
  return viewOf(added);
}

// ── Taking one off his own list ─────────────────────────────────────────────────────────────────

/**
 * POST: he asks to take a customer off his own list; his RSM/NSM decides (owner, 2026-10-16). 🔴 After a
 * regional manager agrees, the national sales manager above him approves too (owner, 2026-10-17,
 * "Week + edit asks + removals"), so the second approver is stored on the ask as on the week.
 */
export async function requestManagerCustomerRemoval(viewer: PhoenixCrmViewer, raw: unknown): Promise<ManagerCustomerView> {
  const writer = assertManagerPlanWriter(viewer);
  const body = record(raw);
  const isTest = testModeFor(viewer, body.test);
  const id = textOrNull(body.id);
  if (!id) throw validationError("This customer could not be read. Reload the page.");
  const row = await loadManagerCustomerRow(id);
  if (!row || row.managerHrId !== viewer.hrId || row.isTest !== isTest) throw notFoundError("This customer is no longer on Manager's own list. Reload the page.");
  const reason = cleanText(body.reason, MANAGER_PLAN_REASON_MAX, "The reason");
  if (!reason || reason.length < 3) throw validationError("Write why the customer should come off your list.");
  const approvers = await managerApproversFor(viewer.org, writer);
  const approverHrId = approvers.firstHrId;
  await callPhoenixCrm<Row>("phoenix_crm_request_manager_customer_removal", {
    p: {
      manager_customer_id: id,
      actor_hr_id: viewer.hrId,
      approver_hr_id: approverHrId,
      second_approver_hr_id: approvers.secondHrId,
      reason,
      is_test: isTest,
    },
  });
  if (approverHrId && (writer.seat || isSeatlessPlannerKind(writer.kind))) {
    await notifyPhoenixCrm(
      {
        kind: "manager_plan",
        seat: writer.seat,
        plannerKind: writer.kind,
        step: "removal_waiting",
        recipientHrId: approverHrId,
        managerHrId: viewer.hrId,
        actorHrId: viewer.hrId,
        recordId: id,
        planId: null,
        weekStart: null,
        version: Date.now(),
        note: reason,
        customerName: row.name,
        byAdministrator: false,
      },
      isTest,
    );
  }
  const updated = await loadManagerCustomerRow(id);
  if (!updated) throw notFoundError("This customer is no longer on Manager's own list. Reload the page.");
  return viewOf(updated);
}

/**
 * POST: the holder of the removal's step — his regional manager first, then the national sales manager
 * stored on the ask — or the Administrator in place of either, approves (or passes it on) or refuses
 * taking a customer off his list. The page names the step it showed, so a step already decided is never
 * decided again as the next one.
 */
export async function decideManagerCustomerRemoval(
  viewer: PhoenixCrmViewer,
  raw: unknown,
  read?: TestWorldRead,
): Promise<{ id: string; status: ManagerCustomerStatus }> {
  const body = record(raw);
  const decision = body.decision;
  if (decision !== "approve" && decision !== "refuse") throw validationError("Choose Approve or Refuse.");
  const id = textOrNull(body.id);
  if (!id) throw validationError("This customer could not be read. Reload the page.");
  const isTest = worldFor(viewer, body.test, read);
  const row = await loadManagerCustomerRow(id);
  if (!row || row.isTest !== isTest) throw notFoundError("This customer is no longer on Manager's own list. Reload the page.");
  const stage = managerAskStage(row.status);
  if (!stage || (body.stage !== undefined && body.stage !== stage)) throw conflictError("This ask has already moved on. Reload the page.");
  const role = managerAskDeciderRole(viewer, { stage, approverHrId: row.approverHrId, secondApproverHrId: row.secondApproverHrId, isTest });
  if (!role) {
    throw forbiddenError(
      stage === "second"
        ? "This removal is waiting for its second approver, who decides this step."
        : "This removal is decided by the manager it was sent to.",
    );
  }
  // The decision is on the ask the approver read. A refused ask raised again is a NEW ask with its own
  // time, so a page left open on the old one cannot approve the new one unread.
  const requestedAt = textOrNull(body.requestedAt);
  if (!requestedAt || requestedAt !== row.removalRequestedAt) {
    throw conflictError("This ask changed since you opened it. Reload the page and read it again.");
  }
  const note = cleanText(body.note, MANAGER_PLAN_REASON_MAX, "The note");
  if (decision === "refuse" && !note) throw validationError("Write why the customer stays on the list.");
  const result = record(
    await callPhoenixCrm<Row>("phoenix_crm_decide_manager_customer_removal", {
      p: { manager_customer_id: id, decision, actor_hr_id: viewer.hrId, actor_role: role, stage, note, is_test: isTest },
    }),
  );
  // The seat the notice is filed on: the manager's own (none for a product manager, who still is told).
  const owner = managerPlanWriterFor(viewer, row.managerHrId);
  const seat = owner?.seat ?? null;
  const tells = owner !== null && (seat !== null || isSeatlessPlannerKind(owner.kind));
  const passedOn = result.status === "removal_first_approved";
  if (owner && tells && passedOn && row.secondApproverHrId) {
    // The first approver agreed: the second decides next. The customer stays on the list, and the
    // manager is told nothing yet — his own requests list says who it waits on.
    await notifyPhoenixCrm(
      {
        kind: "manager_plan",
        seat,
        plannerKind: owner.kind,
        step: "removal_waiting",
        recipientHrId: row.secondApproverHrId,
        managerHrId: row.managerHrId,
        actorHrId: viewer.hrId,
        recordId: id,
        planId: null,
        weekStart: null,
        version: Date.now(),
        note: row.removalReason,
        customerName: row.name,
        byAdministrator: role === "administrator",
        secondStep: true,
      },
      isTest,
    );
  } else if (owner && tells) {
    await notifyPhoenixCrm(
      {
        kind: "manager_plan",
        seat,
        plannerKind: owner.kind,
        step: "removal_decided",
        recipientHrId: row.managerHrId,
        managerHrId: row.managerHrId,
        actorHrId: viewer.hrId,
        recordId: id,
        planId: null,
        weekStart: null,
        version: Date.now(),
        note,
        customerName: row.name,
        byAdministrator: role === "administrator",
        approved: decision === "approve",
      },
      isTest,
    );
  }
  const status: ManagerCustomerStatus = result.status === "removed" ? "removed" : passedOn ? "removal_first_approved" : "active";
  return { id, status };
}
