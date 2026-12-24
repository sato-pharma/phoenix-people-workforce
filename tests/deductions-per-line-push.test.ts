import assert from "node:assert/strict";

import {
  buildDeductionBuckets,
  candidateAmount,
} from "../src/lib/automated-payroll/deductions-source.ts";
import { DEDUCTIONS_PUSH_REQUIRED_FROM_MONTH_KEY } from "../src/lib/deductions/push-cutover.ts";
import { resolvePublishedAppliedAmount } from "../src/lib/deductions/calculations.ts";
import {
  DEDUCTION_EMAIL_COPY_RECIPIENTS,
  notifyDeductionPushed,
  resolveDeductionEmailCopyRecipients,
  resolveDeductionNotificationCc,
} from "../src/lib/deductions/notify-deduction.ts";
import { describePushConflict, pushDeduction, pushForEmployee, withdrawDeduction } from "../src/lib/deductions/push.ts";
import type { DeductionsCandidateWithDecision, DeductionsCategory } from "../src/lib/deductions/types.ts";
import { buildOrgIndex, personKey, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";

/**
 * Per-line deduction PUSH (owner rule 2026-09-22): deductions are functioning but
 * NEVER automatic. Three properties are pinned here, each the kind of failure that
 * only surfaces as real money on a payslip or a notice reaching the wrong person:
 *
 *   1. The manager-chain CC — a rep's deduction CCs DM + RSM + NSM, a DM's CCs
 *      RSM + NSM, the CEO is never CC'd, and a person with no sales seat CCs their
 *      flat direct manager. Nobody is ever CC'd on their own deduction.
 *   2. The payroll gate — from the push cutover, PUSH (not "Approved for Payroll")
 *      is what releases money, and the frozen line amount equals what payroll
 *      charges, so gating on push cannot move a figure.
 *   3. Super Admin only — every push/withdraw entry point refuses a non-Super-Admin
 *      before it touches the database.
 */

// --- a minimal seat, all columns present so buildOrgIndex is exercised for real ---
function seat(overrides: Partial<OrgSeat> & Pick<OrgSeat, "seatId" | "tier" | "path">): OrgSeat {
  return {
    parentSeatId: null,
    occupantHrId: null,
    lineCode: "CNS",
    lineName: "CNS",
    areaName: "Area",
    regionName: "Region",
    seatLabel: overrides.tier,
    ...overrides,
  };
}

/**
 * CEO → NSM → RSM → DM → REP, one occupant each. `withRsm=false` leaves the RSM
 * seat vacant so the "Regional Manager only if present" branch is exercised too.
 */
function orgFixture(withRsm: boolean) {
  return buildOrgIndex([
    seat({ seatId: "CEO", tier: "CEO", path: ["CEO"], occupantHrId: "B-2" }),
    seat({ seatId: "NSM1", tier: "NSM", parentSeatId: "CEO", path: ["CEO", "NSM1"], occupantHrId: "N-1" }),
    seat({
      seatId: "RSM1",
      tier: "RSM",
      parentSeatId: "NSM1",
      path: ["CEO", "NSM1", "RSM1"],
      occupantHrId: withRsm ? "R-1" : null,
    }),
    seat({ seatId: "DM1", tier: "DM", parentSeatId: "RSM1", path: ["CEO", "NSM1", "RSM1", "DM1"], occupantHrId: "D-1" }),
    seat({
      seatId: "REP1",
      tier: "REP",
      parentSeatId: "DM1",
      path: ["CEO", "NSM1", "RSM1", "DM1", "REP1"],
      occupantHrId: "E-1",
    }),
  ]);
}

function candidate(overrides: {
  id?: string;
  category?: DeductionsCategory;
  compact?: string;
  rawValue?: number;
  estimatedAmount?: number | null;
  dates?: string[];
  unit?: "days" | "amount";
  status?: string | null;
  appliedAmount?: number | null;
  appliedValue?: number | null;
  appliedDates?: string[] | null;
}): DeductionsCandidateWithDecision {
  const dates = overrides.dates ?? ["2026-09-06", "2026-09-07"];
  return {
    id: overrides.id ?? `${overrides.category ?? "crm"}-${overrides.compact ?? "b1"}`,
    category: overrides.category ?? "crm",
    sourceSystem: "test",
    sourceRecordId: "rec",
    candidateKey: "key",
    employeeHrId: "B-1",
    employeeHrIdCompact: overrides.compact ?? "b1",
    employeeName: "Test Employee",
    monthKey: "2026-09",
    month: 9,
    year: 2026,
    unit: overrides.unit ?? "days",
    rawValue: overrides.rawValue ?? dates.length,
    estimatedAmount: overrides.estimatedAmount === undefined ? 1000 : overrides.estimatedAmount,
    calculationStatus: "calculated",
    severity: "Medium",
    reason: "No CRM activity",
    evidence: {},
    dates,
    hierarchySnapshot: {},
    createdBy: "test",
    createdAt: "",
    refreshedAt: null,
    lockedAt: null,
    supersededAt: null,
    supersededByCandidateId: null,
    hireDate: null,
    holidayBridges: [],
    decision:
      overrides.status === undefined
        ? null
        : {
            id: "d",
            candidateId: "c",
            decisionStatus: overrides.status as never,
            decisionReason: "",
            hrNote: "",
            appliedValue: overrides.appliedValue ?? null,
            appliedAmount: overrides.appliedAmount ?? null,
            appliedDates: overrides.appliedDates ?? null,
            decidedBy: "admin",
            decidedAt: "",
            actorRoleAtDecision: "Super Admin",
            createdAt: "",
            updatedAt: "",
          },
  } as unknown as DeductionsCandidateWithDecision;
}

export async function runDeductionsPerLinePushTests() {
  // ---------------------------------------------------------------------------
  // 1. The manager-chain CC.
  // ---------------------------------------------------------------------------
  const org = orgFixture(true);

  // A Medical Rep → District Manager + Regional Manager + National Sales Manager,
  // nearest first, and never the CEO. This is the owner's "also CC the Regional
  // Manager for a rep" spelled out.
  assert.deepEqual(
    resolveDeductionNotificationCc({ employeeHrId: "E-1", orgIndex: org }),
    [personKey("D-1"), personKey("R-1"), personKey("N-1")],
    "a rep's deduction CCs DM → RSM → NSM, nearest first, never the CEO",
  );

  // A District Manager → RSM + NSM (never their own seat, never the CEO).
  assert.deepEqual(
    resolveDeductionNotificationCc({ employeeHrId: "D-1", orgIndex: org }),
    [personKey("R-1"), personKey("N-1")],
    "a DM's deduction CCs the RSM and NSM above, not the DM themselves and not the CEO",
  );

  // Nobody is ever CC'd on their own deduction.
  for (const hrId of ["E-1", "D-1", "N-1"]) {
    assert.ok(
      !resolveDeductionNotificationCc({ employeeHrId: hrId, orgIndex: org }).includes(personKey(hrId)!),
      `${hrId} must never be CC'd on their own deduction`,
    );
  }

  // The CEO is never CC'd, whoever the subject.
  for (const hrId of ["E-1", "D-1", "N-1", "R-1"]) {
    assert.ok(
      !resolveDeductionNotificationCc({ employeeHrId: hrId, orgIndex: org }).includes(personKey("B-2")!),
      "the CEO is never on a deduction CC list",
    );
  }

  // The Regional Manager is CC'd only when the RSM seat is occupied — a vacant RSM
  // is skipped, not left as a gap that stalls the notice.
  assert.deepEqual(
    resolveDeductionNotificationCc({ employeeHrId: "E-1", orgIndex: orgFixture(false) }),
    [personKey("D-1"), personKey("N-1")],
    "a vacant Regional Manager seat is skipped — the rep's CC is then DM + NSM",
  );

  // An employee with no sales seat → their flat direct manager, and only them.
  assert.deepEqual(
    resolveDeductionNotificationCc({ employeeHrId: "OFFICE-1", orgIndex: org, directManagerHrId: "M-1" }),
    [personKey("M-1")],
    "an office employee with no sales seat CCs their direct manager (employees.manager_hr_id)",
  );
  assert.deepEqual(
    resolveDeductionNotificationCc({ employeeHrId: "OFFICE-1", orgIndex: org, directManagerHrId: null }),
    [],
    "no sales seat and no direct manager on file → nobody is CC'd, never a throw",
  );

  // ---------------------------------------------------------------------------
  // 1b. The named email copy (owner, 2026-11-19: "in deduction notifications to reps reporting to
  //     manager reporting to [PD-0001] make [PD-0001] informed with the deductions emails and
  //     notifications"). PD-0001 is emailed a rep's deduction detail; nobody else is.
  // ---------------------------------------------------------------------------
  assert.deepEqual(
    DEDUCTION_EMAIL_COPY_RECIPIENTS.map((entry) => entry.hrId),
    ["PD-0001"],
    "the email copy goes to Hafez Shehata alone — a second person is the owner's decision, one row",
  );
  const hafezOrg = buildOrgIndex([
    seat({ seatId: "CEO", tier: "CEO", path: ["CEO"], occupantHrId: "B-2" }),
    seat({ seatId: "NSM1", tier: "NSM", parentSeatId: "CEO", path: ["CEO", "NSM1"], occupantHrId: "A-12" }),
    seat({ seatId: "RSM1", tier: "RSM", parentSeatId: "NSM1", path: ["CEO", "NSM1", "RSM1"], occupantHrId: "PD-0001" }),
    seat({ seatId: "DM1", tier: "DM", parentSeatId: "RSM1", path: ["CEO", "NSM1", "RSM1", "DM1"], occupantHrId: "PD-0012" }),
    seat({ seatId: "REP1", tier: "REP", parentSeatId: "DM1", path: ["CEO", "NSM1", "RSM1", "DM1", "REP1"], occupantHrId: "PD-0100" }),
  ]);
  assert.deepEqual(
    resolveDeductionEmailCopyRecipients({ employeeHrId: "PD-0100", orgIndex: hafezOrg }),
    [personKey("PD-0001")],
    "a rep whose District Manager reports to Hafez Shehata → Hafez Shehata gets the email copy",
  );
  assert.deepEqual(
    resolveDeductionEmailCopyRecipients({ employeeHrId: "PD-0012", orgIndex: hafezOrg }),
    [],
    "a District Manager's own deduction is not a rep's — no email copy",
  );
  assert.deepEqual(
    resolveDeductionEmailCopyRecipients({ employeeHrId: "E-1", orgIndex: org }),
    [],
    "a rep in another region (Hafez Shehata not in the chain) → no email copy; the other managers are never emailed",
  );

  // End to end through the real notifier, with every sender faked: the employee's notice, the CC,
  // and ONE email-only send to PD-0001 carrying the amount — and none to the DM or the NSM.
  const sends: { recipientHrId?: string | null; channels?: readonly string[]; eventType?: string; email?: { metrics?: { label: string; value: string }[] } }[] = [];
  const ccSends: { recipients: string[]; channels?: readonly string[] }[] = [];
  const result = await notifyDeductionPushed({
    actorHrId: "B-10",
    line: {
      amount: 516.13,
      category: "no_records_activity",
      dates: ["2026-11-10"],
      daysCount: 1,
      employeeHrId: "PD-0100",
      employeeName: "Test Rep",
      id: "line-hafez",
      monthKey: "2026-11",
    },
    loadDirectManagerHrId: async () => "PD-0012",
    loadOrg: async () => hafezOrg,
    loadShownName: async () => "Test Rep",
    send: (async (input: (typeof sends)[number]) => {
      sends.push(input);
      return { deliveries: [{ status: "sent" }] };
    }) as never,
    sendToRecipients: (async (input: { channels?: readonly string[] }, recipients: string[]) => {
      ccSends.push({ channels: input.channels, recipients });
      return [];
    }) as never,
  });
  assert.deepEqual(result.emailCopyHrIds, [personKey("PD-0001")], "the notifier reports the copy it sent");
  const copies = sends.filter((sent) => sent.eventType === "deduction_pushed_manager_copy");
  assert.equal(copies.length, 1, "exactly one email copy");
  assert.equal(copies[0].recipientHrId, personKey("PD-0001"), "addressed to Hafez Shehata");
  assert.deepEqual(copies[0].channels, ["email"], "email only — the CC already carries his in-app and Telegram");
  assert.ok(
    (copies[0].email?.metrics ?? []).some((metric) => metric.label === "Amount deducted" && metric.value.includes("516.13")),
    "the copy carries the amount the rep's own email states",
  );
  assert.ok(
    sends.every((sent) => sent.eventType !== "deduction_pushed_manager_copy" || sent.recipientHrId === personKey("PD-0001")),
    "no other manager is emailed",
  );
  assert.ok(
    ccSends.length === 1 && !(ccSends[0].channels ?? []).includes("email") && ccSends[0].recipients.includes(personKey("PD-0001")!),
    "the CC heads-up still reaches Hafez Shehata in-app and on Telegram, and still emails nobody",
  );

  // ---------------------------------------------------------------------------
  // 2. The payroll gate: "Approved for Payroll" releases money, push or not
  //    (owner, 2026-10-07 — the 2026-09-22 push gate is retired).
  // ---------------------------------------------------------------------------
  const approvedNotPushed = candidate({ id: "c-approved", category: "other", status: "Approved for Payroll", unit: "amount", estimatedAmount: 500 });
  const pendingButPushed = candidate({ id: "c-pending", category: "other", status: "Pending", unit: "amount", estimatedAmount: 700 });

  assert.equal(
    buildDeductionBuckets([approvedNotPushed, pendingButPushed]).get("b1")?.buckets.other,
    500,
    "the decision is the gate: the approved amount reaches payroll and the pending one does not, whatever was pushed",
  );
  assert.equal(DEDUCTIONS_PUSH_REQUIRED_FROM_MONTH_KEY, "2026-09", "kept as the record of when the retired push gate began");

  // ---------------------------------------------------------------------------
  // 2b. The money invariant that makes gating-only SAFE: the amount frozen onto a
  // pushed line (resolvePublishedAppliedAmount) equals what payroll charges
  // (candidateAmount). If these ever diverge, gating on push could move a figure.
  // ---------------------------------------------------------------------------
  const notNarrowed = candidate({ category: "crm", dates: ["2026-09-01", "2026-09-02"], rawValue: 2, estimatedAmount: 640, status: "Approved for Payroll" });
  assert.equal(
    resolvePublishedAppliedAmount(notNarrowed),
    candidateAmount(notNarrowed),
    "an approved, un-narrowed day candidate freezes the same amount payroll charges",
  );
  const narrowed = candidate({
    category: "crm",
    dates: ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"],
    rawValue: 4,
    estimatedAmount: 800,
    status: "Approved for Payroll",
    appliedValue: 2,
    appliedAmount: 400,
  });
  assert.equal(
    resolvePublishedAppliedAmount(narrowed),
    candidateAmount(narrowed),
    "a narrowed candidate carries an appliedAmount both readers honour — no drift",
  );
  const amountUnit = candidate({ category: "loan", unit: "amount", estimatedAmount: 1250, status: "Approved for Payroll" });
  assert.equal(
    resolvePublishedAppliedAmount(amountUnit),
    candidateAmount(amountUnit),
    "a manual amount deduction freezes exactly what payroll charges",
  );

  // ---------------------------------------------------------------------------
  // 3. Super Admin only. Every entry point refuses a non-Super-Admin BEFORE it
  // touches the database (the assert runs first, so no production write occurs).
  // ---------------------------------------------------------------------------
  const notAdmin = { role: "CEO", hrId: "B-2", loginId: null } as const;
  await assert.rejects(
    () => pushForEmployee({ monthKey: "2026-09", employeeHrIdCompact: "b1", actor: notAdmin }),
    /Forbidden: only Super Admin/,
    "pushForEmployee refuses a non-Super-Admin",
  );
  await assert.rejects(
    () => pushDeduction({ monthKey: "2026-09", candidateId: "c-1", actor: notAdmin }),
    /Forbidden: only Super Admin/,
    "pushDeduction refuses a non-Super-Admin",
  );
  await assert.rejects(
    () => withdrawDeduction({ lineId: "line-1", actor: notAdmin }),
    /Forbidden: only Super Admin/,
    "withdrawDeduction refuses a non-Super-Admin",
  );

  // ---------------------------------------------------------------------------
  // 4. The 23505 mapping. phx_push_deduction raises unique_violation from TWO
  // unrelated places, and they need opposite advice. The day-overlap TRIGGER is a
  // real business conflict ("withdraw or clear the duplicate"); a duplicate-key
  // INDEX collision only happens when two pushes race ("reload and retry"). The
  // old handler labelled both as the day overlap, so a concurrent first push told
  // the operator to clear a duplicate that does not exist.
  const dayOverlap = describePushConflict(
    {
      code: "23505",
      message:
        'deductions_publication_lines: employee b1 is already being deducted for 2026-09-06 under category "crm" in this publication — one employee-day may only be deducted once (conflicting candidate x)',
    },
    "Test Employee",
  );
  assert.match(dayOverlap, /Withdraw or clear the duplicate first/, "the day-overlap trigger maps to the clear-the-duplicate conflict");
  assert.doesNotMatch(dayOverlap, /Reload/, "a real day overlap is never the concurrency-retry message");

  // The active-line index and the month's publication index both surface Postgres's
  // standard duplicate-key text — a concurrency race, not a day overlap.
  for (const constraint of [
    "deductions_publication_lines_active_candidate_idx",
    "deductions_publications_month_active_idx",
  ]) {
    const race = describePushConflict(
      { code: "23505", message: `duplicate key value violates unique constraint "${constraint}"` },
      "Test Employee",
    );
    assert.match(race, /Reload the month and push again/, `${constraint} maps to the concurrency-retry message, not a day overlap`);
    assert.doesNotMatch(race, /clear the duplicate/, `${constraint} must never claim a day overlap`);
  }

  // A non-23505 error is surfaced verbatim as a validation failure, never a conflict.
  const other = describePushConflict({ code: "P0001", message: "some other failure" }, "Test Employee");
  assert.match(other, /^Validation: could not push this deduction: some other failure$/, "a non-23505 error maps to a validation failure");
}
