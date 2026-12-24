// The admin Command Center's seat board and the names in its "waiting for you" band.
//
// ONE FEATHER IS ONE SEAT. The board draws the company's whole structure, the same two populations the
// "Total structure" figure adds: every active employee (`getEmployeeDirectory`, active and on leave) and
// every open seat (`listUnoccupiedWorkforceSeats`, the deduped rule behind the "Vacancies" figure). It is
// read from those two functions and never from a second count, so the feathers of the three lines and the
// seats named beside them always add to the tiles.
//
// A seat is "due" when the person on it is in the probation queue the Needs You board counts
// (`probationDecisionsDue`), so the black feathers and the "probation decisions" number agree.
import type { AccessContext } from "@/lib/auth/permissions";
import type { CeoAdminSignals, CeoDvManagerRow } from "@/lib/ceo/command-center";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";
import { isMedicalRepJobTitle } from "@/lib/crm/medical-rep";
import { getEmployeeDirectory } from "@/lib/employees/employee-directory";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { adminTeamReportLinks } from "@/lib/employee-portal/regional-team-reports";
import { isDisposableFixtureText } from "@/lib/fixture-hygiene";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { probationDecisionsDue } from "@/lib/needs-you/sources";
import { logError } from "@/lib/observability/log";
import { listUnoccupiedWorkforceSeats } from "@/lib/platform/metrics";
import { canDecideProbation } from "@/lib/probation/intelligence/decision";
import { getProbationRows } from "@/lib/probation/service";

export type SeatGroup = { filled: number; due: number; open: number };

export type SeatState = keyof SeatGroup;

/** One seat of the company: who sits on it, or the job that is open. */
export type Seat = {
  state: SeatState;
  /** A medical rep's seat; every other seat of a line is one of its managers. */
  rep: boolean;
  /** The person's name, or the open job's title. */
  who: string;
  /** The job and place of a person, or the line and area of an open seat. */
  what: string;
  /** Where a press goes: the person's own page, the probation decision, or the vacancies. */
  href: string;
};

export type SeatLine = {
  line: string;
  /** Null for a line with no reps (Head Office), whose seats are one group. */
  reps: SeatGroup | null;
  /** The managers of a line that has reps, or every seat of one that has none. */
  others: SeatGroup;
  /** The closed month's published sales and target. Null for a line outside the closing. */
  sales: { value: number; target: number } | null;
  /** Every seat of the line: filled (managers first), then a decision due, then open. */
  seats: Seat[];
};

export type SeatBoard = {
  lines: SeatLine[];
  filled: number;
  total: number;
  reps: { filled: number; total: number };
};

type SeatedEmployee = { hrId: string; fullName: string; jobTitle: string | null; lineName: string | null; areaName?: string | null };
type OpenSeat = { jobTitle?: string | null; positionTitle?: string | null; lineName?: string | null; areaName?: string | null };

const NO_LINE = "No line";

const words = (...parts: Array<string | null | undefined>) => parts.map((part) => String(part ?? "").trim()).filter(Boolean).join(", ");

const emptyGroup = (): SeatGroup => ({ filled: 0, due: 0, open: 0 });

type LineRegions = PublishedClosingSales["regionsByLine"][number];

/**
 * One line's regions as the page shows them: the best share of the target first, then the regions where the line has
 * no target, with a null rate. None is left out (owner, 24 Dec 2026, of Pedia's Cairo and Upper Egypt: "there are
 * missing regions"). The Others bucket is nobody's region, so it comes apart.
 */
export function regionsOfLine(line: LineRegions) {
  const regions = line.regions
    .filter((region) => !region.others)
    .map((region) => ({ ...region, rate: region.target > 0 ? Math.max(0, region.value / region.target) : null }))
    .sort((left, right) => (right.rate ?? -1) - (left.rate ?? -1) || right.value - left.value);
  return { outside: line.regions.filter((region) => region.others && region.value !== 0), regions };
}

export const seatGroupTotal = (group: SeatGroup) => group.filled + group.due + group.open;

/**
 * Staff and open seats, line by line. Pure.
 *
 * Lines with published sales come first, largest first, which is the order the closing itself is read in;
 * the rest follow by size. A person counts once: `due` is taken out of `filled`, never added to it.
 */
export function buildSeatBoard(input: {
  employees: readonly SeatedEmployee[];
  openSeats: readonly OpenSeat[];
  probationDueHrIds: Iterable<string>;
  byLine: PublishedClosingSales["byLine"];
}): SeatBoard {
  const due = new Set([...input.probationDueHrIds].map((hrId) => canonicalHrIdKey(hrId)));
  const lines = new Map<string, { reps: SeatGroup; others: SeatGroup; seats: Seat[] }>();
  const place = (lineName: string | null | undefined, jobTitle: string | null | undefined, seat: Omit<Seat, "rep">) => {
    const line = String(lineName ?? "").trim() || NO_LINE;
    const entry = lines.get(line) ?? { reps: emptyGroup(), others: emptyGroup(), seats: [] };
    lines.set(line, entry);
    const rep = isMedicalRepJobTitle(jobTitle);
    (rep ? entry.reps : entry.others)[seat.state] += 1;
    entry.seats.push({ ...seat, rep });
  };

  for (const employee of input.employees) {
    const isDue = due.has(canonicalHrIdKey(employee.hrId));
    place(employee.lineName, employee.jobTitle, {
      state: isDue ? "due" : "filled",
      who: employee.fullName,
      what: words(employee.jobTitle, employee.lineName, employee.areaName),
      href: isDue ? "/probation" : `/employee-360/${encodeURIComponent(employee.hrId)}`,
    });
  }
  for (const seat of input.openSeats) {
    const jobTitle = seat.jobTitle ?? seat.positionTitle;
    place(seat.lineName, jobTitle, {
      state: "open",
      who: String(jobTitle ?? "").trim() || "Open seat",
      what: words("Open seat", seat.lineName, seat.areaName),
      href: "/reports/vacancies",
    });
  }
  const order: Record<SeatState, number> = { filled: 0, due: 1, open: 2 };
  const seatsInOrder = (seats: readonly Seat[]): Seat[] =>
    [...seats].sort((left, right) => order[left.state] - order[right.state] || Number(left.rep) - Number(right.rep) || left.who.localeCompare(right.who));

  const salesOf = new Map(input.byLine.map((row) => [row.name, { value: row.value, target: row.target }]));
  const rows: SeatLine[] = [...lines.entries()].map(([line, groups]) => ({
    line,
    reps: seatGroupTotal(groups.reps) > 0 ? groups.reps : null,
    others: groups.others,
    sales: salesOf.get(line) ?? null,
    seats: seatsInOrder(groups.seats),
  }));
  const size = (row: SeatLine) => seatGroupTotal(row.others) + (row.reps ? seatGroupTotal(row.reps) : 0);
  rows.sort((left, right) => {
    if (Boolean(left.sales) !== Boolean(right.sales)) return left.sales ? -1 : 1;
    if (left.sales && right.sales && left.sales.value !== right.sales.value) return right.sales.value - left.sales.value;
    return size(right) - size(left) || left.line.localeCompare(right.line);
  });

  const sum = (pick: (group: SeatGroup) => number, repsOnly = false) =>
    rows.reduce((total, row) => total + (repsOnly ? 0 : pick(row.others)) + (row.reps ? pick(row.reps) : 0), 0);
  const inPlace = (group: SeatGroup) => group.filled + group.due;
  return {
    lines: rows,
    filled: sum(inPlace),
    total: sum(seatGroupTotal),
    reps: { filled: sum(inPlace, true), total: sum(seatGroupTotal, true) },
  };
}

export type ProbationDue = { count: number; nextDate: string | null; onNextDate: number; lastDate: string | null };

/** How many decisions fall on the nearest date, and how far the rest run. Dates are "YYYY-MM-DD"; pure. */
export function summarizeProbationDue(endDates: ReadonlyArray<string | null | undefined>): ProbationDue {
  const dates = endDates.map((date) => String(date ?? "").slice(0, 10)).filter(Boolean).sort();
  const nextDate = dates[0] ?? null;
  return {
    count: endDates.length,
    nextDate,
    onNextDate: nextDate ? dates.filter((date) => date === nextDate).length : 0,
    lastDate: dates[dates.length - 1] ?? null,
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-11" as "November". The stored key when it is not a month. */
export const monthName = (period: string) => MONTHS[Number(period.slice(5, 7)) - 1] ?? period;

/** The one row that stands for all the district managers together, so it has no face of its own. */
export const DISTRICTS_KEY = "districts";

export type VisitedRow = { key: string; name: string; note: string; visited: number; notYet: number };

/**
 * The managers above the districts by name, and the district managers as one row. Pure.
 *
 * A manager whose team could not be measured (`neglectedMrCount` null: the product and marketing
 * managers) has no "not yet" to draw and is left to the full table behind the link.
 */
export function visitedByManager(rows: readonly CeoDvManagerRow[]): VisitedRow[] {
  const measured = rows.filter((row) => row.neglectedMrCount !== null);
  const isDistrict = (row: CeoDvManagerRow) => row.roleCode === "DSM";
  const upper = measured
    .filter((row) => !isDistrict(row))
    .map((row) => ({
      key: row.managerHrId,
      name: row.managerName,
      note: [row.role ?? row.roleCode, row.lineName].filter(Boolean).join(", "),
      visited: row.distinctMrs,
      notYet: row.neglectedMrCount ?? 0,
    }))
    .sort((left, right) => left.visited / Math.max(1, left.visited + left.notYet) - right.visited / Math.max(1, right.visited + right.notYet));
  const districts = measured.filter(isDistrict);
  if (districts.length === 0) return upper;
  const sum = (pick: (row: CeoDvManagerRow) => number) => districts.reduce((total, row) => total + pick(row), 0);
  return [
    ...upper,
    {
      key: DISTRICTS_KEY,
      name: `${districts.length} district ${districts.length === 1 ? "manager" : "managers"}`,
      note: "all lines, together",
      visited: sum((row) => row.distinctMrs),
      notYet: sum((row) => row.neglectedMrCount ?? 0),
    },
  ];
}

/** `key` names a report whose address carries a query, so its icon does not hang on the query. */
export type Place = { href: string; key?: string; label: string; note: string };
export type PlaceGroupKey = "sales" | "field" | "people" | "money" | "system";
export type PlaceGroup = { key: PlaceGroupKey; title: string; note: string; places: Place[] };

/**
 * Every door the old page's cards opened, once each, with what it opens in a few words. The field group is
 * `adminTeamReportLinks`, the Regional Sales Manager's reports over the whole company (owner, 11 Nov 2026),
 * from its one list and in its own words.
 */
export function placesToGo(todayIso: string): PlaceGroup[] {
  return [
    {
      key: "sales",
      title: "Sales",
      note: "What was sold, and against which target",
      places: [
        { href: "/admin/field-sales/weekly-sales", label: "Weekly sales", note: "The whole company, week by week" },
        { href: "/sales/weekly/dashboard", label: "Weekly sales dashboard", note: "Weekly trends and targets" },
        { href: "/sales/monthly-closing", label: "Monthly closing", note: "Each month, line by line" },
        { href: "/admin/field-sales/source-of-sales", label: "Source of sales", note: "The whole company, month by month" },
        { href: "/admin/field-sales/dsm-performance", label: "District managers", note: "Each one against target" },
        { href: "/admin/field-sales/med-reps-performance", label: "Reps", note: "Each one against target" },
        { href: "/admin/marketing-roi", label: "Marketing and ROI", note: "Requests, and what they returned" },
      ],
    },
    {
      key: "field",
      title: "Field",
      note: "Who was planned, who was visited, and who was missed",
      places: [
        ...adminTeamReportLinks(todayIso).map((link) => ({ href: link.href, key: link.key, label: link.label, note: link.headline })),
        { href: "/admin/double-visit-analytics", label: "Double visits", note: "Managers beside their reps" },
        { href: "/coaching/analytics", label: "Coaching", note: "How each rep is developing" },
      ],
    },
    {
      key: "people",
      title: "People",
      note: "Who works here, and what they ask for",
      places: [
        { href: "/employees", label: "Employees", note: "Every record, from hiring to leaving" },
        { href: "/organogram", label: "Organogram", note: "Who reports to whom" },
        { href: "/admin/approvals-hub", label: "Approvals hub", note: "Everything waiting for a decision" },
        { href: "/attendance", label: "Attendance", note: "The office, day by day" },
        { href: "/admin/people-management", label: "People management", note: "All the people pages in one place" },
      ],
    },
    {
      key: "money",
      title: "Money",
      note: "What was paid, and what waits to be paid",
      places: [
        { href: "/admin/m-payroll", label: "Payroll", note: "Salaries and their flags" },
        { href: "/admin/automated-payroll/finance", label: "Payroll cycle", note: "The month, step by step" },
        { href: "/admin/finance-command-center", label: "Finance overview", note: "The Finance Manager's queues" },
        { href: "/admin/outstation/expense-command", label: "Outstation expenses", note: "Trips, across the company" },
      ],
    },
    {
      key: "system",
      title: "System",
      note: "How Phoenix itself is running",
      places: [
        { href: "/admin/needs-you", label: "Needs You", note: "Every signal in one list" },
        { href: "/admin/admin-tools", label: "Admin tools", note: "Monitoring and settings" },
        { href: "/admin/access-communication", label: "Access and messages", note: "Accounts, email and Telegram" },
        { href: "/admin/master-data", label: "Master data", note: "Customers and pharmacies" },
        { href: "/admin/system-audit", label: "System audit", note: "Errors and integrity checks" },
      ],
    },
  ];
}

export type AdminCommandCenterBoard = {
  /** Null when the staff list or the open seats could not be read; the board says so and draws nothing. */
  seats: SeatBoard | null;
  /** Null when the queue could not be read, or this viewer does not decide probation. */
  probation: ProbationDue | null;
  /** The names people go by, for the leave and resignation rows. */
  nameOf: (hrId: string, fallback: string) => string;
};

/**
 * The board's own reads: the cached staff directory, the probation rows (cached for the request, and
 * already read by the attention list) and one short name lookup. Each failure is its own null, never a zero.
 */
export async function loadAdminCommandCenterBoard(
  access: AccessContext,
  signals: Pick<CeoAdminSignals, "overdueLeaveRequests" | "pendingResignations"> | null,
  published: PublishedClosingSales | null,
): Promise<AdminCommandCenterBoard> {
  const waitingIds = [
    ...(signals?.overdueLeaveRequests ?? []).map((row) => row.employeeHrId),
    ...(signals?.pendingResignations ?? []).map((row) => row.employeeHrId),
  ];
  const [directoryR, probationR, namesR] = await Promise.allSettled([
    getEmployeeDirectory(),
    canDecideProbation(access) ? getProbationRows(access).then(probationDecisionsDue) : Promise.resolve(null),
    namesByHrId(waitingIds),
  ]);

  if (directoryR.status === "rejected") {
    logError("Admin command center: the seat board could not read the staff list", {
      error: directoryR.reason,
      labels: { event: "admin_command_center_seats_failed" },
    });
  }
  const due = probationR.status === "fulfilled" ? probationR.value : null;
  const names = namesR.status === "fulfilled" ? namesR.value : null;

  let seats: SeatBoard | null = null;
  if (directoryR.status === "fulfilled") {
    // The two filters `buildCompanyWorkforceAggregateMetrics` applies, so the feathers add to its totals.
    const employees = directoryR.value.employees.filter(
      (employee) =>
        !isDisposableFixtureText(employee.hrId) &&
        !isDisposableFixtureText(employee.fullName) &&
        ["active", "on_leave"].includes(String(employee.employmentStatus ?? "").trim().toLowerCase()),
    );
    seats = buildSeatBoard({
      employees,
      openSeats: listUnoccupiedWorkforceSeats({
        employees,
        vacancies: directoryR.value.lookups.workforceVacancies.filter((seat) => !isDisposableFixtureText(seat.vacancyCode)),
      }),
      probationDueHrIds: (due ?? []).map((row) => row.hr_id),
      byLine: published?.byLine ?? [],
    });
  }

  return {
    seats,
    probation: due ? summarizeProbationDue(due.map((row) => row.probation_end_date)) : null,
    nameOf: (hrId, fallback) => names?.get(hrId) ?? fallback,
  };
}
