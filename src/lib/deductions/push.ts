// Unified Deductions module: the per-line PUSH flow.
//
// Owner rule (2026-09-22): deductions are functioning but NEVER automatic. The
// Super Admin reviews an employee's candidates and PUSHES them one at a time —
// "push two of an employee's three, leave one". A pushed line is what the
// employee's PORTAL shows (portal.ts reads active lines only), and pushing fires
// the employee + manager-chain notification (notify-deduction.ts); withdraw pulls
// the line back and frees the candidate to be edited and re-pushed.
//
// 🔴 APPROVED FIRST, THEN PUSHED (owner, 2026-12-09: "No, approve first"). A push is
// accepted only for a deduction "Approved for Payroll" (isEligibleForPush) — a
// no-field-work day used to be pushable while Pending, and the employee was told of
// a deduction payroll was not charging. A PUSHED deduction is still decided from its
// row ("Yes, directly"): decide-pushed.ts takes the line back, records the decision
// and puts the line back with SILENT_PUSH when it is an approval.
//
// 🔴 A PUSH NO LONGER DECIDES PAY (owner, 2026-10-07). From 2026-09-22 to
// 2026-10-07 it did — payroll counted only pushed lines — and September 2026
// lost 17 approved deductions to it. Automated Payroll now reads the DECISION
// ("Approved for Payroll"), so nothing here re-opens a payroll step any more;
// `recordDecision` does that when a decision moves the money.
//
// SUPER ADMIN ONLY. Every entry point asserts `assertDeductionsPublishActor`
// before it touches the database — the same gate the month-atomic publish uses.
// The RPCs are service_role-only precisely because this application gate, not a
// database grant, is what authorizes the write.

import type { AccessContext } from "@/lib/auth/permissions";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  isEligibleForPush,
  resolveAppliedDeductionDates,
  resolvePublishedAppliedAmount,
  resolvePublishedAppliedValue,
} from "./calculations.ts";
import { normalizeMonthKey } from "./candidate-key.ts";
import {
  notifyDeductionPushed,
  type DeductionPushNoticeLine,
  type DeductionPushNotificationResult,
} from "./notify-deduction.ts";
import { assertDeductionsPublishActor } from "./permissions.ts";
import { countCandidatesForMonth, listCandidatesForMonth } from "./service.ts";
import type { DeductionsCandidateWithDecision, DeductionsCategory } from "./types.ts";
import { plural } from "@/lib/format/plural";

type PushActor = Pick<AccessContext, "role" | "hrId" | "loginId">;

/** A line that was successfully pushed (released to the employee's portal, with its notice). */
export type PushedLineResult = {
  ok: true;
  candidateId: string;
  lineId: string;
  employeeName: string | null;
  monthKey: string;
  category: DeductionsCategory;
  appliedAmount: number;
  notification: DeductionPushNotificationResult;
};

/** A candidate that could not be pushed, with the reason (never money-bearing). */
export type PushSkipped = {
  ok: false;
  candidateId: string;
  reason: string;
};

export type PushForEmployeeResult = {
  pushed: PushedLineResult[];
  skipped: PushSkipped[];
};

/** Optional injection point so the push→notify wiring is testable without live sends. */
type PushDeps = {
  notify?: typeof notifyDeductionPushed;
};

/**
 * A push that sends no notice of its own — for putting a line BACK after a decision on a deduction the
 * employee was already told about (decide-pushed.ts). Two notices for one deduction is how a person
 * reads "a deduction was added" a second time for the same day.
 */
export const SILENT_PUSH: PushDeps = {
  notify: async () => ({ ccHrIds: [], employeeNotified: false, status: "skipped" as const }),
};

/**
 * Build the `p_line` jsonb for `phx_push_deduction` — byte-for-byte the shape
 * publishMonth builds, so a pushed line is indistinguishable from a wholesale one
 * except for its status/push columns. `applied_amount` is frozen here via the
 * SAME helper the portal and payroll agree on; a null amount is refused before
 * this is reached, so the `?? 0` never fires (the day-amount CHECK backstops it).
 */
function buildPushLine(candidate: DeductionsCandidateWithDecision) {
  return {
    candidate_id: candidate.id,
    decision_id: candidate.decision?.id ?? null,
    employee_hr_id: candidate.employeeHrId,
    employee_hr_id_compact: candidate.employeeHrIdCompact,
    employee_name: candidate.employeeName,
    month_key: candidate.monthKey,
    category: candidate.category,
    unit: candidate.unit,
    original_value: candidate.rawValue,
    applied_value: resolvePublishedAppliedValue(candidate),
    applied_amount: resolvePublishedAppliedAmount(candidate) ?? 0,
    dates: resolveAppliedDeductionDates(candidate),
    reason: candidate.decision?.decisionReason || candidate.reason,
    hr_note: candidate.decision?.hrNote ?? null,
  };
}

/** Why a candidate cannot be pushed right now, or null if it can. */
function reasonNotPushable(candidate: DeductionsCandidateWithDecision): string | null {
  if (candidate.supersededAt) {
    return "Validation: this candidate was superseded by a re-collect and can no longer be pushed.";
  }
  // Approved first, then pushed — every category (owner, 2026-12-09). See isEligibleForPush.
  if (!isEligibleForPush(candidate)) {
    return 'Validation: this deduction is not approved for payroll — mark it "Approved for Payroll" first.';
  }
  if (resolvePublishedAppliedAmount(candidate) == null) {
    return "Validation: this deduction has no computable amount (usually a missing base salary) and would push as 0.00 EGP.";
  }
  return null;
}

async function stampNotificationResult(
  lineId: string,
  result: DeductionPushNotificationResult,
): Promise<void> {
  try {
    await getSupabaseAdmin()
      .from("deductions_publication_lines")
      .update({ notified_at: new Date().toISOString(), notification_status: result.status })
      .eq("id", lineId);
  } catch {
    // Best-effort: the line is pushed and the notice already went out (or not).
    // A failure to stamp the audit column must never unwind either.
  }
}

/**
 * Map an error from `phx_push_deduction` to the operator-facing message.
 *
 * A 23505 (unique_violation) reaches here from two unrelated places that need
 * OPPOSITE advice:
 *   * the day-overlap trigger `deductions_publication_lines_guard_day_overlap`
 *     RAISEs unique_violation with the clause "one employee-day may only be
 *     deducted once" — a genuine business conflict: the employee-day is already
 *     deducted on another active line, so the operator must withdraw or clear it;
 *   * a real unique-INDEX collision — the active-line index
 *     `deductions_publication_lines_active_candidate_idx` or the month's
 *     publication index — which only happens when two pushes race. Postgres's
 *     message there is "duplicate key value violates unique constraint …";
 *     nothing was double-deducted, so the fix is simply to reload and retry.
 * The old handler labelled BOTH as the day-overlap conflict, so a concurrent
 * FIRST push of a month told the operator to "clear the duplicate" that does not
 * exist. PostgREST surfaces the raised/duplicate-key TEXT (not a separate
 * `constraint` field), so the day-overlap clause is what we key on.
 */
export function describePushConflict(
  error: { code?: string | null; message?: string | null },
  subject: string,
): string {
  if (error.code === "23505") {
    if (/one employee-day may only be deducted once/i.test(error.message ?? "")) {
      return `Conflict: ${subject} is already being deducted for one of these days under another category in this month. Withdraw or clear the duplicate first.`;
    }
    return `Conflict: another change to ${subject}'s deductions was saved a moment ago. Reload the month and push again — nothing was double-deducted.`;
  }
  return `Validation: could not push this deduction: ${error.message ?? "unknown error"}`;
}

/**
 * Push one candidate. Returns the mapped result, or throws a prefixed error
 * (Conflict:/Validation:/not found) that `jsonError` turns into the right status.
 */
async function pushOneCandidate(input: {
  candidate: DeductionsCandidateWithDecision;
  month: number;
  year: number;
  pushedBy: string;
  actorHrId: string | null;
  notify: typeof notifyDeductionPushed;
}): Promise<PushedLineResult> {
  const { candidate } = input;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc("phx_push_deduction", {
    p_month_key: candidate.monthKey,
    p_month: input.month,
    p_year: input.year,
    p_pushed_by: input.pushedBy,
    p_line: buildPushLine(candidate),
  });

  if (error) {
    throw new Error(describePushConflict(error, candidate.employeeName ?? candidate.employeeHrId));
  }

  const row = (data ?? {}) as Record<string, unknown>;
  const lineId = String(row.id ?? "");
  // The amount, the days and the dates come off the ROW the RPC wrote, never off the candidate the
  // screen showed: the email states a figure the employee will be paid short, so it must be the
  // figure that was actually frozen onto the line. `applied_value` is the day count only when the
  // line is measured in days — a `loan` or `other` line is an amount and has no day count to name.
  const unit = String(row.unit ?? candidate.unit);
  const appliedAmount = Number(row.applied_amount);
  const appliedValue = Number(row.applied_value);
  const noticeLine: DeductionPushNoticeLine = {
    id: lineId,
    employeeHrId: String(row.employee_hr_id ?? candidate.employeeHrId),
    employeeName: (row.employee_name as string | null) ?? candidate.employeeName ?? null,
    monthKey: String(row.month_key ?? candidate.monthKey),
    category: (row.category as DeductionsCategory) ?? candidate.category,
    amount: Number.isFinite(appliedAmount) ? appliedAmount : null,
    daysCount: unit === "days" && Number.isFinite(appliedValue) ? appliedValue : null,
    dates: Array.isArray(row.dates)
      ? (row.dates as unknown[]).filter((day): day is string => typeof day === "string")
      : candidate.dates,
    // A day pushed by hand from Daily Deductions carries HR's comment as its reason — the employee
    // reads it on the portal, so the email says it too. Every other category names its reason by type.
    note: candidate.sourceSystem === "daily_day_review" ? candidate.reason ?? null : null,
  };

  // Notification is best-effort by contract (the money is already committed);
  // notifyDeductionPushed never throws. Record what happened on the line.
  const notification = await input.notify({ line: noticeLine, actorHrId: input.actorHrId });
  await stampNotificationResult(lineId, notification);

  return {
    ok: true,
    candidateId: candidate.id,
    lineId,
    employeeName: noticeLine.employeeName,
    monthKey: noticeLine.monthKey,
    category: noticeLine.category,
    appliedAmount: Number(row.applied_amount ?? 0),
    notification,
  };
}

/**
 * Push some or all of ONE employee's deductions for a month.
 *
 * `candidateIds` restricts to specific candidates (the per-line "push two, leave
 * one"); omit it to push every remaining eligible candidate for the employee
 * ("push all remaining"). A candidate that is not eligible or has no computable
 * amount is returned in `skipped`, never silently dropped.
 */
export async function pushForEmployee(input: {
  monthKey: string;
  employeeHrIdCompact: string;
  candidateIds?: readonly string[] | null;
  actor: PushActor;
  deps?: PushDeps;
}): Promise<PushForEmployeeResult> {
  assertDeductionsPublishActor(input.actor);
  const pushedBy = input.actor.hrId ?? input.actor.loginId ?? "unknown";
  const actorHrId = input.actor.hrId ?? null;
  const notify = input.deps?.notify ?? notifyDeductionPushed;

  const monthKey = normalizeMonthKey(input.monthKey);
  const [yearStr, monthStr] = monthKey.split("-");
  const month = Number.parseInt(monthStr, 10);
  const year = Number.parseInt(yearStr, 10);

  const candidates = await listCandidatesForMonth({
    monthKey,
    employeeHrIdCompact: input.employeeHrIdCompact,
  });
  // Truncation guard — a push writes real money, so prove the read was complete
  // against the independent counter (same discipline as publishMonth). Scoped to
  // one employee, this is tiny, but a partial read must be impossible, not rare.
  const liveCount = await countCandidatesForMonth({
    monthKey,
    employeeHrIdCompact: input.employeeHrIdCompact,
  });
  if (candidates.length !== liveCount) {
    throw new Error(
      `Aborting to avoid silent data loss: read ${candidates.length} ${plural(candidates.length, "candidate")} for this employee in ${monthKey} but the ledger holds ${liveCount}. Nothing was pushed.`,
    );
  }

  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  // Which candidates are we asked to push? A named subset, or every one the
  // employee has this month.
  const requestedIds = input.candidateIds ?? candidates.map((candidate) => candidate.id);

  const pushed: PushedLineResult[] = [];
  const skipped: PushSkipped[] = [];

  for (const candidateId of requestedIds) {
    const candidate = byId.get(candidateId);
    if (!candidate) {
      skipped.push({ ok: false, candidateId, reason: "not found for this employee in this month" });
      continue;
    }
    const notPushable = reasonNotPushable(candidate);
    if (notPushable) {
      skipped.push({ ok: false, candidateId, reason: notPushable });
      continue;
    }
    // A per-candidate failure (e.g. a day-overlap conflict) must not abort the
    // rest of the employee's push — record it and move on.
    try {
      pushed.push(
        await pushOneCandidate({ candidate, month, year, pushedBy, actorHrId, notify }),
      );
    } catch (error) {
      skipped.push({
        ok: false,
        candidateId,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { pushed, skipped };
}

/**
 * Push exactly ONE candidate by id. Resolves the candidate's employee first (a
 * single lightweight read) so the eligibility + amount checks run against the
 * directory-enriched candidate, then delegates to `pushForEmployee`.
 */
export async function pushDeduction(input: {
  monthKey: string;
  candidateId: string;
  actor: PushActor;
  deps?: PushDeps;
}): Promise<PushedLineResult> {
  assertDeductionsPublishActor(input.actor);
  const monthKey = normalizeMonthKey(input.monthKey);

  const { data, error } = await getSupabaseAdmin()
    .from("deductions_candidates")
    .select("employee_hr_id_compact")
    .eq("id", input.candidateId)
    .eq("month_key", monthKey)
    .is("superseded_at", null)
    .maybeSingle();
  if (error) throw new Error(`Validation: could not load the deduction: ${error.message}`);
  const compact = (data as { employee_hr_id_compact?: string | null } | null)?.employee_hr_id_compact;
  if (!compact) throw new Error(`not found: no live deduction ${input.candidateId} for ${monthKey}.`);

  const result = await pushForEmployee({
    monthKey,
    employeeHrIdCompact: compact,
    candidateIds: [input.candidateId],
    actor: input.actor,
    deps: input.deps,
  });

  const pushed = result.pushed[0];
  if (pushed) return pushed;
  const skipped = result.skipped[0];
  throw new Error(skipped?.reason ?? `Validation: ${input.candidateId} could not be pushed.`);
}

export type WithdrawResult = {
  ok: boolean;
  publicationId?: string;
  candidateId?: string;
  lineId?: string;
  reason?: string;
};

/**
 * Withdraw one pushed line. The candidate's lock is cleared so HR can edit and
 * re-push it; the line is kept (line_status='withdrawn') for the audit trail and
 * vanishes from the portal. Payroll is unaffected — it reads the decision, which
 * a withdraw does not change (re-deciding it does). Withdrawing an already-withdrawn or
 * unknown line is a no-op that reports `ok:false`, not an error.
 */
export async function withdrawDeduction(input: {
  lineId: string;
  actor: PushActor;
}): Promise<WithdrawResult> {
  assertDeductionsPublishActor(input.actor);
  const actor = input.actor.hrId ?? input.actor.loginId ?? "unknown";

  const { data, error } = await getSupabaseAdmin().rpc("phx_withdraw_deduction", {
    p_line_id: input.lineId,
    p_actor: actor,
  });
  if (error) throw new Error(`Validation: could not withdraw this deduction: ${error.message}`);

  const row = (data ?? {}) as Record<string, unknown>;
  if (row.ok === true) {
    return {
      ok: true,
      publicationId: row.publication_id ? String(row.publication_id) : undefined,
      candidateId: row.candidate_id ? String(row.candidate_id) : undefined,
      lineId: row.line_id ? String(row.line_id) : undefined,
    };
  }
  return { ok: false, reason: (row.reason as string | undefined) ?? "line not found or already withdrawn" };
}
