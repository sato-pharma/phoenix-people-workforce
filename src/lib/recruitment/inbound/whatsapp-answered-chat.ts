// Recruitment / ATS — a file sent right after somebody finished the WhatsApp questions.
//
// Owner, 23 Dec 2026: "Fix the repeats". People finish and then send something more: the same CV again, an
// English copy, a certificate. Each file opened a new conversation, so they were asked everything again,
// about 20 times in 90 days. Read on production that night: inside an hour every file that could still be
// traced came from the same person, for the same job; after an hour it is as often a new application.
//
// So for an hour after a conversation in which EVERY question was answered, a file asks nothing. A minute or
// more after our last message it is answered with the closing line they already know, never with silence.
// Asked as before: somebody who stopped half-way, was turned away by an answer, or was decided on since.
//
// Then, once the file has been read (the intake worker), what the repeated questions used to do by accident:
//   * the same person, on a second record (from a phone, every new document starts one): the answers go on it too;
//   * their first file was never a CV: the answers go onto the person this one made;
//   * somebody else's CV, sent from the same phone: that person has answered nothing, and is asked.

import { logError } from "@/lib/observability/log";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import type { ExtractedCandidateFields } from "@/lib/recruitment/cv-extraction-fields";
import { onePersonsCvs } from "@/lib/recruitment/inbound/facebook-cv-join";
import { mergeExtraAnswers } from "@/lib/recruitment/inbound/whatsapp-answer-sync";
import { resolveAutoReply } from "@/lib/recruitment/inbound/whatsapp-auto-replies";
import { loadAutoReplyOverrides } from "@/lib/recruitment/inbound/whatsapp-auto-replies-store";
import { CLOSING_OUTRO_DEFAULT, shouldReaskParkedSession } from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import { firstUnansweredBuiltIn } from "@/lib/recruitment/inbound/whatsapp-classify-resume-plan";
import {
  isWhatsAppClassifyEnabled,
  loadSavedAudiences,
  openConversation,
  sendClosingText,
  writeClassification,
} from "@/lib/recruitment/inbound/whatsapp-classify-session";
import { SESSION_COLUMNS, type SessionRow } from "@/lib/recruitment/inbound/whatsapp-classify-session-row";
import { candidateIsClosed, conversationHold } from "@/lib/recruitment/inbound/whatsapp-conversation-hold";
import { nextActiveQuestion, type ScreeningQuestion } from "@/lib/recruitment/inbound/whatsapp-screening-questions";
import { listActiveScreeningQuestions } from "@/lib/recruitment/inbound/whatsapp-screening-questions-session";
import { linkSessionsToCandidates } from "@/lib/recruitment/inbound/whatsapp-session-link";
import { recomputeCompleteness } from "@/lib/recruitment/workspace/completeness";

const SESSIONS_TABLE = "ats_whatsapp_classification_sessions";

/** How long after the last answer a file is still about the application they just made. */
export const ANSWERED_CHAT_MS = 60 * 60 * 1000;

export type AnsweredChat = SessionRow & {
  completed_at: string;
  extra_answers: Record<string, string>;
  updated_at: string;
};

/** Answers are kept by the option's words, and an ending rule by its code (`questionIsVisible` does the same). */
function endedOn(question: ScreeningQuestion, answer: string | undefined): boolean {
  const given = (question.options ?? []).find((option) => option.title === answer);
  return Boolean(given && question.endOn?.values.includes(given.value));
}

/**
 * The conversation this sender finished within the hour before `atMs`, when it holds an answer to every
 * question they are asked. A closed conversation says only that it is over, so the answers are what decide.
 * `finishedBy` leaves out one that finished after the file came. A read that fails answers null: one question
 * too many is better than an applicant who hears nothing.
 */
export async function chatJustAnswered(waId: string, atMs: number, finishedBy?: string): Promise<AnsweredChat | null> {
  try {
    let read = recruitmentDb()
      .from(SESSIONS_TABLE)
      .select(`${SESSION_COLUMNS},completed_at,extra_answers,updated_at`)
      .eq("wa_id", waId)
      .not("completed_at", "is", null);
    if (finishedBy) read = read.lte("completed_at", finishedBy);
    const { data, error } = await read.order("completed_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    const chat = data as unknown as AnsweredChat | null;
    if (!chat || atMs - Date.parse(chat.completed_at) >= ANSWERED_CHAT_MS) return null;

    const answers = chat.extra_answers;
    if (firstUnansweredBuiltIn(chat, await loadSavedAudiences())) return null;
    const active = await listActiveScreeningQuestions(chat.job_title_family);
    if (nextActiveQuestion(active, new Set(Object.keys(answers)), answers)) return null;
    if (active.some((question) => endedOn(question, answers[question.questionKey]))) return null;
    return (await candidateIsClosed(chat)) ? null : chat;
  } catch (error) {
    logError("Whether a WhatsApp sender has just answered everything could not be read, so they are asked", {
      error,
      labels: { event: "whatsapp_answered_chat_check_failed" },
    });
    return null;
  }
}

/**
 * Answers the file with the closing line, his own wording when he has saved one. False when nothing was sent:
 * our last message is under a minute old, somebody from HR is talking to them, or another file sent in the
 * same second has it already.
 */
export async function repeatTheClosingLine(chat: AnsweredChat, sentMs: number, phoneNumberId: string | null): Promise<boolean> {
  if (!shouldReaskParkedSession({ sentMs, updatedAt: chat.updated_at })) return false;
  if (await conversationHold(chat)) return false;
  const { data, error } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .update({ updated_at: new Date().toISOString() })
    .eq("id", chat.id)
    .eq("updated_at", chat.updated_at)
    .select("id");
  if (error) throw error;
  if ((data ?? []).length === 0) return false;
  const overrides = await loadAutoReplyOverrides();
  await sendClosingText(chat, phoneNumberId, resolveAutoReply({ fallback: CLOSING_OUTRO_DEFAULT, key: "closing_outro", overrides }));
  return true;
}

/** Whose CVs two records hold, by what the newest document on each one prints. */
async function onePersonsRecords(firstId: string, secondId: string, chatName: string | null) {
  const newest = async (candidateId: string) => {
    const { data, error } = await recruitmentDb()
      .from("ats_candidate_cv_extractions")
      .select("extracted_fields")
      .eq("candidate_id", candidateId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    const fields = (data as { extracted_fields: ExtractedCandidateFields | null } | null)?.extracted_fields;
    return fields ? { fields } : null;
  };
  return onePersonsCvs(await newest(firstId), await newest(secondId), chatName);
}

/** Somebody whose role we already have has been asked before, on this phone or another. */
async function hasDeclaredARole(candidateId: string): Promise<boolean> {
  const { data, error } = await recruitmentDb()
    .from("ats_candidates")
    .select("declared_role_family")
    .eq("id", candidateId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(textOrNull((data as { declared_role_family: string | null } | null)?.declared_role_family));
}

/** The same file, read: gives its answers to the record it made, or asks whoever it belongs to. Never throws. */
export async function settleFileAfterAnsweredChat(input: {
  /** When the file reached us, by the intake queue. */
  arrivedAt: string | null | undefined;
  candidateId: string;
  contactName: string | null;
  cvWamid: string;
  phoneNumberId: string | null;
  waId: string;
}): Promise<void> {
  const arrivedMs = Date.parse(input.arrivedAt ?? "");
  if (!isWhatsAppClassifyEnabled() || !Number.isFinite(arrivedMs)) return;
  try {
    const chat = await chatJustAnswered(input.waId, arrivedMs, new Date(arrivedMs).toISOString());
    if (!chat) return;
    const owner = (await linkSessionsToCandidates([chat])).get(chat.id) ?? null;
    if (owner === input.candidateId) return;

    const whose = owner ? await onePersonsRecords(owner, input.candidateId, input.contactName) : "same";
    if (whose === "same") {
      // The conversation stays with the person it was held about; a second record only gets the answers.
      await writeClassification(input.candidateId, chat, { finished: true, link: !owner });
      await mergeExtraAnswers(input.candidateId, chat.extra_answers, { keepHrAnswers: true });
      await recomputeCompleteness([input.candidateId]);
    } else if (whose === "other" && !(await hasDeclaredARole(input.candidateId))) {
      await openConversation({ cvWamid: input.cvWamid, phoneNumberId: input.phoneNumberId, waId: input.waId });
    }
  } catch (error) {
    logError("A file sent after a finished WhatsApp chat could not be matched to its answers", {
      error,
      labels: { event: "whatsapp_answered_chat_file_failed", wamid: input.cvWamid },
    });
  }
}
