/**
 * Phoenix CRM — reading the Customer potential dashboard (owner, 17 Dec 2026): a summary of the reader's teams, and
 * the detailed list behind it. The rules, the words and the address live in `potential-dashboard-rules.ts`; who reads
 * which territories is the board's own gate (`potentialBoardAudience`, `boardSeats`), asked here before any read.
 *
 * The summary reads every territory in reach. The detailed view reads ONLY the territories of the choice and sends one
 * page of rows, because the company's list is about 8,000 customers.
 */

import { forbiddenError } from "@/lib/http/api-errors";
import type { PotentialBoardView } from "@/lib/phoenix-crm/customer-potential-rules";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import {
  choiceInReach,
  pageOf,
  placesToList,
  potentialStage,
  type PotentialCustomerRow,
  type PotentialDashboard,
  type PotentialDetailed,
  type PotentialPlace,
  type PotentialQuery,
  type PotentialStage,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { boardSeats, buildPotentialBoard, POTENTIAL_BOARD_AUDIENCE, potentialBoardAudience, readPotentialRows } from "@/lib/phoenix-crm/server/customer-potential-board";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { countTerritories, customerStates, peopleToName, placesOf, type CustomerState } from "@/lib/phoenix-crm/server/potential-territories";

type Row = Record<string, unknown>;

function found(typed: string): (...texts: Array<string | null | undefined>) => boolean {
  const plain = typed.trim().toLowerCase();
  const folded = plain ? customerNameKey(plain) : "";
  return (...texts) =>
    plain.length === 0 ||
    texts.some((text) => Boolean(text) && (String(text).toLowerCase().includes(plain) || (folded.length > 0 && customerNameKey(String(text)).includes(folded))));
}

/**
 * The detailed list: EVERY customer of the choice, the untouched ones included, or the pharmacies linked to them. The
 * filled rows come from `buildPotentialBoard`, the workbook's own builder, so the screen and the file name one figure.
 */
export function buildDetailed(input: {
  query: PotentialQuery;
  places: ReadonlyArray<PotentialPlace>;
  customers: ReadonlyArray<Row>;
  states: ReadonlyMap<string, CustomerState>;
  board: Pick<PotentialBoardView, "customers" | "pharmacies">;
}): PotentialDetailed {
  const { query } = input;
  const match = found(query.find);
  const placeOf = new Map(input.places.map((place) => [place.seatId, place]));
  const stages: Record<PotentialStage, number> = { filled: 0, ready: 0, started: 0, untouched: 0 };
  for (const state of input.states.values()) stages[potentialStage(state)] += 1;

  if (query.by === "pharmacy") {
    const rows = input.board.pharmacies.filter((row) => match(row.pharmacyName, row.satoCode, ...row.customers.flatMap((customer) => [customer.customerName, customer.repName])));
    const { rows: pharmacies, ...rest } = pageOf(rows, query.page);
    return { stages, customers: [], pharmacies, ...rest };
  }

  const written = new Map(input.board.customers.map((row) => [row.customerId, row]));
  const rows = input.customers.flatMap((row): PotentialCustomerRow[] => {
    const customerId = String(row.id);
    const state = input.states.get(customerId);
    const place = placeOf.get(String(row.seat_id));
    if (!state || !place) return [];
    const stage = potentialStage(state);
    if (query.stage !== null && stage !== query.stage) return [];
    const entry = written.get(customerId);
    const customerName = String(row.name ?? "");
    const pharmacies = entry?.pharmacies ?? [];
    if (!match(customerName, place.repName, place.areaName, ...pharmacies.map((pharmacy) => pharmacy.name))) return [];
    return [
      {
        customerId,
        customerName,
        areaName: place.areaName,
        lineName: place.lineName,
        repName: place.repName,
        stage,
        potential: entry?.potential ?? [],
        totalRx: entry?.totalRx ?? 0,
        pharmacies,
      },
    ];
  });
  // The customers with progress open the list, whoever the rep is: the untouched ones are nine in ten at the start.
  const rank: Record<PotentialStage, number> = { filled: 0, ready: 1, started: 2, untouched: 3 };
  rows.sort(
    (left, right) =>
      rank[left.stage] - rank[right.stage] ||
      left.lineName.localeCompare(right.lineName) ||
      (left.repName ?? "~").localeCompare(right.repName ?? "~") ||
      left.areaName.localeCompare(right.areaName) ||
      right.totalRx - left.totalRx ||
      left.customerName.localeCompare(right.customerName),
  );
  const { rows: customers, ...rest } = pageOf(rows, query.page);
  return { stages, customers, pharmacies: [], ...rest };
}

/** Read the dashboard. Real entries only — a test persona never reaches it. */
export async function loadPotentialDashboard(viewer: PhoenixCrmViewer, asked: PotentialQuery): Promise<PotentialDashboard> {
  const audience = potentialBoardAudience(viewer);
  if (!audience) throw forbiddenError(POTENTIAL_BOARD_AUDIENCE);
  const seats = await boardSeats(viewer, audience);
  const summary = asked.view === "summary";
  // Which territories to read is decided by the seats alone, so the names and the rows are read side by side.
  const seatsOnly = placesOf(viewer.org, seats, (hrId) => hrId);
  const query = choiceInReach(seatsOnly, asked);
  const read = new Set((summary ? seatsOnly : placesToList(seatsOnly, query)).map((place) => place.seatId));
  const [names, rows] = await Promise.all([
    loadPeopleNames(peopleToName(viewer.org, seats)),
    readPotentialRows([...read]),
  ]);
  const places = placesOf(viewer.org, seats, (hrId) => nameOf(names, hrId));
  const states = customerStates(rows);
  const base = {
    audience,
    places,
    query,
    scopeText: audience === "team" ? "Your team's PM customers" : audience === "line" ? "The PM customers of your line" : "Every line's PM customers",
    today: viewer.cairoToday,
  };
  if (summary) return { ...base, territories: countTerritories(places, states), detailed: null };

  const board = buildPotentialBoard({
    audience,
    seats: seats.filter((seat) => read.has(seat.seatId)),
    ...rows,
    repNameOf: (hrId) => (hrId ? nameOf(names, hrId) : null),
  });
  return { ...base, territories: null, detailed: buildDetailed({ query, places, customers: rows.customers, states, board }) };
}
