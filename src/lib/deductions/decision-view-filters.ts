// Deductions module: the two DECISION view toggles on every category tab (owner, 2026-12-08: "in
// deductions module make a toggle to show and hide the what decided and what not").
//
//   - Hide decided      — hides every deduction somebody has already answered: "Approved for Payroll"
//                         or "Do Not Take Action".
//   - Hide not decided  — hides every deduction still waiting for an answer: Pending (no decision row
//                         reads as Pending), "Needs Follow-up" and "Disputed".
//
// The split is `isUndecidedDeductionStatus` (dispute-open.ts) — the one question the comment gate, the
// portal row and the HR inbox already ask — never a second list written here.
//
// Both are off by default. Hiding both would hide the whole tab, so turning one on turns the other off,
// and an address that names both reads as neither. They are VIEW toggles only: nothing here decides,
// approves, clears, re-prices or publishes a deduction, and the tab's totals by decision keep counting
// every deduction. What they DO narrow is the list the tab ticks and bulk-decides from, so a deduction a
// toggle hides can never ride along in a bulk decision.
//
// Pure and browser-safe (no database, no server-only import): the workspace imports it and the unit test
// loads it directly. The state lives in the URL query (`hideDecided=1`, `hideNotDecided=1`) so a refresh
// keeps it.

import { readViewFilterFlag } from "../daily-deductions/view-filters.ts";
import { isUndecidedDeductionStatus } from "./dispute-open.ts";

export type DeductionDecisionViewFilters = {
  hideDecided: boolean;
  hideNotDecided: boolean;
};

export const DEDUCTION_DECISION_VIEW_FILTERS_OFF: DeductionDecisionViewFilters = {
  hideDecided: false,
  hideNotDecided: false,
};

/** The query keys the toggles live under. */
export const DEDUCTION_DECISION_VIEW_FILTER_PARAMS = {
  hideDecided: "hideDecided",
  hideNotDecided: "hideNotDecided",
} as const;

type QueryValue = string | string[] | null | undefined;

/** Has somebody answered this deduction? Approved for Payroll or Do Not Take Action — nothing else. */
export function isDecidedDeductionStatus(status: string | null | undefined): boolean {
  return !isUndecidedDeductionStatus(status);
}

/**
 * Reads the toggles from a page's `searchParams` record or a `URLSearchParams`. An address naming BOTH
 * would hide every deduction on the tab, so it reads as neither — a stray link can never blank the page.
 */
export function parseDeductionDecisionViewFilters(
  params: URLSearchParams | Record<string, QueryValue> | null | undefined,
): DeductionDecisionViewFilters {
  if (!params) return { ...DEDUCTION_DECISION_VIEW_FILTERS_OFF };
  const get = (key: string): QueryValue =>
    params instanceof URLSearchParams ? params.get(key) : (params as Record<string, QueryValue>)[key];
  const hideDecided = readViewFilterFlag(get(DEDUCTION_DECISION_VIEW_FILTER_PARAMS.hideDecided));
  const hideNotDecided = readViewFilterFlag(get(DEDUCTION_DECISION_VIEW_FILTER_PARAMS.hideNotDecided));
  if (hideDecided && hideNotDecided) return { ...DEDUCTION_DECISION_VIEW_FILTERS_OFF };
  return { hideDecided, hideNotDecided };
}

/**
 * Writes the toggles into a query string, keeping every other parameter as it was. An OFF toggle is
 * removed rather than written as `=0`, so the plain page address stays the plain page.
 */
export function writeDeductionDecisionViewFilters(search: string, filters: DeductionDecisionViewFilters): string {
  const params = new URLSearchParams(search);
  for (const key of Object.keys(DEDUCTION_DECISION_VIEW_FILTER_PARAMS) as Array<keyof DeductionDecisionViewFilters>) {
    const name = DEDUCTION_DECISION_VIEW_FILTER_PARAMS[key];
    if (filters[key]) params.set(name, "1");
    else params.delete(name);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Turns one toggle on or off. Turning one ON turns the other OFF — the two together would hide everything. */
export function setDeductionDecisionViewFilter(
  filters: DeductionDecisionViewFilters,
  key: keyof DeductionDecisionViewFilters,
  on: boolean,
): DeductionDecisionViewFilters {
  if (!on) return { ...filters, [key]: false };
  return { ...DEDUCTION_DECISION_VIEW_FILTERS_OFF, [key]: true };
}

export function isAnyDeductionDecisionViewFilterOn(filters: DeductionDecisionViewFilters): boolean {
  return filters.hideDecided || filters.hideNotDecided;
}

/**
 * Splits a tab's deductions into what the toggles leave on screen and what they hide. The input list and
 * its rows are never changed, and every row lands in exactly one of the two lists, in its own order.
 *
 * `keepShown` names rows that stay on screen whatever the toggles say — the workspace passes the rows
 * whose decision was just saved WITH a payroll notice, so that notice is never hidden with its row.
 */
export function applyDeductionDecisionViewFilters<Row>(
  rows: readonly Row[],
  filters: DeductionDecisionViewFilters,
  statusOf: (row: Row) => string | null | undefined,
  keepShown?: (row: Row) => boolean,
): { rows: Row[]; hidden: Row[] } {
  const shown: Row[] = [];
  const hidden: Row[] = [];
  for (const row of rows) {
    const decided = isDecidedDeductionStatus(statusOf(row));
    const hide = (decided ? filters.hideDecided : filters.hideNotDecided) && !(keepShown?.(row) ?? false);
    (hide ? hidden : shown).push(row);
  }
  return { rows: shown, hidden };
}
