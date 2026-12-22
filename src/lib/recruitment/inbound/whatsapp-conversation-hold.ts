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

import { recruitmentDb } from "@/lib/recruitment/db";
import { FOLLOWUP_TEMPLATE_NAME } from "@/lib/recruitment/inbound/whatsapp-followup-template-rules";
import { linkSessionsToCandidates, type LinkableSession } from "@/lib/recruitment/inbound/whatsapp-session-link";

export type ConversationHold = "closed" | "person" | null;

/** After this long HR's conversation is over, and a bot that still says nothing looks broken. */
const PERSON_HOLD_MS = 24 * 60 * 60 * 1000;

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

async function personWroteSince(waId: string, since: string): Promise<boolean> {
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
