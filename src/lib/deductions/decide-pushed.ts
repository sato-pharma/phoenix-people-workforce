// Unified Deductions module: deciding a deduction that is ALREADY PUSHED.
//
// Owner, 2026-12-09 — he had pushed four November no-field-work days and then found the row would not
// take a decision ("i cannot decide why ?"); asked whether a pushed day should be approved or cancelled
// directly, without pressing Withdraw first, he chose "Yes, directly".
//
// A pushed line LOCKS its candidate: `recordDecision` refuses a locked candidate and so does the
// database (trigger phx_deductions_decisions_refuse_locked). Neither rule moves. This is the one door
// that does by itself what he used to do by hand, in the same order:
//
//   1. take the line back (the lock clears),
//   2. record the decision,
//   3. put the line back — ONLY when the decision is "Approved for Payroll" (isEligibleForPush), and
//      with NO second notice: the employee was told when it was first pushed.
//
// A decision that is not an approval leaves the line off, and says so. A decision that fails after the
// line came off puts the line back if the deduction is still approved; either way the caller is told
// where the line stands (PushedDecisionError.pushedLineId), so the screen never shows a line that is gone.

import type { AccessContext } from "@/lib/auth/permissions";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { assertDeductionsDecisionActor, assertDeductionsPublishActor } from "./permissions.ts";
import { pushDeduction, SILENT_PUSH, withdrawDeduction } from "./push.ts";
import { recordDecision, STALE_DECISION_CONFLICT } from "./service.ts";

type DecisionInput = Parameters<typeof recordDecision>[0];
type RecordedDecision = Awaited<ReturnType<typeof recordDecision>>;
type Actor = Pick<AccessContext, "role" | "hrId" | "loginId">;

/** Where a candidate stands before the decision: its live pushed line, and the decision's revision. */
export type PushedState = {
  /** The active line on a published publication, or null when the deduction is not pushed. */
  lineId: string | null;
  monthKey: string | null;
  /** `deductions_decisions.updated_at`, or null when no decision row exists. */
  decisionUpdatedAt: string | null;
};

export type DecideDeductionDeps = {
  loadPushedState: (candidateId: string) => Promise<PushedState>;
  recordDecision: (input: DecisionInput) => Promise<RecordedDecision>;
  withdrawDeduction: (input: { lineId: string; actor: Actor }) => Promise<{ ok: boolean; reason?: string }>;
  pushDeduction: (input: {
    monthKey: string;
    candidateId: string;
    actor: Actor;
    deps: typeof SILENT_PUSH;
  }) => Promise<{ lineId: string }>;
};

/** What a decision on a pushed deduction returns on top of the decision itself. */
export type DecidedDeduction = RecordedDecision & {
  /**
   * Present ONLY when the deduction was pushed when it was decided: the line it is on now, or null
   * when it is no longer pushed. Absent for an unpushed deduction, whose push state did not move.
   */
  pushedLineId?: string | null;
  /** One sentence for the reviewer when the line did not go back. Null when it did, or never applied. */
  pushNotice?: string | null;
};

/**
 * The decision was NOT saved, and the line was already taken back when it failed. `original` is the
 * error recordDecision threw (the route maps ITS prefix to the status, and classifies it as database
 * text or not); `aftermath` says where the line stands now.
 */
export class PushedDecisionError extends Error {
  readonly original: unknown;
  readonly pushedLineId: string | null;
  readonly aftermath: string;
  constructor(original: unknown, pushedLineId: string | null, aftermath: string) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "PushedDecisionError";
    this.original = original;
    this.pushedLineId = pushedLineId;
    this.aftermath = aftermath;
  }
}

export const NOT_APPROVED_SO_NOT_PUSHED =
  "This deduction is no longer pushed: only a deduction approved for payroll is pushed. Approve it, then press Push.";

function withoutPrefix(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^(forbidden|conflict|validation|not found)\s*:?\s*/i, "");
}

/** Two revisions name the same instant. A missing one matches only a missing one. */
function sameRevision(expected: string | null, onRecord: string | null): boolean {
  if (expected == null || onRecord == null) return expected == null && onRecord == null;
  const a = Date.parse(expected);
  const b = Date.parse(onRecord);
  return Number.isFinite(a) && Number.isFinite(b) ? a === b : expected === onRecord;
}

async function loadPushedState(candidateId: string): Promise<PushedState> {
  const supabase = getSupabaseAdmin();
  const [lines, decision] = await Promise.all([
    supabase
      .from("deductions_publication_lines")
      .select("id, publication_id, month_key")
      .eq("candidate_id", candidateId)
      .eq("line_status", "active"),
    supabase.from("deductions_decisions").select("updated_at").eq("candidate_id", candidateId).maybeSingle(),
  ]);
  if (lines.error) throw new Error(`Failed to read this deduction's pushed line: ${lines.error.message}`);
  if (decision.error) throw new Error(`Failed to read this deduction's decision: ${decision.error.message}`);
  const decisionUpdatedAt = ((decision.data as { updated_at?: string | null } | null)?.updated_at ?? null) || null;

  const active = (lines.data ?? []) as Array<{ id: string; publication_id: string; month_key: string | null }>;
  if (active.length === 0) return { lineId: null, monthKey: null, decisionUpdatedAt };

  // Only a line on a PUBLISHED publication is a pushed line (pushed-lines.ts reads it the same way): a
  // superseded month-publish leaves its lines 'active', and those are not this door's to take back.
  const publications = await supabase
    .from("deductions_publications")
    .select("id")
    .in("id", [...new Set(active.map((line) => line.publication_id))])
    .eq("status", "published");
  if (publications.error) throw new Error(`Failed to read this deduction's publication: ${publications.error.message}`);
  const published = new Set(((publications.data ?? []) as Array<{ id: string }>).map((row) => row.id));
  const line = active.find((row) => published.has(row.publication_id));
  return { lineId: line?.id ?? null, monthKey: line?.month_key ?? null, decisionUpdatedAt };
}

const DATABASE_DEPS: DecideDeductionDeps = { loadPushedState, recordDecision, withdrawDeduction, pushDeduction };

/**
 * Record a decision on a deduction, pushed or not — the one call behind the Deductions workspace's
 * Decide buttons, its bulk bar and its days editor.
 *
 * Not pushed: exactly `recordDecision`, nothing else read or written beyond the one state read.
 * Pushed: withdraw → decide → put back when approved (see the header). Super Admin only, both gates.
 */
export async function decideDeduction(
  input: DecisionInput,
  deps: DecideDeductionDeps = DATABASE_DEPS,
): Promise<DecidedDeduction> {
  assertDeductionsDecisionActor(input.actor);
  const before = await deps.loadPushedState(input.candidateId);
  if (!before.lineId || !before.monthKey) return deps.recordDecision(input);

  // Taking a line back and putting it on again is the publish actor's, as on the Push button.
  assertDeductionsPublishActor(input.actor);

  // The compare-and-set is recordDecision's; asked here FIRST so a stale screen is refused before the
  // line is touched, not after it has come off.
  if (input.expectedUpdatedAt !== undefined && !sameRevision(input.expectedUpdatedAt, before.decisionUpdatedAt)) {
    throw new Error(STALE_DECISION_CONFLICT);
  }

  const monthKey = before.monthKey;
  const putBack = () =>
    deps.pushDeduction({ actor: input.actor, candidateId: input.candidateId, deps: SILENT_PUSH, monthKey });

  const withdrawn = await deps.withdrawDeduction({ actor: input.actor, lineId: before.lineId });
  if (!withdrawn.ok) {
    throw new Error(
      `Conflict: this deduction's pushed line could not be taken back (${withdrawn.reason ?? "unknown reason"}). Reload the month and decide again.`,
    );
  }

  let decision: RecordedDecision;
  try {
    decision = await deps.recordDecision(input);
  } catch (error) {
    // Nothing was decided. Put the line back as it was — which works only while the deduction is
    // still approved; an undecided one that had been pushed under the old rule stays off.
    const restored = await putBack().catch(() => null);
    throw new PushedDecisionError(
      error,
      restored?.lineId ?? null,
      restored
        ? "Nothing changed — the deduction is still pushed."
        : "The decision was not saved, and the deduction is no longer pushed. Decide it again.",
    );
  }

  if (decision.decisionStatus !== "Approved for Payroll") {
    return { ...decision, pushedLineId: null, pushNotice: NOT_APPROVED_SO_NOT_PUSHED };
  }
  try {
    const pushed = await putBack();
    return { ...decision, pushedLineId: pushed.lineId, pushNotice: null };
  } catch (error) {
    return {
      ...decision,
      pushedLineId: null,
      pushNotice: `The decision is saved, but the deduction could not be pushed again: ${withoutPrefix(error)} Press Push on this row.`,
    };
  }
}
