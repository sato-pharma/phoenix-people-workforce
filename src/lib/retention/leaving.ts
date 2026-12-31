// When people leave — how long they stay before they go, by line and by manager (owner, 26 Dec 2026).
//
// Pure: the Employee Master's rows and today's Cairo day in, the page's figures out. No database, no clock.
//
// WHO COUNTS AS A LEAVER, and why it is not "everyone with a last working day" (read on production that day):
//   · a DECLINED OFFER carries a last working day and never worked one. Seven of them stood beside 105 real leavers;
//   · a record whose last day is BEFORE its first was never worked: a second record opened for a new line, then dropped;
//   · an earlier record of somebody who WORKS under a newer one is a move, not a leaving
//     (src/lib/employees/continuous-service.ts, the owner's own list, never a matching name);
//   · somebody serving notice is still here until the last working day has passed.
//
// 🔴 PHOENIX HOLDS NO LEAVER BEFORE 30 APRIL 2026. Whoever left earlier was never entered, so a longer window, or a
// joining month before May 2026, would call people loyal only because the others are missing. Both start there.

import { ACTIVE_EMPLOYMENT_STATUSES, DEPARTED_EMPLOYMENT_STATUSES } from "@/lib/auth/session-lifecycle";
import type { EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { continuousServiceStartDate, earlierRecordHrIds } from "@/lib/employees/continuous-service";
import { canonicalHrIdKey } from "@/lib/hr-id";

/** The first last working day Phoenix ever recorded. */
export const LEAVER_RECORDS_START = "2026-04-30";

export type LeavingSourceRow = Pick<
  EmployeeDirectoryRow,
  "displayName" | "employmentStatus" | "hireDate" | "hrId" | "jobTitle" | "lastWorkingDate" | "lineName" | "managerHrId"
>;

export type Leaver = {
  hrId: string;
  jobTitle: string | null;
  joinedOn: string | null;
  leftOn: string;
  name: string;
  /** "20 days", "2 months": whole months, so it never says 3 beside somebody counted as gone within three. */
  served: string | null;
};

type Group = {
  here: number;
  left: number;
  /** Half of the leavers had gone by this many days. */
  medianDays: number | null;
  /** Of the leavers with a first day on record. */
  withStart: number;
  withinThreeMonths: number;
};

export type LineRow = Group & { line: string };
export type ManagerRow = Group & {
  key: string;
  leavers: Leaver[];
  /** The manager's own last working day, when they have left too. */
  managerLeftOn: string | null;
  name: string;
};
export type ServiceBar = { count: number; label: string };
export type CalendarBar = { count: number; month: string };
export type JoiningMonth = {
  joined: number;
  left: number;
  month: string;
  /** People gone before completing that many months, or null while the whole month has not had the time. */
  within: Record<JoiningHorizon, number | null>;
};
export type JoiningHorizon = 1 | 3 | 6;
export const JOINING_HORIZONS: readonly JoiningHorizon[] = [1, 3, 6];

export type LeavingView = Group & {
  calendar: CalendarBar[];
  /** Everyone who joined since the first whole month of the window, and how many of them have gone. */
  joined: number;
  joinedLeft: number;
  joiningMonths: JoiningMonth[];
  managers: ManagerRow[];
  onFirstDay: number;
  service: ServiceBar[];
  withinOneMonth: number;
};

export type LeavingData = {
  /** The first day of the window. */
  from: string;
  lines: LineRow[];
  /** The whole company under ALL_LINES, then one view for each line. */
  views: Record<string, LeavingView>;
  /** Marked as gone with no last working day, so in no figure here. */
  withoutLastDay: number;
};

export const ALL_LINES = "all";
const NO_LINE = "No line on record";
const NO_MANAGER = "No manager on record";

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const shiftDay = (day: string, days: number) => new Date(at(day) + days * DAY_MS).toISOString().slice(0, 10);
const firstOfNextMonth = (day: string) => `${shiftDay(`${day.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
const dayOf = (value: string | null | undefined) => /^\d{4}-\d{2}-\d{2}/.exec(String(value ?? "").trim())?.[0] ?? null;
const lastDayOfMonth = (day: string) => shiftDay(day, 1).slice(0, 7) !== day.slice(0, 7);

/** Whole calendar months from one day to another. The 31st to the last day of a shorter month is a whole month. */
export function completedMonths(from: string, to: string): number {
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return Number(to.slice(8, 10)) < Number(from.slice(8, 10)) && !lastDayOfMonth(to) ? months - 1 : months;
}

/** Months completed by the END of a day, so 1 to 30 September is one month and not none. */
const monthsServed = (joinedOn: string, lastDay: string) => completedMonths(joinedOn, shiftDay(lastDay, 1));

export function medianDays(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** "3 days", "4.6 months", "2.3 years". */
export function serviceWords(days: number): string {
  if (days < 61) return days === 1 ? "1 day" : `${days} days`;
  return days < 730 ? `${(days / 30.44).toFixed(1)} months` : `${(days / 365.25).toFixed(1)} years`;
}

function servedWords(joinedOn: string, leftOn: string): string {
  const months = monthsServed(joinedOn, leftOn);
  if (months < 1) return serviceWords((at(leftOn) - at(joinedOn)) / DAY_MS + 1);
  if (months < 24) return months === 1 ? "1 month" : `${months} months`;
  return `${(months / 12).toFixed(1)} years`;
}

type Person = { hrId: string; jobTitle: string | null; joinedOn: string | null; leftOn: string | null; line: string; managerKey: string; name: string };

/** A bar a month through the first year: a bar of three months beside a bar of one looks like the worst of them. */
const SERVICE_BARS: readonly { label: string; until: number }[] = [
  ...["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"].map((month, index) => ({ label: `${month} month`, until: index + 1 })),
  { label: "Whole 2nd year", until: 24 },
  { label: "After 2 years", until: Infinity },
];

/** Everyone who has worked a day, once each, with the day they left if they have. */
export function peopleWhoWorked(rows: readonly LeavingSourceRow[], today: string): { people: Person[]; withoutLastDay: number } {
  let withoutLastDay = 0;
  const people: Person[] = [];
  for (const row of rows) {
    const status = String(row.employmentStatus ?? "").trim().toLowerCase();
    const departed = DEPARTED_EMPLOYMENT_STATUSES.has(status);
    if (!departed && !ACTIVE_EMPLOYMENT_STATUSES.has(status)) continue;
    const joinedOn = dayOf(row.hireDate);
    if (joinedOn && joinedOn > today) continue;
    const lastDay = departed ? dayOf(row.lastWorkingDate) : null;
    if (departed && !lastDay) {
      withoutLastDay += 1;
      continue;
    }
    if (joinedOn && lastDay && lastDay < joinedOn) continue;
    people.push({
      hrId: row.hrId,
      jobTitle: row.jobTitle,
      joinedOn: joinedOn && continuousServiceStartDate(row.hrId, joinedOn),
      leftOn: lastDay && lastDay <= today ? lastDay : null,
      line: row.lineName?.trim() || NO_LINE,
      managerKey: canonicalHrIdKey(row.managerHrId) ?? "",
      name: row.displayName,
    });
  }
  const moved = new Set(people.flatMap((person) => earlierRecordHrIds(person.hrId)).map((hrId) => canonicalHrIdKey(hrId)));
  return { people: people.filter((person) => !moved.has(canonicalHrIdKey(person.hrId))), withoutLastDay };
}

type LeftPerson = Person & { leftOn: string };
const daysServed = (person: LeftPerson) => (person.joinedOn ? (at(person.leftOn) - at(person.joinedOn)) / DAY_MS + 1 : null);
const servedLessThan = (people: readonly LeftPerson[], months: number) =>
  people.filter((person) => person.joinedOn && monthsServed(person.joinedOn, person.leftOn) < months).length;

function group(here: number, left: readonly LeftPerson[]): Group {
  const days = left.map(daysServed).filter((value): value is number => value !== null);
  return { here, left: left.length, medianDays: medianDays(days), withStart: days.length, withinThreeMonths: servedLessThan(left, 3) };
}

function monthsFrom(first: string, last: string): string[] {
  const months: string[] = [];
  for (let day = `${first.slice(0, 7)}-01`; day <= last; day = firstOfNextMonth(day)) months.push(day.slice(0, 7));
  return months;
}

function byLeavers<Row extends Group>(rows: Row[], name: (row: Row) => string): Row[] {
  return rows.sort((a, b) => b.left - a.left || a.here - b.here || name(a).localeCompare(name(b)));
}

function buildView(people: readonly Person[], directory: ReadonlyMap<string, LeavingSourceRow>, from: string, today: string): LeavingView {
  const here = people.filter((person) => !person.leftOn);
  const left = people.filter((person): person is LeftPerson => person.leftOn !== null && person.leftOn >= from);
  // The month the window opens in is whole only when it opens on the 1st.
  const joinedFrom = from.endsWith("-01") ? from : firstOfNextMonth(from);

  const joiningMonths = monthsFrom(joinedFrom, today).map((month): JoiningMonth => {
    const joined = people.filter((person) => person.joinedOn?.startsWith(month));
    const gone = joined.filter((person): person is LeftPerson => person.leftOn !== null);
    const monthEnd = shiftDay(firstOfNextMonth(month), -1);
    const within = (months: JoiningHorizon) => (monthEnd <= today && monthsServed(monthEnd, today) >= months ? servedLessThan(gone, months) : null);
    return { joined: joined.length, left: gone.length, month, within: { 1: within(1), 3: within(3), 6: within(6) } };
  });

  const served = left.filter((person) => person.joinedOn).map((person) => monthsServed(person.joinedOn as string, person.leftOn));
  const managers = [...new Set(left.map((person) => person.managerKey))].map((key): ManagerRow => {
    const manager = directory.get(key);
    const mine = left.filter((person) => person.managerKey === key);
    const managerLastDay = DEPARTED_EMPLOYMENT_STATUSES.has(String(manager?.employmentStatus ?? "").toLowerCase()) ? dayOf(manager?.lastWorkingDate) : null;
    return {
      ...group(here.filter((person) => person.managerKey === key).length, mine),
      key: key || "none",
      leavers: mine
        .map((person) => ({
          hrId: person.hrId,
          jobTitle: person.jobTitle,
          joinedOn: person.joinedOn,
          leftOn: person.leftOn,
          name: person.name,
          served: person.joinedOn && servedWords(person.joinedOn, person.leftOn),
        }))
        .sort((a, b) => b.leftOn.localeCompare(a.leftOn) || a.name.localeCompare(b.name)),
      managerLeftOn: managerLastDay && managerLastDay <= today ? managerLastDay : null,
      name: manager?.displayName ?? NO_MANAGER,
    };
  });

  return {
    ...group(here.length, left),
    calendar: monthsFrom(from, today).map((month) => ({ count: left.filter((person) => person.leftOn.startsWith(month)).length, month })),
    joined: joiningMonths.reduce((sum, month) => sum + month.joined, 0),
    joinedLeft: joiningMonths.reduce((sum, month) => sum + month.left, 0),
    joiningMonths,
    managers: byLeavers(managers, (row) => row.name),
    onFirstDay: left.filter((person) => daysServed(person) === 1).length,
    service: SERVICE_BARS.map(({ label, until }, index) => ({
      count: served.filter((months) => months < until && months >= (index ? SERVICE_BARS[index - 1].until : 0)).length,
      label,
    })),
    withinOneMonth: servedLessThan(left, 1),
  };
}

export function buildLeavingData(rows: readonly LeavingSourceRow[], today: string): LeavingData {
  const yearAgo = shiftDay(today, -365);
  const from = yearAgo > LEAVER_RECORDS_START ? yearAgo : LEAVER_RECORDS_START;

  const { people, withoutLastDay } = peopleWhoWorked(rows, today);
  const directory = new Map(rows.map((row) => [canonicalHrIdKey(row.hrId) ?? "", row]));
  const lineNames = [...new Set(people.map((person) => person.line))];
  const views: Record<string, LeavingView> = { [ALL_LINES]: buildView(people, directory, from, today) };
  for (const line of lineNames) views[line] = buildView(people.filter((person) => person.line === line), directory, from, today);

  const lines = lineNames.map((line): LineRow => {
    const { here, left, medianDays: middle, withStart, withinThreeMonths } = views[line];
    return { here, left, line, medianDays: middle, withStart, withinThreeMonths };
  });
  return { from, lines: byLeavers(lines, (row) => row.line), views, withoutLastDay };
}
