/**
 * THE ACCEPTED DEDUCTION DISPUTES, AS ONE LIST — the Deductions module's own answer to "which days
 * were disputed and accepted?" (owner, 2026-12-09: "in deductions module show these").
 *
 * Accepting a dispute clears its deduction (Do Not Take Action), and a cleared deduction leaves the
 * Disputes tab's inbox — so the module that raised the deduction had no screen that could say which
 * of its days an employee argued with and won. The cases themselves never disappear (they stay in the
 * Dispute Center); this is the read that lists them where the deductions are decided.
 *
 * Both kinds are here:
 *   - a MONTH-END deduction dispute stands accepted by the calendar's own three-part rule
 *     (`accepted-deduction-days.ts`): its newest decision is an accept, nothing reopened it since, and
 *     the module's decision still reads "Do Not Take Action";
 *   - a RELEASED DAILY deduction dispute stands accepted while its own status says `accepted` — a
 *     granted reopen puts it back to `open`.
 *
 * A row whose candidate a later collection retired is KEPT and marked: the dispute was accepted, and
 * hiding it would make the list disagree with the Dispute Center.
 *
 * READ ONLY. Nothing here decides, charges, refunds or notifies. Unlike the calendar's best-effort
 * read, the loader THROWS on a failed read: a list that silently came back short would read as
 * "nobody else won a dispute".
 */

import { compactDeductionsHrId } from "@/lib/deductions/candidate-key";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { currentlyAcceptedDeductionRefs } from "./accepted-deduction-days.ts";
import { nameFor, resolvePeopleNames } from "./events.ts";
import { listRefundsForCases } from "./refunds.ts";
import type { AcceptedDeductionDispute, DisputeRefund } from "./types.ts";

export type { AcceptedDeductionDispute } from "./types.ts";

export type AcceptedDisputeEventRow = {
  actor_hr_id: string | null;
  case_ref: string;
  created_at: string;
  details: Record<string, unknown> | null;
  event_type: string;
  note: string | null;
};

export type AcceptedDisputeCandidateRow = {
  category: string | null;
  dates: unknown;
  employee_hr_id: string | null;
  employee_hr_id_compact: string | null;
  employee_name: string | null;
  estimated_amount: number | string | null;
  id: string;
  raw_value: number | string | null;
  reason: string | null;
  superseded_at: string | null;
  unit: string | null;
};

export type AcceptedDisputeDecisionRow = {
  candidate_id: string;
  decision_status: string | null;
  hr_note: string | null;
};

export type AcceptedDisputeCommentRow = {
  author_hr_id: string | null;
  body: string | null;
  candidate_id: string;
  created_at: string;
};

export type AcceptedDailyDisputeListRow = {
  amount: number | string | null;
  category: string | null;
  claim_text: string | null;
  dates: unknown;
  days_count: number | string | null;
  decided_at: string | null;
  decided_by_hr_id: string | null;
  decision_note: string | null;
  employee_hr_id: string | null;
  employee_hr_id_compact: string | null;
  employee_name: string | null;
  id: string;
  reason: string | null;
  status: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const time = (value: string | null | undefined) => {
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function text(value: unknown): string | null {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed : null;
}

function sortedDates(value: unknown): string[] {
  const dates = Array.isArray(value) ? (value as unknown[]).map((entry) => String(entry).slice(0, 10)) : [];
  return Array.from(new Set(dates.filter((date) => ISO_DATE.test(date)))).sort();
}

/** The one refund still standing for a case — a cancelled one was taken back. */
function liveRefund(refunds: readonly DisputeRefund[] | undefined): AcceptedDeductionDispute["refund"] {
  const live = (refunds ?? []).find((refund) => refund.status === "recommended");
  return live ? { amount: live.amount, targetMonthKey: live.targetMonthKey } : null;
}

/**
 * Pure: every deduction dispute that stands accepted, newest acceptance first.
 * `categoryLabel` turns a stored category into the words on the screen.
 */
export function selectAcceptedDeductionDisputes(input: {
  candidates: readonly AcceptedDisputeCandidateRow[];
  categoryLabel: (category: string) => string;
  comments: readonly AcceptedDisputeCommentRow[];
  dailyRefunds: ReadonlyMap<string, DisputeRefund[]>;
  dailyRows: readonly AcceptedDailyDisputeListRow[];
  decisions: ReadonlyMap<string, AcceptedDisputeDecisionRow>;
  events: readonly AcceptedDisputeEventRow[];
  monthlyRefunds: ReadonlyMap<string, DisputeRefund[]>;
  names: Map<string, string>;
}): AcceptedDeductionDispute[] {
  const acceptedRefs = currentlyAcceptedDeductionRefs(input.events);

  // The decision that stands: each case's newest `decided` event.
  const decidedBy = new Map<string, AcceptedDisputeEventRow>();
  for (const event of input.events) {
    if (event.event_type !== "decided") continue;
    const existing = decidedBy.get(event.case_ref);
    if (!existing || time(event.created_at) >= time(existing.created_at)) decidedBy.set(event.case_ref, event);
  }

  // The employee's own first words on each deduction; an HR line is never the claim.
  const firstComments = new Map<string, AcceptedDisputeCommentRow[]>();
  for (const comment of input.comments) {
    const list = firstComments.get(comment.candidate_id) ?? [];
    list.push(comment);
    firstComments.set(comment.candidate_id, list);
  }

  const out: AcceptedDeductionDispute[] = [];

  for (const candidate of input.candidates) {
    if (!acceptedRefs.has(candidate.id)) continue;
    const decision = input.decisions.get(candidate.id);
    // HR put the deduction back since: payroll charges it, so it is not an accepted dispute any more.
    if (String(decision?.decision_status ?? "").trim() !== "Do Not Take Action") continue;
    const event = decidedBy.get(candidate.id);
    const employeeKey = compactDeductionsHrId(candidate.employee_hr_id_compact ?? candidate.employee_hr_id) ?? candidate.id;
    const claim = (firstComments.get(candidate.id) ?? [])
      .filter((comment) => compactDeductionsHrId(comment.author_hr_id) === employeeKey)
      .sort((a, b) => time(a.created_at) - time(b.created_at))[0];
    out.push({
      acceptedAt: event?.created_at ?? null,
      acceptedByName: nameFor(input.names, event?.actor_hr_id),
      amount: numberOrNull(candidate.estimated_amount),
      categoryLabel: input.categoryLabel(String(candidate.category ?? "")),
      claim: text(claim?.body),
      dates: sortedDates(candidate.dates),
      days: candidate.unit === "days" ? numberOrNull(candidate.raw_value) : null,
      employeeKey,
      employeeName: nameFor(input.names, candidate.employee_hr_id) ?? text(candidate.employee_name) ?? "Employee",
      kind: "deduction",
      note: text(event?.note) ?? text(decision?.hr_note),
      reason: text(candidate.reason),
      ref: candidate.id,
      refund: liveRefund(input.monthlyRefunds.get(candidate.id)),
      retired: Boolean(candidate.superseded_at),
    });
  }

  for (const row of input.dailyRows) {
    if (row.status !== "accepted") continue;
    out.push({
      acceptedAt: row.decided_at,
      acceptedByName: nameFor(input.names, row.decided_by_hr_id),
      amount: numberOrNull(row.amount),
      categoryLabel: input.categoryLabel(String(row.category ?? "")),
      claim: text(row.claim_text),
      dates: sortedDates(row.dates),
      days: numberOrNull(row.days_count),
      employeeKey: compactDeductionsHrId(row.employee_hr_id_compact ?? row.employee_hr_id) ?? row.id,
      employeeName: nameFor(input.names, row.employee_hr_id) ?? text(row.employee_name) ?? "Employee",
      kind: "daily",
      note: text(row.decision_note),
      reason: text(row.reason),
      ref: row.id,
      refund: liveRefund(input.dailyRefunds.get(row.id)),
      // A daily dispute keeps its own copy of the line, so there is no row a collection could retire.
      retired: false,
    });
  }

  return out.sort((a, b) => time(b.acceptedAt) - time(a.acceptedAt) || a.employeeName.localeCompare(b.employeeName));
}

const EVENT_COLUMNS = "id, case_ref, event_type, details, created_at, actor_hr_id, note";
const CANDIDATE_COLUMNS =
  "id, employee_hr_id, employee_hr_id_compact, employee_name, category, unit, raw_value, estimated_amount, dates, reason, superseded_at";
const DAILY_COLUMNS =
  "id, employee_hr_id, employee_hr_id_compact, employee_name, category, dates, days_count, amount, reason, claim_text, status, decided_by_hr_id, decision_note, decided_at";

/**
 * Every deduction dispute that stands accepted, month-end and daily, company-wide. The caller checks
 * who is asking (the Deductions module's read gate). Throws on a failed read.
 */
export async function listAcceptedDeductionDisputes(input: {
  categoryLabel: (category: string) => string;
}): Promise<AcceptedDeductionDispute[]> {
  const supabase = getSupabaseAdmin();
  const [events, dailyRows] = await Promise.all([
    fetchAllRows<AcceptedDisputeEventRow & { id: string }>(
      () =>
        supabase
          .from("dispute_case_events")
          .select(EVENT_COLUMNS)
          .eq("case_kind", "deduction")
          .in("event_type", ["decided", "reopened"]),
      "id",
    ),
    fetchAllRows<AcceptedDailyDisputeListRow>(
      () => supabase.from("daily_deductions_disputes").select(DAILY_COLUMNS).eq("status", "accepted"),
      "id",
    ),
  ]);

  const ids = Array.from(currentlyAcceptedDeductionRefs(events));
  const candidates: AcceptedDisputeCandidateRow[] = [];
  const decisions = new Map<string, AcceptedDisputeDecisionRow>();
  const comments: AcceptedDisputeCommentRow[] = [];
  for (let index = 0; index < ids.length; index += 100) {
    const batch = ids.slice(index, index + 100);
    const [candidateResult, decisionResult, commentRows] = await Promise.all([
      supabase.from("deductions_candidates").select(CANDIDATE_COLUMNS).in("id", batch),
      supabase.from("deductions_decisions").select("candidate_id, decision_status, hr_note").in("candidate_id", batch),
      fetchAllRows<AcceptedDisputeCommentRow & { id: string }>(
        () => supabase.from("deductions_comments").select("id, candidate_id, author_hr_id, body, created_at").in("candidate_id", batch),
        "id",
      ),
    ]);
    if (candidateResult.error) throw candidateResult.error;
    if (decisionResult.error) throw decisionResult.error;
    candidates.push(...((candidateResult.data ?? []) as AcceptedDisputeCandidateRow[]));
    for (const row of (decisionResult.data ?? []) as AcceptedDisputeDecisionRow[]) decisions.set(row.candidate_id, row);
    comments.push(...commentRows);
  }

  const [monthlyRefunds, dailyRefunds, names] = await Promise.all([
    listRefundsForCases("deduction", ids),
    listRefundsForCases(
      "daily",
      dailyRows.map((row) => row.id),
    ),
    resolvePeopleNames([
      ...candidates.map((row) => row.employee_hr_id),
      ...dailyRows.map((row) => row.employee_hr_id),
      ...dailyRows.map((row) => row.decided_by_hr_id),
      ...events.map((event) => event.actor_hr_id),
    ]),
  ]);

  return selectAcceptedDeductionDisputes({
    candidates,
    categoryLabel: input.categoryLabel,
    comments,
    dailyRefunds,
    dailyRows,
    decisions,
    events,
    monthlyRefunds,
    names,
  });
}
