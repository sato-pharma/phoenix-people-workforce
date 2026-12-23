import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { planDailyDisputeRefund, type HeldMonthCandidate } from "../src/lib/dispute-center/daily-refund.ts";
import { monthKeyLabel, type PayrollMonthState } from "../src/lib/dispute-center/payroll-month.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * AN ACCEPTED DAILY-LINE DISPUTE ON A PAID MONTH IS GIVEN BACK IN THE NEXT PART 2.
 *
 * Owner, 2026-12-06: "when i approve a dispute for a historical already paid deduction … from oct or
 * sep … it is to be added in the second part of the upcoming payroll". The monthly and weekly-review
 * disputes already did that (tests/dispute-center-refunds.test.ts); an accepted dispute on a released
 * DAILY line only printed "clear it in the Deductions module", so money already taken stayed taken.
 * He chose "Refund in next Part 2" for those too.
 *
 * The refund is what payroll CHARGED for the disputed days on the month deduction holding them — its
 * decision, never the released line — and only where that month's payroll is final.
 */

const PAID = new Map<string, PayrollMonthState>([["2026-10", "paid"], ["2026-09", "paid"], ["2026-11", "open"]]);

function candidate(overrides: Partial<HeldMonthCandidate>): HeldMonthCandidate {
  return {
    category: "unpaid_vacation",
    dates: ["2026-10-05"],
    decision: { applied_amount: null, applied_dates: null, applied_value: null, decision_status: "Approved for Payroll" },
    estimated_amount: 500,
    id: "cand-1",
    month_key: "2026-10",
    raw_value: 1,
    unit: "days",
    ...overrides,
  };
}

function plan(disputedDates: string[], candidates: HeldMonthCandidate[], monthStates = PAID) {
  return planDailyDisputeRefund({ candidates, disputedDates, monthLabel: monthKeyLabel, monthStates });
}

export async function runDailyDisputeRefundTests() {
  // A paid October day, approved and charged in full: all of it comes back, from October.
  const whole = plan(["2026-10-05"], [candidate({})]);
  assert.equal(whole.owed, 500, "the whole charged day is owed back");
  assert.equal(whole.sourceMonthKey, "2026-10", "named as an October deduction");
  assert.equal(whole.candidateId, "cand-1");
  assert.deepEqual(whole.byHand, []);

  // A month still open owes nothing here: the normal resync moves that money, never a refund.
  const open = plan(["2026-11-03"], [candidate({ dates: ["2026-11-03"], month_key: "2026-11" })]);
  assert.equal(open.owed, 0, "an open month is not refunded");
  assert.deepEqual(open.paidMonths, [], "an open month is not a paid month");

  // Only a charge counts: Pending and Do Not Take Action were never paid.
  for (const status of ["Pending", "Do Not Take Action"]) {
    const uncharged = plan(
      ["2026-10-05"],
      [candidate({ decision: { applied_amount: null, applied_dates: null, applied_value: null, decision_status: status } })],
    );
    assert.equal(uncharged.owed, 0, `${status} charged nothing, so nothing is owed`);
    assert.deepEqual(uncharged.paidMonths, ["2026-10"], "the month is still known to be paid");
  }

  // One disputed day of a three-day row: its share, priced from what the decision charged.
  const share = plan(
    ["2026-10-06"],
    [candidate({ dates: ["2026-10-05", "2026-10-06", "2026-10-07"], estimated_amount: 900, raw_value: 3 })],
  );
  assert.equal(share.owed, 300, "one of three equal days is a third of the charge");

  // A CRM row is priced by WEIGHT: a Thursday is half a day (scaleDeductionAmountToKeptDates).
  // Mon 19 + Thu 22 October = 1.5 days = 725.81; disputing the Thursday gives back its half-day share.
  const crm = plan(
    ["2026-10-22"],
    [candidate({ category: "crm", dates: ["2026-10-19", "2026-10-22"], estimated_amount: 725.81, raw_value: 2 })],
  );
  assert.equal(crm.owed, 241.94, "a Thursday is refunded as the half day it was charged as");

  // A day the reviewer had already narrowed OUT of the charge was never paid.
  const narrowed = plan(
    ["2026-10-07"],
    [
      candidate({
        dates: ["2026-10-05", "2026-10-06", "2026-10-07"],
        decision: { applied_amount: 600, applied_dates: ["2026-10-05", "2026-10-06"], applied_value: 2, decision_status: "Approved for Payroll" },
        estimated_amount: 900,
        raw_value: 3,
      }),
    ],
  );
  assert.equal(narrowed.owed, 0, "a day not in the charged dates is not refunded");

  // NULL and [] are opposite things. A decision whose days were CLEARED but that still charges a
  // typed amount lists no charged day, so the detected days are never read as charged: no share of
  // the 500 is guessed for the disputed day (an emptiness test gave back 166.67, a third of it), and
  // the reviewer is told to settle it by hand.
  const cleared = plan(
    ["2026-10-06"],
    [
      candidate({
        dates: ["2026-10-05", "2026-10-06", "2026-10-07"],
        decision: { applied_amount: 500, applied_dates: [], applied_value: 3, decision_status: "Approved for Payroll" },
        estimated_amount: 900,
        raw_value: 3,
      }),
    ],
  );
  assert.equal(cleared.owed, 0, "a cleared day selection is not read as the full detected days");
  assert.equal(cleared.byHand.length, 1, "money charged with no day listed is settled by hand");
  assert.match(cleared.byHand[0]!, /500\.00 EGP/, "and the sentence names what the decision charged");
  assert.match(cleared.byHand[0]!, /lists no day/, "and says no day is listed");
  assert.doesNotMatch(cleared.byHand[0]!, /with others/, "never that it holds the disputed days with others");

  // A share that cannot be priced honestly is never guessed — it is handed back by hand.
  const amountUnit = plan(
    ["2026-10-05"],
    [candidate({ category: "fingerprint", dates: ["2026-10-05", "2026-10-06"], estimated_amount: 120, raw_value: 120, unit: "amount" })],
  );
  assert.equal(amountUnit.owed, 0, "an amount row partly disputed is not split by a guess");
  assert.equal(amountUnit.byHand.length, 1, "and the reviewer is told to settle it by hand");
  assert.match(amountUnit.byHand[0]!, /Part 2 → Other additions/);

  // Charges in two paid months: a refund names one month, so it is not labelled with the wrong one.
  const twoMonths = plan(
    ["2026-09-30", "2026-10-01"],
    [
      candidate({ dates: ["2026-09-30"], id: "sep", month_key: "2026-09" }),
      candidate({ dates: ["2026-10-01"], id: "oct" }),
    ],
  );
  assert.equal(twoMonths.owed, 0, "two source months are not merged into one refund row");
  assert.equal(twoMonths.byHand.length, 1);
  assert.match(twoMonths.byHand[0]!, /September 2026 and October 2026/);
  assert.match(twoMonths.byHand[0]!, /1000\.00 EGP/);

  // The wiring: planned before any write, refunded as kind "daily", and the table accepts it.
  const daily = stripComments(readFileSync("src/lib/dispute-center/daily.ts", "utf8"));
  const decide = daily.slice(daily.indexOf("export async function decideDailyDispute"));
  assert.ok(decide.indexOf("planRefundForAccept(row)") > 0, "accept plans the refund");
  assert.ok(
    decide.indexOf("planRefundForAccept(row)") < decide.indexOf("withdrawDailyLine("),
    "the refund is planned BEFORE the first write, so a failed read stops the decision",
  );
  assert.match(decide, /recommendDisputeRefund\(\{[\s\S]*?kind: "daily"/, "the refund is recorded on the daily case");
  assert.match(decide, /cancelLiveRefund\(\{[\s\S]*?kind: "daily"/, "a reject cancels an earlier accept's refund");
  assert.match(decide, /refundSentence/, "the reviewer is told where the money goes back");

  const migration = readFileSync("supabase/migrations/20261206050831_dispute_refunds_learn_daily.sql", "utf8");
  assert.match(migration, /dispute_refunds_kind_check[\s\S]*'daily'::text/, "the refunds table accepts a daily case");
}
