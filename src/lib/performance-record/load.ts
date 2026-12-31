/**
 * Performance Record — the reads.
 *
 * Every figure comes through the function its own screen already uses, so the paper can never say
 * something the system does not:
 *
 *   - Sales and targets: the published Monthly Closing through Employee 360's sales window (the
 *     publication gate, the seat-tenure credit and the confidential strip are that module's).
 *   - KPIs and customer counts: the KPI board, month by month, with its manager rows.
 *   - Double visits and the manager's own visits: Employee 360's two counting functions over the
 *     Phoenix CRM visit readers and the visits door.
 *   - The plan kept: the manager-plan adherence reader Employee 360 prints.
 *   - Half-day flags, expense claims and the probation case: their own tables.
 *
 * Each section is read on its own and a section that fails is `null`: the paper names it as not
 * read. One failed read never blanks the record and never becomes a zero.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { CRM_DOUBLE_VISIT_TYPE_CODES, queryVisitsLimited } from "@/lib/crm/reads";
import { loadCallRateHolidays } from "@/lib/crm/call-rate-holidays";
import { addDaysIso } from "@/lib/crm/dates";
import { getKpisBoard } from "@/lib/crm/kpis-board";
import { isPhoenixNativeVisitRow } from "@/lib/crm/phoenix-team-starts";
import { shapeManagerPlanCompliance } from "@/lib/employee-360/crm-insights";
import { conductedDoubleVisitFigures, leaderVisitFigures } from "@/lib/employee-360/deep-service";
import { resolveEmployee360RoleCategory } from "@/lib/employee-360/roles";
import {
  employee360TeamTreeMissing,
  loadEmployee360SalesWindow,
  maskRestrictedEmployee360Rows,
  selectEmployee360TeamRows,
  type Employee360SalesWindow,
} from "@/lib/employee-360/sales-canonical";
import { countWorkingDays } from "@/lib/employee-360/service";
import {
  getEmployeeDirectoryRows,
  isActiveLifecycleStatus,
  type EmployeeDirectoryRow,
} from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdLookupKeys } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { isOwnVisitWithAManager } from "@/lib/phoenix-crm/manager-visit-detail";
import { managerPlanAdherence } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { loadManagerVisitDetails } from "@/lib/phoenix-crm/server/manager-visit-details";
import { getProbationCaseByEmployee } from "@/lib/probation/intelligence/cases";
import { lineName as lineNameOf, type AchievementRow } from "@/lib/sales/monthly-targets";
import { seatHolderOn } from "@/lib/sales/seat-tenure-credit";
import { SALES_VS_TARGET_FLOOR, isRowPublished } from "@/lib/sales/vs-target";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type {
  PerformanceRecordInputs,
  PerformanceRecordLevel,
  RecordClaim,
  RecordDoubleVisits,
  RecordKpiMonth,
  RecordKpiPeer,
  RecordOwnVisits,
  RecordPlanKept,
  RecordProbation,
  RecordSales,
  RecordSalesMonth,
  RecordSalesUnit,
  RecordVisitPartner,
} from "./model";

/** The plan reader's own cap (`CRM_MANAGER_PLAN_MAX_WEEKS` in Employee 360's CRM insights). */
const PLAN_MAX_WEEKS = 13;
/** The visits door is read to this many rows; a read that fills it is not a whole read. */
const DOOR_ROW_LIMIT = 8000;

const key = (value: string | null | undefined) => canonicalHrIdKey(value) ?? "";

/** The level the record is written for, from the job title. Null for anyone else. PURE. */
export function performanceRecordLevelOf(jobTitle: string | null | undefined): PerformanceRecordLevel | null {
  const category = resolveEmployee360RoleCategory(jobTitle);
  if (category === "district-manager") return "district";
  if (category === "national-sales-manager") return "national";
  return null;
}

/** `2026-09` … `2026-12`, both ends included. PURE. */
export function monthsBetween(fromMonth: string, toMonth: string): string[] {
  const months: string[] = [];
  let [year, month] = fromMonth.split("-").map(Number);
  for (let guard = 0; guard < 120; guard += 1) {
    const value = `${year}-${String(month).padStart(2, "0")}`;
    if (value > toMonth) break;
    months.push(value);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

const lastDayOfMonth = (month: string) => {
  const [year, value] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, value, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * The months the KPI board can judge inside a period: whole months that lie wholly inside it and
 * are over on the day of reading. A month the person joined part-way through is not one. PURE.
 */
export function completeMonthsInside(fromIso: string, toIso: string, readOnIso: string): string[] {
  return monthsBetween(fromIso.slice(0, 7), toIso.slice(0, 7)).filter(
    (month) => `${month}-01` >= fromIso && lastDayOfMonth(month) <= toIso && lastDayOfMonth(month) < readOnIso,
  );
}

const cairoDay = (instant: string | null | undefined): string | null => {
  if (!instant) return null;
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(date);
};

/**
 * A few reads at a time, in order. The record asks the database for a great deal — two KPI boards
 * and every peer's visits — and firing it all at once is what times the reads out.
 */
async function inBatches<T, R>(items: readonly T[], size: number, read: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    results.push(...(await Promise.all(items.slice(index, index + size).map(read))));
  }
  return results;
}

async function settled<T>(section: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    logError("Performance record section could not be read", {
      error,
      labels: { event: "performance_record_section_failed", section },
    });
    return null;
  }
}

type Directory = {
  rows: EmployeeDirectoryRow[];
  byKey: Map<string, EmployeeDirectoryRow>;
  /** Everyone under a person on the reporting tree, the person first. */
  teamOf: (hrId: string) => string[];
};

function indexDirectory(rows: EmployeeDirectoryRow[]): Directory {
  const byKey = new Map(rows.map((row) => [key(row.hrId), row]));
  const children = new Map<string, string[]>();
  for (const row of rows) {
    const manager = key(row.managerHrId);
    if (!manager) continue;
    children.set(manager, [...(children.get(manager) ?? []), row.hrId]);
  }
  const teamOf = (hrId: string) => {
    const team = [hrId];
    const seen = new Set([key(hrId)]);
    const queue = [key(hrId)];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const child of children.get(current) ?? []) {
        if (seen.has(key(child))) continue;
        seen.add(key(child));
        team.push(child);
        queue.push(key(child));
      }
    }
    return team;
  };
  return { byKey, rows, teamOf };
}

const nameOf = (row: EmployeeDirectoryRow | undefined | null) => (row ? row.displayName || row.fullName : null);

// ── Sales ───────────────────────────────────────────────────────────────────────────────────

type SeatHolding = { hrId: string | null; since: string | null; vacantSince: string | null };

/** Who holds a seat on a day, since when if that is inside the period, or since when it stands empty. */
function seatHolding(window: Employee360SalesWindow, seatId: string | null, asOf: string, fromIso: string): SeatHolding {
  if (!seatId) return { hrId: null, since: null, vacantSince: null };
  const tenure = window.tenure;
  if (!tenure) return { hrId: window.seats.get(seatId)?.occupantHrId ?? null, since: null, vacantSince: null };
  const stretches = tenure.stretches
    .filter((stretch) => stretch.seatId === seatId && stretch.effectiveFrom.slice(0, 10) <= asOf)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const holder = seatHolderOn(tenure, seatId, asOf);
  if (holder) {
    const stretch = stretches.find((entry) => key(entry.occupantHrId) === key(holder));
    const hired = tenure.employment.get(key(holder))?.hireDate ?? null;
    const seated = stretch?.effectiveFrom.slice(0, 10) ?? null;
    const start = seated && hired ? (seated > hired ? seated : hired) : (seated ?? hired);
    return { hrId: holder, since: start && start > fromIso ? start : null, vacantSince: null };
  }
  const last = stretches[0];
  if (!last) return { hrId: null, since: null, vacantSince: null };
  const left = tenure.employment.get(key(last.occupantHrId))?.lastWorkingDate ?? null;
  const ended = last.effectiveTo ? last.effectiveTo.slice(0, 10) : null;
  const empty = left && ended ? (left < ended ? left : ended) : (left ?? ended);
  return { hrId: null, since: null, vacantSince: empty && empty <= asOf ? empty : null };
}

async function loadAreaNames(codes: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (codes.length === 0) return names;
  const { data, error } = await getSupabaseAdmin()
    .from("source_of_sales_areas")
    .select("area_code, area_name")
    .in("area_code", codes);
  if (error) throw new Error(`Performance record area names: ${error.message}`);
  for (const row of (data ?? []) as Array<{ area_code: string | null; area_name: string | null }>) {
    if (row.area_code && row.area_name) names.set(row.area_code, row.area_name);
  }
  return names;
}

type SalesRead = { sales: RecordSales; districtName: string | null };

async function readSales(input: {
  access: AccessContext;
  directory: Directory;
  subjectHrId: string;
  level: PerformanceRecordLevel;
  team: string[];
  fromIso: string;
  lastDay: string;
}): Promise<SalesRead> {
  const window = await loadEmployee360SalesWindow();
  const rows = maskRestrictedEmployee360Rows(window.rows, input.access.role);
  if (employee360TeamTreeMissing(rows, input.subjectHrId, input.team, window)) {
    throw new Error("Performance record sales: the seat tree could not be read");
  }
  const periodMonths = monthsBetween(input.fromIso.slice(0, 7), input.lastDay.slice(0, 7));
  const teamRows = selectEmployee360TeamRows(rows, input.subjectHrId, input.team, window);
  const held = teamRows.filter((row) => periodMonths.includes(row.period));
  // The territory the person runs in the period. Its earlier months are read whoever ran it then,
  // which is what makes "before they started" a fair baseline.
  const basis = held.length > 0 ? held : teamRows;
  const placeKey = (row: AchievementRow) => `${row.lineCode ?? ""}|${row.areaCode ?? ""}`;
  const places = new Set(basis.map(placeKey));
  const lineCodes = new Set(basis.map((row) => row.lineCode).filter((code): code is string => Boolean(code)));
  const published = rows.filter((row) => isRowPublished(row, window.publishedKeys));
  const mine = published.filter((row) => places.has(placeKey(row)));
  const compare = input.level === "district" ? published.filter((row) => row.lineCode && lineCodes.has(row.lineCode)) : published;

  const districtLabel = (row: AchievementRow) => {
    const name = (row.dmSeatId ? window.seats.get(row.dmSeatId)?.regionName : null) ?? "A former district";
    return input.level === "district" ? name : `${lineNameOf(row.lineCode)} ${name}`.trim();
  };

  const monthOf = (period: string): RecordSalesMonth => {
    let sales = 0;
    let target = 0;
    for (const row of mine) {
      if (row.period !== period) continue;
      sales += row.actualValue;
      target += row.targetValue ?? 0;
    }
    let compareSales = 0;
    let compareTarget = 0;
    const districts = new Map<string, { name: string; sales: number; target: number }>();
    for (const row of compare) {
      if (row.period !== period) continue;
      compareSales += row.actualValue;
      compareTarget += row.targetValue ?? 0;
      if (row.isOther || !row.dmSeatId) continue;
      const entry = districts.get(row.dmSeatId) ?? { name: districtLabel(row), sales: 0, target: 0 };
      entry.sales += row.actualValue;
      entry.target += row.targetValue ?? 0;
      districts.set(row.dmSeatId, entry);
    }
    return {
      compareDistrictsWithoutTarget: [...districts.values()]
        .filter((entry) => entry.sales > 0 && !(entry.target > 0))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b)),
      compareSales,
      compareTarget,
      period,
      sales,
      target,
    };
  };

  const publishedPeriods = [...new Set(mine.map((row) => row.period))].sort();
  const months = publishedPeriods.filter((period) => periodMonths.includes(period));
  const baseline = publishedPeriods
    .filter((period) => period < periodMonths[0] && period >= SALES_VS_TARGET_FLOOR)
    .slice(-2);

  // ── By territory (a district) or by district (a line) ──
  const unitKeyOf = (row: AchievementRow) =>
    input.level === "district"
      ? `area|${row.areaCode ?? ""}`
      : row.isOther || !row.dmSeatId
        ? "bucket"
        : `seat|${row.dmSeatId}`;
  const byUnit = new Map<string, AchievementRow[]>();
  for (const row of mine) byUnit.set(unitKeyOf(row), [...(byUnit.get(unitKeyOf(row)) ?? []), row]);
  const areaNames =
    input.level === "district"
      ? await loadAreaNames([...new Set(mine.map((row) => row.areaCode).filter((code): code is string => Boolean(code)))])
      : new Map<string, string>();
  // The seat a row names today, read from every row of the place (a month still waiting on its closing included).
  const seatOfUnit = new Map<string, { period: string; seatId: string }>();
  for (const row of rows) {
    if (!places.has(placeKey(row))) continue;
    const seatId = input.level === "district" ? row.repSeatId : row.dmSeatId;
    if (!seatId) continue;
    const current = seatOfUnit.get(unitKeyOf(row));
    if (!current || row.period >= current.period) seatOfUnit.set(unitKeyOf(row), { period: row.period, seatId });
  }

  const units: RecordSalesUnit[] = [...byUnit.entries()].map(([unitKey, unitRows]) => {
    const byPeriod: Record<string, { sales: number; target: number }> = {};
    for (const row of unitRows) {
      const entry = (byPeriod[row.period] ??= { sales: 0, target: 0 });
      entry.sales += row.actualValue;
      entry.target += row.targetValue ?? 0;
    }
    if (unitKey === "bucket") {
      return { bucket: true, byPeriod, holderGender: null, holderHrId: null, holderName: null, holderSince: null, key: unitKey, name: "Others", vacantSince: null };
    }
    const first = unitRows[0];
    const seatId = seatOfUnit.get(unitKey)?.seatId ?? null;
    const holding = seatHolding(window, seatId, input.lastDay, input.fromIso);
    const holder = holding.hrId ? input.directory.byKey.get(key(holding.hrId)) : null;
    return {
      byPeriod,
      holderGender: holder?.gender ?? null,
      holderHrId: holding.hrId,
      holderName: holding.hrId ? (nameOf(holder) ?? null) : null,
      holderSince: holding.since,
      key: unitKey,
      name:
        input.level === "district"
          ? (areaNames.get(first.areaCode ?? "") ?? "A territory with no name on file")
          : lineCodes.size > 1
            ? districtLabel(first)
            : ((first.dmSeatId ? window.seats.get(first.dmSeatId)?.regionName : null) ?? "A former district"),
      vacantSince: holding.vacantSince,
    };
  });

  const products = new Map<string, { name: string; sales: number; target: number }>();
  for (const row of mine) {
    if (!months.includes(row.period)) continue;
    const code = row.productCode.trim().toUpperCase();
    const name = window.productFamilies.get(code) ?? window.productNames.get(code) ?? code;
    const entry = products.get(name) ?? { name, sales: 0, target: 0 };
    entry.sales += row.actualValue;
    entry.target += row.targetValue ?? 0;
    products.set(name, entry);
  }

  let districtName: string | null = null;
  if (input.level === "district") {
    const seat = [...window.seats.values()].find(
      (entry) => (entry.tier === "DM" || entry.tier === "ACTING_DM") && key(entry.occupantHrId) === key(input.subjectHrId),
    );
    const fromRows = basis.find((row) => row.dmSeatId && window.seats.get(row.dmSeatId)?.regionName)?.dmSeatId ?? null;
    districtName = seat?.regionName ?? (fromRows ? (window.seats.get(fromRows)?.regionName ?? null) : null);
  }

  return {
    districtName,
    sales: {
      baseline: baseline.map(monthOf),
      months: months.map(monthOf),
      products: [...products.values()].sort((a, b) => b.target - a.target || b.sales - a.sales),
      units,
    },
  };
}

// ── The KPI board ───────────────────────────────────────────────────────────────────────────

async function readKpiMonths(input: {
  access: AccessContext;
  directory: Directory;
  subjectHrId: string;
  level: PerformanceRecordLevel;
  lineName: string | null;
  team: string[];
  fromIso: string;
  toIso: string;
  readOnIso: string;
}): Promise<RecordKpiMonth[]> {
  const months = completeMonthsInside(input.fromIso, input.toIso, input.readOnIso).slice(-2);
  const teamKeys = new Set(input.team.map(key));
  const boards = await inBatches(months, 1, (month) =>
    getKpisBoard({ access: input.access, month, todayIso: input.readOnIso }),
  );
  return boards.map((board, index): RecordKpiMonth => {
    const month = months[index];
    const peers: RecordKpiPeer[] = board.managers
      .filter((manager) => manager.level === input.level)
      .map((manager) => ({
        amAttainmentPct: manager.amAttainmentPct,
        amRate: manager.amRate,
        coveragePct: manager.coveragePct,
        frequencyPct: manager.frequencyPct,
        hireDate: input.directory.byKey.get(key(manager.hrId))?.hireDate ?? null,
        hrId: manager.hrId,
        name: manager.name,
        overallPct: manager.overallPct,
        pmAttainmentPct: manager.pmAttainmentPct,
        pmRate: manager.pmRate,
      }));
    const mine = board.reps.filter((rep) => rep.agentHrId && teamKeys.has(key(rep.agentHrId)) && rep.plannedDoctors > 0);
    const sumOf = (reps: typeof board.reps) => ({
      planned: reps.reduce((total, rep) => total + rep.plannedDoctors, 0),
      visited: reps.reduce((total, rep) => total + rep.visitedDoctors, 0),
    });
    let customers: RecordKpiMonth["customers"];
    if (input.level === "district") {
      customers = mine
        .map((rep) => ({
          name: rep.repName,
          note: [rep.areaName, rep.hireDate && rep.hireDate.slice(0, 7) === month ? "first month" : null].filter(Boolean).join(", ") || null,
          planned: rep.plannedDoctors,
          visited: rep.visitedDoctors,
        }))
        .sort((a, b) => b.visited - a.visited || a.name.localeCompare(b.name));
    } else {
      // One row a district: the reps under each district manager of the line, summed.
      customers = input.team
        .map((hrId) => input.directory.byKey.get(key(hrId)))
        .filter((row): row is EmployeeDirectoryRow => Boolean(row) && performanceRecordLevelOf(row?.jobTitle ?? row?.positionTitle) === "district")
        .map((manager) => {
          const under = new Set(input.directory.teamOf(manager.hrId).map(key));
          const total = sumOf(mine.filter((rep) => under.has(key(rep.agentHrId))));
          return { name: nameOf(manager) ?? manager.fullName, note: manager.regionName ?? null, ...total };
        })
        .filter((row) => row.planned > 0)
        .sort((a, b) => b.visited - a.visited || a.name.localeCompare(b.name));
    }
    const compareReps =
      input.level === "district" ? board.reps.filter((rep) => rep.lineName != null && rep.lineName === input.lineName) : board.reps;
    return { compare: compareReps.length > 0 ? sumOf(compareReps) : null, customers, month, peers };
  });
}

// ── Visits ──────────────────────────────────────────────────────────────────────────────────

type DoorRow = {
  agent_hr_id: string | null;
  agent_name: string | null;
  crm_visit_id?: number | null;
  double2_hr_id?: string | null;
  ampm?: string | null;
  speciality?: string | null;
  source?: string | null;
  visit_date: string | null;
  visit_type: number | null;
  visit_type_description: string | null;
  comment: string | null;
};

const DOOR_COLUMNS =
  "agent_hr_id, agent_name, crm_visit_id, double2_hr_id, visit_date, visit_type, visit_type_description, comment, contact_name, customer_name, ampm, speciality, source, is_unplanned";

/** One leader's visits in the period, by the two functions Employee 360 counts them with. */
async function readLeaderVisits(hrId: string, fromIso: string, lastDay: string) {
  const [phoenix, door] = await Promise.all([
    loadManagerVisitDetails({ end: lastDay, managerHrIds: [hrId], productManagerSlot: true, start: fromIso }),
    queryVisitsLimited<DoorRow>({
      collapseDoubleVisits: true,
      columns: DOOR_COLUMNS,
      dateFrom: fromIso,
      dateTo: lastDay,
      doubleHrIds: [hrId],
      kpiOnly: true,
      limit: DOOR_ROW_LIMIT,
      visitTypes: CRM_DOUBLE_VISIT_TYPE_CODES,
    }),
  ]);
  if (door.length >= DOOR_ROW_LIMIT) throw new Error("Performance record visits: the period holds more double visits than one read returns");
  const figures = leaderVisitFigures(phoenix);
  const conducted = conductedDoubleVisitFigures(door, figures);
  if (!conducted) throw new Error("Performance record visits: the Phoenix CRM visits could not be counted");
  return { conducted, door, figures, phoenix };
}

async function readVisits(input: {
  directory: Directory;
  subjectHrId: string;
  peerHrIds: string[];
  fromIso: string;
  lastDay: string;
}): Promise<{ doubleVisits: RecordDoubleVisits; ownVisits: RecordOwnVisits }> {
  const [own, holidays] = await Promise.all([
    readLeaderVisits(input.subjectHrId, input.fromIso, input.lastDay),
    loadCallRateHolidays(input.fromIso, input.lastDay),
  ]);
  // A peer whose visits cannot be read is left out of the range the note is written from, never guessed.
  const peers = await inBatches(input.peerHrIds, 2, (hrId) =>
    settled("peer-visits", () => readLeaderVisits(hrId, input.fromIso, input.lastDay)).then((read) => read?.conducted.total ?? null),
  );

  const partners = new Map<string, { hrId: string | null; fallbackName: string | null; count: number }>();
  const touch = (hrId: string | null | undefined, fallbackName: string | null | undefined) => {
    const id = key(hrId) || "";
    const entry = partners.get(id) ?? { count: 0, fallbackName: fallbackName ?? null, hrId: hrId ? hrId : null };
    entry.count += 1;
    partners.set(id, entry);
  };
  for (const visit of own.phoenix) {
    if (visit.source !== "ride_along") continue;
    if (visit.kind !== "double" && visit.kind !== "chain" && visit.kind !== "product_manager") continue;
    touch(visit.withPeople[0]?.hrId ?? null, visit.withPeople[0]?.name ?? null);
  }
  for (const row of own.door) {
    if (isPhoenixNativeVisitRow(row)) continue;
    touch(row.agent_hr_id, row.agent_name);
  }
  const partnerRows: RecordVisitPartner[] = [...partners.values()].map((entry) => {
    const person = entry.hrId ? input.directory.byKey.get(key(entry.hrId)) : null;
    return {
      count: entry.count,
      gender: person?.gender ?? null,
      hireDate: person?.hireDate ?? null,
      hrId: entry.hrId,
      lastWorkingDate: person?.lastWorkingDate ?? null,
      name: nameOf(person) ?? (entry.hrId ? (entry.fallbackName ?? "A person no longer on file") : "Not matched to an employee"),
    };
  });

  const ownAlone = own.phoenix.filter((visit) => visit.source === "own" && !isOwnVisitWithAManager(visit));
  return {
    doubleVisits: {
      days: own.conducted.days,
      evening: own.conducted.split.pm,
      morning: own.conducted.split.am,
      partners: partnerRows,
      peerTotals: peers.filter((total): total is number => total != null),
      pharmacy: own.conducted.split.pharmacies,
      total: own.conducted.total,
      workingDays: countWorkingDays(input.fromIso, input.lastDay, holidays.dates),
    },
    ownVisits: {
      days: new Set(ownAlone.map((visit) => visit.date)).size,
      evening: own.figures.ownSingle.split.pm,
      morning: own.figures.ownSingle.split.am,
      pharmacy: own.figures.ownSingle.split.pharmacies,
      visits: own.figures.ownSingle.visits,
    },
  };
}

async function readPlanKept(hrId: string, fromIso: string, lastDay: string, readOnIso: string): Promise<number | null> {
  let weeksBack = 1;
  for (let day = fromIso; day <= readOnIso && weeksBack <= PLAN_MAX_WEEKS; day = addDaysIso(day, 7)) weeksBack += 1;
  const weeks = await managerPlanAdherence(
    hrId,
    { cairoToday: readOnIso, visitDay: cairoBusinessDay(new Date()) },
    Math.min(weeksBack, PLAN_MAX_WEEKS),
  );
  const shaped = shapeManagerPlanCompliance({ from: fromIso, shortened: weeksBack > PLAN_MAX_WEEKS, to: lastDay, weeks });
  return shaped.state === "data" ? shaped.value.totals.keptPct : null;
}

// ── The other records ───────────────────────────────────────────────────────────────────────

const datesOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((entry) => String(entry ?? "").slice(0, 10)).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry)) : [];

async function readMorningFlags(hrId: string, fromIso: string, lastDay: string): Promise<{ dates: string[]; charged: number }> {
  const supabase = getSupabaseAdmin();
  const keys = hrIdLookupKeys(hrId);
  const [flags, lines] = await Promise.all([
    supabase
      .from("deductions_candidates")
      .select("dates")
      .eq("category", "crm_half_day")
      .is("superseded_at", null)
      .in("employee_hr_id", keys)
      .limit(2000),
    supabase
      .from("daily_deductions_lines")
      .select("dates, deduction_date")
      .eq("category", "crm_half_day")
      .in("employee_hr_id", keys)
      .limit(2000),
  ]);
  if (flags.error) throw new Error(`Performance record half-day flags: ${flags.error.message}`);
  if (lines.error) throw new Error(`Performance record half-day deductions: ${lines.error.message}`);
  const inPeriod = (iso: string) => iso >= fromIso && iso <= lastDay;
  const dates = [...new Set(((flags.data ?? []) as Array<{ dates: unknown }>).flatMap((row) => datesOf(row.dates)).filter(inPeriod))].sort();
  const charged = new Set(
    ((lines.data ?? []) as Array<{ dates: unknown; deduction_date: string | null }>)
      .flatMap((row) => [...datesOf(row.dates), ...(row.deduction_date ? [row.deduction_date.slice(0, 10)] : [])])
      .filter(inPeriod),
  );
  return { charged: dates.filter((iso) => charged.has(iso)).length, dates };
}

/** Statuses that are not a claim anyone is waiting on or has decided. */
const CLAIM_STATUSES_LEFT_OUT = new Set(["draft", "cancelled", "canceled", "withdrawn", "deleted"]);

async function readClaims(hrId: string, fromIso: string, lastDay: string): Promise<RecordClaim[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("expense_claims")
    .select("status, claimed_total, approved_total, trip_start_date")
    .in("employee_hr_id", hrIdLookupKeys(hrId))
    // A day wider on each side, then cut by the Cairo day below: the column is an instant.
    .gte("trip_start_date", `${addDaysIso(fromIso, -1)}T00:00:00Z`)
    .lte("trip_start_date", `${addDaysIso(lastDay, 1)}T23:59:59Z`)
    .limit(2000);
  if (error) throw new Error(`Performance record expense claims: ${error.message}`);
  const claims: RecordClaim[] = [];
  for (const row of (data ?? []) as Array<{ status: string | null; claimed_total: number | string | null; approved_total: number | string | null; trip_start_date: string | null }>) {
    const date = cairoDay(row.trip_start_date);
    const status = String(row.status ?? "").trim().toLowerCase();
    if (!date || date < fromIso || date > lastDay || CLAIM_STATUSES_LEFT_OUT.has(status)) continue;
    claims.push({
      approved: row.approved_total == null ? null : Number(row.approved_total),
      claimed: Number(row.claimed_total ?? 0),
      date,
      status: status === "approved" ? "approved" : status === "rejected" ? "rejected" : "pending",
    });
  }
  return claims.sort((a, b) => a.date.localeCompare(b.date));
}

const PROBATION_DECISIONS: Record<string, string> = { pass: "passed", terminate: "ended" };

/** The probation case, when it belongs to the period. Null when the person has none that does. */
async function readProbation(hrId: string, fromIso: string): Promise<RecordProbation | null> {
  const probationCase = await getProbationCaseByEmployee(hrId);
  if (!probationCase) return null;
  const decidedOn = cairoDay(probationCase.decisionAt);
  const endDate = probationCase.probationEndDate ? probationCase.probationEndDate.slice(0, 10) : null;
  if (!((endDate && endDate >= fromIso) || (decidedOn && decidedOn >= fromIso))) return null;
  const { count, error } = await getSupabaseAdmin()
    .from("probation_feedback")
    .select("id", { count: "exact", head: true })
    .eq("case_id", probationCase.id);
  if (error) throw new Error(`Performance record probation feedback: ${error.message}`);
  return {
    decidedOn: probationCase.decision ? decidedOn : null,
    decision: probationCase.decision ? (PROBATION_DECISIONS[probationCase.decision] ?? probationCase.decision) : null,
    endDate,
    feedbackCount: count ?? 0,
  };
}

// ── The record ──────────────────────────────────────────────────────────────────────────────

export type PerformanceRecordRequest = {
  access: AccessContext;
  subjectHrId: string;
  fromIso: string;
  toIso: string;
  /** The Cairo day of reading. */
  readOnIso: string;
};

/**
 * Everything the record is built from, for one district or national sales manager and one period.
 * Null when the person is not on file or holds neither role.
 */
export async function loadPerformanceRecordInputs(request: PerformanceRecordRequest): Promise<PerformanceRecordInputs | null> {
  const directory = indexDirectory(await getEmployeeDirectoryRows({ includeInactive: true }));
  const target = directory.byKey.get(key(request.subjectHrId));
  if (!target) return null;
  const jobTitle = target.jobTitle ?? target.positionTitle;
  const level = performanceRecordLevelOf(jobTitle);
  if (!level) return null;

  const { fromIso, toIso, readOnIso } = request;
  // Nothing is read past the day of reading: a period that runs into the future is read to today.
  const lastDay = toIso > readOnIso ? readOnIso : toIso;
  const team = directory.teamOf(target.hrId);
  const employedOn = (row: EmployeeDirectoryRow, day: string) =>
    (!row.hireDate || row.hireDate <= day) &&
    (row.lastWorkingDate ? row.lastWorkingDate > day : isActiveLifecycleStatus(row.employmentStatus));
  const under = team.filter((hrId) => key(hrId) !== key(target.hrId)).map((hrId) => directory.byKey.get(key(hrId))).filter((row): row is EmployeeDirectoryRow => Boolean(row));
  const reps = under.filter((row) => resolveEmployee360RoleCategory(row.jobTitle ?? row.positionTitle) === "medical-rep");
  // The managers the fair-reading note compares with: the same level, and for a district the same line.
  const peerHrIds = directory.rows
    .filter((row) => key(row.hrId) !== key(target.hrId) && employedOn(row, lastDay))
    .filter((row) => performanceRecordLevelOf(row.jobTitle ?? row.positionTitle) === level)
    .filter((row) => level === "national" || (row.lineName != null && row.lineName === target.lineName))
    .map((row) => row.hrId);

  // In stages, heaviest first, so the database is never asked for everything at once.
  const [salesRead, morningFlags, claims, probation] = await Promise.all([
    settled("sales", () => readSales({ access: request.access, directory, fromIso, lastDay, level, subjectHrId: target.hrId, team })),
    settled("morning-flags", () => readMorningFlags(target.hrId, fromIso, lastDay)),
    settled("claims", () => readClaims(target.hrId, fromIso, lastDay)),
    settled("probation", () => readProbation(target.hrId, fromIso)),
  ]);
  const kpiMonths = await settled("kpis", () =>
    readKpiMonths({ access: request.access, directory, fromIso, level, lineName: target.lineName, readOnIso, subjectHrId: target.hrId, team, toIso }),
  );
  const visits = await settled("visits", () => readVisits({ directory, fromIso, lastDay, peerHrIds, subjectHrId: target.hrId }));
  const ownPlan = await settled("plan", () => readPlanKept(target.hrId, fromIso, lastDay, readOnIso).then((pct) => ({ pct })));
  const peerPlans = await inBatches(peerHrIds, 3, (hrId) => settled("peer-plan", () => readPlanKept(hrId, fromIso, lastDay, readOnIso)));

  const manager = target.managerHrId ? directory.byKey.get(key(target.managerHrId)) : null;
  const planKept: RecordPlanKept | null = ownPlan
    ? { pct: ownPlan.pct, peerPcts: peerPlans.filter((pct): pct is number => pct != null) }
    : null;
  const places = salesRead?.sales.units.filter((unit) => !unit.bucket).length ?? 0;

  return {
    claims,
    compareLabel: level === "district" ? `${target.lineName ?? "Line"} line` : "All lines",
    doubleVisits: visits?.doubleVisits ?? null,
    fromIso,
    kpiMonths,
    morningFlags,
    ownVisits: visits?.ownVisits ?? null,
    planKept,
    probation,
    readOnIso,
    sales: salesRead?.sales ?? null,
    subject: {
      districtName: level === "district" ? (salesRead?.districtName ?? target.regionName ?? null) : null,
      fullName: target.fullName,
      gender: target.gender,
      hireDate: target.hireDate,
      hrId: target.hrId,
      jobTitle: jobTitle ?? (level === "district" ? "District Sales Manager" : "National Sales Manager"),
      level,
      lineName: target.lineName,
      managerName: nameOf(manager) ?? target.managerName,
      managerRole: manager?.jobTitle ?? manager?.positionTitle ?? null,
      name: nameOf(target) ?? target.fullName,
      probationEndDate: target.probationEndDate,
    },
    team: {
      leavers: under
        .filter((row) => row.lastWorkingDate != null && row.lastWorkingDate >= fromIso && row.lastWorkingDate <= lastDay)
        .map((row) => ({ lastWorkingDate: row.lastWorkingDate as string, name: nameOf(row) ?? row.fullName })),
      reps: reps.filter((row) => employedOn(row, lastDay)).length,
      units: places > 0 ? places : level === "district" ? reps.filter((row) => employedOn(row, lastDay)).length : 0,
    },
    toIso,
  };
}
