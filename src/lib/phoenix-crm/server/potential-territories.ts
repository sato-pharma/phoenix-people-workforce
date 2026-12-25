/**
 * Phoenix CRM — the territories of the Customer potential dashboard and what is filled on each: the district a
 * territory reports to, each customer's stage, and the counts. Pure, so the summary on the screen and the summary in
 * the Excel file are one calculation (owner, 17 Dec 2026).
 */

import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { isAddedByHand, isPharmacyLinked } from "@/lib/phoenix-crm/customer-potential-rules";
import { emptyCounts, potentialStage, type PotentialPlace, type PotentialTerritory } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { addDays, emptyProgress, type PotentialDays, type PotentialProgress } from "@/lib/phoenix-crm/potential-progress-rules";
import { isManagerTier, seatOccupants, type OrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { numberOrNull, textOrNull } from "@/lib/phoenix-crm/server/db";

type Row = Record<string, unknown>;

const DISTRICT_TIERS = new Set(["DM", "ACTING_DM"]);

/** The district seat a territory reports to; the nearest manager seat where a line has no district above it. */
export function districtSeatOf(org: Pick<OrgIndex, "seats">, territory: OrgSeat): OrgSeat | null {
  const above = territory.path
    .filter((seatId) => seatId !== territory.seatId)
    .reverse()
    .flatMap((seatId) => org.seats.get(seatId) ?? []);
  return above.find((seat) => DISTRICT_TIERS.has(seat.tier)) ?? above.find((seat) => isManagerTier(seat.tier)) ?? null;
}

function peopleOn(seat: OrgSeat | null, name: (hrId: string) => string): string | null {
  const people = seat ? seatOccupants(seat) : [];
  return people.length > 0 ? people.map(name).join(" and ") : null;
}

/** Everybody the rows name: the people on the territories and on the district seats above them. */
export function peopleToName(org: Pick<OrgIndex, "seats">, seats: ReadonlyArray<OrgSeat>): string[] {
  return [...seats, ...seats.map((seat) => districtSeatOf(org, seat))].flatMap((seat) => (seat ? seatOccupants(seat) : []));
}

/** The territories as the pickers and the rows name them. Pure. */
export function placesOf(org: Pick<OrgIndex, "seats">, seats: ReadonlyArray<OrgSeat>, name: (hrId: string) => string): PotentialPlace[] {
  return seats.map((seat) => {
    const district = districtSeatOf(org, seat);
    const lineName = seat.lineName?.trim() || "No line";
    return {
      seatId: seat.seatId,
      areaName: seat.areaName ?? seat.regionName ?? seat.seatLabel ?? "Territory",
      lineName,
      // With no district above it a territory is grouped with its own line, never with another line's.
      teamId: district?.seatId ?? `none:${lineName}`,
      teamName: district?.regionName ?? district?.seatLabel ?? "No district",
      teamManager: peopleOn(district, name),
      repName: peopleOn(seat, name),
    };
  });
}

export type CustomerState = { customerId: string; seatId: string; filled: boolean; linked: number; pharmacies: number; filledOn: string | null; potential: Record<string, number>; days: PotentialDays };

/** The Cairo day a row was saved. */
export function cairoDay(value: unknown): string | null {
  const savedAt = textOrNull(value);
  return savedAt ? currentCairoDateOnlyIso(new Date(savedAt)) : null;
}

/** A product's prescriptions saved on a customer, and pharmacies put on him: one row each, or one day's rows added up. */
type PotentialFact = { customerId: string; day: string | null; family: string; rx: number };
type LinkFact = { customerId: string; day: string | null; linked: boolean; byHand: boolean; count: number };

/** Every customer's state from the three reads. Pure. */
export function customerStates(rows: { customers: ReadonlyArray<Row>; potentials: ReadonlyArray<Row>; links: ReadonlyArray<Row> }): Map<string, CustomerState> {
  return foldStates(
    rows.customers.map((row) => [String(row.id), String(row.seat_id)] as const),
    rows.potentials.map((row) => ({ customerId: String(row.customer_id), day: cairoDay(row.entered_at), family: String(row.product_family), rx: numberOrNull(row.rx_per_month) ?? 0 })),
    rows.links.map((row) => ({
      customerId: String(row.customer_id),
      day: cairoDay(row.linked_at),
      linked: isPharmacyLinked({ directOrder: row.direct_order === true, satoCode: textOrNull(row.sato_code) }),
      byHand: isAddedByHand(row.origin),
      count: 1,
    })),
  );
}

/** One customer as `phoenix_crm_potential_summary_rows` returns him: his rows added up per Cairo day, nothing decided. */
export type PotentialSummaryTuple = [
  customerId: string,
  seatId: string,
  potentials: Array<[day: string | null, family: string, rx: number]>,
  links: Array<[day: string | null, directOrder: boolean, hasSatoCode: boolean, origin: string, count: number]>,
];

/** The same states from the summary's one read: the same rules over the same fold. Pure. */
export function customerStatesFromSummary(tuples: ReadonlyArray<PotentialSummaryTuple>): Map<string, CustomerState> {
  return foldStates(
    tuples.map(([customerId, seatId]) => [customerId, seatId] as const),
    tuples.flatMap(([customerId, , potentials]) => potentials.map(([day, family, rx]) => ({ customerId, day, family, rx: Number(rx) }))),
    tuples.flatMap(([customerId, , , links]) =>
      links.map(([day, directOrder, hasSatoCode, origin, count]) => ({
        customerId,
        day,
        linked: isPharmacyLinked({ directOrder, satoCode: hasSatoCode ? "on it" : null }),
        byHand: isAddedByHand(origin),
        count: Number(count),
      })),
    ),
  );
}

/** The one place the stages' figures and the days are decided. */
function foldStates(customers: ReadonlyArray<readonly [string, string]>, potentials: ReadonlyArray<PotentialFact>, links: ReadonlyArray<LinkFact>): Map<string, CustomerState> {
  const states = new Map<string, CustomerState>();
  const on = (state: CustomerState, day: string): PotentialProgress => (state.days[day] ??= emptyProgress());
  for (const [customerId, seatId] of customers) states.set(customerId, { customerId, seatId, filled: false, linked: 0, pharmacies: 0, filledOn: null, potential: {}, days: {} });
  for (const { customerId, day, family, rx } of potentials) {
    const state = states.get(customerId);
    if (!state) continue;
    state.filled = true;
    state.potential[family] = (state.potential[family] ?? 0) + rx;
    if (!day) continue;
    const progress = on(state, day);
    progress.potential[family] = (progress.potential[family] ?? 0) + rx;
    progress.totalRx += rx;
    if (state.filledOn === null || day < state.filledOn) state.filledOn = day;
  }
  for (const { byHand, count, customerId, day, linked } of links) {
    const state = states.get(customerId);
    if (!state) continue;
    state.pharmacies += count;
    if (linked) state.linked += count;
    if (!day) continue;
    const progress = on(state, day);
    if (linked) progress.links += count;
    else progress.waiting += count;
    if (byHand) progress.byHand += count;
  }
  // Each customer once: filled on the day of the first figure, given pharmacies on the day of the first linked one.
  for (const state of states.values()) {
    if (state.filledOn) on(state, state.filledOn).filled = 1;
    const firstLinked = Object.keys(state.days).filter((day) => state.days[day].links > 0).sort()[0];
    if (firstLinked) state.days[firstLinked].withPharmacies = 1;
  }
  return states;
}

/** Each territory's counts. Pure. */
export function countTerritories(places: ReadonlyArray<PotentialPlace>, states: ReadonlyMap<string, CustomerState>): PotentialTerritory[] {
  const bySeat = new Map(places.map((place) => [place.seatId, { ...place, ...emptyCounts() } satisfies PotentialTerritory]));
  for (const state of states.values()) {
    const row = bySeat.get(state.seatId);
    if (!row) continue;
    row.customers += 1;
    row[potentialStage(state)] += 1;
    if (state.linked > 0) row.withPharmacies += 1;
    for (const [family, rx] of Object.entries(state.potential)) {
      row.potential[family] = (row.potential[family] ?? 0) + rx;
      row.totalRx += rx;
    }
    addDays(row.days, state.days);
  }
  return [...bySeat.values()];
}
