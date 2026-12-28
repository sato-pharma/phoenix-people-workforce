// Recruitment — the history of the feedback sent to rejected candidates, read for the calendar and for
// the feedback window. The rows live beside the invitations (`ats_interview_invitations`, kind
// `rejection_feedback`), written only by interview-feedback-send.ts and interview-feedback-retry.ts.

import { recruitmentDb } from "@/lib/recruitment/db";
import { INTERVIEW_FEEDBACK_KIND } from "@/lib/recruitment/interview-feedback";

export const INTERVIEW_FEEDBACK_TABLE = "ats_interview_invitations";

export type FeedbackBookingRef = { id: string; candidate_id: string | null; starts_at: string };

export type FeedbackLogRow = {
  id: string;
  booking_id: string;
  channel: string;
  status: string;
  destination: string | null;
  detail: string | null;
  sent_by_hr_id: string | null;
  created_at: string;
  ats_interview_bookings: { candidate_id: string | null } | null;
};

const COLUMNS = "id,booking_id,channel,status,destination,detail,sent_by_hr_id,created_at,ats_interview_bookings!inner(candidate_id)";

/**
 * Which rows count for one interview: its own, and the same candidate's from ANY of their interviews
 * since this one was held. A candidate seen in two rounds is told once, whichever round it was sent
 * from; feedback from before a later interview says nothing about that later one.
 */
export function feedbackRowsFor(booking: FeedbackBookingRef, rows: readonly FeedbackLogRow[]): FeedbackLogRow[] {
  const heldAt = Date.parse(booking.starts_at);
  return rows.filter(
    (row) =>
      row.booking_id === booking.id ||
      (booking.candidate_id !== null && row.ats_interview_bookings?.candidate_id === booking.candidate_id && Date.parse(row.created_at) >= heldAt),
  );
}

/** Every feedback row that bears on these interviews, newest first per interview. */
export async function loadInterviewFeedbackRows(bookings: readonly FeedbackBookingRef[]): Promise<Map<string, FeedbackLogRow[]>> {
  const rows = new Map<string, FeedbackLogRow>();
  const read = async (column: string, values: string[]) => {
    // Chunked at 50, like every id list on the calendar: a long `.in()` answers zero rows and no error.
    for (let index = 0; index < values.length; index += 50) {
      const { data, error } = await recruitmentDb()
        .from(INTERVIEW_FEEDBACK_TABLE)
        .select(COLUMNS)
        .eq("kind", INTERVIEW_FEEDBACK_KIND)
        .in(column, values.slice(index, index + 50))
        .order("created_at", { ascending: false });
      if (error) throw error;
      for (const row of (data ?? []) as unknown as FeedbackLogRow[]) rows.set(row.id, row);
    }
  };
  const candidateIds = Array.from(new Set(bookings.map((booking) => booking.candidate_id).filter((id): id is string => Boolean(id))));
  await read("ats_interview_bookings.candidate_id", candidateIds);
  await read("booking_id", bookings.filter((booking) => !booking.candidate_id).map((booking) => booking.id));
  const all = Array.from(rows.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return new Map(bookings.map((booking) => [booking.id, feedbackRowsFor(booking, all)]));
}
