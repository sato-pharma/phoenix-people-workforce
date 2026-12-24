// Recruitment / ATS — when the bot must not ask an applicant anything more.
//
//   * "closed": the candidate was rejected, hired or archived AFTER this conversation began. Asking them
//     for a salary would be cruel or absurd. An older decision is not about it: somebody rejected in June
//     who applies again in December is a new applicant and is asked everything.
//   * "person": somebody from HR has written to them since the bot last did, within the last 24 hours. Two
//     voices in one chat contradict each other, so the bot stays quiet and HR has the conversation. "Ask
//     again" is HR asking for the bot, so that one message does not count.
//
// Read before the chat takes over from a form, and before a quiet conversation is asked again.
//
// `isHiredAndHere` is asked before a NEW conversation: somebody who already has the job and sends a file is
// not asked what they are applying for, and one who writes is not told to send a CV. Somebody hired who has
// since left is an applicant like any other. `senderStanding` says the same of somebody who writes and has
// applied already: their CV is here, waiting or turned down.

import { logError } from "@/lib/observability/log";
import { phoneTailForMatch } from "@/lib/recruitment/candidate-matching";
import { recruitmentDb } from "@/lib/recruitment/db";
import { FOLLOWUP_TEMPLATE_NAME } from "@/lib/recruitment/inbound/whatsapp-followup-template-rules";
import {
  bySendersOnlyCandidate,
  linkSessionsToCandidates,
  type LinkableSession,
} from "@/lib/recruitment/inbound/whatsapp-session-link";

export type ConversationHold = "closed" | "person" | null;

/** After this long HR's conversation is over, and a bot that still says nothing looks broken. */
export const PERSON_HOLD_MS = 24 * 60 * 60 * 1000;

export async function candidateIsClosed(session: LinkableSession & { started_at?: string | null }): Promise<boolean> {
  const candidateId = (await linkSessionsToCandidates([session])).get(session.id);
  if (!candidateId) return false;
  const { data, error } = await recruitmentDb()
    .from("ats_candidates")
    .select("status,status_changed_at,archived_at")
    .eq("id", candidateId)
    .maybeSingle();
  if (error) throw error;
  const candidate = data as { status: string | null; status_changed_at: string | null; archived_at: string | null } | null;
  if (!candidate) return false;
  // A decision with no time on it counts: better quiet than asking somebody already turned down.
  const sinceItBegan = (decidedAt: string | null) =>
    !decidedAt || !session.started_at || Date.parse(decidedAt) > Date.parse(session.started_at);
  const decided = candidate.status === "rejected" || candidate.status === "hired";
  return (decided && sinceItBegan(candidate.status_changed_at)) || (Boolean(candidate.archived_at) && sinceItBegan(candidate.archived_at));
}

/** The owner. He tries the chat from his own phone, as an applicant would, so it must answer him as one. */
const TRIES_THE_CHAT_HIMSELF = "B-10";

/** Whether this is the phone on somebody's employee record, and they work here today. */
async function isAnEmployeesPhone(waId: string): Promise<boolean> {
  // A username sender has no phone number, only a WhatsApp user id.
  const tail = /^\d+$/.test(waId) ? phoneTailForMatch(waId) : null;
  if (!tail) return false;
  const { data, error } = await recruitmentDb()
    .from("employees")
    .select("employment_status")
    .ilike("mobile_number", `%${tail}`)
    .eq("employment_status", "active")
    .neq("hr_id", TRIES_THE_CHAT_HIMSELF)
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Whether a number belongs to somebody who worked here and does not any more. */
async function hasLeft(numbers: readonly (string | null)[]): Promise<boolean> {
  const tails = [...new Set(numbers.map(phoneTailForMatch).filter((tail): tail is string => Boolean(tail)))];
  const statuses: string[] = [];
  for (const tail of tails) {
    const { data, error } = await recruitmentDb()
      .from("employees")
      .select("employment_status")
      .ilike("mobile_number", `%${tail}`)
      .limit(20);
    if (error) throw error;
    for (const employee of (data ?? []) as Array<{ employment_status: string | null }>) statuses.push(employee.employment_status ?? "");
  }
  return statuses.length > 0 && !statuses.includes("active");
}

/**
 * Whether this is the phone of somebody who works here, or the only person it ever sent a CV for has the
 * job already. No employee record yet means hired and not started, which counts. A read that fails answers
 * false: one question too many is better than an applicant who hears nothing.
 */
export async function isHiredAndHere(waId: string): Promise<boolean> {
  try {
    if (await isAnEmployeesPhone(waId)) return true;
    const sender = { applied_candidate_id: null, cv_wamid: null, id: "sender", wa_id: waId };
    const candidateId = (await bySendersOnlyCandidate([sender])).get(sender.id);
    if (!candidateId) return false;
    const { data, error } = await recruitmentDb().from("ats_candidates").select("status,phone").eq("id", candidateId).maybeSingle();
    if (error) throw error;
    const candidate = data as { status: string | null; phone: string | null } | null;
    if (candidate?.status !== "hired") return false;
    return !(await hasLeft([waId, candidate.phone]));
  } catch (error) {
    logError("Whether a WhatsApp sender is already hired could not be read, so they are asked", {
      error,
      labels: { event: "whatsapp_hired_sender_check_failed" },
    });
    return false;
  }
}

/** Turned down this long ago, somebody who writes again is applying again. */
const APPLYING_AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * What somebody who writes with no conversation open is to us already: `turned_down` within the last month, or
 * `applied` and waiting to hear. Neither is told to send a CV, because we have it. Null for everybody else, somebody
 * hired who has since left included. The person is the one their latest chat is about, else the only one they ever
 * sent a CV for. Throws on a failed read, like the rest of what that decision reads.
 */
export async function senderStanding(waId: string, now: Date): Promise<"applied" | "turned_down" | null> {
  const { data: chats, error: chatError } = await recruitmentDb()
    .from("ats_whatsapp_classification_sessions")
    .select("id,wa_id,cv_wamid,applied_candidate_id")
    .eq("wa_id", waId)
    .order("started_at", { ascending: false })
    .limit(1);
  if (chatError) throw chatError;
  const sender: LinkableSession = ((chats ?? []) as LinkableSession[])[0] ?? { applied_candidate_id: null, id: "sender", wa_id: waId };
  const candidateId = (await linkSessionsToCandidates([sender])).get(sender.id);
  if (!candidateId) return null;
  const { data, error } = await recruitmentDb()
    .from("ats_candidates")
    .select("status,status_changed_at,archived_at")
    .eq("id", candidateId)
    .maybeSingle();
  if (error) throw error;
  const candidate = data as { status: string | null; status_changed_at: string | null; archived_at: string | null } | null;
  if (!candidate || candidate.status === "hired") return null;
  if (candidate.status !== "rejected" && !candidate.archived_at) return "applied";
  const decidedAt = [candidate.status === "rejected" ? candidate.status_changed_at : null, candidate.archived_at].flatMap((at) => (at ? [Date.parse(at)] : []));
  // A decision with no time on it counts as this month's.
  return decidedAt.length === 0 || Math.max(...decidedAt) > now.getTime() - APPLYING_AGAIN_AFTER_MS ? "turned_down" : null;
}

/** Whether a person of ours, on the phone or in the Inbox, wrote to them since. Throws on a failed read. */
export async function personWroteSince(waId: string, since: string): Promise<boolean> {
  const { data, error } = await recruitmentDb()
    .from("whatsapp_inbox_messages")
    .select("origin,sent_by_hr_id,template_name")
    // A username sender has no phone number; the conversation is keyed on their WhatsApp user id.
    .eq(/^\d+$/.test(waId) ? "contact_wa_id" : "contact_user_id", waId)
    .eq("direction", "outbound")
    .gt("sent_at", since)
    .limit(50);
  if (error) throw error;
  return ((data ?? []) as Array<{ origin: string; sent_by_hr_id: string | null; template_name: string | null }>).some(
    (message) =>
      (message.origin === "handset" || Boolean(message.sent_by_hr_id)) && message.template_name !== FOLLOWUP_TEMPLATE_NAME,
  );
}

export async function conversationHold(
  session: LinkableSession & { wa_id: string; started_at?: string | null; updated_at?: string | null },
): Promise<ConversationHold> {
  if (await candidateIsClosed(session)) return "closed";
  if (!session.updated_at) return null;
  const since = new Date(Math.max(Date.parse(session.updated_at), Date.now() - PERSON_HOLD_MS)).toISOString();
  return (await personWroteSince(session.wa_id, since)) ? "person" : null;
}
