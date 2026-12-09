// A PUSHED deduction is decided directly, and a deduction is pushed only once it is approved.
//
// Owner, 2026-12-09. He had pushed four November no-field-work days and then found the rows would take
// no decision: no tick box, no Edit days, no Decide — "i cannot decide why ?". Two answers followed.
//
//   "Yes, directly"      — a pushed day is approved or cancelled from the row, without Withdraw first.
//   "No, approve first"  — Push is offered, and accepted, only for a deduction "Approved for Payroll".
//
// WHAT MUST STAY TRUE.
//   1. The lock itself does not move: recordDecision and the database still refuse a locked candidate.
//      decideDeduction does, in order, what he did by hand — line off, decision, line back on.
//   2. The line goes back ONLY for an approval, and with NO second notice to the employee.
//   3. A stale screen is refused BEFORE the line is touched; a decision that fails after it came off
//      tells the caller where the line stands, so the row never shows a line that is gone.
//   4. The four days were pushed while Pending because `crm` is mandatory-unless-cleared for the month
//      publish. That rule (isEligibleForPublish) is untouched; the per-line Push asks the narrower one.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { isEligibleForPublish, isEligibleForPush } from "../src/lib/deductions/calculations.ts";
import {
  decideDeduction,
  NOT_APPROVED_SO_NOT_PUSHED,
  PushedDecisionError,
  type DecideDeductionDeps,
} from "../src/lib/deductions/decide-pushed.ts";
import { SILENT_PUSH } from "../src/lib/deductions/push.ts";
import { STALE_DECISION_CONFLICT } from "../src/lib/deductions/service.ts";
import type { DeductionsDecisionStatus } from "../src/lib/deductions/types.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const SUPER_ADMIN = { role: "Super Admin", hrId: "B-10", loginId: null } as const;
const REVISION = "2026-12-08T20:51:31.000Z";

type World = {
  calls: string[];
  lineId: string | null;
  status: DeductionsDecisionStatus;
  deps: DecideDeductionDeps;
};

/**
 * A stand-in for the database that keeps the two real refusals: a decision on a LOCKED candidate is
 * refused (the trigger), and a push of a deduction that is not approved is refused (reasonNotPushable).
 * So an implementation that skips the withdraw, or puts back a line it should not, fails here the way
 * it would on production.
 */
function world(options: {
  pushed?: boolean;
  status?: DeductionsDecisionStatus;
  decideFails?: string;
  pushFails?: string;
  withdrawRefuses?: string;
}): World {
  const w: World = {
    calls: [],
    lineId: options.pushed === false ? null : "line-1",
    status: options.status ?? "Pending",
    deps: null as unknown as DecideDeductionDeps,
  };
  w.deps = {
    loadPushedState: async () => {
      w.calls.push("load");
      return { decisionUpdatedAt: REVISION, lineId: w.lineId, monthKey: w.lineId ? "2026-11" : null };
    },
    withdrawDeduction: async ({ lineId }) => {
      w.calls.push(`withdraw:${lineId}`);
      if (options.withdrawRefuses) return { ok: false, reason: options.withdrawRefuses };
      w.lineId = null;
      return { ok: true };
    },
    recordDecision: async (input) => {
      w.calls.push(`decide:${input.decisionStatus}`);
      if (w.lineId) throw new Error("Conflict: this candidate is locked by a publication — it can no longer be decided directly.");
      if (options.decideFails) throw new Error(options.decideFails);
      w.status = input.decisionStatus;
      return { decisionStatus: input.decisionStatus, payrollNotices: [] } as unknown as Awaited<ReturnType<DecideDeductionDeps["recordDecision"]>>;
    },
    pushDeduction: async (input) => {
      w.calls.push(`push:${input.monthKey}:${input.deps === SILENT_PUSH ? "silent" : "NOTIFIES"}`);
      if (w.status !== "Approved for Payroll") throw new Error("Validation: this deduction is not approved for payroll.");
      if (options.pushFails) throw new Error(options.pushFails);
      w.lineId = "line-2";
      return { lineId: "line-2" };
    },
  };
  return w;
}

const decide = (w: World, decisionStatus: DeductionsDecisionStatus, extra: { expectedUpdatedAt?: string | null; actor?: typeof SUPER_ADMIN | { role: string; hrId: string; loginId: null } } = {}) =>
  decideDeduction(
    {
      actor: (extra.actor ?? SUPER_ADMIN) as typeof SUPER_ADMIN,
      candidateId: "cand-1",
      decisionReason: "",
      decisionStatus,
      ...("expectedUpdatedAt" in extra ? { expectedUpdatedAt: extra.expectedUpdatedAt } : {}),
    },
    w.deps,
  );

async function thrown(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a refusal, and the call succeeded");
}

export async function runDeductionsDecidePushedTests(): Promise<void> {
  // ---------------------------------------------------------------------------
  // 1. A deduction that is NOT pushed is decided exactly as before: one state read, one decision,
  //    no line touched — and the answer says nothing about a push state that did not move.
  // ---------------------------------------------------------------------------
  {
    const w = world({ pushed: false });
    const result = await decide(w, "Approved for Payroll");
    assert.deepEqual(w.calls, ["load", "decide:Approved for Payroll"], "an unpushed deduction is recordDecision and nothing else");
    assert.ok(!("pushedLineId" in result), "an unpushed deduction's answer carries no pushedLineId — the screen leaves its push state alone");
  }

  // ---------------------------------------------------------------------------
  // 2. "Yes, directly": APPROVING a pushed day takes the line back, saves the decision and puts the
  //    line back — in that order, silently, on the month the line was on.
  // ---------------------------------------------------------------------------
  {
    const w = world({ status: "Pending" });
    const result = await decide(w, "Approved for Payroll", { expectedUpdatedAt: REVISION });
    assert.deepEqual(
      w.calls,
      ["load", "withdraw:line-1", "decide:Approved for Payroll", "push:2026-11:silent"],
      "a pushed day is approved by: line off, decision saved, line back on with NO second notice to the employee",
    );
    assert.equal(result.decisionStatus, "Approved for Payroll");
    assert.equal(result.pushedLineId, "line-2", "the answer names the line the deduction is on now, so the row keeps its Pushed badge and its Withdraw");
    assert.equal(result.pushNotice, null, "nothing to tell the reviewer when the line went back");
  }

  // ---------------------------------------------------------------------------
  // 3. Any decision that is NOT an approval leaves the line off — only an approved deduction is pushed.
  // ---------------------------------------------------------------------------
  for (const status of ["Do Not Take Action", "Pending", "Needs Follow-up"] as const) {
    const w = world({ status: "Approved for Payroll" });
    const result = await decide(w, status);
    assert.deepEqual(w.calls, ["load", "withdraw:line-1", `decide:${status}`], `"${status}" on a pushed day takes the line back and does NOT put it on again`);
    assert.equal(result.pushedLineId, null, `"${status}": the answer says the deduction is no longer pushed`);
    assert.equal(result.pushNotice, NOT_APPROVED_SO_NOT_PUSHED, `"${status}": the reviewer is told the line came off, never left to find the badge gone`);
    assert.equal(w.lineId, null);
  }

  // ---------------------------------------------------------------------------
  // 4. A stale screen is refused BEFORE the line is touched. Refused after, the employee's portal
  //    would lose a line for a decision that was never saved.
  // ---------------------------------------------------------------------------
  {
    const w = world({ status: "Approved for Payroll" });
    const error = await thrown(decide(w, "Do Not Take Action", { expectedUpdatedAt: "2026-12-01T00:00:00.000Z" }));
    assert.equal((error as Error).message, STALE_DECISION_CONFLICT, "a revision the row no longer carries is the same conflict recordDecision raises");
    assert.deepEqual(w.calls, ["load"], "the stale revision is refused before the withdraw — the line is still on");
    assert.equal(w.lineId, "line-1");

    // The same instant written two ways is not stale (Postgres answers +00:00, the browser sent Z).
    const same = world({ status: "Pending" });
    await decide(same, "Approved for Payroll", { expectedUpdatedAt: "2026-12-08T20:51:31+00:00" });
    assert.equal(same.calls.length, 4, "one instant in two spellings is the same revision");

    // The screen saw NO decision row and one exists: stale.
    const none = world({ status: "Pending" });
    const noneError = await thrown(decide(none, "Approved for Payroll", { expectedUpdatedAt: null }));
    assert.equal((noneError as Error).message, STALE_DECISION_CONFLICT, "a screen that saw no decision is stale once one exists");
    assert.deepEqual(none.calls, ["load"]);
  }

  // ---------------------------------------------------------------------------
  // 5. The decision FAILS after the line came off. An approved deduction gets its line back; either
  //    way the refusal carries where the line stands and the ORIGINAL error (the route maps its prefix).
  // ---------------------------------------------------------------------------
  {
    const approved = world({ decideFails: "Validation: the day value is above what was detected.", status: "Approved for Payroll" });
    const error = await thrown(decide(approved, "Do Not Take Action"));
    assert.ok(error instanceof PushedDecisionError, "a decision that fails after the withdraw is a PushedDecisionError, never a bare throw");
    assert.equal((error.original as Error).message, "Validation: the day value is above what was detected.", "the original refusal is kept whole");
    assert.equal(error.pushedLineId, "line-2", "nothing was decided, so the still-approved deduction is pushed again");
    assert.match(error.aftermath, /still pushed/);
    assert.deepEqual(approved.calls, ["load", "withdraw:line-1", "decide:Do Not Take Action", "push:2026-11:silent"], "the put-back is silent too");

    // A deduction pushed while still undecided (the four November days) cannot go back: say so.
    const undecided = world({ decideFails: "Validation: the day value is above what was detected.", status: "Pending" });
    const second = await thrown(decide(undecided, "Approved for Payroll"));
    assert.ok(second instanceof PushedDecisionError);
    assert.equal(second.pushedLineId, null, "an undecided deduction is not put back — the refusal says it is no longer pushed");
    assert.match(second.aftermath, /no longer pushed/);
  }

  // ---------------------------------------------------------------------------
  // 6. The decision is SAVED and the line cannot go back (a day overlap, a race): the decision stands
  //    and the reviewer is told to press Push — never a thrown error over money that was decided.
  // ---------------------------------------------------------------------------
  {
    const w = world({ pushFails: "Conflict: this day is already deducted for this employee.", status: "Pending" });
    const result = await decide(w, "Approved for Payroll");
    assert.equal(result.decisionStatus, "Approved for Payroll", "the decision is saved");
    assert.equal(result.pushedLineId, null);
    assert.match(result.pushNotice ?? "", /decision is saved, but the deduction could not be pushed again: this day is already deducted/, "the reason is given without its Conflict: prefix");
  }

  // ---------------------------------------------------------------------------
  // 7. A line that will not come off stops everything; nothing is decided behind a live line.
  // ---------------------------------------------------------------------------
  {
    const w = world({ withdrawRefuses: "line_not_active" });
    const error = await thrown(decide(w, "Do Not Take Action"));
    assert.match((error as Error).message, /^Conflict: this deduction's pushed line could not be taken back \(line_not_active\)/);
    assert.deepEqual(w.calls, ["load", "withdraw:line-1"], "no decision is attempted while the line is still on");
  }

  // ---------------------------------------------------------------------------
  // 8. Super Admin only, before anything is read.
  // ---------------------------------------------------------------------------
  {
    const w = world({});
    const error = await thrown(decide(w, "Approved for Payroll", { actor: { role: "CEO", hrId: "AA", loginId: null } }));
    assert.match((error as Error).message, /^Forbidden: only Super Admin/);
    assert.deepEqual(w.calls, [], "a non-Super-Admin is refused before the state is even read");
  }

  // ---------------------------------------------------------------------------
  // 9. "No, approve first". The per-line Push accepts ONLY an approved deduction, whatever its
  //    category; the month publish keeps its own, wider rule for a mandatory-unless-cleared category.
  // ---------------------------------------------------------------------------
  {
    const row = (category: "crm" | "fingerprint" | "loan", decisionStatus: DeductionsDecisionStatus | null) => ({
      category,
      decision: decisionStatus ? { decisionStatus } : null,
      sourceSystem: "test",
    });
    assert.equal(isEligibleForPublish(row("crm", "Pending")), true, "the month publish still carries an undecided no-field-work day — that rule is not this change's");
    assert.equal(isEligibleForPush(row("crm", "Pending")), false, "an undecided no-field-work day is NOT pushable: this is how four November days were announced while Pending");
    assert.equal(isEligibleForPush(row("crm", null)), false, "no decision row at all is Pending");
    assert.equal(isEligibleForPush(row("crm", "Needs Follow-up")), false);
    assert.equal(isEligibleForPush(row("crm", "Disputed")), false);
    assert.equal(isEligibleForPush(row("crm", "Do Not Take Action")), false);
    assert.equal(isEligibleForPush(row("crm", "Approved for Payroll")), true, "an approved day is pushable");
    assert.equal(isEligibleForPush(row("fingerprint", "Approved for Payroll")), true);
    assert.equal(isEligibleForPush(row("loan", "Pending")), false);
  }

  // ---------------------------------------------------------------------------
  // 10. The silent push really sends nothing: its notifier answers "skipped" without a send.
  // ---------------------------------------------------------------------------
  {
    const notify = SILENT_PUSH.notify;
    assert.ok(notify, "SILENT_PUSH must carry a notifier, or pushDeduction falls back to the real one");
    const sent = await notify({ actorHrId: "B-10", line: {} as never, send: async () => assert.fail("a silent push sent a notice") });
    assert.deepEqual(sent, { ccHrIds: [], employeeNotified: false, status: "skipped" });
  }

  // ---------------------------------------------------------------------------
  // 11. The wiring. The server door, the route and the screen each ask the one rule.
  // ---------------------------------------------------------------------------
  {
    const push = read("src/lib/deductions/push.ts");
    const pushable = push.slice(push.indexOf("function reasonNotPushable("), push.indexOf("export async function pushForEmployee("));
    assert.ok(pushable.length > 0, "src/lib/deductions/push.ts: reasonNotPushable is gone — the push gate has moved");
    assert.match(pushable, /if \(!isEligibleForPush\(candidate\)\)/, "the server refuses a push of a deduction that is not approved");
    assert.doesNotMatch(pushable, /isEligibleForPublish/, "the push gate must not fall back to the month-publish rule, which passes an undecided no-field-work day");

    const route = read("app/api/admin/deductions/decisions/route.ts");
    assert.match(route, /await decideDeduction\(\{/, "the decisions route goes through decideDeduction, so a pushed row can be decided");
    assert.doesNotMatch(route, /\brecordDecision\(/, "the decisions route must not call recordDecision directly — a pushed row would be refused as locked again");
    assert.match(route, /pushedLineId: error\.pushedLineId/, "a decision refused after the line came off answers where the line stands");

    const workspace = read("src/components/admin/deductions-workspace.tsx");
    assert.match(
      workspace,
      /function eligibleForPush\(row: CandidateApiRow\): boolean \{\s*return isEligibleForPush\(row\);\s*\}/,
      "the screen offers Push on the server's own rule, never a copy of it",
    );
    const tab = workspace.slice(workspace.indexOf("function CategoryTab("), workspace.indexOf("function PublicationPanel("));
    assert.match(
      tab,
      /selectableRows = canDecide \? rows\.filter\(\(row\) => !row\.leaveBalanceCharge\) : \[\]/,
      "a pushed row can be ticked and decided in bulk; only a leave-balance charge cannot",
    );
    assert.doesNotMatch(tab, /disabled=\{Boolean\(row\.pushedLineId\)\}/, "a pushed row's tick box is greyed out again");
    assert.match(
      tab,
      /\{canDecide && !row\.leaveBalanceCharge \? \(\s*<CandidateDecideRow /,
      "the phone card hides Decide on a pushed row again — only a leave-balance charge hides it",
    );
    assert.match(
      tab,
      /\{canDecide && !row\.leaveBalanceCharge && editingId === row\.id \? \(/,
      "the phone card hides the day editor on a pushed row again",
    );
    assert.doesNotMatch(tab, /\{row\.pushedLineId \? null : row\.leaveBalanceCharge \?/, "Edit days and Decide are hidden on a pushed row again (the desktop table)");
    assert.doesNotMatch(
      tab,
      /!row\.pushedLineId[^\n]*\n\s*<(?:CandidateDecideRow|DeductionDaysEditor|button)\b/,
      "a decide control is behind `!row.pushedLineId` again — a pushed day is decided directly",
    );
    assert.equal(
      (tab.match(/onPushState=\{handlePushChange\}/g) ?? []).length,
      5,
      "every decide surface (the bulk bar, and the Decide row and the day editor on the table and on the phone card) reports a pushed line's state after a refusal",
    );
    assert.match(
      workspace,
      /"pushedLineId" in saved \? \{ pushedLineId: saved\.pushedLineId \?\? null \} : \{\}/,
      "a saved decision moves the row's Pushed badge only when the answer says where the line is",
    );
  }
}
