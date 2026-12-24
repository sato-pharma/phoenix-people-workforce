// The checklist at the head of Sales Upload: every distributor, and a green check beside it for each
// month its sheet is uploaded and validated (owner, 24 Dec 2026, on the weekly one: "the same on the
// monthly sales upload, always visible, no expand"). The months are the semester's six, January to June or
// July to December (owner, the same day).
//
// 🔴 WHICH FILES A MONTH EXPECTS IS NOT DECIDED HERE. `summarizeMonthCompleteness` decides it, the same
// rule the closing reads: what fed the month before, less a book another file carried and less a source
// the owner declared quiet. Not every distributor files every month, so counting the whole distributor
// list would call a finished month short.
//
// Client-safe and pure: no database, no clock. The caller hands in today's Cairo date.

import type { SourceOfSalesUploadBatch } from "@/lib/sales/monthly-distributor-import";
import { cairoDate } from "@/lib/format/cairo-datetime";
import { resolveSemesterKey, semesterPeriods } from "@/lib/incentives/semester";
import { countDistributorCompanies, groupDistributorFiles } from "@/lib/sales/distributor-company";
import { canonicalDistributorKey, DIRECT_CHANNEL_CODE, DIRECT_CHANNEL_LABEL } from "@/lib/sales/direct-channel";
import { periodShortLabel, shiftPeriod } from "@/lib/sales/periods";
import { buildSosCoverageReport } from "@/lib/sales/sos-coverage";
import { summarizeMonthCompleteness } from "@/lib/sales/sos-month-complete";

export type ChecklistBatch = Pick<
  SourceOfSalesUploadBatch,
  "createdAt" | "distributorCode" | "distributorName" | "period" | "status" | "totalValue"
>;

/**
 * `in`: uploaded and validated. `waiting`: expected and not in. `later`: its month is not being collected
 * yet. `none`: nothing expected that month.
 */
export type ChecklistMark = "in" | "waiting" | "later" | "none";
export type ChecklistCell = { mark: ChecklistMark; period: string; title: string };
/** `file` is set on a company's other files, which stand under its main one: "Branch file" under EGD. */
export type ChecklistRow = { cells: ChecklistCell[]; file: string | null; key: string; name: string };
export type MonthlyUploadChecklist = {
  /** The distributors that file `month`: a company once whatever files it sends, and never Direct or Office. */
  distributors: number;
  /** Sheets in for `month`, and the sheets it expects (one that came unexpectedly counts in both). */
  done: number;
  expected: number;
  /** The month being collected. */
  month: string;
  /** The six months of that month's semester, oldest first. */
  periods: string[];
  rows: ChecklistRow[];
};

function coverageBatches(batches: readonly ChecklistBatch[]) {
  return batches
    .filter((batch) => batch.status === "validated" && batch.period)
    .map((batch) => ({
      distributorCode: batch.distributorCode,
      distributorName: batch.distributorName,
      period: batch.period as string,
      totalValue: batch.totalValue,
    }));
}

/**
 * The month whose sheets are being collected: the one that just ended, or the running month once its
 * first sheet is in. Direct Orders does not count for that, because it files itself from day one.
 */
export function monthBeingCollected(batches: readonly ChecklistBatch[], today: string): string {
  const running = today.slice(0, 7);
  const started = batches.some(
    (batch) =>
      batch.status === "validated"
      && batch.period === running
      && canonicalDistributorKey(batch.distributorCode) !== DIRECT_CHANNEL_CODE,
  );
  return started ? running : shiftPeriod(running, 1) ?? running;
}

/**
 * The sheets a month still waits for, by name. Null when the month before holds no sheet at all: there
 * is nothing to expect from, and an empty list would read as "everything is in".
 */
export function missingUploads(
  batches: readonly ChecklistBatch[],
  period: string,
  today: string,
): { code: string; name: string }[] | null {
  const valid = coverageBatches(batches);
  const before = shiftPeriod(period, 1);
  if (!before || !valid.some((batch) => batch.period === before)) return null;
  return summarizeMonthCompleteness({ batches: valid, period, report: buildSosCoverageReport(valid, today) }).missing;
}

export function buildMonthlyUploadChecklist(input: {
  batches: readonly ChecklistBatch[];
  distributors: readonly { code: string; name: string }[];
  today: string;
}): MonthlyUploadChecklist {
  const { batches, distributors, today } = input;
  const month = monthBeingCollected(batches, today);
  const semester = resolveSemesterKey(month);
  const periods = semester ? semesterPeriods(semester) : [month];

  // The newest sheet of each distributor and month, validated and refused apart.
  const uploadedAt = new Map<string, string>();
  const refused = new Set<string>();
  const names = new Map<string, string>();
  for (const batch of batches) {
    const key = canonicalDistributorKey(batch.distributorCode);
    if (!key || !batch.period) continue;
    if (!names.has(key) && batch.distributorName) names.set(key, batch.distributorName);
    const slot = `${key}|${batch.period}`;
    if (batch.status !== "validated") refused.add(slot);
    else if ((uploadedAt.get(slot) ?? "") < batch.createdAt) uploadedAt.set(slot, batch.createdAt);
  }
  // The distributor list's own name wins, so a rename shows here the day it is made.
  for (const distributor of distributors) names.set(canonicalDistributorKey(distributor.code), distributor.name);
  names.set(DIRECT_CHANNEL_CODE, DIRECT_CHANNEL_LABEL);

  const waiting = new Set<string>();
  for (const period of periods.filter((one) => one <= month)) {
    for (const missing of missingUploads(batches, period, today) ?? []) {
      waiting.add(`${canonicalDistributorKey(missing.code)}|${period}`);
    }
  }

  const cellFor = (key: string, period: string): ChecklistCell => {
    const slot = `${key}|${period}`;
    const label = periodShortLabel(period);
    const at = uploadedAt.get(slot);
    if (at !== undefined) return { mark: "in", period, title: `${label}: uploaded and validated, ${cairoDate(at)}` };
    if (refused.has(slot)) return { mark: "waiting", period, title: `${label}: uploaded, but it did not pass validation` };
    if (waiting.has(slot)) return { mark: "waiting", period, title: `${label}: not in yet` };
    // A month after the one being collected waits for whoever that one expects.
    if (period > month && cellFor(key, month).mark !== "none") return { mark: "later", period, title: `${label}: not due yet` };
    return { mark: "none", period, title: `${label}: nothing expected` };
  };

  const listed = [...names]
    .filter(([key]) => key)
    .map(([key, name]) => ({ cells: periods.map((period) => cellFor(key, period)), key, name }))
    .filter((row) => row.cells.some((cell) => cell.mark !== "none"))
    .sort((left, right) => left.name.localeCompare(right.name, "en", { sensitivity: "base" }));
  const rows = groupDistributorFiles(listed, (row) => row.key).map(({ entry, file }) => ({ ...entry, file }));

  const collected = periods.indexOf(month);
  const latest = rows.map((row) => row.cells[collected].mark);
  const done = latest.filter((mark) => mark === "in").length;
  return {
    distributors: countDistributorCompanies(rows.filter((_, at) => latest[at] !== "none").map((row) => row.key)),
    done,
    expected: done + latest.filter((mark) => mark === "waiting").length,
    month,
    periods,
    rows,
  };
}

/** Where the checklist breaks into its two columns: the middle, moved so that no company is cut in two. */
export function checklistColumnBreak(rows: readonly Pick<ChecklistRow, "file">[]): number {
  const middle = Math.ceil(rows.length / 2);
  for (let step = 0; step < rows.length; step += 1) {
    if (middle + step >= rows.length || !rows[middle + step].file) return Math.min(middle + step, rows.length);
    if (middle - step > 0 && !rows[middle - step].file) return middle - step;
  }
  return rows.length;
}
