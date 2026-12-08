import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { withStandIn, writesTo, type StandIn, type Tables } from "./support/postgrest-transaction-stand-in.ts";

import { buildDeductionBuckets, isConfirmedForPayroll } from "../src/lib/automated-payroll/deductions-source.ts";
import { DEDUCTIONS_CATEGORY_CONFIG, isEligibleForPublish } from "../src/lib/deductions/calculations.ts";
import { DEDUCTION_COLLECTORS } from "../src/lib/deductions/collect.ts";
import {
  FIELD_DAY_REVIEW_KINDS,
  FIELD_DAY_REVIEW_PM_VISIT_FLOOR,
  fieldDayReviewKindLabel,
  fieldDayReviewReason,
  fieldDayWeekday,
  flaggedDayApprovalRefusal,
  judgeFieldDayReview,
  rejectedLeaveBy,
  requestKeepsDayUnflagged,
  type FieldDayReviewDay,
} from "../src/lib/deductions/field-day-review.ts";
import { provenDayIsJudgedByHalves } from "../src/lib/deductions/half-day-rule.ts";
import { mapPortalLedgerRow, portalLedgerHidesRow } from "../src/lib/deductions/portal.ts";
import { recordDecision, resolveDecisionCharge, summarizeEmployeeMonthCandidates } from "../src/lib/deductions/service.ts";
import { payrollCharge } from "../src/lib/dispute-center/charge.ts";
import {
  FIELD_DAY_REVIEW_DAY_STEP,
  FIELD_DAY_REVIEW_SOURCE_SYSTEM,
  awaitsReviewerDays,
  flaggedDayHiddenFromEmployee,
  isFieldDayReviewRow,
  type DeductionsCandidateWithDecision,
} from "../src/lib/deductions/types.ts";
// Loaded up front so a fire-and-forget error row written by the code under test resolves its module
// from the cache and lands inside the stand-in, never after it has been taken down.
import "../src/lib/error-monitor/service.ts";

/**
 * THE FIELD DAY REVIEW (owner, 2026-12-08, checking the module before the November Part 2 salary).
 *
 * His words: "reps admin days must be detected ... less than 3 pm visits for medical reps must be
 * detected ... managers admins days must be detected for revision", "also check reps submitting
 * meetings in non thursday", "also detect any vacation rejected by hr and the employee also took it" —
 * and, asked what a flagged day should propose: "show and make the value by example 0.25 day 0.5 day
 * entered and decided by admin and then value is auto calculated".
 *
 * So a flagged day is a QUESTION, never a charge. What is pinned here:
 *   1. which days are flagged, and — just as much — which are left alone;
 *   2. a flagged day with no day value typed costs 0.00 everywhere: it cannot be approved, a tick never
 *      stands in for a typed value, it never publishes, never reaches a payroll sheet, and the employee
 *      is never shown it;
 *   3. a typed day value prices itself from the one-day figure on the row (0.5 day = half of it);
 *   4. the connector is registered LAST and reconciles its own source and nothing else.
 */

const THURSDAY = "2026-11-05";
const SUNDAY = "2026-11-08";
const MONDAY = "2026-11-09";

function day(overrides: Partial<FieldDayReviewDay> = {}): FieldDayReviewDay {
  return {
    activities: [],
    anythingRecorded: true,
    calendarReviewOnFile: false,
    day: SUNDAY,
    provenByAnotherSource: false,
    rejectedLeave: null,
    requestOnFile: false,
    role: "rep",
    visits: null,
    ...overrides,
  };
}

const kindsOf = (input: FieldDayReviewDay) => judgeFieldDayReview(input).map((finding) => finding.kind);

function theRule(): void {
  assert.equal(fieldDayWeekday(THURSDAY), "Thursday", "the fixture days are the weekdays their names say");
  assert.equal(fieldDayWeekday(SUNDAY), "Sunday");
  assert.equal(fieldDayWeekday(MONDAY), "Monday");

  // ── Admin work: a rep's is one kind, anyone else's the other ───────────────
  {
    const rep = judgeFieldDayReview(day({ activities: [{ halfDay: false, type: "admin_work" }] }));
    assert.deepEqual(rep.map((finding) => finding.kind), ["rep_admin_day"], "a rep's Admin work day is flagged as a rep admin day");
    assert.match(rep[0].reason, /the whole day/, "the reason says how much of the day he recorded as admin work");

    const manager = judgeFieldDayReview(day({ activities: [{ halfDay: true, type: "admin_work" }], role: "manager" }));
    assert.deepEqual(manager.map((finding) => finding.kind), ["manager_admin_day"], "a manager's Admin work day is flagged for revision as its own kind");
    assert.match(manager[0].reason, /half a day/, "a half-day admin entry reads as half a day");

    const mixed = judgeFieldDayReview(
      day({ activities: [{ halfDay: true, type: "admin_work" }, { halfDay: false, type: "admin_work" }] }),
    );
    assert.match(mixed[0].reason, /the whole day/, "a whole-day entry beside a half-day one is a whole day");

    assert.deepEqual(
      kindsOf(day({ activities: [{ halfDay: false, type: "admin_work" }], day: THURSDAY })),
      ["rep_admin_day"],
      "an admin day is flagged on a Thursday too — only the meeting and the visit count look at the weekday",
    );
  }

  // ── A rep's meeting on a day that is not a Thursday ────────────────────────
  {
    const monday = judgeFieldDayReview(day({ activities: [{ halfDay: false, type: "meeting" }], day: MONDAY }));
    assert.deepEqual(monday.map((finding) => finding.kind), ["rep_meeting_not_thursday"], "a rep's meeting on a Monday is flagged");
    assert.match(monday[0].reason, /on a Monday/, "and the reason names the weekday");

    assert.deepEqual(
      kindsOf(day({ activities: [{ halfDay: false, type: "meeting" }], day: THURSDAY })),
      [],
      "Thursday is the meeting day — a rep's Thursday meeting is never flagged",
    );
    assert.deepEqual(
      kindsOf(day({ activities: [{ halfDay: false, type: "meeting" }], day: MONDAY, role: "manager" })),
      [],
      "a manager's meeting is not what he asked for — only reps are checked for a non-Thursday meeting",
    );
    const group = judgeFieldDayReview(day({ activities: [{ halfDay: true, type: "group_meeting" }], day: MONDAY }));
    assert.match(group[0].reason, /^Group meeting/, "a group meeting is named as one");
    assert.deepEqual(
      kindsOf(day({ activities: [{ halfDay: false, type: "training" }], day: MONDAY })),
      [],
      "an activity that is neither admin work nor a meeting raises nothing",
    );
  }

  // ── Fewer than three PM visits ─────────────────────────────────────────────
  {
    assert.equal(FIELD_DAY_REVIEW_PM_VISIT_FLOOR, 3, "the floor is three PM visits — his number");
    const low = judgeFieldDayReview(day({ visits: { am: 2, pharmacies: 1, pm: 2 } }));
    assert.deepEqual(low.map((finding) => finding.kind), ["rep_low_pm_visits"], "two PM visits on a visit day is flagged");
    assert.match(low[0].reason, /2 AM · 2 PM · 1 pharmacy/, "the reason carries the day's own three counts");

    assert.deepEqual(kindsOf(day({ visits: { am: 0, pharmacies: 0, pm: 3 } })), [], "three PM visits meets the floor");
    assert.deepEqual(
      kindsOf(day({ visits: { am: 0, pharmacies: 6, pm: 0 } })),
      ["rep_low_pm_visits"],
      "a pharmacy is never a PM visit — six pharmacies and no doctor in the afternoon is still flagged",
    );
    assert.deepEqual(
      kindsOf(day({ day: THURSDAY, visits: { am: 4, pharmacies: 0, pm: 0 } })),
      [],
      "Thursday is a morning-only day — its PM visits are never counted",
    );
    assert.deepEqual(
      kindsOf(day({ role: "manager", visits: { am: 0, pharmacies: 0, pm: 1 } })),
      [],
      "the visit count is a medical rep's check, never a manager's",
    );
    assert.deepEqual(
      kindsOf(day({ provenByAnotherSource: true, visits: { am: 0, pharmacies: 0, pm: 1 } })),
      [],
      "a day a trip, an accepted review request or interviews prove was worked is not asked about",
    );
    assert.deepEqual(kindsOf(day({ visits: { am: 0, pharmacies: 0, pm: 0 } })), [], "a day with no located visit of his own is not a visit day");
    assert.deepEqual(
      kindsOf(day({ contractHalf: "am_only", visits: { am: 4, pharmacies: 0, pm: 0 } })),
      [],
      "a rep contracted for mornings only owes no afternoon round — his PM visits are never counted (the Half Day rule's own exception)",
    );
    assert.deepEqual(
      kindsOf(day({ contractHalf: "pm_only", visits: { am: 0, pharmacies: 0, pm: 1 } })),
      ["rep_low_pm_visits"],
      "an afternoon-only contract still owes the afternoon round",
    );
    assert.deepEqual(kindsOf(day({ visits: null })), [], "and neither is a day with no visits at all — that is the no-activity deduction's day");
    assert.deepEqual(
      kindsOf(day({ activities: [{ halfDay: true, type: "admin_work" }], visits: { am: 1, pharmacies: 0, pm: 1 } })),
      ["rep_admin_day"],
      "a day with a day activity is asked about the activity, never about its visit count as well",
    );
  }

  // ── Rejected leave, taken anyway ───────────────────────────────────────────
  {
    const taken = judgeFieldDayReview(
      day({ anythingRecorded: false, rejectedLeave: { dayPart: "full_day", leaveType: "Sick", rejectedBy: "hr" } }),
    );
    assert.deepEqual(taken.map((finding) => finding.kind), ["rejected_leave_taken"], "a rejected request on a day nothing was recorded is flagged");
    assert.match(taken[0].reason, /rejected by HR/, "the reason says who rejected it");
    assert.match(taken[0].reason, /^Sick/, "and which leave it was");

    assert.deepEqual(
      kindsOf(day({ anythingRecorded: true, rejectedLeave: { dayPart: "am_only", rejectedBy: "manager" } })),
      [],
      "a rejected request on a day he worked was not taken — nothing is flagged",
    );
    assert.equal(rejectedLeaveBy({ hrDecision: "rejected", managerDecision: "approved" }), "hr");
    assert.equal(rejectedLeaveBy({ hrDecision: "Rejected", managerDecision: "Rejected" }), "hr", "HR's refusal is named first");
    assert.equal(rejectedLeaveBy({ hrDecision: null, managerDecision: "rejected" }), "manager");
    assert.equal(rejectedLeaveBy({ hrDecision: "pending", managerDecision: null }), "unknown");
  }

  // ── What leaves a day alone, whatever is on it ─────────────────────────────
  {
    const loaded: Partial<FieldDayReviewDay> = {
      activities: [{ halfDay: false, type: "admin_work" }],
      anythingRecorded: false,
      rejectedLeave: { dayPart: "full_day", rejectedBy: "hr" },
    };
    assert.deepEqual(kindsOf(day({ ...loaded, requestOnFile: true })), [], "a request still on file is that day's own decision — never flagged beside it");
    assert.deepEqual(kindsOf(day({ ...loaded, calendarReviewOnFile: true })), [], "nor a day with a calendar review request on it");
    assert.deepEqual(kindsOf(day(loaded)).sort(), ["rejected_leave_taken", "rep_admin_day"], "without either, the same day raises both questions");
  }

  // ── One row per day: its questions are joined, and every kind has its words ─
  {
    const findings = judgeFieldDayReview(
      day({ activities: [{ halfDay: false, type: "admin_work" }, { halfDay: false, type: "meeting" }], day: MONDAY }),
    );
    assert.equal(findings.length, 2);
    assert.equal(fieldDayReviewReason(findings), `${findings[0].reason} · ${findings[1].reason}`, "a day with two questions reads as one line");
    for (const kind of FIELD_DAY_REVIEW_KINDS) {
      assert.ok(fieldDayReviewKindLabel(kind).length > 0, `the "${kind}" kind has words for the screen`);
      assert.doesNotMatch(fieldDayReviewKindLabel(kind), /_/, `and they are words, not the "${kind}" code`);
    }
  }

  // ── The half-day exception that goes with it (an unstarted team's visit day) ─
  assert.equal(typeof provenDayIsJudgedByHalves, "function", "the half-day skip asks the shared rule whether a proven visit day is judged by halves");
}

function flagged(decision: { appliedAmount?: number | null; appliedValue?: number | null; status: string } | null): DeductionsCandidateWithDecision {
  return {
    calculationStatus: "calculated",
    candidateKey: "key",
    category: "other",
    createdAt: "",
    createdBy: "test",
    dates: [SUNDAY],
    decision:
      decision === null
        ? null
        : {
            actorRoleAtDecision: "Super Admin",
            appliedAmount: decision.appliedAmount ?? null,
            appliedDates: null,
            appliedValue: decision.appliedValue ?? null,
            candidateId: "c",
            createdAt: "",
            decidedAt: "",
            decidedBy: "admin",
            decisionReason: "",
            decisionStatus: decision.status as never,
            hrNote: "",
            id: "d",
            updatedAt: "",
          },
    employeeHrId: "B-1",
    employeeHrIdCompact: "b1",
    employeeName: "Test Employee",
    estimatedAmount: 500,
    evidence: {},
    hierarchySnapshot: {},
    hireDate: null,
    holidayBridges: [],
    id: "flag-1",
    lockedAt: null,
    month: 11,
    monthKey: "2026-11",
    rawValue: 1,
    reason: "test",
    refreshedAt: null,
    severity: "Review",
    sourceRecordId: "field-day-review:b1:2026-11-08",
    sourceSystem: FIELD_DAY_REVIEW_SOURCE_SYSTEM,
    supersededAt: null,
    supersededByCandidateId: null,
    unit: "days",
    year: 2026,
  } as unknown as DeductionsCandidateWithDecision;
}

function payrollTotal(row: DeductionsCandidateWithDecision): number {
  const buckets = buildDeductionBuckets([row]).get("b1")?.buckets;
  return Object.values(buckets ?? {}).reduce((sum, value) => sum + value, 0);
}

function aFlagCostsNothingUntilValued(): void {
  assert.equal(FIELD_DAY_REVIEW_SOURCE_SYSTEM, "field_day_review");
  assert.equal(FIELD_DAY_REVIEW_DAY_STEP, 0.25, "the day box steps by a quarter of a day — his own example");
  assert.equal(isFieldDayReviewRow({ sourceSystem: "field_day_review" }), true);
  assert.equal(isFieldDayReviewRow({ sourceSystem: "manual_hr" }), false);
  assert.equal(isFieldDayReviewRow(null), false);

  // ── awaiting a day value ──────────────────────────────────────────────────
  assert.equal(awaitsReviewerDays(flagged(null)), true, "a flagged day with no decision row awaits a day value");
  assert.equal(awaitsReviewerDays(flagged({ status: "Pending" })), true, "and so does one decided with no value on it");
  assert.equal(awaitsReviewerDays(flagged({ appliedValue: 0.5, status: "Pending" })), false, "a typed value ends the wait");
  assert.equal(awaitsReviewerDays(flagged({ appliedValue: 0, status: "Pending" })), false, "a typed zero is a value too — he looked and took nothing");
  assert.equal(
    awaitsReviewerDays({ decision: null, sourceSystem: "holiday_bridge" }),
    false,
    "only the field day review waits — every other source proposes its own figure and is untouched by this",
  );

  // ── the approval refusal ──────────────────────────────────────────────────
  const refusal = (decisionStatus: string, appliedValue: number | null, sourceSystem = FIELD_DAY_REVIEW_SOURCE_SYSTEM) =>
    flaggedDayApprovalRefusal({ appliedValue, decisionStatus, sourceSystem });
  assert.match(String(refusal("Approved for Payroll", null)), /^Validation: /, "approving a flagged day with no day value is refused as a Validation");
  assert.match(String(refusal("Approved for Payroll", 0)), /^Validation: /, "and so is approving one valued at zero — there is nothing to approve");
  assert.equal(refusal("Approved for Payroll", 0.25), null, "a quarter of a day may be approved");
  assert.equal(refusal("Pending", null), null, "saving it Pending is always allowed");
  assert.equal(refusal("Do Not Take Action", null), null, "and so is clearing it");
  assert.equal(refusal("Approved for Payroll", null, "manual_hr"), null, "the refusal is this source's alone");

  // ── a typed day value prices itself from the one-day figure ────────────────
  const candidate = { category: "other", dates: [SUNDAY], estimatedAmount: 500, rawValue: 1, unit: "days" as const };
  assert.deepEqual(
    resolveDecisionCharge({ appliedDates: [SUNDAY], appliedValue: 0.5, candidate }),
    { appliedAmount: 250, appliedDates: [SUNDAY], appliedValue: 0.5 },
    "0.5 day of a 500.00 day is 250.00",
  );
  assert.equal(resolveDecisionCharge({ appliedDates: [SUNDAY], appliedValue: 0.25, candidate }).appliedAmount, 125, "0.25 day is 125.00");
  assert.equal(resolveDecisionCharge({ appliedDates: [SUNDAY], appliedValue: 1, candidate }).appliedAmount, 500, "the whole day is the one-day figure");
  assert.throws(
    () => resolveDecisionCharge({ appliedDates: [SUNDAY], appliedValue: 1.5, candidate }),
    /only 1 were detected/,
    "more than the one day on the row is refused — the ceiling is the day itself",
  );
  assert.deepEqual(
    resolveDecisionCharge({ appliedDates: null, appliedValue: null, candidate }),
    { appliedAmount: null, appliedDates: null, appliedValue: null },
    "no value and no ticks stays no value — nothing is invented",
  );

  // ── neither publish nor payroll, at any status, until a value is on it ──────
  for (const status of ["Pending", "Needs Follow-up", "Disputed", "Do Not Take Action", "Approved for Payroll"]) {
    const row = flagged({ status });
    assert.equal(isEligibleForPublish(row), false, `an unvalued flagged day at "${status}" never publishes`);
    assert.equal(isConfirmedForPayroll(row), false, `an unvalued flagged day at "${status}" is never confirmed for payroll`);
    assert.equal(payrollTotal(row), 0, `an unvalued flagged day at "${status}" reaches no payroll sheet — its 500.00 is a ceiling, not a charge`);
  }
  const approved = flagged({ appliedAmount: 250, appliedValue: 0.5, status: "Approved for Payroll" });
  assert.equal(isEligibleForPublish(approved), true, "a valued, approved flagged day publishes like any approved deduction");
  assert.equal(isConfirmedForPayroll(approved), true);
  assert.equal(payrollTotal(approved), 250, "and payroll charges the typed half day — 250.00, not the 500.00 ceiling");
  assert.equal(payrollTotal(flagged({ appliedAmount: 250, appliedValue: 0.5, status: "Pending" })), 0, "a valued day still waits for the approval");
  assert.equal(DEDUCTIONS_CATEGORY_CONFIG.other.requiresApproval, true, "the category it lives in is approval-only, so a Pending flag charges nothing by its category either");

  // ── the employee is never shown a question ─────────────────────────────────
  assert.equal(flaggedDayHiddenFromEmployee(flagged(null)), true);
  assert.equal(flaggedDayHiddenFromEmployee(flagged({ appliedValue: 0, status: "Do Not Take Action" })), true, "a flag valued at nothing never became a deduction");
  assert.equal(flaggedDayHiddenFromEmployee(flagged({ appliedValue: 0.5, status: "Pending" })), false, "once a day value above zero is on it he reads it, and can dispute it");
  assert.equal(flaggedDayHiddenFromEmployee({ decision: null, sourceSystem: "crm_visits_mirror" }), false, "every other undecided deduction is still shown — his 2026-10-09 ledger rule stands");
  assert.equal(portalLedgerHidesRow({ source_system: "field_day_review" }, null), true, "the portal ledger keeps an unvalued flag back");
  assert.equal(portalLedgerHidesRow({ source_system: "field_day_review" }, { applied_value: null }), true);
  assert.equal(portalLedgerHidesRow({ source_system: "field_day_review" }, { applied_value: "0.50" }), false, "a value read back from the database as text still counts");
  assert.equal(portalLedgerHidesRow({ source_system: "fingerprint_report" }, null), false, "and hides nothing else");
}

// ─────────────────────────────────────────────── the decision writer, against the stand-in

const SUPER_ADMIN = { hrId: "B-10", loginId: "b-10", role: "Super Admin" } as const;
const CANDIDATE = "flag-77";

function decisionTables(): Tables {
  return {
    deductions_candidates: [
      {
        category: "other",
        dates: [SUNDAY],
        employee_hr_id: "B-77",
        employee_hr_id_compact: "b77",
        estimated_amount: 500,
        id: CANDIDATE,
        locked_at: null,
        month_key: "2026-11",
        raw_value: 1,
        source_system: FIELD_DAY_REVIEW_SOURCE_SYSTEM,
        unit: "days",
      },
    ],
    deductions_decisions: [
      {
        actor_role_at_decision: "Super Admin",
        applied_amount: null,
        applied_dates: null,
        applied_value: null,
        candidate_id: CANDIDATE,
        created_at: "2026-12-01T00:00:00+00:00",
        decided_at: null,
        decided_by: null,
        decision_reason: "",
        decision_status: "Pending",
        hr_note: "",
        id: "dec-77",
        updated_at: "2026-12-01T00:00:00+00:00",
      },
    ],
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 40; turn += 1) await new Promise<void>((resolve) => setImmediate(resolve));
}

async function decide(
  tables: Tables,
  input: { appliedDates?: string[]; appliedValue?: number | null; decisionStatus: "Pending" | "Approved for Payroll" | "Do Not Take Action" },
): Promise<{ decisionWrites: number; outcome: unknown }> {
  const standIn: StandIn = { tables };
  let outcome: unknown;
  let decisionWrites = 0;
  await withStandIn(standIn, async (seen) => {
    try {
      outcome = await recordDecision({
        actor: SUPER_ADMIN,
        appliedDates: input.appliedDates,
        appliedValue: input.appliedValue,
        candidateId: CANDIDATE,
        decisionReason: "",
        decisionStatus: input.decisionStatus,
      });
    } catch (error) {
      outcome = error;
    }
    decisionWrites = writesTo(seen, "deductions_decisions").length;
    await settle();
  });
  return { decisionWrites, outcome };
}

async function theDecisionWriter(): Promise<void> {
  // (a) Saved Pending with the day ticked and no value: saved, and the tick did NOT become a day.
  {
    const tables = decisionTables();
    const { outcome } = await decide(tables, { appliedDates: [SUNDAY], decisionStatus: "Pending" });
    assert.ok(!(outcome instanceof Error), `TICK-ONLY: a Pending save is allowed (${outcome instanceof Error ? outcome.message : "saved"})`);
    assert.equal(tables.deductions_decisions[0].applied_value, null, "TICK-ONLY: the ticked date never stands in for a typed day value");
    assert.equal(tables.deductions_decisions[0].applied_amount, null, "TICK-ONLY: and no amount is written for it");
  }

  // (b) Approve with the day ticked and NO day value: refused, and nothing is written. Before this rule
  // the tick alone read as one whole day — a full day's pay nobody entered.
  {
    const tables = decisionTables();
    const { decisionWrites, outcome } = await decide(tables, { appliedDates: [SUNDAY], decisionStatus: "Approved for Payroll" });
    assert.ok(outcome instanceof Error, "APPROVE-UNVALUED: approving a flagged day with no day value is refused");
    assert.match(outcome.message, /^Validation: this day was flagged for review and has no day value yet/, "APPROVE-UNVALUED: and says to enter the days first");
    assert.equal(decisionWrites, 0, "APPROVE-UNVALUED: no decision write was attempted");
    assert.equal(tables.deductions_decisions[0].decision_status, "Pending", "APPROVE-UNVALUED: the row is exactly as it was");
    assert.equal(tables.deductions_decisions[0].applied_value, null);
  }

  // (c) Clearing it with no value: saved, still no value.
  {
    const tables = decisionTables();
    const { outcome } = await decide(tables, { decisionStatus: "Do Not Take Action" });
    assert.ok(!(outcome instanceof Error), "CLEAR: a flagged day can be cleared without a day value");
    assert.equal(tables.deductions_decisions[0].decision_status, "Do Not Take Action");
    assert.equal(tables.deductions_decisions[0].applied_value, null, "CLEAR: clearing invents no value either");
  }

  // (d) A typed half day, then the approval: the amount is the half of the one-day figure.
  {
    const tables = decisionTables();
    const saved = await decide(tables, { appliedDates: [SUNDAY], appliedValue: 0.5, decisionStatus: "Pending" });
    assert.ok(!(saved.outcome instanceof Error), "VALUE: a typed day value saves while the row stays Pending");
    assert.equal(tables.deductions_decisions[0].applied_value, 0.5, "VALUE: the typed half day is stored");
    assert.equal(tables.deductions_decisions[0].applied_amount, 250, "VALUE: and prices itself — half of the 500.00 day");

    // The Decide button sends no days: the value already on the row is what the approval rests on.
    const approved = await decide(tables, { decisionStatus: "Approved for Payroll" });
    assert.ok(!(approved.outcome instanceof Error), `VALUE: a valued flagged day is approved (${approved.outcome instanceof Error ? approved.outcome.message : "saved"})`);
    assert.equal(tables.deductions_decisions[0].decision_status, "Approved for Payroll");
    assert.equal(tables.deductions_decisions[0].applied_value, 0.5, "VALUE: the approval carries the typed value forward");
    assert.equal(tables.deductions_decisions[0].applied_amount, 250, "VALUE: and its amount");
  }

  // (e) Approving at a typed zero is refused: there is nothing to charge.
  {
    const tables = decisionTables();
    const { decisionWrites, outcome } = await decide(tables, { appliedDates: [SUNDAY], appliedValue: 0, decisionStatus: "Approved for Payroll" });
    assert.ok(outcome instanceof Error, "APPROVE-ZERO: approving a flagged day at zero is refused");
    assert.match(outcome.message, /^Validation: /);
    assert.equal(decisionWrites, 0, "APPROVE-ZERO: nothing is written");
  }
}

function theWiring(): void {
  // ── registration ──────────────────────────────────────────────────────────
  const collector = DEDUCTION_COLLECTORS.find((entry) => entry.key === "field_day_review");
  assert.ok(collector, "the field day review is a registered collector, so the month scan runs it");
  assert.deepEqual(
    collector.reconcilesSourceScope,
    { category: "other", sourceSystems: [FIELD_DAY_REVIEW_SOURCE_SYSTEM] },
    "it reconciles its own source inside `other` and nothing else — the category is shared with the holiday bridge and manual entries",
  );
  assert.equal(collector.reconcilesWholeCategory, undefined, "never the whole category: that would retire every manual entry of the month");
  assert.equal(
    DEDUCTION_COLLECTORS[DEDUCTION_COLLECTORS.length - 1]?.key,
    "field_day_review",
    "it runs LAST: a flag asks about a day only when nothing already charges it, so every charging connector must have written first",
  );

  // ── the places that must ask the shared rule (executable lines only) ────────
  const read = (file: string) => stripComments(readFileSync(file, "utf8"));
  const service = read("src/lib/deductions/service.ts");
  assert.ok(service.includes("awaitsReviewerDays(candidate) ? 0 :"), "the month summary counts an unvalued flagged day at 0.00, never at its one-day ceiling");
  const portal = read("src/lib/deductions/portal.ts");
  assert.ok(portal.includes("!portalLedgerHidesRow(row, decisionOf(row))"), "the employee's ledger filters its rows through portalLedgerHidesRow");
  assert.ok(portal.includes("source_system, deductions_decisions("), "and selects the source it is decided on");
  const comments = read("src/lib/deductions/comments.ts");
  assert.ok(comments.includes("flaggedDayHiddenFromEmployee("), "the dispute gate refuses a conversation on a flag the employee cannot see");
  const connector = read("src/lib/deductions/connectors/field-day-review.ts");
  assert.ok(connector.includes("judgeFieldDayReview("), "the connector flags through the pure rule, never a copy of it");
  assert.ok(connector.includes("claimed.has(key)"), "and steps aside for a day another deduction already charges");
  const workspace = read("src/components/admin/deductions-workspace.tsx");
  assert.ok(workspace.includes("if (awaitsReviewerDays(row)) return null;"), "the screen shows no amount for an unvalued flagged day");
  assert.ok(workspace.includes("step={flaggedDay ? String(FIELD_DAY_REVIEW_DAY_STEP)"), "and its day box steps by the shared quarter-day constant");
}

/**
 * The readers the first pass left on the one-day CEILING (review of PR 1029, 8 Dec 2026): the By
 * Employee card, both workbooks, and the row the employee reads once a value is typed.
 */
function theOtherReaders(): void {
  // ── the By Employee card and the master workbook's per-employee sheet ───────
  const unvalued = summarizeEmployeeMonthCandidates({ candidates: [flagged(null)], monthKey: "2026-11" });
  assert.deepEqual(
    unvalued?.pending.other,
    { amount: 0, candidateCount: 1, days: 0 },
    "an unvalued flagged day is counted on the employee's card at 0 days and 0.00 — never at its one-day ceiling",
  );
  assert.equal(unvalued?.pendingTotal, 0, "and adds nothing to his pending total");
  const valued = summarizeEmployeeMonthCandidates({
    candidates: [flagged({ appliedAmount: 250, appliedValue: 0.5, status: "Pending" })],
    monthKey: "2026-11",
  });
  assert.deepEqual(valued?.pending.other, { amount: 250, candidateCount: 1, days: 0.5 }, "once valued it reads the typed day value and its price");

  // ── what the employee reads once a value is typed ───────────────────────────
  const ledgerRow = (sourceSystem: string, appliedValue: number | null, appliedAmount: number | null) =>
    mapPortalLedgerRow({
      candidate: {
        category: "other",
        created_at: "2026-12-01T00:00:00.000Z",
        dates: [SUNDAY],
        employee_hr_id: "B-1",
        employee_hr_id_compact: "b1",
        employee_name: "Test Employee",
        estimated_amount: 500,
        id: "flag-1",
        month_key: "2026-11",
        raw_value: 1,
        reason: "test",
        source_system: sourceSystem,
        unit: "days",
      } as never,
      decidedByName: null,
      decision: appliedValue == null ? null : { applied_amount: appliedAmount, applied_value: appliedValue, decision_status: "Pending" },
      releasedLine: null,
    });
  const quarter = ledgerRow(FIELD_DAY_REVIEW_SOURCE_SYSTEM, 0.25, null);
  assert.equal(quarter.detectedValue, 0.25, "a flagged day valued at 0.25 reads 0.25 day to the employee — never the one-day ceiling");
  assert.equal(quarter.detectedAmount, 125, "at the price of that quarter, scaled from the one-day figure when the decision stored no amount");
  assert.equal(ledgerRow(FIELD_DAY_REVIEW_SOURCE_SYSTEM, 0.5, 250).detectedAmount, 250, "and the decision's own stored amount when it has one");
  const ordinary = ledgerRow("holiday_bridge", 0.5, 250);
  assert.equal(ordinary.detectedValue, 1, "any other deduction still reads what was detected, beside what was decided");
  assert.equal(ordinary.detectedAmount, 500, "at its detected amount");

  // ── both workbooks print no figure for the ceiling (executable lines only) ──
  for (const file of ["src/lib/deductions/exports/category-workbook.ts", "src/lib/deductions/exports/master-workbook.ts"]) {
    const source = stripComments(readFileSync(file, "utf8"));
    assert.ok(
      source.includes("awaitsReviewerDays(candidate) ? null : candidate.rawValue") &&
        source.includes("awaitsReviewerDays(candidate) ? null : money(candidate.estimatedAmount)"),
      `${file} prints neither the one day nor its price for a flagged day nobody has valued`,
    );
  }
  const connector = stripComments(readFileSync("src/lib/deductions/connectors/field-day-review.ts", "utf8"));
  assert.ok(connector.includes("work_half") && connector.includes("contractHalf: halfDayContractOf(employee.work_half)"), "the connector reads the contracted pattern and hands it to the rule");
}

/**
 * The money review of PR 1029 (8 Dec 2026). Five places the first two passes had not reached — each
 * asserted by BEHAVIOUR here, with a wiring line only where the behaviour lives behind a database read.
 */
function theMoneyReviewFixes(): void {
  // ── 1. payroll's WITHHELD line never prints the one-day ceiling ─────────────
  // The Other Deductions step lists what the gate is holding back. An unvalued flag read "1 day,
  // 500.00 — not charged, awaiting your approval" beside a row nobody had valued.
  const unvaluedLines = buildDeductionBuckets([flagged(null)]).get("b1");
  assert.equal(unvaluedLines?.lines.length, 0, "an unvalued flag is never a charged line");
  assert.equal(unvaluedLines?.pendingLines.length, 1, "it is still listed as held back, so a 0.00 can say why");
  assert.equal(unvaluedLines?.pendingLines[0].days, 0, "at 0 days — the one day on the row is a ceiling, not a detected figure");
  assert.equal(unvaluedLines?.pendingLines[0].chargeableDays, 0, "the Days column beside the amount reads 0 too");
  assert.equal(unvaluedLines?.pendingLines[0].amount, 0, "and at 0.00, never the price of the whole day");
  const approvedUnvalued = buildDeductionBuckets([flagged({ status: "Approved for Payroll" })]).get("b1");
  assert.equal(approvedUnvalued?.pendingLines[0]?.amount, 0, "even a decision row that says Approved with no value prints 0.00");
  const valuedPending = buildDeductionBuckets([flagged({ appliedValue: 0.5, status: "Pending" })]).get("b1");
  assert.equal(valuedPending?.pendingLines[0].days, 0.5, "once a value is typed the held-back line carries the TYPED days");
  assert.equal(valuedPending?.pendingLines[0].amount, 250, "and their price — 0.5 of a 500.00 day");
  const ordinaryPending = buildDeductionBuckets([
    { ...flagged(null), category: "crm", sourceSystem: "crm_visits_mirror" } as DeductionsCandidateWithDecision,
  ]).get("b1");
  assert.equal(ordinaryPending?.pendingLines[0].days, 1, "every other undecided deduction still shows what was detected");
  assert.equal(ordinaryPending?.pendingLines[0].amount, 500, "at its detected amount — the 2026-08-30 rule stands");

  // ── 2. the Dispute Center's charge rule is told the source, so the second lock can fire ──
  const chargeRow = {
    category: "other",
    dates: [SUNDAY],
    estimated_amount: 500,
    raw_value: 1,
    source_system: FIELD_DAY_REVIEW_SOURCE_SYSTEM,
    unit: "days",
  };
  const approvedNoValue = { applied_amount: null, applied_dates: null, applied_value: null, decision_status: "Approved for Payroll" };
  assert.deepEqual(
    payrollCharge(chargeRow, approvedNoValue),
    { amount: 0, value: 0 },
    "a flag approved with no day value charges nothing in a dispute's arithmetic either — no refund and no reduce ceiling is ever measured off the one-day ceiling",
  );
  assert.deepEqual(
    payrollCharge(chargeRow, { ...approvedNoValue, applied_value: 0.5 }),
    { amount: 250, value: 0.5 },
    "a valued, approved flag charges its typed days",
  );
  assert.deepEqual(
    payrollCharge({ ...chargeRow, source_system: "manual_hr" }, approvedNoValue),
    { amount: 500, value: 1 },
    "and every other approved deduction charges what it always did",
  );
  for (const [file, needle] of [
    ["src/lib/dispute-center/deduction.ts", 'locked_at, source_system"'],
    ["src/lib/dispute-center/daily.ts", "estimated_amount,source_system,superseded_at"],
    ["src/lib/dispute-center/digest-money.ts", 'estimated_amount, dates, source_system"'],
  ] as const) {
    assert.ok(
      stripComments(readFileSync(file, "utf8")).includes(needle),
      `${file}: the candidate read carries source_system — without it the lock above is told nothing and cannot fire`,
    );
  }
  assert.ok(
    stripComments(readFileSync("src/lib/dispute-center/daily.ts", "utf8")).includes('source_system: typeof candidate.source_system === "string"'),
    "the daily-line refund hands the source on to the charge rule",
  );

  // ── 3. a started team's day with an UNLOCATED visit is not judged by its halves ──
  const visitDay = { dayActivities: [] as string[], visits: 4 };
  const judged = (overrides: {
    door?: { phoenixVisits?: number; visitsWithoutLocation: number } | null;
    phoenix?: { dayActivities: readonly string[]; visits: number } | null;
    provenByAnotherSource?: boolean;
  }) =>
    provenDayIsJudgedByHalves({
      door: "door" in overrides ? overrides.door : { phoenixVisits: 4, visitsWithoutLocation: 0 },
      phoenix: "phoenix" in overrides ? overrides.phoenix : visitDay,
      provenByAnotherSource: overrides.provenByAnotherSource ?? false,
    });
  assert.equal(judged({}), true, "a started team's visit day the door saw in full is judged by its halves (owner, 2026-12-08)");
  assert.equal(judged({ provenByAnotherSource: true }), false, "a trip, an accepted review request, a day record or interviews prove the WHOLE day");
  assert.equal(judged({ phoenix: { dayActivities: ["meeting"], visits: 4 } }), false, "a day with a day activity is not a visit day");
  assert.equal(judged({ phoenix: null }), false, "no Phoenix evidence, nothing to judge by");
  assert.equal(judged({ phoenix: { dayActivities: [], visits: 0 } }), false, "nor a day Phoenix holds no visit on");
  assert.equal(
    judged({ door: { phoenixVisits: 3, visitsWithoutLocation: 0 } }),
    false,
    "the door saw fewer visits than he logged (an unstarted team, an unnamed companion): the day stays suppressed",
  );
  assert.equal(judged({ door: null }), false, "and so does a day the door holds nothing on");
  assert.equal(
    judged({ door: { phoenixVisits: 4, visitsWithoutLocation: 1 } }),
    false,
    "one visit logged with no location: the door counts it and it fills no half, so the day would read as a half missing out of a missing pin — it stays suppressed, as it was before 8 Dec",
  );

  // ── 4. a request filed AFTER a flag was valued does not take the value away ───
  const keeps = (decidedForHim: boolean, stillWaiting: boolean, flagAlreadyValued: boolean) =>
    requestKeepsDayUnflagged({ decidedForHim, flagAlreadyValued, stillWaiting });
  assert.equal(keeps(false, false, false), false, "no request, nothing kept back");
  assert.equal(keeps(false, true, false), true, "a request still waiting leaves an unvalued day alone — the same question is not asked twice");
  assert.equal(keeps(true, false, false), true, "an approved leave or an accepted review request is the day's answer");
  assert.equal(keeps(true, false, true), true, "and it is the answer even over a typed value — the day was leave, or was accepted as worked");
  assert.equal(
    keeps(false, true, true),
    false,
    "a request merely FILED does not un-flag a day the Super Admin already valued: the row stays, with its typed value, until that request is actually approved or accepted",
  );
  const connector = stripComments(readFileSync("src/lib/deductions/connectors/field-day-review.ts", "utf8"));
  assert.equal(
    connector.split("requestKeepsDayUnflagged({").length - 1,
    2,
    "the connector asks the rule for the leave request AND for the calendar review request",
  );
  assert.equal(
    connector.split("flagAlreadyValued: valuedFlagDays.has(key)").length - 1,
    2,
    "handing it, both times, whether the day's flag already carries a typed value",
  );
  assert.ok(
    connector.includes("source_system, deductions_decisions(applied_value)"),
    "which it can only know by reading the value beside the ledger row",
  );
  assert.ok(
    connector.includes('} else if (status === "approved") {'),
    "only an APPROVED leave is decided for him — an unknown status waits, it never reads as an approval",
  );
  assert.ok(
    connector.includes('(status === "accepted" ? acceptedReview : waitingReview)'),
    "and only an ACCEPTED review request",
  );
}

export async function runDeductionsFieldDayReviewTests(): Promise<void> {
  theRule();
  aFlagCostsNothingUntilValued();
  theOtherReaders();
  theMoneyReviewFixes();
  await theDecisionWriter();
  theWiring();
}
