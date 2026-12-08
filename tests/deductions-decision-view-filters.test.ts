import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import {
  applyDeductionDecisionViewFilters,
  DEDUCTION_DECISION_VIEW_FILTERS_OFF,
  isAnyDeductionDecisionViewFilterOn,
  isDecidedDeductionStatus,
  parseDeductionDecisionViewFilters,
  setDeductionDecisionViewFilter,
  writeDeductionDecisionViewFilters,
  type DeductionDecisionViewFilters,
} from "../src/lib/deductions/decision-view-filters.ts";
import { deductionsDecisionStatuses } from "../src/lib/deductions/types.ts";

/**
 * "HIDE DECIDED" AND "HIDE NOT DECIDED" ON THE DEDUCTIONS MODULE (owner, 2026-12-08: "in deductions
 * module make a toggle to show and hide the what decided and what not").
 *
 * Pins: decided is "Approved for Payroll" or "Do Not Take Action" and nothing else — Pending, a row with
 * no decision, "Needs Follow-up" and "Disputed" are not decided; each toggle hides only its own side;
 * turning one on turns the other off, and an address naming both hides nothing; both start OFF and
 * round-trip through the address beside the page's other parameters; the input list is never changed;
 * a row kept for its payroll notice stays on screen; and the workspace ticks and bulk-decides from the
 * list the toggles leave, while its totals by decision keep counting every deduction.
 */

type Row = { id: string; status: string | null };

const ROWS: Row[] = [
  { id: "approved", status: "Approved for Payroll" },
  { id: "no-row", status: null }, // no decision row reads as Pending
  { id: "cleared", status: "Do Not Take Action" },
  { id: "pending", status: "Pending" },
  { id: "follow-up", status: "Needs Follow-up" },
  { id: "disputed", status: "Disputed" },
];

const statusOf = (row: Row) => row.status;
const ids = (rows: readonly Row[]) => rows.map((row) => row.id);

const HIDE_DECIDED: DeductionDecisionViewFilters = { hideDecided: true, hideNotDecided: false };
const HIDE_NOT_DECIDED: DeductionDecisionViewFilters = { hideDecided: false, hideNotDecided: true };

export async function runDeductionsDecisionViewFiltersTests(): Promise<void> {
  // ── what "decided" means ─────────────────────────────────────────────────
  {
    const decided = deductionsDecisionStatuses.filter((status) => isDecidedDeductionStatus(status));
    assert.deepEqual(
      decided,
      ["Approved for Payroll", "Do Not Take Action"],
      "only the two final answers are decided — every other status still waits for one",
    );
    assert.equal(isDecidedDeductionStatus(null), false, "a deduction with no decision row is not decided");
    assert.equal(isDecidedDeductionStatus(""), false);
    assert.equal(isDecidedDeductionStatus(undefined), false);
  }

  // ── OFF: every row shows ─────────────────────────────────────────────────
  {
    const result = applyDeductionDecisionViewFilters(ROWS, DEDUCTION_DECISION_VIEW_FILTERS_OFF, statusOf);
    assert.deepEqual(ids(result.rows), ids(ROWS), "with both toggles off every deduction shows, in its order");
    assert.equal(result.hidden.length, 0);
  }

  // ── Hide decided: only the two final answers go ──────────────────────────
  {
    const before = JSON.stringify(ROWS);
    const result = applyDeductionDecisionViewFilters(ROWS, HIDE_DECIDED, statusOf);
    assert.deepEqual(ids(result.rows), ["no-row", "pending", "follow-up", "disputed"], "Hide decided leaves what still needs an answer");
    assert.deepEqual(ids(result.hidden), ["approved", "cleared"], "the hidden list names what was hidden");
    assert.equal(result.rows.length + result.hidden.length, ROWS.length, "every row is shown or hidden, none lost");
    assert.equal(JSON.stringify(ROWS), before, "the input list and its rows are left unchanged");
  }

  // ── Hide not decided: the mirror image ───────────────────────────────────
  {
    const result = applyDeductionDecisionViewFilters(ROWS, HIDE_NOT_DECIDED, statusOf);
    assert.deepEqual(ids(result.rows), ["approved", "cleared"], "Hide not decided leaves only the answered deductions");
    assert.deepEqual(ids(result.hidden), ["no-row", "pending", "follow-up", "disputed"]);
  }

  // ── a row kept for its payroll notice stays on screen ────────────────────
  {
    const result = applyDeductionDecisionViewFilters(ROWS, HIDE_DECIDED, statusOf, (row) => row.id === "approved");
    assert.deepEqual(
      ids(result.rows),
      ["approved", "no-row", "pending", "follow-up", "disputed"],
      "a just-decided row that carries a payroll notice is not hidden with the rest",
    );
    assert.deepEqual(ids(result.hidden), ["cleared"]);
  }

  // ── one at a time: both together would hide the whole tab ────────────────
  {
    assert.deepEqual(setDeductionDecisionViewFilter(DEDUCTION_DECISION_VIEW_FILTERS_OFF, "hideDecided", true), HIDE_DECIDED);
    assert.deepEqual(
      setDeductionDecisionViewFilter(HIDE_DECIDED, "hideNotDecided", true),
      HIDE_NOT_DECIDED,
      "turning Hide not decided on turns Hide decided off",
    );
    assert.deepEqual(setDeductionDecisionViewFilter(HIDE_NOT_DECIDED, "hideDecided", true), HIDE_DECIDED);
    assert.deepEqual(setDeductionDecisionViewFilter(HIDE_DECIDED, "hideDecided", false), DEDUCTION_DECISION_VIEW_FILTERS_OFF);
    assert.deepEqual(HIDE_DECIDED, { hideDecided: true, hideNotDecided: false }, "the toggles handed in are never changed");
    assert.deepEqual(
      parseDeductionDecisionViewFilters(new URLSearchParams("hideDecided=1&hideNotDecided=1")),
      DEDUCTION_DECISION_VIEW_FILTERS_OFF,
      "an address naming both toggles hides nothing — a stray link can never blank the tab",
    );
  }

  // ── starts OFF, lives in the address ─────────────────────────────────────
  {
    assert.equal(isAnyDeductionDecisionViewFilterOn(DEDUCTION_DECISION_VIEW_FILTERS_OFF), false, "both toggles start OFF");
    assert.deepEqual(parseDeductionDecisionViewFilters(null), DEDUCTION_DECISION_VIEW_FILTERS_OFF);
    assert.deepEqual(parseDeductionDecisionViewFilters(new URLSearchParams("")), DEDUCTION_DECISION_VIEW_FILTERS_OFF);
    assert.deepEqual(parseDeductionDecisionViewFilters({ hideDecided: "0", hideNotDecided: "maybe" }), DEDUCTION_DECISION_VIEW_FILTERS_OFF);
    assert.deepEqual(parseDeductionDecisionViewFilters({ hideDecided: ["1", "0"] }), HIDE_DECIDED, "a repeated parameter reads its first value");

    const written = writeDeductionDecisionViewFilters("?tab=disputes&candidate=abc", HIDE_NOT_DECIDED);
    const params = new URLSearchParams(written);
    assert.equal(params.get("hideNotDecided"), "1");
    assert.equal(params.get("hideDecided"), null, "an OFF toggle is not written");
    assert.equal(params.get("tab"), "disputes", "the page's other parameters are kept");
    assert.equal(params.get("candidate"), "abc");
    assert.deepEqual(parseDeductionDecisionViewFilters(params), HIDE_NOT_DECIDED, "the address round-trips");
    assert.equal(writeDeductionDecisionViewFilters("?hideDecided=1", DEDUCTION_DECISION_VIEW_FILTERS_OFF), "", "OFF is removed from the address");
  }

  // ── the screen: the tiles, the scope, and the totals that never narrow ───
  {
    const workspace = readFileSync(new URL("../src/components/admin/deductions-workspace.tsx", import.meta.url), "utf8");
    assert.match(workspace, />Hide decided \(\{decidedCount\}\)</, "every category tab carries a tile labelled Hide decided");
    assert.match(workspace, />Hide not decided \(\{allRows\.length - decidedCount\}\)</, "and one labelled Hide not decided");
    assert.match(workspace, /changeDecisionView\("hideDecided", next\)/);
    assert.match(workspace, /changeDecisionView\("hideNotDecided", next\)/);
    assert.match(
      workspace,
      /const filtered = decisionScope\.rows\.filter\(/,
      "the list the tab shows, ticks and bulk-decides from starts from what the toggles leave",
    );
    assert.match(
      workspace,
      /const selectableRows = canDecide \? rows\.filter\(/,
      "a tick can only land on a shown row, so a hidden deduction never rides along in a bulk decision",
    );
    assert.match(
      workspace,
      /const tabTotals = useMemo\(\(\) => summarizeTabRows\(allRows\), \[allRows\]\);/,
      "the totals by decision keep counting every deduction — a view toggle never shrinks what Approve has committed",
    );
    assert.match(workspace, /if \(notices\.length > 0\) setNoticeIds\(/, "a decision saved with a payroll notice keeps its row on screen");

    const page = readFileSync(new URL("../app/(admin)/admin/deductions/page.tsx", import.meta.url), "utf8");
    assert.match(page, /initialDecisionView=\{parseDeductionDecisionViewFilters\(params\)\}/, "the page hands the address's toggles to the workspace");
  }
}
