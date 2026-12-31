/**
 * Phoenix CRM — reading the Potential summary (the CEO, 27 Dec 2026, through the owner): the table of reps by range, the
 * customers behind a figure, and one customer's visits. The words, the ranges and the addresses are in
 * `potential-ranges-rules.ts`.
 *
 * THE TABLE AND THE LIST BEHIND IT ARE ONE READ, `heldRangeCustomers`, with the Customer potential dashboard's own filters,
 * so a figure and the customers it opens can never disagree.
 *
 * 🔴 THE READ IS HELD, AND NOTHING WAITS FOR A QUESTION IT DOES NOT NEED (owner, 27 Dec 2026: "make the page faster its too
 * slow", "make it more faster"). The dashboard's read brought every customer with every pharmacy by day, 1.5 MB, to print
 * about 100 numbers, once for the table and again for each list, and every question waited for the one before it.
 *
 * VISITS ARE COUNTED AS EVERY VISIT FIGURE COUNTS THEM (`phoenix_crm_countable_visits_with_history`). A manager's own
 * visits stand beside a figure and never inside it. One left out of the KPIs for a fake location is in no count;
 * `leftOutSight` says who is shown it, and as what.
 */

import { createHash } from "node:crypto";

import { getOrLoadShared, sharedReadKey } from "@/lib/cache/shared-read";
import { forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { hrIdLookupKeys } from "@/lib/hr-id";
import type { PotentialBoardAudience } from "@/lib/phoenix-crm/customer-potential-rules";
import type { PotentialPlace } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { buildCustomerTimeline } from "@/lib/phoenix-crm/customer-timeline";
import { fakeVisitPercent } from "@/lib/phoenix-crm/fake-visit-share";
import { isEnteredForRep } from "@/lib/phoenix-crm/missed-records";
import { parseListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import {
  countNotVisited,
  countRanges,
  emptyRanges,
  leftOutCounts,
  leftOutMark,
  managerVisitFacts,
  rangeOf,
  rangeProducts,
  rangeView,
  TOP_RANGE,
  visitedSince,
  type LeftOutSight,
  type NotVisited,
  type PotentialRangesPage,
  type RangeCustomer,
  type RangeCustomersPage,
  type RangeQuery,
  type RangeSummaryChoice,
  type RangeVisit,
  type RangeVisitsPage,
  type RangeVisitsQuery,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import { describeSamples, parseSamplesGiven } from "@/lib/phoenix-crm/samples";
import { isLocationBlind, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { boardSeats } from "@/lib/phoenix-crm/server/customer-potential-board";
import { selectByIds, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadManagerVisitDaysOn, loadManagerVisitsToCustomers } from "@/lib/phoenix-crm/server/manager-visit-details";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { POTENTIAL_RANGE_CUSTOMERS_SHARED, POTENTIAL_SALES_BASIS_TTL_MS } from "@/lib/phoenix-crm/server/potential-sales-basis-cache";
import { peopleToName, placesOf } from "@/lib/phoenix-crm/server/potential-territories";
import { lineProductsByFamily } from "@/lib/phoenix-crm/server/products";
import { loadManagerVisitCompanionIds, loadVisitCompanionIds } from "@/lib/phoenix-crm/server/visit-companions";
import { personKey, seatOccupants, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

export const POTENTIAL_RANGES_PATHS = {
  admin: "/admin/phoenix-crm/potential-summary",
  portal: "/employee-portals/potential-summary",
} as const;

export const POTENTIAL_RANGES_AUDIENCE =
  "The Potential summary is for the CEO, the Marketing Manager, product managers, sales managers and the System Administrator.";

const COMPANY_ROLES = new Set<string>(["Super Admin", "CEO", "Marketing Manager"]);
const LINE_ROLES = new Set<string>(["Product Manager", "Group Product Manager"]);
const DISTRICT_TIERS = new Set(["DM", "ACTING_DM"]);
const ABOVE_DISTRICT_TIERS = new Set(["RSM", "NSM"]);

type Reader = Pick<PhoenixCrmViewer, "role" | "managerSeats">;

/**
 * Who opens it, and how wide: the people the CEO named (27 Dec 2026) — himself, the Marketing Manager, the System
 * Administrator, the product and group product managers on their own line, the district and national sales managers on
 * their own team; the one regional seat stands between those two. SFE and Training were not named, and a rep never is.
 */
export function potentialRangesAudience(viewer: Reader): PotentialBoardAudience | null {
  if (COMPANY_ROLES.has(viewer.role)) return "company";
  if (LINE_ROLES.has(viewer.role)) return "line";
  if (viewer.managerSeats.some((seat) => DISTRICT_TIERS.has(seat.tier) || ABOVE_DISTRICT_TIERS.has(seat.tier))) return "team";
  return null;
}

export function canReadPotentialRanges(viewer: Reader): boolean {
  return potentialRangesAudience(viewer) !== null;
}

const HIDDEN: LeftOutSight = { alone: "hidden", withManager: "hidden" };

/**
 * 🔴 WHO IS TOLD WHAT ABOUT A VISIT LEFT OUT FOR A FAKE LOCATION (owner, 27 Dec 2026). It is in no count for anybody.
 *
 * ONE THE REP MADE ALONE is fake, in red, for every reader except a district manager, who sees no sign of it ("كله إلا
 * الديستريكت والمندوب"; on 26 Dec, "don't show any historical for district managers").
 *
 * ONE A MANAGER WAS ON is fake for the Super Admin, the CEO and the Marketing Manager alone. The district, regional and
 * national managers and the product people see the visit marked "Not counted"; that it is fake, how sure that is and the
 * reason never leave the server.
 */
export function leftOutSight(viewer: Reader): LeftOutSight {
  const audience = potentialRangesAudience(viewer);
  if (audience === null) return HIDDEN;
  if (audience === "company") return { alone: "fake", withManager: "fake" };
  const aboveDistrict = audience === "line" || viewer.managerSeats.some((seat) => ABOVE_DISTRICT_TIERS.has(seat.tier));
  return { alone: aboveDistrict ? "fake" : "hidden", withManager: "not_counted" };
}

/** The reader's territories, or a refusal. */
async function readerSeats(viewer: PhoenixCrmViewer): Promise<Map<string, OrgSeat>> {
  const audience = potentialRangesAudience(viewer);
  if (!audience) throw forbiddenError(POTENTIAL_RANGES_AUDIENCE);
  return new Map((await boardSeats(viewer, audience)).map((seat) => [seat.seatId, seat]));
}

/** The same territories with everybody on them named. */
async function loadPlaces(viewer: PhoenixCrmViewer, seats: ReadonlyMap<string, OrgSeat>) {
  const held = [...seats.values()];
  const names = await loadPeopleNames(peopleToName(viewer.org, held));
  return placesOf(viewer.org, held, (hrId) => nameOf(names, hrId));
}

type RangeState = { customerId: string; seatId: string; potential: Readonly<Record<string, number>> };

/** The last answer and its stamp, on globalThis because Next.js can give a page and a route a copy of this module each. */
type LastAnswer = { key: string; stamp: string; rows: RangeState[] };
const LAST_ANSWER = Symbol.for("phoenix.potentialRangeCustomers");
const memory = globalThis as unknown as Record<symbol, LastAnswer | undefined>;

/**
 * `phoenix_crm_potential_range_rows`: every active PM customer of the territories, with what is saved on him. The last
 * answer's stamp goes with the question, and while nothing has changed that answer stands: 40 bytes back and not 800 kB.
 */
async function readRangeCustomers(key: string, seatIds: ReadonlyArray<string>): Promise<RangeState[]> {
  const last = memory[LAST_ANSWER]?.key === key ? memory[LAST_ANSWER] : undefined;
  const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_potential_range_rows", { p_seat_ids: [...seatIds], p_known: last?.stamp ?? null });
  if (error) throw new Error(`Could not read the customers' potential: ${error.message}`);
  const { customers, stamp } = (data ?? {}) as { customers?: unknown; stamp?: unknown };
  if (last && customers === null && stamp === last.stamp) return last.rows;
  // Anything but a list is a broken answer, never "nothing filled": that is a statement about the reps.
  if (!Array.isArray(customers) || typeof stamp !== "string") throw new Error("Could not read the customers' potential: the answer was not a list.");
  const rows = (customers as Array<[string, string, Record<string, number>]>).map(([customerId, seatId, potential]) => ({ customerId, seatId, potential }));
  memory[LAST_ANSWER] = { key, stamp, rows };
  return rows;
}

/**
 * The company's customers with their saved figures, one copy in the server's memory, and out of it the reader's own
 * territories and no other. Five minutes with no question at all, as Potential vs sales holds the same rows (owner, 18 Dec
 * 2026), and a rep's save ends them at once (`forgetPotentialSalesBasis`); a customer taken off a list may lag by the
 * five minutes. After them the database is only asked whether anything changed.
 */
async function heldCompanyCustomers(viewer: PhoenixCrmViewer, seats: ReadonlyMap<string, OrgSeat>): Promise<ReadonlyArray<RangeState>> {
  const company = [...new Set([...viewer.org.territories.map((seat) => seat.seatId), ...seats.keys()])].sort();
  const key = sharedReadKey({ company });
  const { rows } = await getOrLoadShared(POTENTIAL_RANGE_CUSTOMERS_SHARED, key, () => readRangeCustomers(key, company), { maxEntries: 2, maxRowsTotal: 60_000, ttlMs: POTENTIAL_SALES_BASIS_TTL_MS, frozen: true });
  return rows ?? [];
}

async function heldRangeCustomers(viewer: PhoenixCrmViewer, seats: ReadonlyMap<string, OrgSeat>): Promise<RangeState[]> {
  if (seats.size === 0) return [];
  return (await heldCompanyCustomers(viewer, seats)).filter((row) => seats.has(row.seatId));
}

/** A visit saved now is in the figure within the minute; the list behind it is read as it is opened. */
const NOT_VISITED_TTL_MS = 60_000;

/**
 * How many customers above 15 nobody visited in the last 30 days (owner, 27 Dec 2026). The table never waits for it: the
 * page draws first and this arrives after. Null when the visits could not be read, which is said and is never a zero.
 */
export async function loadPotentialRangeNotVisited(viewer: PhoenixCrmViewer): Promise<NotVisited | null> {
  try {
    const seats = await readerSeats(viewer);
    if (seats.size === 0) return { bySeat: {}, customersBySeat: {} };
    const company = await heldCompanyCustomers(viewer, seats);
    const top = company.filter((row) => Object.values(row.potential).some((rx) => rangeOf(rx) === TOP_RANGE)).map((row) => row.customerId);
    const since = visitedSince(viewer.cairoToday);
    const { rows } = await getOrLoadShared(
      "phoenix-crm-potential-not-visited",
      sharedReadKey({ since, top: createHash("sha1").update(top.join()).digest("hex") }),
      async () => {
        const [{ data, error }, managersOwn] = await Promise.all([
          getSupabaseAdmin().rpc("phoenix_crm_potential_not_visited", { p_customer_ids: top, p_since: since }),
          loadManagerVisitDaysOn([...new Set(company.map((row) => row.seatId))]),
        ]);
        if (error) throw new Error(`Could not read who was not visited: ${error.message}`);
        // Anything but a list is a broken answer, never "everybody was visited".
        if (!Array.isArray(data)) throw new Error("Could not read who was not visited: the answer was not a list.");
        // A manager who went himself did see the customer, as the list's own "Last visit" says.
        const byManager = new Set(managersOwn.filter((row) => String(row.visit_date ?? "") >= since).map((row) => String(row.customer_id)));
        return data.map(String).flatMap((customerId) => (byManager.has(customerId) ? [] : [{ customerId }]));
      },
      { maxEntries: 4, maxRowsTotal: 20_000, ttlMs: NOT_VISITED_TTL_MS, frozen: true },
    );
    const worked = new Set([...seats.values()].filter((seat) => seatOccupants(seat).length > 0).map((seat) => seat.seatId));
    return countNotVisited(company.filter((row) => seats.has(row.seatId)), new Set((rows ?? []).map((row) => row.customerId)), worked);
  } catch (error) {
    console.error("[potential-summary] who was not visited could not be read:", error);
    return null;
  }
}

export async function loadPotentialRanges(viewer: PhoenixCrmViewer): Promise<PotentialRangesPage> {
  const seats = await readerSeats(viewer);
  // A line is the territory's own, so its products need not wait for anybody's name.
  const lines = [...new Set(placesOf(viewer.org, [...seats.values()], (hrId) => hrId).map((place) => place.lineName))];
  // Not for this table: whoever opens it presses a figure next, and the list needs the joining days before it can count.
  loadJoiningDays(seats).catch(() => undefined);
  const [places, states, families] = await Promise.all([loadPlaces(viewer, seats), heldRangeCustomers(viewer, seats), Promise.all(lines.map((line) => lineProductsByFamily(line)))]);
  const rows = countRanges(
    places.map(({ areaName, lineName, repName, seatId, teamId, teamManager, teamName }) => ({ areaName, lineName, repName, seatId, teamId, teamManager, teamName })),
    states,
  );
  return { products: rangeProducts(rows, Object.fromEntries(lines.map((line, index) => [line, families[index].map((entry) => entry.family)]))), rows };
}

/** The day everybody on these territories joined, by upper-case HR id: one copy for five minutes, because a joining day hardly ever moves. */
async function loadJoiningDays(seats: ReadonlyMap<string, OrgSeat>): Promise<Map<string, string>> {
  const keys = [...new Set([...seats.values()].flatMap(seatOccupants).flatMap((hrId) => hrIdLookupKeys(hrId)))].sort();
  if (keys.length === 0) return new Map();
  // One row a rep; the company has 111 territories, so this never nears the address length selectByIds guards.
  const { rows } = await getOrLoadShared(
    "phoenix-crm-potential-joining-days",
    sharedReadKey({ keys }),
    async () => {
      const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id, hire_date").in("hr_id", keys);
      throwIfError(error);
      return (data ?? []) as Row[];
    },
    { maxEntries: 60, maxRowsTotal: 20_000, ttlMs: POTENTIAL_SALES_BASIS_TTL_MS, frozen: true },
  );
  return new Map((rows ?? []).flatMap((row) => (personKey(textOrNull(row.hr_id)) && textOrNull(row.hire_date) ? [[personKey(textOrNull(row.hr_id)) as string, String(row.hire_date).slice(0, 10)] as const] : [])));
}

/** The day the rep of a territory joined; the earlier of two on a handover, so neither one's visits are lost. */
function joinedOnOf(seat: OrgSeat | undefined, days: ReadonlyMap<string, string>): string | null {
  const known = (seat ? seatOccupants(seat) : []).flatMap((hrId) => days.get(hrId) ?? []);
  return known.sort()[0] ?? null;
}

type CustomerFacts = Omit<RangeCustomer, "rx" | "products" | "repName" | "areaName" | "lineName" | "joinedOn">;

/** `phoenix_crm_potential_customer_rows`: each customer with the visits counted from the day given, and his managers' own beside them. */
async function readCustomerFacts(asked: ReadonlyArray<{ customerId: string; since: string | null; sight: LeftOutSight }>, managersOwnRead: Promise<Row[]>): Promise<Map<string, CustomerFacts>> {
  const [{ data, error }, managersOwn] = await Promise.all([
    getSupabaseAdmin().rpc("phoenix_crm_potential_customer_rows", { p_customer_ids: asked.map((entry) => entry.customerId), p_since: asked.map((entry) => entry.since) }),
    managersOwnRead,
  ]);
  if (error) throw new Error(`Could not read the customers behind this figure: ${error.message}`);
  // Anything but a list is a broken answer, never "no visits": that is a statement about the rep.
  if (!Array.isArray(data)) throw new Error("Could not read the customers behind this figure: the answer was not a list.");
  const askedOf = new Map(asked.map((entry) => [entry.customerId, entry]));
  const managerDays = new Map<string, string[]>();
  for (const row of managersOwn) managerDays.set(String(row.customer_id), [...(managerDays.get(String(row.customer_id)) ?? []), String(row.visit_date ?? "").slice(0, 10)]);
  return new Map(
    (data as unknown[][]).map((cells) => {
      const [id, name, type, speciality, grade, brick, visits, visitsSince, repsLast, leftOut, leftOutSince, withManager, withManagerSince] = cells;
      const customerId = String(id);
      const sight = askedOf.get(customerId)?.sight ?? HIDDEN;
      const since = askedOf.get(customerId)?.since ?? null;
      const all = leftOutCounts(sight, Number(leftOut), Number(withManager));
      const joined = leftOutCounts(sight, Number(leftOutSince), Number(withManagerSince));
      const manager = managerVisitFacts(managerDays.get(customerId) ?? [], since);
      const lastVisitByManager = manager.last !== null && manager.last > (textOrNull(repsLast) ?? "");
      return [
        customerId,
        {
          customerId,
          name: String(name ?? ""),
          speciality: customerKindText(textOrNull(type), textOrNull(speciality)),
          grade: textOrNull(grade),
          brick: textOrNull(brick),
          visits: Number(visits),
          visitsSinceJoined: Number(visitsSince),
          managerVisits: manager.all,
          managerVisitsSinceJoined: manager.since,
          lastVisit: lastVisitByManager ? manager.last : textOrNull(repsLast),
          lastVisitByManager,
          fakeVisits: all.fake,
          fakeVisitsSinceJoined: joined.fake,
          notCounted: all.notCounted,
          notCountedSinceJoined: joined.notCounted,
        },
      ];
    }),
  );
}

/** The same on one territory: nothing at all on one he holds himself as its rep. */
function leftOutSightOn(viewer: PhoenixCrmViewer, seat: OrgSeat): LeftOutSight {
  return isLocationBlind(viewer, seat) ? HIDDEN : leftOutSight(viewer);
}

type Asked = { customerId: string; seatId: string; products: RangeCustomer["products"] };

/** What a customer is down for among the products and the figures asked, the most first. Empty is a customer who is not asked about. */
function productsAsked(potential: RangeState["potential"], families: ReadonlySet<string> | null, wanted: (rx: number) => boolean): RangeCustomer["products"] {
  return Object.entries(potential)
    .filter(([family, rx]) => (families === null || families.has(family)) && wanted(rx))
    .map(([family, rx]) => ({ family, rx }))
    .sort((left, right) => right.rx - left.rx || left.family.localeCompare(right.family));
}

/** The customers asked about, each with his visits, on the territories of `placeOf`. */
async function customersWithVisits(
  viewer: PhoenixCrmViewer,
  seats: ReadonlyMap<string, OrgSeat>,
  placeOf: ReadonlyMap<string, PotentialPlace>,
  joining: ReadonlyMap<string, string>,
  asked: ReadonlyArray<Asked>,
  managersOwn: Promise<Row[]>,
): Promise<Array<RangeCustomer & { seatId: string }>> {
  if (asked.length === 0) return [];
  const joinedOn = new Map([...placeOf.keys()].map((seatId) => [seatId, joinedOnOf(seats.get(seatId), joining)]));
  const sights = new Map([...placeOf.keys()].map((seatId) => [seatId, leftOutSightOn(viewer, seats.get(seatId) as OrgSeat)]));
  const facts = await readCustomerFacts(
    asked.map(({ customerId, seatId }) => ({ customerId, since: joinedOn.get(seatId) ?? null, sight: sights.get(seatId) ?? HIDDEN })),
    managersOwn,
  );
  return asked.flatMap(({ customerId, products, seatId }) => {
    const fact = facts.get(customerId);
    const place = placeOf.get(seatId);
    return fact && place ? [{ ...fact, seatId, rx: products[0]?.rx ?? 0, products, repName: place.repName ?? "", areaName: place.areaName, lineName: place.lineName, joinedOn: joinedOn.get(seatId) ?? null }] : [];
  });
}

/** The customers behind one figure, or behind one range of every product. Null when the address names nothing in the reader's reach. */
export async function loadPotentialRangeCustomers(viewer: PhoenixCrmViewer, query: RangeQuery): Promise<RangeCustomersPage | null> {
  const seats = await readerSeats(viewer);
  const { product, range } = query;
  if (!range) return null;
  // Asked for now and waited for beside the visits; a failure is thrown there.
  const managersOwn = loadManagerVisitDaysOn([...seats.keys()]);
  managersOwn.catch(() => undefined);
  const [places, states, joining] = await Promise.all([loadPlaces(viewer, seats), heldRangeCustomers(viewer, seats), loadJoiningDays(seats)]);
  const families = product ? new Set([product]) : null;
  const carrying = states.flatMap(({ customerId, potential, seatId }): Asked[] => {
    const products = productsAsked(potential, families, () => true);
    return products.length > 0 ? [{ customerId, seatId, products }] : [];
  });
  const carriers = new Set(carrying.map((entry) => seats.get(entry.seatId)?.lineName?.trim() || "No line"));
  const chosen = places.filter((place) => place.repName !== null && (query.line === null || place.lineName === query.line) && (query.rep ? place.seatId === query.rep : query.team ? place.teamId === query.team : carriers.has(place.lineName)));
  if (chosen.length === 0) return null;

  const placeOf = new Map(chosen.map((place) => [place.seatId, place]));
  const filled = carrying.filter((entry) => placeOf.has(entry.seatId));
  // Of one product each customer is in one range alone, so the five add up; of every product they would not, and are not said.
  const counts = emptyRanges();
  if (product) for (const entry of filled) counts[rangeOf(entry.products[0].rx)] += 1;
  const wanted = filled.flatMap((entry) => {
    const products = entry.products.filter(({ rx }) => rangeOf(rx) === range);
    return products.length > 0 ? [{ ...entry, products }] : [];
  });
  const customers = (await customersWithVisits(viewer, seats, placeOf, joining, wanted, managersOwn)).map(({ seatId: _seatId, ...customer }): RangeCustomer => customer);

  const first = chosen[0];
  const reps = `${chosen.length} ${chosen.length === 1 ? "rep" : "reps"}`;
  const who: RangeCustomersPage["who"] = query.rep
    ? { kind: "rep", name: first.repName ?? "", note: `${first.areaName} · ${first.lineName}`, joinedOn: joinedOnOf(seats.get(first.seatId), joining) }
    : query.team
      ? { kind: "team", name: first.teamName, note: [first.teamManager ?? "District manager seat vacant", reps].join(" · "), joinedOn: null }
      : { kind: "line", name: new Intl.ListFormat("en-GB").format([...new Set(chosen.map((place) => place.lineName))].sort()), note: reps, joinedOn: null };
  return { product, range, line: query.line, team: query.rep ? null : query.team, rep: query.rep, who, counts, customers, today: viewer.cairoToday };
}

/** What the summary's Excel file is written from: the table on the screen, and every filled customer under it. */
export type PotentialRangeFile = {
  page: PotentialRangesPage;
  choice: RangeSummaryChoice;
  customers: Array<RangeCustomer & { seatId: string }>;
  /** What this reader is told of the visits left out of the KPIs: which of the two columns his file has at all. */
  sight: LeftOutSight;
  today: string;
};

/** The same reads as the screen's, for the same reader, narrowed to the step he is on and to what he filtered by. */
export async function loadPotentialRangeFile(viewer: PhoenixCrmViewer, choice: RangeSummaryChoice): Promise<PotentialRangeFile> {
  const seats = await readerSeats(viewer);
  const managersOwn = loadManagerVisitDaysOn([...seats.keys()]);
  managersOwn.catch(() => undefined);
  const [table, notVisited, places, states, joining] = await Promise.all([loadPotentialRanges(viewer), loadPotentialRangeNotVisited(viewer), loadPlaces(viewer, seats), heldRangeCustomers(viewer, seats), loadJoiningDays(seats)]);
  const page: PotentialRangesPage = { ...table, notVisited };
  const { at, page: shown } = rangeView(page, choice);
  const teamId = at.step === "reps" ? (at.team?.teamId ?? null) : null;
  const seatsShown = new Set(shown.rows.map((row) => row.seatId));
  const chosen = places.filter((place) => place.repName !== null && seatsShown.has(place.seatId) && (teamId === null || place.teamId === teamId));
  const placeOf = new Map(chosen.map((place) => [place.seatId, place]));
  const families = at.step === "lines" ? null : new Set([at.product.family]);
  const asked = states.flatMap(({ customerId, potential, seatId }): Asked[] => {
    const products = placeOf.has(seatId) ? productsAsked(potential, families, () => true) : [];
    return products.length > 0 ? [{ customerId, seatId, products }] : [];
  });
  return { page, choice, customers: await customersWithVisits(viewer, seats, placeOf, joining, asked, managersOwn), sight: leftOutSight(viewer), today: viewer.cairoToday };
}

/** What a visit is read for: the day, who, the products and the words. Never a position, a distance, an accuracy or a photo. */
const VISIT_COLUMNS =
  "id, visit_date, captured_at, list_type, kind, rep_hr_id, manager_hr_id, senior_hr_id, product_manager_hr_id, entered_by_hr_id, products, comment, " +
  "objection, objection_note, next_step, next_step_on, samples_given, is_unplanned, unplanned_kind, imported_from_ireports360_at, left_out_of_kpis";

function kindOf(value: unknown): RangeVisit["kind"] {
  return value === "double" || value === "chain" || value === "product_manager" ? value : "single";
}

/** One customer's visits, the newest first, in full. */
export async function loadPotentialRangeVisits(viewer: PhoenixCrmViewer, query: RangeVisitsQuery): Promise<RangeVisitsPage> {
  if (!isUuid(query.customer)) throw validationError("Choose a customer.");
  const customerId = String(query.customer).toLowerCase();
  const seats = await readerSeats(viewer);
  const supabase = getSupabaseAdmin();
  const [customer, places, joining] = await Promise.all([
    supabase.from("phoenix_crm_customers").select("id, seat_id, status, list_type").eq("id", customerId).eq("is_test", false).maybeSingle(),
    loadPlaces(viewer, seats),
    loadJoiningDays(seats),
  ]);
  throwIfError(customer.error);
  const held = customer.data as Row | null;
  const seat = held ? seats.get(String(held.seat_id)) : undefined;
  const place = places.find((entry) => entry.seatId === seat?.seatId);
  // One answer for a customer who is not there and one out of the reader's reach: which of the two is not theirs to learn.
  if (!held || !seat || !place || held.status !== "active" || held.list_type !== "PM") throw notFoundError("This customer is not on a list you read. Go back and open it again.");

  const sight = leftOutSightOn(viewer, seat);
  const joinedOn = joinedOnOf(seat, joining);
  const byId = { cursorColumn: "id", cursorOf: (row: Row) => String(row.id) };
  const ownRead = loadManagerVisitsToCustomers([customerId]);
  const [facts, potentials, { companions, stored }, own, waiting] = await Promise.all([
    readCustomerFacts([{ customerId, since: joinedOn, sight }], ownRead),
    supabase.from("phoenix_crm_customer_potentials").select("product_family, rx_per_month").eq("customer_id", customerId).eq("is_test", false).order("product_family"),
    fetchAllRowsKeyset<Row>(() => {
      const every = supabase.from("phoenix_crm_countable_visits_with_history").select(VISIT_COLUMNS).eq("customer_id", customerId).eq("is_test", false);
      return sight.withManager === "hidden" ? every.eq("left_out_of_kpis", false) : every;
    }, byId).then(async (rows) => ({ companions: await loadVisitCompanionIds(rows.map((row) => String(row.id))), stored: rows })),
    ownRead,
    supabase.from("phoenix_crm_unplanned_visits").select("visit_id", { count: "exact", head: true }).eq("customer_id", customerId).eq("is_test", false).in("status", ["manager_pending", "sfe_pending"]),
  ]);
  throwIfError(potentials.error);
  throwIfError(waiting.error);
  const fact = facts.get(customerId);
  if (!fact) throw notFoundError("This customer is not on a list you read. Go back and open it again.");

  // A visit from before 27 Oct 2026 keeps its people in the three fixed places alone.
  const withOf = (row: Row): string[] =>
    [...new Set([...(companions.get(String(row.id)) ?? []), row.manager_hr_id, row.senior_hr_id, row.product_manager_hr_id].flatMap((hrId) => personKey(textOrNull(hrId)) ?? []))].filter((hrId) => hrId !== personKey(textOrNull(row.rep_hr_id)));
  const markOf = (row: Row, percent: number | null) => (row.left_out_of_kpis === true ? leftOutMark(sight, withOf(row).length > 0, percent) : null);
  // What this reader is not told of stops here: nothing more of it is read, and no reason is read of one he sees unexplained.
  const marks = new Map(stored.map((row) => [String(row.id), markOf(row, null)]));
  const visits = stored.filter((row) => marks.get(String(row.id)) !== "hidden");
  const ids = visits.map((row) => String(row.id));
  const saidFake = ids.filter((id) => {
    const mark = marks.get(id);
    return typeof mark === "object" && mark?.mark === "fake";
  });
  const [details, reasons, ownCompanions] = await Promise.all([
    // The write-up is on the visit alone; the view above does not carry it.
    selectByIds<Row>("phoenix_crm_visits", "id, detail_comment, detail_edited_at", "id", ids, (reads) => reads.not("detail_comment", "is", null)),
    selectByIds<Row>("phoenix_crm_visits_left_out", "visit_id, reason", "visit_id", saidFake, undefined, "visit_id"),
    loadManagerVisitCompanionIds(own.map((row) => String(row.id))),
  ]);
  const detailOf = new Map(details.map((row) => [String(row.id), row]));
  const reasonOf = new Map(reasons.map((row) => [String(row.visit_id), textOrNull(row.reason)]));
  const names = await loadPeopleNames([...visits.flatMap((row) => [textOrNull(row.rep_hr_id), ...withOf(row)]), ...own.flatMap((row) => [textOrNull(row.manager_hr_id), ...(ownCompanions.get(String(row.id)) ?? [])])]);

  const rowOf = new Map([...visits, ...own].map((row) => [String(row.id), row]));
  const ownIds = new Set(own.map((row) => String(row.id)));
  const timeline = buildCustomerTimeline(
    [...rowOf.values()].map((row) => {
      const detail = detailOf.get(String(row.id)) ?? row;
      return {
        visitId: String(row.id),
        visitDate: String(row.visit_date ?? "").slice(0, 10),
        capturedAt: String(row.captured_at ?? ""),
        listType: parseListType(row.list_type ?? "PM"),
        products: Array.isArray(row.products) ? row.products.map(String) : [],
        objection: textOrNull(row.objection),
        objectionNote: textOrNull(row.objection_note),
        comment: textOrNull(row.comment),
        detailComment: textOrNull(detail.detail_comment),
        detailEditedAt: textOrNull(detail.detail_edited_at),
        nextStep: textOrNull(row.next_step),
        nextStepOn: textOrNull(row.next_step_on),
        enteredByAdmin: !ownIds.has(String(row.id)) && isEnteredForRep({ enteredBy: row.entered_by_hr_id, rep: row.rep_hr_id, manager: row.manager_hr_id, senior: row.senior_hr_id }),
        isUnplanned: row.is_unplanned === true && !ownIds.has(String(row.id)),
        unplannedKind: textOrNull(row.unplanned_kind),
      };
    }),
  );
  const listed = timeline.map((entry): RangeVisit => {
    const row = rowOf.get(entry.visitId) as Row;
    const alone = ownIds.has(entry.visitId);
    const copied = Boolean(textOrNull(row.imported_from_ireports360_at));
    const mark = alone ? null : markOf(row, fakeVisitPercent(reasonOf.get(entry.visitId)));
    return {
      visitId: entry.visitId,
      day: entry.visitDate,
      at: copied ? null : textOrNull(row.captured_at),
      kind: alone ? "manager" : kindOf(row.kind),
      by: nameOf(names, textOrNull(alone ? row.manager_hr_id : row.rep_hr_id)),
      withPeople: (alone ? (ownCompanions.get(entry.visitId) ?? []) : withOf(row)).map((hrId) => nameOf(names, hrId)),
      products: entry.products,
      objection: entry.objectionLabel ? [entry.objectionLabel, entry.objectionNote].filter(Boolean).join(": ") : null,
      comment: entry.comment,
      detail: entry.detailComment,
      nextStep: entry.nextStepLabel,
      nextStepOn: entry.nextStepOn,
      samples: alone ? [] : describeSamples(parseSamplesGiven(row.samples_given)).map((sample) => `${sample.label} × ${sample.quantity}`),
      offPlan: entry.offPlanLabel,
      // A visit copied from the old CRM was entered by nobody here.
      enteredByAdmin: !copied && entry.enteredByAdmin,
      leftOut: mark === "hidden" ? null : mark,
    };
  });
  return {
    customer: { ...fact, repName: place.repName ?? "Vacant territory", areaName: place.areaName, lineName: place.lineName, joinedOn },
    potential: ((potentials.data ?? []) as Row[]).map((row) => ({ family: String(row.product_family), rx: Number(row.rx_per_month) })),
    since: query.since,
    visits: listed,
    waiting: waiting.count ?? 0,
    today: viewer.cairoToday,
  };
}
