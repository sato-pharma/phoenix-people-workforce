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

/** Every customer's state from the three reads: the one place the stages are decided. Pure. */
export function customerStates(rows: { customers: ReadonlyArray<Row>; potentials: ReadonlyArray<Row>; links: ReadonlyArray<Row> }): Map<string, CustomerState> {
  const states = new Map<string, CustomerState>();
  const on = (state: CustomerState, day: string): PotentialProgress => (state.days[day] ??= emptyProgress());
  for (const row of rows.customers) states.set(String(row.id), { customerId: String(row.id), seatId: String(row.seat_id), filled: false, linked: 0, pharmacies: 0, filledOn: null, potential: {}, days: {} });
  for (const row of rows.potentials) {
    const state = states.get(String(row.customer_id));
    if (!state) continue;
    state.filled = true;
    const family = String(row.product_family);
    const rx = numberOrNull(row.rx_per_month) ?? 0;
    state.potential[family] = (state.potential[family] ?? 0) + rx;
    const day = cairoDay(row.entered_at);
    if (!day) continue;
    const progress = on(state, day);
    progress.potential[family] = (progress.potential[family] ?? 0) + rx;
    progress.totalRx += rx;
    if (state.filledOn === null || day < state.filledOn) state.filledOn = day;
  }
  for (const row of rows.links) {
    const state = states.get(String(row.customer_id));
    if (!state) continue;
    state.pharmacies += 1;
    const day = cairoDay(row.linked_at);
    if (isPharmacyLinked({ directOrder: row.direct_order === true, satoCode: textOrNull(row.sato_code) })) {
      state.linked += 1;
      if (day) on(state, day).links += 1;
    } else if (day) on(state, day).waiting += 1;
    if (day && isAddedByHand(row.origin)) on(state, day).byHand += 1;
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
