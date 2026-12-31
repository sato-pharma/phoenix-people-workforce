import type { FollowUpGate, InterviewFeedbackFollowUp } from "@/lib/notifications/durable-email-follow-up";
import { normalizeCandidateStatus } from "@/lib/recruitment/candidate-status";
import { recruitmentDb } from "@/lib/recruitment/db";
import { readInterviewOutcome } from "@/lib/recruitment/interview-calendar-types";
import { INTERVIEW_FEEDBACK_KIND, interviewFeedbackProblem } from "@/lib/recruitment/interview-feedback";
import { INTERVIEW_FEEDBACK_TABLE } from "@/lib/recruitment/interview-feedback-log";

/**
 * INTERVIEW FEEDBACK THE OUTBOX SENDS LATE. The press sends at once; when the provider fails, the drain
 * sends the same e-mail minutes later. Before it does, the interview and the candidate are read again:
 * somebody brought back in the meantime is never told they were turned down. After it does, the history
 * gains its "sent" line, so nobody sends it twice.
 */

type FeedbackNow = {
  outcome: string | null;
  candidate_id: string | null;
  ats_candidates: { status: string | null } | null;
} | null;

/** The rule, pure. */
export function interviewFeedbackRetryVerdict(now: FeedbackNow): FollowUpGate {
  if (!now) return { decision: "skip", reason: "The interview was removed after this feedback failed, so it was not sent." };
  const problem = interviewFeedbackProblem({
    candidateStatus: normalizeCandidateStatus(now.ats_candidates?.status ?? null),
    ended: true,
    external: !now.candidate_id,
    outcome: readInterviewOutcome(now.outcome),
  });
  return problem ? { decision: "skip", reason: "The candidate is no longer rejected, so the feedback was not sent." } : { decision: "proceed" };
}

export async function checkInterviewFeedbackRetry(followUp: InterviewFeedbackFollowUp): Promise<FollowUpGate> {
  const { data, error } = await recruitmentDb()
    .from("ats_interview_bookings")
    .select("outcome,candidate_id,ats_candidates(status)")
    .eq("id", followUp.bookingId)
    .maybeSingle();
  // A failed read throws, and the caller leaves the row queued.
  if (error) throw error;
  return interviewFeedbackRetryVerdict(data as unknown as FeedbackNow);
}

export async function completeInterviewFeedbackRetry(followUp: InterviewFeedbackFollowUp): Promise<void> {
  const { error } = await recruitmentDb().from(INTERVIEW_FEEDBACK_TABLE).insert({
    booking_id: followUp.bookingId,
    channel: "email",
    destination: followUp.destination,
    detail: "Sent by the outbox after the first try failed.",
    kind: INTERVIEW_FEEDBACK_KIND,
    recipient: "candidate",
    sent_by_hr_id: followUp.sentByHrId,
    status: "sent",
  });
  if (error) throw error;
}
