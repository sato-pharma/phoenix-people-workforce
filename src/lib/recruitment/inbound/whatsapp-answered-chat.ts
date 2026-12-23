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
//   * anybody else, sent from the same phone, has answered nothing and is asked.
// 🔴 A DOUBT IS ANYBODY ELSE. One question too many costs an applicant a minute; another person's answers on
// their record, or a chat that never asks them, costs them the job.

import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import type { ExtractedCandidateFields } from "@/lib/recruitment/cv-extraction-fields";
import { clearlyOnePersonsCvs, clearlyTheSendersCv } from "@/lib/recruitment/inbound/facebook-cv-join";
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
import { linkSessionsToCandidates, SURE_SESSION_LINK_RULES } from "@/lib/recruitment/inbound/whatsapp-session-link";

const SESSIONS_TABLE = "ats_whatsapp_classification_sessions";
const CHAT_COLUMNS = `${SESSION_COLUMNS},completed_at,extra_answers,updated_at`;

/** How long after the last answer a file is still about the application they just made. */
export const ANSWERED_CHAT_MS = 60 * 60 * 1000;

/** The webhook queues a file first and looks at the conversation after: an answer can land between the two. */
const QUEUED_FIRST_MS = 5_000;

type Chat = SessionRow & {
  completed_at: string | null;
  extra_answers: Record<string, string>;
  updated_at: string;
};
export type AnsweredChat = Chat & { completed_at: string };

/** Answers are kept by the option's words, and an ending rule by its code (`questionIsVisible` does the same). */
function endedOn(question: ScreeningQuestion, answer: string | undefined): boolean {
  const given = (question.options ?? []).find((option) => option.title === answer);
  return Boolean(given && question.endOn?.values.includes(given.value));
}

/**
 * The conversation this sender finished within the hour before `atMs`, when it holds an answer to every
 * question they are asked. A closed conversation says only that it is over, so the answers are what decide.
 * `finishedBy` leaves out one that finished after the file came. Throws on a failed read.
 */
export async function chatJustAnswered(waId: string, atMs: number, finishedBy?: string): Promise<AnsweredChat | null> {
  let read = recruitmentDb().from(SESSIONS_TABLE).select(CHAT_COLUMNS).eq("wa_id", waId).not("completed_at", "is", null);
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

type ReadCv = { fields: ExtractedCandidateFields };

/** What the documents on a record print. Any one of them can be a certificate that names nobody. */
async function cvsOnRecord(candidateId: string): Promise<ReadCv[]> {
  const { data, error } = await recruitmentDb()
    .from("ats_candidate_cv_extractions")
    .select("extracted_fields")
    .eq("candidate_id", candidateId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw error;
  return ((data ?? []) as Array<{ extracted_fields: ExtractedCandidateFields | null }>).flatMap(({ extracted_fields: fields }) =>
    fields ? [{ fields }] : [],
  );
}

/** This conversation and any the sender has had since, newest first. */
async function chatsSince(chat: AnsweredChat): Promise<Chat[]> {
  const { data, error } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .select(CHAT_COLUMNS)
    .eq("wa_id", chat.wa_id)
    .neq("id", chat.id)
    .order("started_at", { ascending: false })
    .limit(5);
  if (error) throw error;
  const since = ((data ?? []) as unknown as Chat[]).filter(
    (other) => !other.completed_at || Date.parse(other.completed_at) > Date.parse(chat.completed_at),
  );
  return [...since, chat];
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

/**
 * The same file, read: gives the answers to the record it made, or asks whoever it belongs to. False when it is
 * no business of this file's: it was not sent after a finished conversation, or the record has one of its own.
 * Throws when it could not be done, so that the queue tries again: every step can be repeated.
 */
export async function settleFileAfterAnsweredChat(input: {
  candidateId: string;
  contactName: string | null;
  cvWamid: string;
  phoneNumberId: string | null;
  /** When the file reached us, which decides what they had finished by then. */
  queuedAt: string;
  /** Null for somebody who writes from a WhatsApp username. */
  senderPhone: string | null;
  /** When they sent it. The hour is counted from here, exactly as the webhook counted it. */
  sentAt: string | null;
  waId: string;
}): Promise<boolean> {
  if (!isWhatsAppClassifyEnabled()) return false;
  const { candidateId, contactName } = input;
  const queuedMs = Date.parse(input.queuedAt);
  const chat = await chatJustAnswered(
    input.waId,
    Date.parse(input.sentAt ?? "") || queuedMs,
    new Date(queuedMs + QUEUED_FIRST_MS).toISOString(),
  );
  if (!chat) return false;

  // They may have sent somebody else's CV as well, and that person has been asked since: theirs counts too.
  const chats = await chatsSince(chat);
  const owners = await linkSessionsToCandidates(chats, SURE_SESSION_LINK_RULES);
  if ([...owners.values()].includes(candidateId)) return false;

  const read = await cvsOnRecord(candidateId);
  for (const held of chats) {
    const owner = owners.get(held.id);
    const theirs = owner ? await cvsOnRecord(owner) : [];
    const isTheirs = read.some((cv) =>
      owner
        ? theirs.some((known) => clearlyOnePersonsCvs(known, cv, contactName))
        : clearlyTheSendersCv(cv, { chatName: contactName, phone: input.senderPhone }),
    );
    if (!isTheirs) continue;
    if (held.completed_at) {
      // The link comes last: a try that stops half-way is repeated whole. The conversation stays with the person
      // it was held about; a second record only gets the answers.
      await mergeExtraAnswers(candidateId, held.extra_answers, { keepHrAnswers: true });
      await writeClassification(candidateId, held, { finished: true, link: !owner });
    }
    return true;
  }

  // Nobody is asked while this phone is still answering for somebody, or while HR is writing to it.
  if (chats.some((held) => !held.completed_at) || (await hasDeclaredARole(candidateId))) return true;
  if ((await conversationHold(chats[0])) === "person") return true;
  await openConversation({ cvWamid: input.cvWamid, phoneNumberId: input.phoneNumberId, waId: input.waId });
  return true;
}
