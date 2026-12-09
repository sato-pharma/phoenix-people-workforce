// The Deductions workspace lets a reviewer tick several candidates (or all) and decide them at once.
//
// Owner request 2026-10-09: "in /admin/deductions make me have the options to multiple select or
// select all and decide". Deciding one candidate at a time was the only way to clear a month of
// hundreds.
//
// WHAT MUST STAY TRUE. A bulk decision is the single-row decision repeated, never a second code path
// with its own rules: it posts to the existing decisions route one candidate per request, so the
// permission check, the reason requirement, a pushed line taken back and put back around the decision
// and the payroll resync all apply to every row. It must never send an amount (the server derives it)
// or days (a reviewer's saved day selection is not blanked), and it must confirm before it writes.
// A PUSHED row CAN be ticked (owner, 2026-12-09: "Yes, directly" — tests/deductions-decide-pushed.test.ts);
// a row charged to the leave balance cannot.

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  canBulkTakeFromLeaveBalance,
  planBulkLeaveBalanceCharge,
  type BulkLeaveBalancePreview,
} from "../src/lib/deductions/leave-balance-bulk.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const WORKSPACE = "src/components/admin/deductions-workspace.tsx";

export function runDeductionsBulkDecideTests() {
  const source = readFileSync(path.join(ROOT, WORKSPACE), "utf8");

  const barStart = source.indexOf("function BulkDecideBar(");
  const barEnd = source.indexOf("function eligibleForPush(");
  assert.ok(barStart > 0 && barEnd > barStart, `${WORKSPACE}: BulkDecideBar is gone — the multi-select decision no longer exists.`);
  const bar = source.slice(barStart, barEnd);

  assert.ok(
    bar.includes('"/api/admin/deductions/decisions"'),
    `${WORKSPACE}: the bulk bar no longer posts to the single-decision route, so it would need rules of its own.`,
  );
  // The DECISION request — the bar also sends the leave-balance charge (below), with a body of its own.
  const decide = bar.slice(bar.indexOf('"/api/admin/deductions/decisions"'));
  const body = /body:\s*JSON\.stringify\(\{([^}]*)\}\)/.exec(decide);
  assert.ok(body, `${WORKSPACE}: could not find the bulk request body.`);
  assert.ok(
    /candidateId:\s*row\.id/.test(body[1]) && /decisionStatus:\s*status/.test(body[1]),
    `${WORKSPACE}: the bulk request must carry one candidateId and the chosen decisionStatus.`,
  );
  assert.ok(
    !/appliedValue|appliedDates|appliedAmount/.test(body[1]),
    `${WORKSPACE}: the bulk request sends a figure or days. recordDecision leaves an absent field as it is; sending one would blank a reviewer's saved day selection or set an amount.`,
  );
  assert.ok(
    /pendingStatus/.test(bar) && /Confirm/.test(bar),
    `${WORKSPACE}: the bulk bar writes without a confirmation step. A decision over many rows moves payroll, so it must say how many and how much first.`,
  );
  assert.ok(
    /succeeded\.push/.test(bar) && /onFinished\(succeeded\)/.test(bar),
    `${WORKSPACE}: only the rows that succeeded may be un-ticked, so a failed row stays selected for a retry.`,
  );

  const tabStart = source.indexOf("function CategoryTab(");
  const tab = source.slice(tabStart, source.indexOf("function PublicationPanel(", tabStart));
  // A pushed row is selectable since 2026-12-09 (the decisions route takes its line back and puts it
  // back around the decision). Excluding it again greys out the tick box he asked about.
  assert.ok(
    !/selectableRows\s*=\s*canDecide \? rows\.filter\(\(row\) =>[^)]*!row\.pushedLineId/.test(tab),
    `${WORKSPACE}: a pushed row cannot be ticked again. The owner decides a pushed day directly (2026-12-09); the server handles its line.`,
  );
  assert.ok(
    /selectableRows\s*=\s*canDecide \? rows\.filter\(\(row\) =>[^)]*!row\.leaveBalanceCharge/.test(tab),
    `${WORKSPACE}: a row already charged to the employee's annual leave balance is selectable again. recordDecision refuses it until "Return to salary" is pressed, so a bulk decide over it fails the whole tick.`,
  );
  assert.ok(
    /Select all \(/.test(tab) && /Select pending only/.test(tab),
    `${WORKSPACE}: the select-all controls are gone from the category tab.`,
  );
  assert.ok(
    /<TableRowDetail colSpan=\{canDecide \? 7 : 6\}/.test(tab),
    `${WORKSPACE}: the day editor is no longer a TableRowDetail spanning every column of the table (7 with the checkbox and Action merged into Status, 6 without).`,
  );
  assert.ok(
    (tab.match(/type="checkbox"/g) ?? []).length >= 4,
    `${WORKSPACE}: a row checkbox is missing from the table, the mobile card, the header or the toolbar.`,
  );

  // ── "DEDUCT FROM LEAVE BALANCE" ON THE TICKED ROWS (owner, 2026-12-09: "make me able to multiple
  // select and dedct from leave balanvce"). The single button pressed once per ticked row — the same
  // route, one deduction per request — so nothing about a charge gets a second set of rules.
  {
    const leave = bar.slice(bar.indexOf("async function applyLeave("), bar.indexOf("const leavePlanReady"));
    assert.ok(leave.length > 0, `${WORKSPACE}: the bulk leave-balance save is gone.`);
    assert.ok(
      /fetchJson(?:<[^>]*>)?\("\/api\/admin\/deductions\/leave-balance"/.test(leave) &&
        /body:\s*JSON\.stringify\(\{ candidateId, action: "charge", comment \}\)/.test(leave),
      `${WORKSPACE}: the bulk charge must post to the single button's own route, one deduction per request.`,
    );
    assert.ok(
      /const comment = reason\.trim\(\);\s*if \(!comment\) \{/.test(leave),
      `${WORKSPACE}: the comment is what each employee reads — a bulk charge must not be sent without one.`,
    );
    assert.ok(
      /for \(const candidateId of queue\) \{/.test(leave),
      `${WORKSPACE}: one employee's rows must be saved one after another. Each charge re-reads the balance and the database refuses a save whose figures moved, so two of one person's rows saved side by side refuse each other.`,
    );
    assert.ok(
      /succeeded\.push\(candidateId\)/.test(leave) && /onFinished\(succeeded\)/.test(leave) && /onReload\(\)/.test(leave),
      `${WORKSPACE}: only the rows that were charged are un-ticked, and the tab is re-read so they show their leave-balance badge.`,
    );
    // 🔴 A charge clears the row for payroll. When that month's sheet is already confirmed the salary
    // figure stays on it and the server answers with a sentence saying so; a batch that drops it takes
    // the day from leave AND from salary, many rows per press, with nothing said.
    assert.ok(
      /const notices = decisionNotices\(payload\.decision\);\s*if \(notices\.length > 0\) \{\s*noticed\.push\(/.test(leave) &&
        /noticeLines: noticed/.test(leave) &&
        bar.includes("(summary.noticeLines ?? []).map("),
      `${WORKSPACE}: a bulk leave-balance charge must read each save's payroll notices and say them by name.`,
    );
    assert.ok(
      bar.includes("const leaveRows = selectedRows.filter(canBulkTakeFromLeaveBalance);") &&
        bar.includes("{leaveRows.length > 0 ? ("),
      `${WORKSPACE}: the bulk button must be offered only when a ticked row can take it.`,
    );
    assert.ok(
      bar.includes("leaveState.key === leaveKey") && bar.includes("Confirm — deduct from leave"),
      `${WORKSPACE}: the bulk charge must confirm first, on the plan read for the rows that are ticked NOW.`,
    );
    assert.ok(
      bar.includes("will go below zero"),
      `${WORKSPACE}: the confirmation must say which balances go below zero before anything is saved.`,
    );

    // WHICH ROWS. The single button's rule, and the two states its own route refuses.
    const row = { id: "c1", category: "crm", unit: "days", pushedLineId: null, leaveBalanceCharge: null };
    assert.equal(canBulkTakeFromLeaveBalance(row), true);
    assert.equal(canBulkTakeFromLeaveBalance({ ...row, category: "unpaid_vacation" }), true);
    assert.equal(canBulkTakeFromLeaveBalance({ ...row, category: "fingerprint" }), false, "only the four leave-balance kinds");
    assert.equal(canBulkTakeFromLeaveBalance({ ...row, unit: "egp" }), false, "only a deduction counted in days");
    assert.equal(canBulkTakeFromLeaveBalance({ ...row, pushedLineId: "line-1" }), false, "a released deduction is withdrawn first");
    assert.equal(canBulkTakeFromLeaveBalance({ ...row, leaveBalanceCharge: { days: 1 } }), false, "a charged row is not charged twice");

    // THE PLAN. One line per employee, with the balance carried ACROSS that person's rows.
    const preview = (over: Partial<BulkLeaveBalancePreview> & Pick<BulkLeaveBalancePreview, "candidateId">): BulkLeaveBalancePreview => ({
      employeeHrId: "MR-1",
      employeeName: "Rep One",
      chargeDays: 1,
      availableDays: 1.25,
      periodStart: "2026-08-02",
      refusal: null,
      alreadyCleared: false,
      withinFirstSixMonths: false,
      employeeHasLeft: false,
      ...over,
    });
    const plan = planBulkLeaveBalanceCharge([
      preview({ candidateId: "a" }),
      preview({ candidateId: "b", employeeHrId: "mr-1", alreadyCleared: true }),
      preview({ candidateId: "c", chargeDays: 0.5, withinFirstSixMonths: true }),
      preview({ candidateId: "d", employeeHrId: "MR-2", employeeName: "Rep Two", availableDays: 5, employeeHasLeft: true }),
      preview({ candidateId: "e", employeeHrId: "MR-3", employeeName: "Rep Three", refusal: "The employee's hire date is not on file." }),
      preview({ candidateId: "f", employeeHrId: "MR-4", employeeName: "Rep Four", chargeDays: 0 }),
    ]);
    assert.equal(plan.lines.length, 2, "three rows for one person are ONE line, matched whatever the HR id's case");
    const one = plan.lines.find((line) => line.employeeName === "Rep One");
    assert.deepEqual(one?.candidateIds, ["a", "b", "c"]);
    assert.equal(one?.chargeDays, 2.5);
    assert.equal(one?.balanceBeforeDays, 1.25);
    assert.equal(
      one?.balanceAfterDays,
      -1.25,
      "each row's own preview says 0.25 left — the line must carry the balance across all three rows",
    );
    assert.equal(one?.overdrawnDays, 1.25);
    assert.equal(one?.withinFirstSixMonths, true);
    const two = plan.lines.find((line) => line.employeeName === "Rep Two");
    assert.equal(two?.balanceAfterDays, 4);
    assert.equal(two?.overdrawnDays, 0);
    assert.equal(two?.employeeHasLeft, true);
    assert.equal(plan.belowZeroLines, 1);
    assert.equal(plan.alreadyClearedRows, 1);
    assert.equal(plan.totalRows, 4);
    assert.equal(plan.totalDays, 3.5);
    assert.deepEqual(
      plan.refused.map((entry) => entry.candidateId),
      ["e", "f"],
      "a row the server would refuse, or one with no days, is named and NOT sent",
    );
    assert.deepEqual(
      plan.queues,
      [["a", "b", "c"], ["d"]],
      "one queue per employee, in the order shown — never two of one person's rows side by side",
    );

    // Two balance periods of one person are two lines (each has its own balance) but still ONE queue.
    const split = planBulkLeaveBalanceCharge([
      preview({ candidateId: "x", periodStart: "2025-08-02", availableDays: 3 }),
      preview({ candidateId: "y", periodStart: "2026-08-02", availableDays: 0 }),
    ]);
    assert.equal(split.lines.length, 2);
    assert.deepEqual(split.queues, [["x", "y"]]);
    assert.equal(split.belowZeroLines, 1);

    // An unknown balance promises nothing about the balance, and is still sent.
    const unknown = planBulkLeaveBalanceCharge([preview({ candidateId: "z", availableDays: null })]);
    assert.equal(unknown.lines[0]?.balanceAfterDays, null);
    assert.equal(unknown.belowZeroLines, 0);
    assert.deepEqual(unknown.queues, [["z"]]);
  }
}
