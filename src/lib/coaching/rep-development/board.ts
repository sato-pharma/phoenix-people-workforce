// THE FIELD COACHING BOARD (owner, 13 Dec 2026, part D — Salma Labib: she follows every District
// Manager's coaching, and the agreed actions with them). One month at a time, for the reps the viewer
// may read, filtered by line and by region:
//
//   per District Manager   the rep-days he planned in his sent weekly plans; the reports he shared;
//                          the planned days that did not take place; what is still OWED from the
//                          first week of 2027 — a report for a day a rep confirmed with him, the reason
//                          for a planned day the rep did not confirm or for a day off his plan
//                          (plan-gate.ts's own rule); his drafts; and where his shared reports wait in
//                          the chain (the rep, the Training Manager, the second line, or completed)
//   the Training Manager   her own reports (owner, 20 Dec 2026): a row of her own, beside the District
//                          Managers', with what she shared and where each waits. She plans no rep-days
//                          and owes no report, so her Planned and Owed read "Not asked", never 0
//   per skill              the company's average of each of the twenty-five skills over the month's
//                          shared reports, N/O left out; "Medical / product knowledge" is marked for
//                          the line's Product Manager (the golden rule), every other skill for her
//
// PURE: no database, no session. The reads are in service.ts (`getFieldCoachingBoard`). Pinned by
// tests/rep-development-coaching-polish.test.ts.

import { FIELD_COACHING_REQUIRED_FROM, owedFieldCoachingDays } from "@/lib/coaching/rep-development/plan-gate";
import { fieldCoachingChainStatus } from "@/lib/coaching/rep-development/coaching-chain";
import { fieldCoachingSections, fieldCoachingSkillOwner } from "@/lib/coaching/rep-development/vocabulary";
import { canonicalHrIdKey } from "@/lib/hr-id";

export type BoardReport = {
  repHrId: string;
  coachHrId: string;
  visitDate: string;
  shared: boolean;
  notHeld: boolean;
  repAcknowledged: boolean;
  trainingManagerAcknowledged: boolean;
  secondLineAcknowledged: boolean;
  /** He has said why this day was not in his plan (plan-gate.ts). */
  offPlanAnswered?: boolean;
  scores: Readonly<Record<string, number>>;
  notObserved: readonly string[];
};

export type BoardPlannedDay = { managerHrId: string; repHrId: string; date: string };

/** `trainingManager`: the Training Manager's own reports (coach_role), never judged on a plan. */
export type BoardManager = { hrId: string; name: string; detail: string; trainingManager?: boolean };

export type FieldCoachingBoardRow = {
  managerHrId: string;
  managerName: string;
  /** "Pedia · Cairo" */
  detail: string;
  /** The Training Manager's own reports: she plans no rep-days and owes none, so both read "Not asked". */
  trainingManager: boolean;
  planned: number;
  filed: number;
  notHeld: number;
  owed: number;
  drafts: number;
  waitingRep: number;
  waitingTrainingManager: number;
  waitingSecondLine: number;
  completed: number;
  /** The average of his shared reports' overall averages this month, or null. */
  average: number | null;
};

export type FieldCoachingBoardSkill = {
  key: string;
  name: string;
  sectionName: string;
  average: number | null;
  rated: number;
  notObserved: number;
  /** "Training Manager", or "Product Manager" for the knowledge the golden rule gives him. */
  owner: string;
};

export type FieldCoachingBoardFigures = {
  rows: FieldCoachingBoardRow[];
  totals: Omit<FieldCoachingBoardRow, "managerHrId" | "managerName" | "detail" | "trainingManager">;
  skills: FieldCoachingBoardSkill[];
  /** The shared reports the skill averages are taken over. */
  reportCount: number;
};

function key(value: string | null | undefined): string {
  return canonicalHrIdKey(value) ?? "";
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** `2027-01` → its first and last day. */
export function monthBounds(month: string): { from: string; to: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  const year = match ? Number(match[1]) : 2027;
  const index = match ? Number(match[2]) - 1 : 0;
  const last = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const mm = String(index + 1).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

/** A month the board may be opened on: `YYYY-MM`, else the month of `today`. */
export function parseBoardMonth(value: unknown, today: string): string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7);
}

/** The months offered: from December 2026 (the report's first month) up to this one, newest first. */
export function boardMonths(today: string): string[] {
  const months: string[] = [];
  let year = 2026;
  let month = 12;
  const end = today.slice(0, 7);
  while (`${year}-${String(month).padStart(2, "0")}` <= end) {
    months.unshift(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months.length > 0 ? months : [end];
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `2027-01` → "January 2027". */
export function boardMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return match ? `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}` : month;
}

function overallOf(report: BoardReport): number | null {
  const values = Object.values(report.scores).filter((value) => typeof value === "number");
  return mean(values);
}

/**
 * The board's figures. `reports` and `planned` are already narrowed to the month and to the reps in
 * scope; `managers` are the District Managers to show (a manager with nothing at all this month is
 * left out). `confirmed` are the days a rep recorded a double visit with his manager, narrowed the same
 * way. `today` is the visit day: a planned day the rep has not confirmed is owed only once it is past.
 */
export function buildFieldCoachingBoard(input: {
  managers: readonly BoardManager[];
  reports: readonly BoardReport[];
  planned: readonly BoardPlannedDay[];
  confirmed?: readonly BoardPlannedDay[];
  today: string;
  mayWriteFor: (managerHrId: string, repHrId: string) => boolean;
  nameOf: (repHrId: string) => string;
}): FieldCoachingBoardFigures {
  const rows: FieldCoachingBoardRow[] = [];
  for (const manager of input.managers) {
    const mine = input.reports.filter((report) => key(report.coachHrId) === key(manager.hrId));
    const trainingManager = manager.trainingManager === true;
    const plannedDays = new Map<string, { repHrId: string; date: string }>();
    for (const day of input.planned) {
      if (trainingManager || key(day.managerHrId) !== key(manager.hrId)) continue;
      plannedDays.set(`${key(day.repHrId)}|${day.date}`, { date: day.date, repHrId: day.repHrId });
    }
    const owed = trainingManager ? [] : owedFieldCoachingDays({
      confirmed: (input.confirmed ?? []).filter((day) => key(day.managerHrId) === key(manager.hrId) && day.date <= input.today),
      filed: mine.map((report) => ({
        coachHrId: report.coachHrId,
        notHeld: report.notHeld,
        offPlanAnswered: report.offPlanAnswered === true,
        repHrId: report.repHrId,
        submitted: report.shared,
        visitDate: report.visitDate,
      })),
      managerHrId: manager.hrId,
      mayWriteFor: (repHrId) => input.mayWriteFor(manager.hrId, repHrId),
      nameOf: input.nameOf,
      planned: [...plannedDays.values()].filter((day) => day.date >= FIELD_COACHING_REQUIRED_FROM),
      visitDay: input.today,
    });
    const row: FieldCoachingBoardRow = {
      average: null,
      completed: 0,
      detail: manager.detail,
      drafts: 0,
      filed: 0,
      managerHrId: manager.hrId,
      managerName: manager.name,
      notHeld: 0,
      owed: owed.length,
      planned: plannedDays.size,
      trainingManager,
      waitingRep: 0,
      waitingSecondLine: 0,
      waitingTrainingManager: 0,
    };
    const averages: number[] = [];
    for (const report of mine) {
      const status = fieldCoachingChainStatus({
        notHeld: report.notHeld,
        repAcknowledged: report.repAcknowledged,
        secondLineAcknowledged: report.secondLineAcknowledged,
        shared: report.shared,
        trainingManagerAcknowledged: report.trainingManagerAcknowledged,
      });
      if (status === "notHeld") row.notHeld += 1;
      else if (status === "draft") row.drafts += 1;
      else {
        row.filed += 1;
        if (status === "shared") row.waitingRep += 1;
        else if (status === "waitingForTrainingManager") row.waitingTrainingManager += 1;
        else if (status === "waitingForSecondLine") row.waitingSecondLine += 1;
        else row.completed += 1;
        const overall = overallOf(report);
        if (overall !== null) averages.push(overall);
      }
    }
    const average = mean(averages);
    row.average = average === null ? null : round2(average);
    if (row.planned + row.filed + row.notHeld + row.drafts + row.owed > 0) rows.push(row);
  }
  // The District Managers first, most owed first; the Training Manager's own row after them.
  rows.sort(
    (left, right) =>
      Number(left.trainingManager) - Number(right.trainingManager) || right.owed - left.owed || left.managerName.localeCompare(right.managerName),
  );

  const counted = input.reports.filter((report) => report.shared && !report.notHeld);
  const skills: FieldCoachingBoardSkill[] = fieldCoachingSections.flatMap((section) =>
    section.skills.map((skill) => {
      const values = counted.map((report) => report.scores[skill.key]).filter((value): value is number => typeof value === "number");
      const average = mean(values);
      return {
        average: average === null ? null : round2(average),
        key: skill.key,
        name: skill.name,
        notObserved: counted.filter((report) => report.notObserved.includes(skill.key)).length,
        owner: fieldCoachingSkillOwner(skill.key),
        rated: values.length,
        sectionName: section.name,
      };
    }),
  );

  const sum = (pick: (row: FieldCoachingBoardRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const allAverages = counted.map(overallOf).filter((value): value is number => value !== null);
  const overall = mean(allAverages);
  return {
    reportCount: counted.length,
    rows,
    skills,
    totals: {
      average: overall === null ? null : round2(overall),
      completed: sum((row) => row.completed),
      drafts: sum((row) => row.drafts),
      filed: sum((row) => row.filed),
      notHeld: sum((row) => row.notHeld),
      owed: sum((row) => row.owed),
      planned: sum((row) => row.planned),
      waitingRep: sum((row) => row.waitingRep),
      waitingSecondLine: sum((row) => row.waitingSecondLine),
      waitingTrainingManager: sum((row) => row.waitingTrainingManager),
    },
  };
}
