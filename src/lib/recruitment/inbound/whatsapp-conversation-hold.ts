// Recruitment / ATS — when the bot must not ask an applicant anything more.
//
//   * "closed": the candidate is rejected, hired or archived. Asking them for a salary would be cruel
//     or absurd.
//   * "person": somebody from HR has written to them since the bot last did. Two voices in one chat
//     contradict each other, so the bot stays quiet and HR has the conversation. "Ask again" is HR
//     asking for the bot, so that one message does not count.
//
// Read before the chat takes over from a form, and before a quiet conversation is asked again.

import { recruitmentDb } from "@/lib/recruitment/db";
import { FOLLOWUP_TEMPLATE_NAME } from "@/lib/recruitment/inbound/whatsapp-followup-template-rules";
import { linkSessionsToCandidates, type LinkableSession } from "@/lib/recruitment/inbound/whatsapp-session-link";

export type ConversationHold = "closed" | "person" | null;

export async function candidateIsClosed(session: LinkableSession): Promise<boolean> {
  const candidateId = (await linkSessionsToCandidates([session])).get(session.id);
  if (!candidateId) return false;
  const { data, error } = await recruitmentDb()
    .from("ats_candidates")
    .select("status,archived_at")
    .eq("id", candidateId)
    .maybeSingle();
  if (error) throw error;
  const candidate = data as { status: string | null; archived_at: string | null } | null;
  return Boolean(candidate && (candidate.status === "rejected" || candidate.status === "hired" || candidate.archived_at));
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
  session: LinkableSession & { wa_id: string; updated_at?: string | null },
): Promise<ConversationHold> {
  if (await candidateIsClosed(session)) return "closed";
  return session.updated_at && (await personWroteSince(session.wa_id, session.updated_at)) ? "person" : null;
}
