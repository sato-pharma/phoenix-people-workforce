// REP DEVELOPMENT — WHERE THE APPRAISAL'S FIGURES COME FROM (owner, 9 Dec 2026). The paper asks
// the District Manager to type a Target and an Actual for seven KPIs. Here nobody types either: the
// system reads what it already holds, through each source screen's own function, and stores the
// read on the appraisal row (./calculations.ts turns the stored copy into the KPI rows).
//
//   Sales achievement   the PUBLISHED Monthly Closing, through Employee 360's own reader — the only
//                       sales and target truth (AGENTS.md §4). Months with no target, and months
//                       not published yet, are in neither side of the figure.
//   Doctor coverage     the Phoenix CRM KPIs board, one calendar month per read. A whole board is
//                       built per month, so the screen asks for ONE month per button press — never
//                       a year of boards in one request (the 2 GB database box).
//
// A read that fails is stored as "not readable", never as a zero.

import { normalizeHrId, type AccessContext } from "@/lib/auth/permissions";
import { CRM_DATA_FLOOR_MONTH, getKpisBoard } from "@/lib/crm/kpis-board";
import { getEmployeeSales } from "@/lib/employee-360/deep-service";
import {
  appraisalFigureMonths,
  type StoredCrmMonth,
  type StoredSales,
} from "@/lib/coaching/rep-development/calculations";

export const APPRAISAL_CRM_FLOOR_MONTH = CRM_DATA_FLOOR_MONTH;

/** The months a review year's CRM figures are read for, as of today in Cairo. */
export function appraisalCrmMonths(reviewYear: number, todayIso: string): string[] {
  return appraisalFigureMonths(reviewYear, todayIso, APPRAISAL_CRM_FLOOR_MONTH);
}

/** The rep's own published sales and targets for the review year, month by month. */
export async function readAppraisalSales(access: AccessContext, repHrId: string, reviewYear: number): Promise<StoredSales> {
  const readAt = new Date().toISOString();
  const summary = await getEmployeeSales(repHrId, [repHrId], access.role);
  if (summary.teamUnreadable) return { months: [], readAt, readable: false };
  const prefix = `${reviewYear}-`;
  const unpublished = new Set(summary.unpublishedMonths);
  const months = summary.monthly
    .filter((point) => point.month.startsWith(prefix) && point.hasTarget && !unpublished.has(point.month))
    .map((point) => ({ month: point.month, sales: point.sales, target: point.target }));
  return { months, readAt, readable: true };
}

/** One calendar month of the rep's Phoenix CRM KPIs. `found: false` when the board has no row for him. */
export async function readAppraisalCrmMonth(
  access: AccessContext,
  repHrId: string,
  month: string,
  todayIso: string,
): Promise<StoredCrmMonth> {
  const readAt = new Date().toISOString();
  const board = await getKpisBoard({ access, includeReports: false, month, todayIso });
  const key = normalizeHrId(repHrId);
  const row = key ? board.reps.find((rep) => rep.agentHrId !== null && normalizeHrId(rep.agentHrId) === key) : undefined;
  if (!row) {
    return {
      amAttainmentPct: null,
      found: false,
      frequencyPct: null,
      pharmacyAttainmentPct: null,
      plannedDoctors: 0,
      pmAttainmentPct: null,
      readAt,
      visitedDoctors: 0,
    };
  }
  return {
    amAttainmentPct: row.amAttainmentPct,
    found: true,
    frequencyPct: row.plannedDoctors > 0 ? row.frequencyPct : null,
    pharmacyAttainmentPct: row.pharmacyAttainmentPct,
    plannedDoctors: row.plannedDoctors,
    pmAttainmentPct: row.pmAttainmentPct,
    readAt,
    visitedDoctors: row.visitedDoctors,
  };
}
