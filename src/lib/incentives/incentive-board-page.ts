/**
 * THE INCENTIVES BOARD, LOADED — every active medical rep of one semester, with the filters' choices.
 *
 * Super Admin only: it prints every rep's incentive in EGP, which is worked out from the salary. The gate is
 * here as well as on the page, so no other caller can open it.
 *
 * It reads what the rep's own Incentive tab and the published closing read, and adds no figure of its own:
 *   sales and targets  `loadIncentiveBoardSales` (own months for a rep, the closing for a line)
 *   salary             `loadIncentiveSalaryInputs` (the tab's fixed salary, and the chosen month's payslips)
 *   the arithmetic     `scoreBoardRep`, the tab's functions in the tab's order
 * It stores nothing. `incentive_shown_figures` is what a PERSON's own tab showed, and this is not that tab.
 *
 * A failed read throws and the page says so. A board with half the reps, or with a salary missing, would be
 * read as a true list.
 */
import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { isMedicalRepJobTitle } from "@/lib/crm/medical-rep";
import { loadIncentiveBoardSales } from "@/lib/employee-portal/portal-sales-canonical";
import { loadIncentiveSalaryInputs } from "@/lib/employee-portal/service";
import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { currentCairoDateParts } from "@/lib/i18n/format";
import {
  areaPair,
  type BoardManagerOption,
  type BoardPlaceOption,
  type BoardRep,
  type ClosingCell,
  type IncentiveBoardData,
} from "@/lib/incentives/incentive-board";
import { scoreBoardRep } from "@/lib/incentives/incentive-board-score";
import { PEDIA_SPLIT_FIRST_SEMESTER } from "@/lib/incentives/pedia-split";
import { isSemesterKey } from "@/lib/incentives/salary-month";
import { getIncentiveSalaryMonths } from "@/lib/incentives/salary-month-store";
import {
  isSemesterFinished,
  periodMonthLabel,
  resolveIncentiveSemesterKey,
  resolveSemesterKey,
  semesterLabel,
  semesterPeriods,
  type SemesterKey,
} from "@/lib/incentives/semester";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { applyAchievementAreaMerges, getMergedAreaName } from "@/lib/sales/closing-area-merges";
import { SALES_LINES, lineName, resolveTargetLineCode, type AchievementRow } from "@/lib/sales/monthly-targets";
import { loadSalesSeatTree, vacantDistrictLabel, type SalesSeatTree } from "@/lib/sales/seat-hierarchy";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { brickInForceFilter } from "@/lib/territory-management/service";

const NO_MANAGER = "none";
const NO_MANAGER_LABEL = "No district manager";
const DISTRICT_TIERS = new Set(["DM", "ACTING_DM"]);

/** The earliest semester the board opens. Semester 1 2026 was paid on the rules before this one. */
const FIRST_SEMESTER: SemesterKey = PEDIA_SPLIT_FIRST_SEMESTER;

/** Every semester from the first to the running one, newest first. */
export function boardSemesters(todayPeriod: string): SemesterKey[] {
  const running = resolveSemesterKey(todayPeriod);
  const out: SemesterKey[] = [];
  let semester: SemesterKey = FIRST_SEMESTER;
  while (running && semester <= running) {
    out.unshift(semester);
    const [year, half] = semester.split("-S");
    semester = half === "1" ? `${year}-S2` : `${Number(year) + 1}-S1`;
  }
  return out;
}

/** The manager a district seat stands for: the person in it, or the empty seat itself. */
function managerKeyOf(hrId: string | null | undefined, seatId: string | null | undefined, seats: SalesSeatTree): string {
  const person = canonicalHrIdKey(hrId);
  if (person) return person;
  return vacantDistrictLabel(seatId, seats) ? `seat:${seatId}` : NO_MANAGER;
}

/** Closing rows folded to one cell per (month, line, area, manager). Products add up by VALUE only. */
export function closingCells(rows: readonly AchievementRow[], seats: SalesSeatTree, open = false): ClosingCell[] {
  const cells = new Map<string, ClosingCell>();
  for (const row of rows) {
    if (!row.lineCode) continue;
    const managerKey = managerKeyOf(row.dmHrId, row.dmSeatId, seats);
    const areaCode = String(row.areaCode ?? "").trim().toUpperCase();
    const key = `${row.period}|${row.lineCode}|${areaCode}|${managerKey}`;
    const cell = cells.get(key) ?? { areaCode, lineCode: row.lineCode, managerKey, ...(open ? { open } : {}), period: row.period, sales: 0, target: 0 };
    cell.sales += row.actualValue;
    cell.target += row.targetValue ?? 0;
    cells.set(key, cell);
  }
  return [...cells.values()];
}

type SeatArea = { areaCode: string; lineCode: string; repSeatId: string };

/**
 * The areas and bricks a filter offers. An area two codes share today (CNS's Qena, its Fayoum and Beni Suef) is
 * one choice holding both codes, so a month that still showed them as two rows is found whole. A brick finds
 * the area that holds it: targets are set by area, so there is no brick achievement to show.
 */
export function placeOptions(input: {
  areaNames: ReadonlyMap<string, string>;
  bricks: ReadonlyArray<{ areaCode: string; brickId: string; name: string }>;
  seatAreas: readonly SeatArea[];
}): { areas: BoardPlaceOption[]; bricks: BoardPlaceOption[]; nameOfPair: Map<string, string> } {
  const nameOfPair = new Map<string, string>();
  const pairsByName = new Map<string, string[]>();
  for (const seat of input.seatAreas) {
    const pair = areaPair(seat.lineCode, seat.areaCode);
    if (nameOfPair.has(pair)) continue;
    const kept = applyAchievementAreaMerges([{ areaCode: seat.areaCode, lineCode: seat.lineCode }])[0].areaCode ?? seat.areaCode;
    const name = getMergedAreaName(seat.lineCode, kept) ?? input.areaNames.get(kept.toUpperCase()) ?? "Unnamed area";
    nameOfPair.set(pair, name);
    pairsByName.set(name, [...(pairsByName.get(name) ?? []), pair]);
  }
  const areas = [...pairsByName]
    .map(([name, pairs]) => ({ label: name, pairs, value: name }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const bricks: BoardPlaceOption[] = [];
  for (const brick of input.bricks) {
    const pairs = new Set<string>();
    for (const line of SALES_LINES) {
      const pair = areaPair(line.code, brick.areaCode);
      const name = nameOfPair.get(pair);
      if (!name) continue;
      for (const other of pairsByName.get(name) ?? []) if (other.startsWith(`${line.code}|`)) pairs.add(other);
    }
    if (pairs.size > 0) bricks.push({ label: brick.name, pairs: [...pairs], value: brick.brickId });
  }
  bricks.sort((a, b) => a.label.localeCompare(b.label));
  return { areas, bricks, nameOfPair };
}

async function loadPlaces(today: string): Promise<{ bricks: Array<{ areaCode: string; brickId: string; name: string }>; seatAreas: SeatArea[] }> {
  const supabase = getSupabaseAdmin();
  const [map, bricks] = await Promise.all([
    supabase.from("au_v_line_area_map").select("line_code,area_code,rep_seat_id").is("effective_to", null).eq("carries_target", true),
    fetchAllRows<Record<string, unknown>>(
      () =>
        supabase
          .from("source_of_sales_bricks")
          .select("brick_id,brick_name,area_code")
          .eq("active", true)
          .is("superseded_by_brick_id", null)
          .or(brickInForceFilter(today)),
      "brick_id",
    ),
  ]);
  if (map.error) throw map.error;
  return {
    bricks: bricks.map((row) => ({ areaCode: String(row.area_code ?? ""), brickId: String(row.brick_id), name: String(row.brick_name ?? "").trim() })),
    seatAreas: ((map.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      areaCode: String(row.area_code ?? ""),
      lineCode: String(row.line_code ?? ""),
      repSeatId: String(row.rep_seat_id ?? ""),
    })),
  };
}

export async function buildIncentiveBoard(access: AccessContext, params: { semester?: string | null } = {}): Promise<IncentiveBoardData> {
  if (access.role !== "Super Admin") throw new Error("Forbidden: the Incentives board is for the Super Admin only.");
  await assertPermission(access, "incentive", "read");

  const now = currentCairoDateParts();
  const todayPeriod = `${now.year}-${String(now.month).padStart(2, "0")}`;
  const today = `${todayPeriod}-${String(now.day).padStart(2, "0")}`;
  const semesters = boardSemesters(todayPeriod);
  const asked = params.semester ?? "";
  const semester = isSemesterKey(asked) && semesters.includes(asked) ? asked : (resolveIncentiveSemesterKey(todayPeriod) ?? semesters[0]);
  const periods = semesterPeriods(semester);
  const semesterFinished = isSemesterFinished(semester, todayPeriod);

  const [directory, seats, places, salaryMonths] = await Promise.all([
    getEmployeeDirectoryRows(),
    loadSalesSeatTree(),
    loadPlaces(today),
    // Read only when it applies, exactly as the tab does: a running semester uses today's salary.
    semesterFinished ? getIncentiveSalaryMonths() : Promise.resolve({}),
  ]);
  // The tree answers an unreadable organogram with an empty one, which here would put every rep under nobody.
  if (seats.size === 0) throw new Error("Conflict: the organogram could not be read. Try again in a moment.");

  // Someone who joined after the semester ended has no part in it.
  const reps = directory.filter(
    (person) => isMedicalRepJobTitle(person.jobTitle ?? person.positionTitle) && !((person.hireDate ?? "").slice(0, 7) > periods[periods.length - 1]),
  );
  const [sales, salaries] = await Promise.all([
    loadIncentiveBoardSales({ hrIds: reps.map((person) => person.hrId), periods }),
    loadIncentiveSalaryInputs({ employees: reps, payslipMonth: (salaryMonths as Record<string, string>)[semester] ?? null }),
  ]);

  const publishedOf = (lineCode: string | null) => new Set(periods.filter((period) => lineCode && sales.publishedKeys.has(`${lineCode}|${period}`)));
  const { areas, bricks, nameOfPair } = placeOptions({ areaNames: sales.areaNames, bricks: places.bricks, seatAreas: places.seatAreas });

  const districts = [...seats.values()].filter((seat) => DISTRICT_TIERS.has(seat.tier) && !seat.isOtherPseudoDm && seat.lineCode);
  const managerNames = await namesByHrId(districts.map((seat) => seat.occupantHrId));
  const managers = new Map<string, BoardManagerOption>();
  for (const seat of districts) {
    const value = managerKeyOf(seat.occupantHrId, seat.seatId, seats);
    if (value === NO_MANAGER) continue;
    const label = seat.occupantHrId ? (managerNames.get(seat.occupantHrId) ?? "Unnamed manager") : (vacantDistrictLabel(seat.seatId, seats) as string);
    const option = managers.get(value) ?? { label, lineCodes: [], value };
    if (!option.lineCodes.includes(seat.lineCode as string)) option.lineCodes.push(seat.lineCode as string);
    managers.set(value, option);
  }

  const repSeatByPerson = new Map<string, string>();
  for (const seat of seats.values()) {
    const person = seat.tier === "REP" ? canonicalHrIdKey(seat.occupantHrId) : null;
    if (person && !repSeatByPerson.has(person)) repSeatByPerson.set(person, seat.seatId);
  }

  const board = reps.map((person): BoardRep => {
    const own = sales.byRep.get(person.hrId) ?? { held: [], openTargets: [], rows: [] };
    const salary = salaries.get(person.hrId);
    if (!salary) throw new Error("Conflict: a rep's salary could not be read. Try again in a moment.");
    const lineCode = resolveTargetLineCode(person.lineName);
    const seatId = repSeatByPerson.get(canonicalHrIdKey(person.hrId) ?? "") ?? null;
    const areaPairs = [...new Set(places.seatAreas.filter((area) => seatId && area.repSeatId === seatId).map((area) => areaPair(area.lineCode, area.areaCode)))];
    const district = seats.get(seats.get(seatId ?? "")?.parentSeatId ?? "") ?? null;
    const managerKey = district && DISTRICT_TIERS.has(district.tier) ? managerKeyOf(district.occupantHrId, district.seatId, seats) : NO_MANAGER;
    return {
      ...scoreBoardRep({
        held: own.held,
        hireDate: person.hireDate,
        line: person.lineName,
        months: salaryMonths,
        openTargets: own.openTargets,
        payslips: salary.payslips,
        periods,
        publishedForLine: publishedOf(lineCode),
        rows: own.rows,
        salary: salary.fixedSalary,
        semester,
        todayPeriod,
      }),
      areaNames: [...new Set(areaPairs.map((pair) => nameOfPair.get(pair) as string))],
      areaPairs,
      hasPhoto: person.hasPhoto,
      hrId: person.hrId,
      lineCode,
      lineLabel: person.lineName ?? "No line",
      managerKey,
      managerLabel: managers.get(managerKey)?.label ?? NO_MANAGER_LABEL,
      name: person.displayName || person.fullName,
    };
  });

  if (board.some((rep) => rep.managerKey === NO_MANAGER)) {
    managers.set(NO_MANAGER, { label: NO_MANAGER_LABEL, lineCodes: SALES_LINES.map((line) => line.code), value: NO_MANAGER });
  }
  const listed = new Set(board.map((rep) => canonicalHrIdKey(rep.hrId)));
  return {
    areas,
    bricks,
    closing: [...closingCells(sales.closing, seats), ...closingCells(sales.openTargets, seats, true)],
    formerReps: new Set([...sales.creditedHrIds].map((hrId) => canonicalHrIdKey(hrId)).filter((key) => key && !listed.has(key))).size,
    lines: SALES_LINES.map((line) => ({ label: lineName(line.code), value: line.code })),
    managers: [...managers.values()].sort((a, b) => a.label.localeCompare(b.label)),
    months: periods.map((period) => ({ label: periodMonthLabel(period).slice(0, -5), period })),
    pendingMonths: periods.flatMap((period) => {
      const lines = SALES_LINES.filter((line) => !sales.publishedKeys.has(`${line.code}|${period}`));
      if (lines.length === 0) return [];
      return [`${periodMonthLabel(period)}${lines.length < SALES_LINES.length ? ` (${lines.map((line) => lineName(line.code)).join(", ")})` : ""}`];
    }),
    reps: board,
    semester,
    semesterFinished,
    semesterLabel: semesterLabel(semester),
    semesterOptions: semesters.map((key) => ({ label: semesterLabel(key), value: key })),
  };
}
