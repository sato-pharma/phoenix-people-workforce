/**
 * HOW MANY DISPUTES ON RELEASED DAILY DEDUCTIONS WAIT ON THE REVIEWER: the daily half of the Deduction
 * Disputes number (the sidebar badge and the Needs You board, through `countOpenDeductionsDisputes`).
 *
 * Owner, 2026-12-26: three disputes a regional manager had opened on his released daily deductions were on
 * the Dispute Center and nowhere he looked. The Deduction Disputes page, its number and Needs You read the
 * month deductions' comment threads alone, and a daily dispute keeps its own table.
 *
 * The state is the Dispute Center's own (`deriveDisputeCaseState`), so the number and the card cannot
 * disagree. Counts only: no name, no words, no amount leaves the database. THROWS on a failed read: a
 * number that could not be read is never a zero.
 */

import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { deriveDisputeCaseState, disputeWaitsOnReviewer, reopenedSince, type DisputeEventStamp } from "./state.ts";
import type { DisputeCaseEventType, DisputeSide } from "./types.ts";

type DisputeStamp = { created_at: string; decided_at: string | null; id: string; status: string | null };
type MessageStamp = { author_is_reviewer: boolean; created_at: string; dispute_id: string; id: string };
type EventStamp = { case_ref: string; created_at: string; event_type: DisputeCaseEventType; id: string };

function grouped<Row, Value>(rows: readonly Row[], keyOf: (row: Row) => string, valueOf: (row: Row) => Value): Map<string, Value[]> {
  const out = new Map<string, Value[]>();
  for (const row of rows) {
    const list = out.get(keyOf(row)) ?? [];
    list.push(valueOf(row));
    out.set(keyOf(row), list);
  }
  return out;
}

export async function countDailyDisputesAwaitingReviewer(): Promise<number> {
  const supabase = getSupabaseAdmin();
  // Asked together: none of the three needs another's answer, and all three are small.
  const [disputes, messages, events] = await Promise.all([
    fetchAllRows<DisputeStamp>(() => supabase.from("daily_deductions_disputes").select("id, status, created_at, decided_at"), "id"),
    fetchAllRows<MessageStamp>(
      () => supabase.from("daily_deductions_dispute_messages").select("id, dispute_id, author_is_reviewer, created_at"),
      "id",
    ),
    fetchAllRows<EventStamp>(
      () => supabase.from("dispute_case_events").select("id, case_ref, event_type, created_at").eq("case_kind", "daily"),
      "id",
    ),
  ]);

  const messagesByDispute = grouped(
    messages,
    (row) => row.dispute_id,
    (row) => ({ createdAt: row.created_at, side: (row.author_is_reviewer ? "reviewer" : "employee") as DisputeSide }),
  );
  const eventsByDispute = grouped(
    events,
    (row) => row.case_ref,
    (row): DisputeEventStamp => ({ createdAt: row.created_at, eventType: row.event_type }),
  );

  return disputes.filter((dispute) => {
    const history = eventsByDispute.get(dispute.id) ?? [];
    // daily.ts, buildCase: decided while its status says so and nothing reopened it since.
    const decided = dispute.status !== "open" && !reopenedSince(history, dispute.decided_at);
    return disputeWaitsOnReviewer(
      deriveDisputeCaseState({ decided, events: history, messages: messagesByDispute.get(dispute.id) ?? [], openedAt: dispute.created_at }),
    );
  }).length;
}
