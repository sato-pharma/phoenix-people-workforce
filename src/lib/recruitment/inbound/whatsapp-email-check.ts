/**
 * The email address on a WhatsApp applicant's CV cannot receive mail, so the bot asks for a working one (owner,
 * 24 Dec 2026: "Build item 117"; all 14 broken addresses on file came this way).
 *
 * THE RULES.
 * 1. It stands beside the questions, never inside them: the question they are on stays open, and an address is
 *    never taken as its answer.
 * 2. One applicant is asked once, and one chat holds one open question: that index makes the insert the claim, before
 *    anything is sent. An address that cannot receive mail either is asked about again, twice at most.
 * 3. Nobody rejected, hired or archived is asked, nor somebody who works here, nor a chat a person of ours is
 *    writing in, nor anybody on a line that no longer hires (startsJobChats). A read that fails asks nobody: the
 *    pool's "Check email" still tells HR.
 * 4. The answer replaces the address only while it is still the broken one. Somebody's correction stands, and an
 *    address another candidate holds is never taken from them.
 */
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import { applicantEmailProblem } from "@/lib/recruitment/applicant-email";
import { getCandidate, updateCandidate } from "@/lib/recruitment/candidates";
import { recruitmentDb } from "@/lib/recruitment/db";
import { resolveAutoReply, type AutoReplyKey } from "@/lib/recruitment/inbound/whatsapp-auto-replies";
import { loadAutoReplyOverrides } from "@/lib/recruitment/inbound/whatsapp-auto-replies-store";
import { isWhatsAppClassifyEnabled } from "@/lib/recruitment/inbound/whatsapp-classify-session";
import { PERSON_HOLD_MS, isHiredAndHere, personWroteSince } from "@/lib/recruitment/inbound/whatsapp-conversation-hold";
import { EMAIL_CHECK_DEFAULT, EMAIL_SAVED_DEFAULT, emailAnswerIn } from "@/lib/recruitment/inbound/whatsapp-email-check-words";
import { sendWhatsAppText } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { startsJobChats } from "@/lib/whatsapp-inbox/lines";

const TABLE = "ats_whatsapp_email_checks";
const MOST_TIMES_ASKED = 3;
/** After this, an address in a message is no longer an answer to our question. */
const ANSWER_WITHIN_MS = 7 * 24 * 60 * 60 * 1000;
/** WhatsApp closes the chat to us after a day of silence, so a new CV may ask on it again. */
const UNANSWERED_AFTER_MS = 24 * 60 * 60 * 1000;
const ALREADY_THERE = "23505";

type EmailCheckRow = { id: string; candidate_id: string; bad_email: string; asked_at: string; times_asked: number };

async function say(input: { email: string; key: AutoReplyKey; phoneNumberId: string | null; waId: string }): Promise<boolean> {
  const sent = await sendWhatsAppText({
    event: `whatsapp_${input.key}_send`,
    phoneNumberId: input.phoneNumberId,
    text: resolveAutoReply({
      fallback: input.key === "email_saved" ? EMAIL_SAVED_DEFAULT : EMAIL_CHECK_DEFAULT,
      key: input.key,
      overrides: await loadAutoReplyOverrides(),
      tokens: { email: input.email },
    }),
    toWaId: input.waId,
  });
  return sent.ok;
}

export type EmailAsk = "asked" | "already_asked" | "email_works" | "held" | "not_sent" | "off" | "failed";

/** After a CV is read. Never throws: the CV is filed, and that is what matters. */
export async function askForWorkingEmail(input: { candidateId: string; phoneNumberId: string | null; waId: string }): Promise<EmailAsk> {
  if (!isWhatsAppClassifyEnabled() || !startsJobChats(input.phoneNumberId)) return "off";
  try {
    const db = recruitmentDb();
    const found = await db.from("ats_candidates").select("email,status,archived_at").eq("id", input.candidateId).maybeSingle();
    if (found.error) throw found.error;
    const candidate = found.data as { archived_at: string | null; email: string | null; status: string | null } | null;
    const email = candidate?.email?.trim() ?? "";
    if (!candidate || !email || !(await applicantEmailProblem(email))) return "email_works";
    if (candidate.status === "rejected" || candidate.status === "hired" || candidate.archived_at) return "held";
    const before = await db.from(TABLE).select("id").eq("candidate_id", input.candidateId).limit(1);
    if (before.error) throw before.error;
    if ((before.data ?? []).length > 0) return "already_asked";
    if (await personWroteSince(input.waId, new Date(Date.now() - PERSON_HOLD_MS).toISOString())) return "held";
    if (await isHiredAndHere(input.waId)) return "held";

    const now = Date.now();
    const closed = await db
      .from(TABLE)
      .update({ closed_at: new Date(now).toISOString(), outcome: "no_answer" })
      .eq("wa_id", input.waId)
      .is("closed_at", null)
      .lt("asked_at", new Date(now - UNANSWERED_AFTER_MS).toISOString());
    if (closed.error) throw closed.error;
    const { data, error } = await db
      .from(TABLE)
      .insert({
        asked_at: new Date(now).toISOString(),
        bad_email: email,
        candidate_id: input.candidateId,
        closed_at: null,
        phone_number_id: input.phoneNumberId,
        times_asked: 1,
        wa_id: input.waId,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === ALREADY_THERE) return "already_asked";
      throw error;
    }
    if (await say({ email, key: "email_check", phoneNumberId: input.phoneNumberId, waId: input.waId })) {
      logInfo("A WhatsApp applicant was asked for a working email address", { labels: { candidate_id: input.candidateId, event: "whatsapp_email_check_asked" } });
      return "asked";
    }
    const unsent = await db.from(TABLE).update({ closed_at: new Date().toISOString(), outcome: "not_sent" }).eq("id", (data as { id: string }).id);
    if (unsent.error) throw unsent.error;
    return "not_sent";
  } catch (error) {
    logError("A WhatsApp applicant could not be asked for a working email address", {
      error,
      labels: { candidate_id: input.candidateId, event: "whatsapp_email_check_failed" },
    });
    return "failed";
  }
}

export type EmailAnswer = "not_ours" | "asked_again" | "already_answered" | "saved" | "not_saved" | "still_wrong" | "failed";

/** The record takes the new address only while it still holds the broken one. False when it was left alone. */
async function saveOnRecord(check: EmailCheckRow, email: string): Promise<boolean> {
  const candidate = await getCandidate(check.candidate_id);
  const onRecord = candidate?.email?.trim().toLowerCase() ?? "";
  if (onRecord === email) return true;
  if (!candidate || onRecord !== check.bad_email.trim().toLowerCase()) return false;
  try {
    await updateCandidate(candidate.id, { email });
    return true;
  } catch (error) {
    if (!(error instanceof Error && /already has that/.test(error.message))) throw error;
    logWarning("The email address a WhatsApp applicant sent belongs to another candidate, so the record was left", {
      labels: { candidate_id: candidate.id, event: "whatsapp_email_check_taken" },
    });
    return false;
  }
}

/**
 * A typed message, before the questions see it. "not_ours" costs one look at the text for almost everybody; only a
 * message that gives an address reads the table. A failure answers "failed" and the message goes on as it always did.
 */
export async function takeEmailAnswer(input: { phoneNumberId: string | null; text: string; waId: string }): Promise<EmailAnswer> {
  const email = emailAnswerIn(input.text);
  if (!email) return "not_ours";
  try {
    const db = recruitmentDb();
    const { data, error } = await db
      .from(TABLE)
      .select("id,candidate_id,bad_email,asked_at,times_asked")
      .eq("wa_id", input.waId)
      .is("closed_at", null)
      .gt("asked_at", new Date(Date.now() - ANSWER_WITHIN_MS).toISOString())
      .limit(1);
    if (error) throw error;
    const check = ((data ?? []) as EmailCheckRow[])[0];
    if (!check) return "not_ours";

    if (await applicantEmailProblem(email)) {
      if (check.times_asked >= MOST_TIMES_ASKED) return "still_wrong";
      const claimed = await db
        .from(TABLE)
        .update({ times_asked: check.times_asked + 1 })
        .eq("id", check.id)
        .eq("times_asked", check.times_asked)
        .is("closed_at", null)
        .select("id");
      if (claimed.error) throw claimed.error;
      if ((claimed.data ?? []).length === 0) return "already_answered";
      await say({ email, key: "email_check", phoneNumberId: input.phoneNumberId, waId: input.waId });
      return "asked_again";
    }

    const saved = await saveOnRecord(check, email);
    const closed = await db
      .from(TABLE)
      .update({ closed_at: new Date().toISOString(), new_email: email, outcome: saved ? "saved" : "not_saved" })
      .eq("id", check.id)
      .is("closed_at", null)
      .select("id");
    if (closed.error) throw closed.error;
    if ((closed.data ?? []).length === 0) return "already_answered";
    await say({ email, key: "email_saved", phoneNumberId: input.phoneNumberId, waId: input.waId });
    return saved ? "saved" : "not_saved";
  } catch (error) {
    logError("A WhatsApp applicant's email address could not be saved", { error, labels: { event: "whatsapp_email_answer_failed" } });
    return "failed";
  }
}
