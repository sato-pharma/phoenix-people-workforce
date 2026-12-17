/**
 * Egypt Live — the reads. Rules, shapes and scales: `rules.ts`.
 *
 * 🔒 EVERY FIGURE AND EVERY SCOPE HERE IS BORROWED, NEVER REWRITTEN:
 *   - SALES come from the Monthly Closing's own engine, in the order Sales vs Target applies it
 *     (`src/lib/sales/vs-target-page.ts`): the month's rows, the area merges, the viewer's bound, then the
 *     PUBLISHED (line, month) pairs only — so an area reads the same value here and there, and a month that is
 *     not published appears nowhere;
 *   - an AREA'S PLACE is the median of its bricks' trusted pins, judged as Territory Management judges them;
 *   - a DAY'S VISITS are the countable visits of the real world, and the people are those Field Activity lets
 *     this viewer open (`canOpenSubject`) — a District Manager gets the district, the CEO the company. A visit
 *     stands at the customer's confirmed place, a pharmacy at its own saved location (a pharmacy visit names no
 *     place); where the phone was, how far, and any flag are never selected;
 *   - PEOPLE are open data (Kontur Population, Overture Maps), with nobody's work in them.
 */

import { assertPermission, resolveNavigationMode, type AccessContext } from "@/lib/auth/permissions";
import { assertPageOpenForRole } from "@/lib/auth/seat-page-fences";
import { todayInCairo } from "@/lib/date-only";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { canOpenSubject, resolveFieldActivityAccess } from "@/lib/field-activity/access";
import { cairoWallClock } from "@/lib/format/cairo-zone";
import { loadH3Cells } from "@/lib/maps/h3-cells";
import { MY_MAP_LAYERS, type MyMapLayer } from "@/lib/phoenix-crm/my-map-rules";
import { selectByIds } from "@/lib/phoenix-crm/server/db";
import { applyAchievementAreaMerges, expandAreaCodeForLine } from "@/lib/sales/closing-area-merges";
import { SALES_LINES, loadAllCanonicalAreaNames, type AchievementRow } from "@/lib/sales/monthly-targets";
import { loadSalesReleaseKeys } from "@/lib/sales/unpublished-sales-access";
import { SALES_VS_TARGET_FLOOR, isRowPublished, loadVsTargetRange, rollupByArea, totalRows } from "@/lib/sales/vs-target";
import { buildVsTargetNames } from "@/lib/sales/vs-target-page";
import { boundLabel, filterRowsForBound, resolveVsTargetBound } from "@/lib/sales/vs-target-scope";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isPortalTerritoryManagementRole, loadAreaBrickPins, medianCentre, type LatLng } from "@/lib/territory-management/service";

import {
  ALL_LINES,
  emptyPerList,
  type EgyptLiveArea,
  type EgyptLiveCell,
  type EgyptLiveDay,
  type EgyptLiveMonth,
  type EgyptLivePeople,
  type EgyptLiveSales,
  type EgyptLiveSalesView,
  type EgyptLiveStop,
} from "./rules";

/**
 * Who reaches Egypt Live: Territory Management's own audience. The admin shell's holders of `territory:read`
 * (Super Admin, CEO, SFE Manager) and the three field managers of the portal. A Medical Rep is refused: the
 * page draws other people's days.
 */
export async function assertEgyptLiveAccess(access: AccessContext): Promise<void> {
  await assertPermission(access, "territory", "read");
  // A seat holding territory:read for the territory map alone (the Talent Acquisition seat) is fenced off
  // this page, and its data routes are closed with it, not only the address bar.
  assertPageOpenForRole(access.role, "/sales/egypt-live");
  if (resolveNavigationMode(access) === "admin" || isPortalTerritoryManagementRole(access.role)) return;
  throw new Error("Forbidden: Egypt Live is for the managers of the field.");
}

/** To about ten metres: a dot on a map of Egypt needs no more, and every digit is bytes on the wire. */
function roundDegrees(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

// ── Sales ────────────────────────────────────────────────────────────────────────────────────────────

const AREA_PINS_TTL_MS = 10 * 60_000;
let areaPins: { at: number; load: Promise<Map<string, LatLng[]>> } | null = null;

/** The bricks' pins change when one is placed by hand, so ten minutes old is fresh. A failed read is not kept. */
function cachedAreaPins(): Promise<Map<string, LatLng[]>> {
  if (areaPins && Date.now() - areaPins.at < AREA_PINS_TTL_MS) return areaPins.load;
  const load = loadAreaBrickPins().then((pins) => {
    // The shared reader ends quietly on a failed page. No pin at all is that failure, never a fact about Egypt.
    if (pins.size === 0) throw new Error("The areas' places could not be read.");
    return pins;
  });
  const entry = { at: Date.now(), load };
  areaPins = entry;
  load.catch(() => {
    if (areaPins === entry) areaPins = null;
  });
  return load;
}

/** One line's month (or every line's), rolled up by area. Pure: the rows are already merged, bounded and published. */
export function buildSalesView(input: {
  line: string;
  lineLabel: string;
  period: string;
  rows: AchievementRow[];
  areaNames: ReadonlyMap<string, string>;
  pinsByArea: ReadonlyMap<string, LatLng[]>;
  linesNotPublished: string[];
}): EgyptLiveSalesView {
  const activeLine = input.line === ALL_LINES ? null : input.line;
  const names = buildVsTargetNames(activeLine, input.period, input.areaNames, new Map());
  const areas: EgyptLiveArea[] = rollupByArea(input.rows, null, names).map((node) => {
    // A merged row ("Fayoum - Beni Suef") stands in the middle of every area folded into it.
    const codes = activeLine ? expandAreaCodeForLine(activeLine, node.key, input.period) : [node.key.trim().toUpperCase()];
    const centre = medianCentre(codes.flatMap((code) => input.pinsByArea.get(code) ?? []));
    return {
      id: node.key,
      name: node.name,
      at: centre ? [roundDegrees(centre.lng), roundDegrees(centre.lat)] : null,
      value: Math.round(node.current.actualValue),
      target: Math.round(node.current.targetValue),
      achievement: node.current.achievementValue,
    };
  });
  const total = totalRows(input.rows);
  return {
    line: input.line,
    lineLabel: input.lineLabel,
    areas,
    total: { value: Math.round(total.actualValue), target: Math.round(total.targetValue), achievement: total.achievementValue },
    withoutArea: Math.round(input.rows.filter((row) => row.areaCode == null).reduce((sum, row) => sum + row.actualValue, 0)),
    linesNotPublished: input.linesNotPublished,
  };
}

/** Every published month at once: they are cached months, and the screen then moves between them without waiting. */
export async function loadEgyptLiveSales(access: AccessContext): Promise<EgyptLiveSales> {
  const bound = await resolveVsTargetBound(access);
  const scopeLabel = boundLabel(bound);
  if (bound.kind === "none") return { months: [], lines: [], scopeLabel };

  const currentMonth = todayInCairo().slice(0, 7);
  const [rangeRows, publishedKeys, areaNames, pinsByArea] = await Promise.all([
    loadVsTargetRange(SALES_VS_TARGET_FLOOR, currentMonth),
    loadSalesReleaseKeys(),
    loadAllCanonicalAreaNames(),
    cachedAreaPins(),
  ]);
  // Merge, then bound, then publication — the order Sales vs Target uses, so the two screens agree.
  const inReach = filterRowsForBound(applyAchievementAreaMerges(rangeRows), bound);
  const published = inReach.filter((row) => isRowPublished(row, publishedKeys));

  const reach = new Set(inReach.map((row) => row.lineCode).filter(Boolean));
  const lines = SALES_LINES.filter((line) => reach.has(line.code)).map((line) => ({ code: line.code, label: line.label }));
  const periods = [...new Set(published.map((row) => row.period))].sort();

  const months: EgyptLiveMonth[] = periods.map((period) => {
    const rows = published.filter((row) => row.period === period);
    const build = (line: string, lineLabel: string, viewRows: AchievementRow[], linesNotPublished: string[]) =>
      buildSalesView({ areaNames, line, lineLabel, linesNotPublished, period, pinsByArea, rows: viewRows });
    const missing = lines.filter((line) => !publishedKeys.has(`${line.code}|${period}`)).map((line) => line.label);
    const views: EgyptLiveSalesView[] = [];
    if (lines.length > 1) views.push(build(ALL_LINES, "All lines", rows, missing));
    for (const line of lines) {
      views.push(build(line.code, line.label, rows.filter((row) => row.lineCode === line.code), missing.includes(line.label) ? [line.label] : []));
    }
    return { period, views };
  });

  return { months, lines, scopeLabel };
}

// ── A day's visits ───────────────────────────────────────────────────────────────────────────────────

type VisitRow = {
  id: string;
  customer_id: string | null;
  place_id: string | null;
  list_type: string | null;
  captured_at: string | null;
  rep_hr_id: string | null;
  manager_hr_id: string | null;
  pharmacy_name: string | null;
};

function isList(value: unknown): value is MyMapLayer {
  return MY_MAP_LAYERS.some((list) => list === value);
}

function isDateOnly(value: string | null | undefined): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

/** Minutes from the midnight that opens `date`, on the Cairo clock; null when the visit carries no readable time. */
export function cairoMinuteOfDay(date: string, instant: string | null): number | null {
  const at = instant ? Date.parse(instant) : Number.NaN;
  if (!Number.isFinite(at)) return null;
  const minute = (cairoWallClock(new Date(at)).getTime() - Date.parse(`${date}T00:00:00Z`)) / 60_000;
  // A field day ends at 02:00 the next morning. A time outside it is not this day's, so it cannot be played in it.
  return minute >= 0 && minute < 26 * 60 ? Math.round(minute * 10) / 10 : null;
}

/** The newest finished day with a visit on it: today fills up as it goes, so it is never the one opened first. */
async function newestFullDay(today: string): Promise<string> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_countable_visits_with_history")
    .select("visit_date")
    .eq("is_test", false)
    .lt("visit_date", today)
    .order("visit_date", { ascending: false })
    .limit(1);
  if (error) throw error;
  return (data?.[0] as { visit_date?: string } | undefined)?.visit_date ?? today;
}

export async function loadEgyptLiveDay(access: AccessContext, requested: string | null): Promise<EgyptLiveDay> {
  const field = await resolveFieldActivityAccess(access);
  if (!field) throw new Error("Forbidden: your account does not open the field's days.");

  const today = todayInCairo();
  if (requested !== null && !isDateOnly(requested)) throw new Error("Invalid request: the day is not a date.");
  if (requested !== null && requested > today) throw new Error("Invalid request: that day has not come yet.");
  const date = requested ?? (await newestFullDay(today));

  const rows = await fetchAllRowsKeyset<VisitRow>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_countable_visits_with_history")
        .select("id, customer_id, place_id, list_type, captured_at, rep_hr_id, manager_hr_id, pharmacy_name")
        .eq("visit_date", date)
        .eq("is_test", false),
    { cursorColumn: "id", cursorOf: (row) => row.id },
  );
  // Scope first: nothing below ever sees a visit of somebody this viewer may not open.
  const visits = rows.filter((row) => canOpenSubject(field, row.rep_hr_id ?? row.manager_hr_id));

  const [places, customers, names] = await Promise.all([
    selectByIds<{ id: string; lat: number | null; lon: number | null }>("phoenix_crm_places", "id, lat, lon", "id", visits.map((visit) => visit.place_id)),
    selectByIds<{ id: string; name: string | null; pharmacy_pin_lat: number | null; pharmacy_pin_lon: number | null }>("phoenix_crm_customers", "id, name, pharmacy_pin_lat, pharmacy_pin_lon", "id", visits.map((visit) => visit.customer_id)),
    namesByHrId(visits.map((visit) => visit.rep_hr_id ?? visit.manager_hr_id)),
  ]);
  const pinOf = new Map(places.map((place) => [place.id, place]));
  const customerOf = new Map(customers.map((customer) => [customer.id, customer]));

  const people: string[] = [];
  const personIndex = new Map<string, number>();
  const stops: EgyptLiveStop[] = [];
  const counts = emptyPerList();
  const withoutPin = emptyPerList();
  for (const visit of visits) {
    if (!isList(visit.list_type)) continue;
    counts[visit.list_type] += 1;
    const customer = visit.customer_id ? customerOf.get(visit.customer_id) : undefined;
    const place = visit.place_id ? pinOf.get(visit.place_id) : undefined;
    const ownPin = visit.list_type === "Pharmacy" ? customer : undefined;
    const lat = Number(place?.lat ?? ownPin?.pharmacy_pin_lat ?? Number.NaN);
    const lng = Number(place?.lon ?? ownPin?.pharmacy_pin_lon ?? Number.NaN);
    const minute = cairoMinuteOfDay(date, visit.captured_at);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0) || minute === null) {
      withoutPin[visit.list_type] += 1;
      continue;
    }
    const hrId = (visit.rep_hr_id ?? visit.manager_hr_id) as string;
    let person = personIndex.get(hrId);
    if (person === undefined) {
      person = people.length;
      personIndex.set(hrId, person);
      people.push(names.get(hrId) ?? "Name not on record");
    }
    stops.push({
      at: [roundDegrees(lng), roundDegrees(lat)],
      customer: customer?.name || visit.pharmacy_name || "Customer not named",
      list: visit.list_type,
      minute,
      person,
    });
  }
  stops.sort((a, b) => a.minute - b.minute);
  return { counts, date, people, stops, today, withoutPin };
}

// ── People ───────────────────────────────────────────────────────────────────────────────────────────

const PEOPLE_TTL_MS = 12 * 60 * 60_000;
let people: { at: number; load: Promise<EgyptLivePeople> } | null = null;

type PeopleRow = { cell: string; population: number; pharmacies: number };

/** The database hands over 1,000 rows at most, so the 22,000 are read a few pages side by side, and counted. */
const PEOPLE_PAGE = 1_000;
const PEOPLE_PAGES_AT_ONCE = 6;

async function readPeopleRows(): Promise<PeopleRow[]> {
  const table = () => getSupabaseAdmin().from("geo_open_hexagon_facts");
  const { count, error: countError } = await table().select("cell", { count: "exact", head: true }).gt("population", 0);
  if (countError) throw countError;
  const starts = Array.from({ length: Math.ceil((count ?? 0) / PEOPLE_PAGE) }, (_, page) => page * PEOPLE_PAGE);
  const rows: PeopleRow[] = [];
  for (let at = 0; at < starts.length; at += PEOPLE_PAGES_AT_ONCE) {
    const pages = await Promise.all(
      starts.slice(at, at + PEOPLE_PAGES_AT_ONCE).map(async (from) => {
        const { data, error } = await table()
          .select("cell, population, pharmacies")
          .gt("population", 0)
          .order("cell", { ascending: true })
          .range(from, from + PEOPLE_PAGE - 1);
        if (error) throw error;
        return (data ?? []) as PeopleRow[];
      }),
    );
    rows.push(...pages.flat());
  }
  if (rows.length === 0 || rows.length !== count) throw new Error("The population figures could not be read in full.");
  return rows;
}

async function readPeople(): Promise<EgyptLivePeople> {
  const [h3, rows] = await Promise.all([loadH3Cells(), readPeopleRows()]);

  const centreOf = (cell: string): { centre: [number, number]; corner: [number, number] } => {
    // The ring repeats its first corner at the end; the middle of the six is the cell's centre.
    const ring = h3.boundaryOf(cell);
    const corners = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
    const sum = corners.reduce((acc, [lng, lat]) => [acc[0] + lng, acc[1] + lat], [0, 0]);
    return { centre: [sum[0] / corners.length, sum[1] / corners.length], corner: corners[0] };
  };

  const cells: EgyptLiveCell[] = rows.map((row) => {
    const { centre } = centreOf(row.cell);
    return [roundDegrees(centre[0]), roundDegrees(centre[1]), Number(row.population), Number(row.pharmacies ?? 0)];
  });
  // Size and turn are read off one real cell in the middle of the country; across Egypt they barely move.
  const sample = centreOf(h3.cellOf(30.05, 31.25, 7));
  const east = (sample.corner[0] - sample.centre[0]) * 111_320 * Math.cos((sample.centre[1] * Math.PI) / 180);
  const north = (sample.corner[1] - sample.centre[1]) * 110_574;
  return { angle: Math.round(((Math.atan2(north, east) * 180) / Math.PI) * 10) / 10, cells, radiusMeters: Math.round(Math.hypot(east, north)) };
}

/** The same open data for everyone, so it is read once and kept for half a day. A failed read is not kept. */
export function loadEgyptLivePeople(): Promise<EgyptLivePeople> {
  if (people && Date.now() - people.at < PEOPLE_TTL_MS) return people.load;
  const load = readPeople();
  const entry = { at: Date.now(), load };
  people = entry;
  load.catch(() => {
    if (people === entry) people = null;
  });
  return load;
}
