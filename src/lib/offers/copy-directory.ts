import { HR_SEAT_JOB_TITLES } from "@/lib/auth/hr-functions";
import { canonicalHrIdKey } from "@/lib/hr-id";

/**
 * Who an offer can be copied to, picked from lists rather than typed (owner, 2026-11-10: "in the cc
 * email field and bcc make them a droplist cascading as per area line region"). He chose what the lists
 * hold — "Managers + HR team" — and that typing an address by hand stays.
 *
 * Line → Region → Area comes from the organogram's own map (`au_v_line_area_map`, its open rows that
 * have started on Cairo's calendar), and an area's people are the seats above it: its District Manager
 * (the map's `dm_seat_id`), then the Regional Manager and the National Sales Manager found by climbing
 * `parent_seat_id` in `au_v_org_tree`. A vacant seat is listed as vacant, so an empty list is never read
 * as "nobody manages this area". The HR team is every active holder of an HR team seat — the same roles
 * HR Reminders shares with — named by the company's job title.
 *
 * The database read is `copy-directory-loader.ts`; this file is pure, so the browser and the tests can
 * import it. Display only: picking somebody writes their WORK email into the CC or BCC box, where the existing
 * checks (`planOfferCopies`) still apply. Nothing is decided from these lists.
 */

export type OfferCopyPerson = {
  /** Work email; null when the record has none, so the person is shown but cannot be added. */
  email: string | null;
  /** Display name; null for a vacant seat. */
  name: string | null;
  /** "District Manager", "Regional Manager", "National Sales Manager", or an HR seat's job title. */
  role: string;
  vacant: boolean;
};

type OfferCopyArea = { code: string; name: string; people: OfferCopyPerson[] };
/**
 * A region is a District Manager's district (Delta (2), Giza): its `people` are the managers ABOVE that
 * district — the Regional and National Sales Managers — which is who an offer to a manager copies
 * (owner, 2026-12-10: "the area is for the rep, the region is for the manager").
 */
type OfferCopyRegion = { areas: OfferCopyArea[]; code: string; name: string; people: OfferCopyPerson[] };
type OfferCopyLine = { code: string; name: string; regions: OfferCopyRegion[] };

export type OfferCopyDirectory = { hrTeam: OfferCopyPerson[]; lines: OfferCopyLine[] };

export const EMPTY_OFFER_COPY_DIRECTORY: OfferCopyDirectory = { hrTeam: [], lines: [] };

export type OfferCopyMapRow = {
  areaCode: string | null;
  areaName: string | null;
  dmSeatId: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  lineCode: string | null;
  regionCode: string | null;
};

/** One row per OCCUPANT — a seat being handed over has two, a vacant seat one with no occupant. */
export type OfferCopySeatRow = {
  isOtherPseudoDm: boolean;
  occupantHrId: string | null;
  parentSeatId: string | null;
  seatId: string;
  seatTier: string | null;
};

export type OfferCopyPersonRecord = { active: boolean; email: string | null; name: string };

const SEAT_ROLE: Record<string, string> = {
  ACTING_DM: "District Manager",
  DM: "District Manager",
  NSM: "National Sales Manager",
  RSM: "Regional Manager",
};

/** The HR Manager is the Super Admin seat; the other HR seats show their company job titles. */
function hrRoleTitle(role: string): string {
  if (role === "Super Admin") return "HR Manager";
  return (HR_SEAT_JOB_TITLES as Record<string, string>)[role] ?? role;
}

type SeatNode = { isOtherPseudoDm: boolean; occupants: string[]; parentSeatId: string | null; tier: string };

function seatIndex(rows: readonly OfferCopySeatRow[]): Map<string, SeatNode> {
  const seats = new Map<string, SeatNode>();
  for (const row of rows) {
    const node = seats.get(row.seatId) ?? {
      isOtherPseudoDm: row.isOtherPseudoDm,
      occupants: [],
      parentSeatId: row.parentSeatId,
      tier: String(row.seatTier ?? ""),
    };
    const hrId = row.occupantHrId?.trim();
    if (hrId && !node.occupants.includes(hrId)) node.occupants.push(hrId);
    seats.set(row.seatId, node);
  }
  return seats;
}

/** Everybody (or the vacancy) on one seat, as the lists show them. A leaver counts as a vacancy. */
function seatPeople(
  seat: SeatNode,
  role: string,
  people: ReadonlyMap<string, OfferCopyPersonRecord>,
): OfferCopyPerson[] {
  const holders = seat.occupants
    .map((hrId) => people.get(canonicalHrIdKey(hrId) ?? ""))
    .filter((person): person is OfferCopyPersonRecord => Boolean(person?.active))
    .map((person) => ({ email: person.email, name: person.name, role, vacant: false }));
  return holders.length > 0 ? holders : [{ email: null, name: null, role, vacant: true }];
}

/** The District Manager, then every manager above up to the National Sales Manager, nearest first. */
function areaPeople(
  dmSeatId: string | null,
  seats: ReadonlyMap<string, SeatNode>,
  people: ReadonlyMap<string, OfferCopyPersonRecord>,
): OfferCopyPerson[] {
  const out: OfferCopyPerson[] = [];
  let seatId = dmSeatId;
  // A depth cap, so a cycle in the seat tree can never hang a page.
  for (let depth = 0; seatId && depth < 6; depth += 1) {
    const seat = seats.get(seatId);
    if (!seat || seat.tier === "CEO") break;
    const role = SEAT_ROLE[seat.tier];
    // An "Others" bucket is a pseudo district, not a person's seat: skip it and keep climbing.
    if (role && !seat.isOtherPseudoDm) out.push(...seatPeople(seat, role, people));
    if (seat.tier === "NSM") break;
    seatId = seat.parentSeatId;
  }
  return out;
}

/**
 * The managers above a district: every non-District-Manager seat its areas climb to, nearest first, each
 * person once. The District Manager seat is the one a manager's offer fills, so it is left out.
 */
function managersAboveDistrict(areas: readonly OfferCopyArea[]): OfferCopyPerson[] {
  const out: OfferCopyPerson[] = [];
  const seen = new Set<string>();
  for (const area of areas) {
    for (const person of area.people) {
      if (person.role === "District Manager") continue;
      const key = `${person.role}|${person.email ?? person.name ?? "vacant"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(person);
    }
  }
  const rank = (role: string) => (role === "Regional Manager" ? 0 : role === "National Sales Manager" ? 1 : 2);
  return out.sort((left, right) => rank(left.role) - rank(right.role));
}

/** How far the picker goes: to the area for a rep's offer, to the region (the district) for a manager's. */
export type OfferCopyLevel = "area" | "region";

/** The seat an offer is for, by the names the vacancy carries. */
export type OfferCopySeat = { areaName: string | null; lineName: string | null; regionName: string | null };

const nameKey = (value: string | null | undefined) => String(value ?? "").toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, "");

/**
 * The line, region and area the picker opens on for the offer's seat, matched by name. A manager's
 * seat stops at the region; anything that does not match is left for HR to choose, never guessed.
 */
export function offerCopySelectionForSeat(
  directory: OfferCopyDirectory,
  seat: OfferCopySeat | null,
  level: OfferCopyLevel,
): { areaCode: string; lineCode: string; regionCode: string } {
  const none = { areaCode: "", lineCode: "", regionCode: "" };
  if (!seat || !nameKey(seat.lineName)) return none;
  const line = directory.lines.find((entry) => nameKey(entry.name) === nameKey(seat.lineName) || nameKey(entry.code) === nameKey(seat.lineName));
  if (!line) return none;
  const region = nameKey(seat.regionName) ? line.regions.find((entry) => nameKey(entry.name) === nameKey(seat.regionName)) : undefined;
  if (!region) return { ...none, lineCode: line.code };
  const area = level === "area" && nameKey(seat.areaName) ? region.areas.find((entry) => nameKey(entry.name) === nameKey(seat.areaName)) : undefined;
  return { areaCode: area?.code ?? "", lineCode: line.code, regionCode: region.code };
}

/** The pure half: no database. Lines, regions and areas in name order; people nearest the area first. */
export function buildOfferCopyDirectory(input: {
  hrTeam: ReadonlyArray<{ hrId: string; role: string }>;
  lineNames: ReadonlyMap<string, string>;
  mapRows: readonly OfferCopyMapRow[];
  people: ReadonlyMap<string, OfferCopyPersonRecord>;
  regionNames: ReadonlyMap<string, string>;
  seats: readonly OfferCopySeatRow[];
  today: string;
}): OfferCopyDirectory {
  const seats = seatIndex(input.seats);
  const lines = new Map<string, OfferCopyLine>();
  for (const row of input.mapRows) {
    const lineCode = row.lineCode?.trim();
    const regionCode = row.regionCode?.trim();
    const areaCode = row.areaCode?.trim();
    if (!lineCode || !regionCode || !areaCode) continue;
    // Only what is in force today: a row opening next month is not yet anybody's area.
    if (row.effectiveFrom && row.effectiveFrom.slice(0, 10) > input.today) continue;
    if (row.effectiveTo && row.effectiveTo.slice(0, 10) < input.today) continue;

    const line = lines.get(lineCode) ?? { code: lineCode, name: input.lineNames.get(lineCode) ?? lineCode, regions: [] };
    lines.set(lineCode, line);
    let region = line.regions.find((entry) => entry.code === regionCode);
    if (!region) {
      region = { areas: [], code: regionCode, name: input.regionNames.get(regionCode) ?? regionCode, people: [] };
      line.regions.push(region);
    }
    if (region.areas.some((entry) => entry.code === areaCode)) continue;
    region.areas.push({
      code: areaCode,
      name: row.areaName?.trim() || areaCode,
      people: areaPeople(row.dmSeatId?.trim() || null, seats, input.people),
    });
  }

  const byName = <T extends { name: string }>(left: T, right: T) => left.name.localeCompare(right.name);
  const sortedLines = [...lines.values()].sort(byName).map((line) => ({
    ...line,
    regions: [...line.regions].sort(byName).map((region) => {
      const areas = [...region.areas].sort(byName);
      return { ...region, areas, people: managersAboveDistrict(areas) };
    }),
  }));

  const hrTeam: OfferCopyPerson[] = [];
  const seen = new Set<string>();
  for (const member of input.hrTeam) {
    const key = canonicalHrIdKey(member.hrId);
    const person = key ? input.people.get(key) : undefined;
    if (!key || seen.has(key) || !person?.active) continue;
    seen.add(key);
    hrTeam.push({ email: person.email, name: person.name, role: hrRoleTitle(member.role), vacant: false });
  }
  // The HR Manager first, then the rest by name.
  hrTeam.sort((left, right) => Number(right.role === "HR Manager") - Number(left.role === "HR Manager") || String(left.name).localeCompare(String(right.name)));

  return { hrTeam, lines: sortedLines };
}
