// Deductions → "Deduct from leave balance" on the TICKED rows (owner, 2026-12-09: "make me able to
// multiple select and dedct from leave balanvce").
//
// It is the single button, pressed once per ticked row: the same preview read and the same charge
// route, one deduction per request, so the Super Admin gate, the required comment, the released-line
// check and the database's own "the balance moved, reload" refusal apply to each row exactly as they
// do one at a time. Nothing here charges anything. What this file adds is what a list of rows needs
// and one row never did:
//
//   - WHICH ticked rows the button can take at all (the one list the single button reads too);
//   - ONE LINE PER EMPLOYEE, with the balance carried across that person's rows. Each row's preview
//     is read on its own, so three ticked days for one person each answer "balance 1.25" — and the
//     screen would promise 0.25 left three times over when the truth is −1.75;
//   - THE ORDER TO SAVE IN. One person's rows go one after another: each charge re-reads the balance
//     and the database refuses a save whose figures moved underneath it, so two of one person's rows
//     saved side by side would refuse each other. Different people never share a balance.
//
// No imports beyond types.ts, the module's import-free file: the Deductions workspace is a client
// component and cannot import the charge service.

import { isLeaveBalanceCategory } from "./types.ts";

const DAYS_EPSILON = 0.0005;

function roundDays(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** A ticked row, as far as this button needs to know it. */
export type BulkLeaveBalanceRow = {
  id: string;
  category: string;
  unit: string;
  pushedLineId?: string | null;
  leaveBalanceCharge?: unknown | null;
};

/**
 * Can this ticked row be taken from the leave balance? The single button's own rule: one of
 * LEAVE_BALANCE_CATEGORIES, counted in days, not released to the employee and not charged already.
 * A row that fails it is LEFT AS IT IS and counted on screen — never silently dropped from a batch.
 */
export function canBulkTakeFromLeaveBalance(row: BulkLeaveBalanceRow): boolean {
  return isLeaveBalanceCategory(row.category) && row.unit === "days" && !row.pushedLineId && !row.leaveBalanceCharge;
}

/** One ticked row's preview, as GET /api/admin/deductions/leave-balance answered it. */
export type BulkLeaveBalancePreview = {
  candidateId: string;
  employeeHrId: string;
  employeeName: string;
  chargeDays: number;
  /** The balance before THIS row alone, signed. Null when it could not be worked out. */
  availableDays: number | null;
  periodStart: string | null;
  refusal: string | null;
  alreadyCleared: boolean;
  withinFirstSixMonths: boolean;
  employeeHasLeft: boolean;
};

/** One employee's ticked rows inside one balance period, added up. */
export type BulkLeaveBalanceLine = {
  key: string;
  employeeName: string;
  candidateIds: string[];
  chargeDays: number;
  /** Null when the balance could not be worked out for any of the rows. */
  balanceBeforeDays: number | null;
  balanceAfterDays: number | null;
  /** How many of these days the balance does not hold — 0 when it covers them all. */
  overdrawnDays: number;
  employeeHasLeft: boolean;
  withinFirstSixMonths: boolean;
};

export type BulkLeaveBalancePlan = {
  lines: BulkLeaveBalanceLine[];
  /** Rows the server would refuse, with its own words. They are not sent. */
  refused: Array<{ candidateId: string; employeeName: string; reason: string }>;
  /** The rows that will be sent, one inner list per employee: saved in order, never side by side. */
  queues: string[][];
  totalDays: number;
  totalRows: number;
  /** Lines whose balance ends below zero. */
  belowZeroLines: number;
  /** Rows already "Do Not Take Action": the charge takes the leave day and the row stays cleared. */
  alreadyClearedRows: number;
};

function employeeKey(hrId: string): string {
  return hrId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Pure: what pressing the button on these previews will do, added up per employee. */
export function planBulkLeaveBalanceCharge(previews: readonly BulkLeaveBalancePreview[]): BulkLeaveBalancePlan {
  const refused: BulkLeaveBalancePlan["refused"] = [];
  const lines = new Map<string, BulkLeaveBalanceLine>();
  const queues = new Map<string, string[]>();
  let alreadyClearedRows = 0;

  for (const preview of previews) {
    if (preview.refusal) {
      refused.push({ candidateId: preview.candidateId, employeeName: preview.employeeName, reason: preview.refusal });
      continue;
    }
    if (!(preview.chargeDays > DAYS_EPSILON)) {
      refused.push({
        candidateId: preview.candidateId,
        employeeName: preview.employeeName,
        reason: "This deduction has no days on it to take from the leave balance.",
      });
      continue;
    }
    const person = employeeKey(preview.employeeHrId) || preview.candidateId;
    const key = `${person}|${preview.periodStart ?? ""}`;
    const line = lines.get(key);
    if (line) {
      line.candidateIds.push(preview.candidateId);
      line.chargeDays = roundDays(line.chargeDays + preview.chargeDays);
      // The first row that could read the balance sets it; every row of one person and one period
      // read the same figure, so a later one adds nothing.
      if (line.balanceBeforeDays == null) line.balanceBeforeDays = preview.availableDays;
      line.employeeHasLeft = line.employeeHasLeft || preview.employeeHasLeft;
      line.withinFirstSixMonths = line.withinFirstSixMonths || preview.withinFirstSixMonths;
    } else {
      lines.set(key, {
        key,
        employeeName: preview.employeeName,
        candidateIds: [preview.candidateId],
        chargeDays: roundDays(preview.chargeDays),
        balanceBeforeDays: preview.availableDays,
        balanceAfterDays: null,
        overdrawnDays: 0,
        employeeHasLeft: preview.employeeHasLeft,
        withinFirstSixMonths: preview.withinFirstSixMonths,
      });
    }
    queues.set(person, [...(queues.get(person) ?? []), preview.candidateId]);
    if (preview.alreadyCleared) alreadyClearedRows += 1;
  }

  const built = [...lines.values()].map((line) => {
    if (line.balanceBeforeDays == null) return line;
    return {
      ...line,
      balanceAfterDays: roundDays(line.balanceBeforeDays - line.chargeDays),
      overdrawnDays: roundDays(Math.max(0, line.chargeDays - Math.max(0, line.balanceBeforeDays))),
    };
  });
  built.sort((left, right) => left.employeeName.localeCompare(right.employeeName) || left.key.localeCompare(right.key));

  return {
    lines: built,
    refused,
    queues: [...queues.values()],
    totalDays: roundDays(built.reduce((sum, line) => sum + line.chargeDays, 0)),
    totalRows: built.reduce((sum, line) => sum + line.candidateIds.length, 0),
    belowZeroLines: built.filter((line) => line.balanceAfterDays != null && line.balanceAfterDays < -DAYS_EPSILON).length,
    alreadyClearedRows,
  };
}
