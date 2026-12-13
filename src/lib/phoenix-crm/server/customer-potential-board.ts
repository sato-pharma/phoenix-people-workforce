/**
 * Phoenix CRM — the Customer potential board: every PM customer's potential per product and the pharmacies
 * linked to him, read only, for the people who look across reps (owner, 13 Dec 2026).
 *
 * His words: "The District Manager, the SFE and you see it read only. AND TRAINING MANAGER AND ALL MARKETERS
 * PRODUCT MANAGERS GROUP PRODUCT MANAGERS AND MARKETING MANAGER". Asked which customers a product manager
 * reads, he answered "Their own line only".
 *
 * WHO READS WHAT
 *   - a district (or regional, or national) sales manager: his own team, `scopeTerritories` downward;
 *   - the SFE Manager, the Training Manager, the Marketing Manager and the Super Admin: every open line;
 *   - a Product Manager or Group Product Manager: the lines his sales scope bounds him to
 *     (`resolveSalesAccessScope(...).allowedLineNames`, the one rule Sales Analytics and the closing read).
 *   The CEO and the reps were not named, so neither reads the board. A rep reads his own customers on their
 *   own pages, where he fills them.
 *
 * WHY A BOARD AND NOT THE CUSTOMER'S PAGE. The Training Manager and the product people hold no sales seat, so
 * no customer's page opens for them (`territoryForRead`), and the owner ruled on 22 Sep 2026 that the doctors
 * directory is enough for the Training Manager. This board shows them the potential and the pharmacies he
 * asked for and nothing else: no photo, no clinic location, no visit, no distance.
 *
 * The board also counts the validated PM customers who have NO potential yet. That is the point of the whole
 * build — the owner's concept, never written on a screen: a rep's real customers carry a potential and the
 * pharmacies that turn it into sales, and the ones put on the list to fill it carry nothing.
 */

import { forbiddenError } from "@/lib/http/api-errors";
import { normalizeLineKey } from "@/lib/sales/confidential-products";
import { resolveSalesAccessScope } from "@/lib/sales/access-scope";
import {
  potentialByPharmacy,
  type PharmacyPotentialLink,
  type PharmacyPotentialRow,
  type PotentialEntry,
} from "@/lib/phoenix-crm/customer-potential-rules";
import { territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { numberOrNull, selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";

type Row = Record<string, unknown>;

export const POTENTIAL_BOARD_PATHS = {
  admin: "/admin/phoenix-crm/customer-potential",
  portal: "/employee-portals/customer-potential",
  export: "/api/phoenix-crm/customer-potential/export",
} as const;

export const POTENTIAL_BOARD_AUDIENCE =
  "The Customer potential board is for district managers, SFE, the Training Manager, the Marketing Manager, product managers and the System Administrator.";

/** The roles that read every open line. The Super Admin and the SFE Manager are read from the viewer's own flags. */
const COMPANY_ROLES = new Set<string>(["Training Manager", "Marketing Manager"]);

/** The roles that read the lines their sales scope bounds them to. */
const LINE_ROLES = new Set<string>(["Product Manager", "Group Product Manager"]);

/** The seat tiers that read their own team. The CEO is not one of them: he was not named. */
const TEAM_TIERS = new Set(["DM", "ACTING_DM", "RSM", "NSM"]);

export type PotentialBoardAudience = "company" | "line" | "team";

/** Who reads the board, and how wide. Pure, so the matrix is tested without a database. */
export function potentialBoardAudience(viewer: Pick<PhoenixCrmViewer, "isSuperAdmin" | "isSfeManager" | "isTestPersona" | "role" | "managerSeats">): PotentialBoardAudience | null {
  if (viewer.isTestPersona) return null;
  if (viewer.isSuperAdmin || viewer.isSfeManager || COMPANY_ROLES.has(viewer.role)) return "company";
  if (LINE_ROLES.has(viewer.role)) return "line";
  if (viewer.role === "CEO") return null;
  if (viewer.managerSeats.some((seat) => TEAM_TIERS.has(seat.tier))) return "team";
  return null;
}

export function canReadPotentialBoard(viewer: PhoenixCrmViewer): boolean {
  return potentialBoardAudience(viewer) !== null;
}

/**
 * Whether the potential and the pharmacies show on a customer's own page for this viewer, besides the rep who
 * fills them: the same people as the board. The page's own seat gate has already decided he may open the
 * customer at all; this narrows the section to the people the owner named.
 */
export function readsPotentialOnCustomerPage(viewer: PhoenixCrmViewer, seat: OrgSeat): boolean {
  if (viewer.ownTerritories.some((entry) => entry.seatId === seat.seatId)) return true;
  if (viewer.isTestPersona) return false;
  return potentialBoardAudience(viewer) !== null;
}

/** The territories the board reads for this viewer. */
async function boardSeats(viewer: PhoenixCrmViewer, audience: PotentialBoardAudience): Promise<OrgSeat[]> {
  const reps = (seats: ReadonlyArray<OrgSeat>) => seats.filter((seat) => seat.tier === "REP");
  if (audience === "team") return reps(viewer.scopeTerritories);
  const open = viewer.isSuperAdmin
    ? viewer.org.territories
    : viewer.org.territories.filter((seat) => Boolean(seat.lineCode && viewer.openLines.has(seat.lineCode)));
  if (audience === "company") return reps(open);
  const scope = await resolveSalesAccessScope(viewer.access);
  if (scope.allowedLineNames === null) return reps(open);
  const lines = new Set([...scope.allowedLineNames].map((line) => normalizeLineKey(line)));
  return reps(open).filter((seat) => lines.has(normalizeLineKey(seat.lineName)));
}

export type PotentialBoardPharmacy = { name: string; satoCode: string | null; waitingForSatoCode: boolean };

export type PotentialBoardCustomer = {
  customerId: string;
  customerName: string;
  seatId: string;
  territoryName: string;
  lineName: string;
  regionName: string | null;
  repName: string | null;
  /** In the line's own family order as saved; empty when nothing was filled. */
  potential: PotentialEntry[];
  totalRx: number;
  pharmacies: PotentialBoardPharmacy[];
};

export type PotentialBoardPharmacyRow = PharmacyPotentialRow & { totalRx: number; lineNames: string[] };

export type PotentialBoardView = {
  audience: PotentialBoardAudience;
  /** One sentence about whose customers these are. */
  scopeText: string;
  lines: string[];
  /** Every product family any customer was given a figure for, per line, in name order. */
  familiesByLine: Record<string, string[]>;
  /** Customers with a potential or a pharmacy, by line, territory and name. */
  customers: PotentialBoardCustomer[];
  /** Validated PM customers in reach with nothing filled yet, per line. */
  emptyByLine: Record<string, number>;
  validatedByLine: Record<string, number>;
  pharmacies: PotentialBoardPharmacyRow[];
};

const NO_LINE = "No line";

function lineOf(seat: OrgSeat | undefined): string {
  return seat?.lineName?.trim() || NO_LINE;
}

/** Read the board. Real entries only — a test persona never reaches it. */
export async function loadPotentialBoard(viewer: PhoenixCrmViewer): Promise<PotentialBoardView> {
  const audience = potentialBoardAudience(viewer);
  if (!audience) throw forbiddenError(POTENTIAL_BOARD_AUDIENCE);
  const seats = await boardSeats(viewer, audience);
  const seatById = new Map(seats.map((seat) => [seat.seatId, seat]));
  const seatIds = [...seatById.keys()];

  const [customers, potentials, links] = await Promise.all([
    selectByIds<Row>("phoenix_crm_customers", "id, name, seat_id", "seat_id", seatIds, (query) =>
      query.eq("list_type", "PM").eq("status", "active").eq("is_test", false),
    ),
    selectByIds<Row>("phoenix_crm_customer_potentials", "id, customer_id, seat_id, product_family, rx_per_month", "seat_id", seatIds, (query) =>
      query.eq("is_test", false),
    ),
    selectByIds<Row>(
      "phoenix_crm_customer_pharmacy_links",
      "id, customer_id, seat_id, pharmacy_key, pharmacy_name, direct_order, sato_code, linked_at",
      "seat_id",
      seatIds,
      (query) => query.eq("is_test", false).is("removed_at", null),
    ),
  ]);
  const names = await loadPeopleNames(seats.map((seat) => seat.occupantHrId));
  return buildPotentialBoard({ audience, seats, customers, potentials, links, repNameOf: (hrId) => (hrId ? nameOf(names, hrId) : null) });
}

/**
 * The board from its three reads. Pure, so the polyclinic sum, the "nothing filled" count and the ordering
 * are tested without a database.
 */
export function buildPotentialBoard(input: {
  audience: PotentialBoardAudience;
  seats: ReadonlyArray<OrgSeat>;
  customers: ReadonlyArray<Row>;
  potentials: ReadonlyArray<Row>;
  links: ReadonlyArray<Row>;
  repNameOf: (hrId: string | null) => string | null;
}): PotentialBoardView {
  const seatById = new Map(input.seats.map((seat) => [seat.seatId, seat]));
  const customerById = new Map<string, Row>();
  for (const row of input.customers) customerById.set(String(row.id), row);

  const potentialByCustomer = new Map<string, PotentialEntry[]>();
  for (const row of input.potentials) {
    const customerId = String(row.customer_id);
    if (!customerById.has(customerId)) continue;
    const list = potentialByCustomer.get(customerId) ?? [];
    list.push({ family: String(row.product_family), rxPerMonth: numberOrNull(row.rx_per_month) ?? 0 });
    potentialByCustomer.set(customerId, list);
  }
  const linksByCustomer = new Map<string, Row[]>();
  for (const row of input.links) {
    const customerId = String(row.customer_id);
    if (!customerById.has(customerId)) continue;
    const list = linksByCustomer.get(customerId) ?? [];
    list.push(row);
    linksByCustomer.set(customerId, list);
  }

  const validatedByLine: Record<string, number> = {};
  const emptyByLine: Record<string, number> = {};
  const familiesByLine: Record<string, Set<string>> = {};
  const rows: PotentialBoardCustomer[] = [];
  for (const [customerId, row] of customerById) {
    const seat = seatById.get(String(row.seat_id));
    const line = lineOf(seat);
    validatedByLine[line] = (validatedByLine[line] ?? 0) + 1;
    const potential = (potentialByCustomer.get(customerId) ?? []).sort((left, right) => left.family.localeCompare(right.family));
    const pharmacyRows = linksByCustomer.get(customerId) ?? [];
    if (potential.length === 0 && pharmacyRows.length === 0) {
      emptyByLine[line] = (emptyByLine[line] ?? 0) + 1;
      continue;
    }
    const families = familiesByLine[line] ?? new Set<string>();
    for (const entry of potential) families.add(entry.family);
    familiesByLine[line] = families;
    rows.push({
      customerId,
      customerName: String(row.name ?? ""),
      seatId: String(row.seat_id),
      territoryName: seat ? territoryName(seat) : "",
      lineName: line,
      regionName: seat?.regionName ?? null,
      repName: input.repNameOf(seat?.occupantHrId ?? null),
      potential,
      totalRx: potential.reduce((sum, entry) => sum + entry.rxPerMonth, 0),
      pharmacies: [...pharmacyRows]
        .sort((left, right) => String(left.linked_at ?? "").localeCompare(String(right.linked_at ?? "")))
        .map((link) => ({
          name: String(link.pharmacy_name ?? ""),
          satoCode: textOrNull(link.sato_code),
          waitingForSatoCode: link.direct_order === true && !textOrNull(link.sato_code),
        })),
    });
  }
  rows.sort(
    (left, right) =>
      left.lineName.localeCompare(right.lineName) ||
      (left.repName ?? "~").localeCompare(right.repName ?? "~") ||
      left.territoryName.localeCompare(right.territoryName) ||
      left.customerName.localeCompare(right.customerName),
  );

  // One pharmacy, every customer linked to it, their potentials added up per product.
  const pharmacyLinks: PharmacyPotentialLink[] = [];
  const lineByKey = new Map<string, Set<string>>();
  for (const customer of rows) {
    for (const link of linksByCustomer.get(customer.customerId) ?? []) {
      const key = String(link.pharmacy_key);
      pharmacyLinks.push({
        pharmacyKey: key,
        pharmacyName: String(link.pharmacy_name ?? ""),
        satoCode: textOrNull(link.sato_code),
        customerId: customer.customerId,
        customerName: customer.customerName,
        repName: customer.repName,
      });
      const lines = lineByKey.get(key) ?? new Set<string>();
      lines.add(customer.lineName);
      lineByKey.set(key, lines);
    }
  }
  const pharmacies = potentialByPharmacy(pharmacyLinks, potentialByCustomer).map((row) => ({
    ...row,
    totalRx: Object.values(row.potential).reduce((sum, value) => sum + value, 0),
    lineNames: [...(lineByKey.get(row.pharmacyKey) ?? [])].sort(),
  }));

  const lines = [...new Set([...Object.keys(validatedByLine), ...rows.map((row) => row.lineName)])].sort((left, right) => left.localeCompare(right));
  return {
    audience: input.audience,
    scopeText:
      input.audience === "team"
        ? "Your team's validated PM customers."
        : input.audience === "line"
          ? "The validated PM customers of your line."
          : "Every line's validated PM customers.",
    lines,
    familiesByLine: Object.fromEntries(Object.entries(familiesByLine).map(([line, set]) => [line, [...set].sort((left, right) => left.localeCompare(right))])),
    customers: rows,
    emptyByLine,
    validatedByLine,
    pharmacies,
  };
}
