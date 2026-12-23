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
// Whose a conversation is comes from the file that opened it, so a later file waits until that one is read.
// 🔴 A DOUBT IS ANYBODY ELSE. One question too many costs an applicant a minute; another person's answers on
// their record, or a chat that never asks them, costs them the job.

import { logError } from "@/lib/observability/log";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import type { ExtractedCandidateFields } from "@/lib/recruitment/cv-extraction-fields";
import { clearlyOnePersonsCvs, clearlyTheSendersCv } from "@/lib/recruitment/inbound/facebook-cv-join";
import { mergeExtraAnswers } from "@/lib/recruitment/inbound/whatsapp-answer-sync";
import { resolveAutoReply } from "@/lib/recruitment/inbound/whatsapp-auto-replies";
import { loadAutoReplyOverrides } from "@/lib/recruitment/inbound/whatsapp-auto-replies-store";
import { CLOSING_OUTRO_DEFAULT, shouldReaskParkedSession } from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import {
  firstUnansweredBuiltIn,
  RESUME_CANDIDATE_COLUMNS,
  sessionPrefillFromCandidate,
  type ResumeCandidateRow,
  type ResumePrefill,
} from "@/lib/recruitment/inbound/whatsapp-classify-resume-plan";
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

/** An answer to every question their role is asked, and none of them the kind that ends an application. */
async function holdsEveryAnswer(held: ResumePrefill): Promise<boolean> {
  const answers = held.extra_answers;
  if (firstUnansweredBuiltIn(held, await loadSavedAudiences())) return false;
  const active = await listActiveScreeningQuestions(held.job_title_family);
  if (nextActiveQuestion(active, new Set(Object.keys(answers)), answers)) return false;
  return !active.some((question) => endedOn(question, answers[question.questionKey]));
}

/** Whether a finished conversation holds an answer to every question they are asked, and nobody has decided on them since. */
const answeredEverything = async (chat: Chat): Promise<boolean> => (await holdsEveryAnswer(chat)) && !(await candidateIsClosed(chat));

/** The last conversation this sender finished within the hour before `atMs`, not after `finishedBy`. Throws on a failed read. */
async function lastFinishedChat(waId: string, atMs: number, finishedBy?: string): Promise<AnsweredChat | null> {
  let read = recruitmentDb().from(SESSIONS_TABLE).select(CHAT_COLUMNS).eq("wa_id", waId).not("completed_at", "is", null);
  if (finishedBy) read = read.lte("completed_at", finishedBy);
  const { data, error } = await read.order("completed_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  const chat = data as unknown as AnsweredChat | null;
  return chat && atMs - Date.parse(chat.completed_at) < ANSWERED_CHAT_MS ? chat : null;
}

/**
 * That conversation, when it holds an answer to every question they are asked. A closed conversation says only
 * that it is over, so the answers are what decide. Throws on a failed read.
 */
export async function chatJustAnswered(waId: string, atMs: number): Promise<AnsweredChat | null> {
  const chat = await lastFinishedChat(waId, atMs);
  return chat && (await answeredEverything(chat)) ? chat : null;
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

/** Every conversation on this phone that is open, or was finished within the hour before `atMs` or since. Newest first. */
async function chatsThatHour(waId: string, atMs: number): Promise<Chat[]> {
  const { data, error } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .select(CHAT_COLUMNS)
    .eq("wa_id", waId)
    .order("started_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return ((data ?? []) as unknown as Chat[]).filter(
    (chat) => !chat.completed_at || atMs - Date.parse(chat.completed_at) < ANSWERED_CHAT_MS,
  );
}

type OpenedBy = Pick<Chat, "applied_candidate_id" | "cv_wamid" | "id" | "wa_id">;

/** The file that opened the conversation is still waiting to be read, so whose it is will be known then. */
async function openingFileIsWaiting(chat: OpenedBy): Promise<boolean> {
  if (!chat.cv_wamid) return false;
  const { data, error } = await recruitmentDb()
    .from("ats_inbound_intake_queue")
    .select("id")
    .eq("channel", "whatsapp")
    .eq("provider_message_id", chat.cv_wamid)
    .is("finished_at", null)
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

const ownersOf = (chats: readonly OpenedBy[]) => linkSessionsToCandidates(chats, SURE_SESSION_LINK_RULES);

/**
 * Question one still waits and another file is here: are the answers to come about the new one? Yes when the first
 * was read and was nobody's CV, a photo say, or came over an hour ago: by then it is as often another applicant.
 * Inside the hour the answers stay with the first, and the same person's newer CV takes them when it is read.
 */
export async function answersAreForTheNewFile(chat: OpenedBy): Promise<boolean> {
  if (await openingFileIsWaiting(chat)) return false;
  if ((await ownersOf([chat])).size === 0) return true;
  const { data, error } = await recruitmentDb()
    .from("ats_cv_intake_events")
    .select("created_at")
    .eq("channel", "whatsapp")
    .eq("provider_message_id", chat.cv_wamid ?? "")
    .limit(1);
  if (error) throw error;
  const [first] = (data ?? []) as Array<{ created_at: string }>;
  return Boolean(first) && Date.now() - Date.parse(first.created_at) >= ANSWERED_CHAT_MS;
}

type OnFile = ResumeCandidateRow & { archived_at: string | null; status: string | null };

async function recordOf(candidateId: string): Promise<OnFile | null> {
  const { data, error } = await recruitmentDb()
    .from("ats_candidates")
    .select(`${RESUME_CANDIDATE_COLUMNS},archived_at,status`)
    .eq("id", candidateId)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as OnFile | null;
}

/**
 * Somebody whose role and salary we have, the first question and the last of the six, and who was not turned down
 * since, has answered before, on this phone or another. A role alone is a chat left half-way, or a Facebook form,
 * unless the record answers all that role is asked: an HR Section Head is never asked the salary.
 */
async function hasAnsweredBefore(record: OnFile | null): Promise<boolean> {
  if (!record || record.status === "rejected" || record.archived_at || !textOrNull(record.declared_role_family)) return false;
  return Boolean(textOrNull(record.declared_expected_salary)) || holdsEveryAnswer(sessionPrefillFromCandidate(record));
}

type FileAfterAnswers = {
  candidateId: string;
  contactName: string | null;
  cvWamid: string;
  /** The queue will not try again: what still cannot be told is a doubt, and a doubt is asked. */
  lastTry?: boolean;
  phoneNumberId: string | null;
  /** When the file reached us, which decides what they had finished by then. */
  queuedAt: string;
  /** Null for somebody who writes from a WhatsApp username. */
  senderPhone: string | null;
  /** When they sent it. The hour is counted from here, exactly as the webhook counted it. */
  sentAt: string | null;
  waId: string;
};

/**
 * The same file, read: gives the answers to the record it made, or asks whoever it belongs to. False when it is
 * no business of this file's: it was not sent after a finished conversation, or the record has one of its own.
 * Throws when it could not be done, so that the queue tries again: every step can be repeated.
 */
export async function settleFileAfterAnsweredChat(input: FileAfterAnswers): Promise<boolean> {
  if (!isWhatsAppClassifyEnabled()) return false;
  const queuedMs = Date.parse(input.queuedAt);
  const sentMs = Date.parse(input.sentAt ?? "") || queuedMs;
  // The hour alone: the webhook went by the answers, and a decision or a new question since must not leave this
  // file with no question and no answers.
  const last = await lastFinishedChat(input.waId, sentMs, new Date(queuedMs + QUEUED_FIRST_MS).toISOString());
  if (!last) return false;
  try {
    return await settle(input, sentMs);
  } catch (error) {
    if (!input.lastTry) throw error;
    logError("Whose file came after a finished WhatsApp chat could not be told, so its owner is asked", {
      error,
      labels: { event: "whatsapp_answered_chat_file_failed", wamid: input.cvWamid },
    });
    if ((await conversationHold(last).catch(() => null)) !== "person") await openConversation(input);
    return true;
  }
}

async function settle(input: FileAfterAnswers, sentMs: number): Promise<boolean> {
  const { candidateId, contactName } = input;
  const thatHour = await chatsThatHour(input.waId, sentMs);
  if (thatHour.some((chat) => chat.cv_wamid === input.cvWamid)) return false;

  // One phone can have answered for two people that hour. Each one's files go to their own conversation, and one
  // that ended half-way or on an answer is nobody's reason to stay quiet.
  const chats: Chat[] = [];
  for (const chat of thatHour) if (!chat.completed_at || (await answeredEverything(chat))) chats.push(chat);
  const owners = await ownersOf(chats);
  if ([...owners.values()].includes(candidateId)) return false;
  for (const chat of chats) {
    if (!owners.has(chat.id) && (await openingFileIsWaiting(chat))) throw new Error("The file that opened this WhatsApp chat is still being read");
  }

  const [read, record] = await Promise.all([cvsOnRecord(candidateId), recordOf(candidateId)]);
  const isTheSenders = read.some((cv) => clearlyTheSendersCv(cv, { chatName: contactName, phone: input.senderPhone }));
  for (const held of chats) {
    const owner = owners.get(held.id);
    const theirs = owner ? await cvsOnRecord(owner) : [];
    const isTheirs = owner ? read.some((cv) => theirs.some((known) => clearlyOnePersonsCvs(known, cv, contactName))) : isTheSenders;
    if (!isTheirs) continue;
    if (held.completed_at) {
      // The link comes last: a try that stops half-way is repeated whole. The conversation stays with the person
      // it was held about; a second record only gets the answers.
      await mergeExtraAnswers(candidateId, held.extra_answers, { keepHrAnswers: true });
      await writeClassification(candidateId, held, { finished: true, link: !owner });
    } else await newerCvTakesTheChat(input);
    return true;
  }

  // Nobody is asked while this phone is still answering for somebody, or while HR is writing to it. Nor is somebody
  // who has answered before, unless answers are left here that may be theirs: asking again is better than losing them.
  const leftWithNobody = chats.some((chat) => chat.completed_at && !owners.has(chat.id));
  if (chats.some((chat) => !chat.completed_at) || (!leftWithNobody && (await hasAnsweredBefore(record)))) return true;
  if ((await conversationHold(thatHour[0])) === "person") return true;
  // Nor a phone whose owner has the job since: what comes from it now is a paper for that.
  const holders = await Promise.all([...(await ownersOf(thatHour)).values()].map(recordOf));
  if (holders.some((holder) => holder?.status === "hired")) return true;
  await openConversation(input);
  return true;
}

/**
 * A CV read while question one still waits. Nothing is answered yet, so when it is clearly the same person's newer
 * one it takes the conversation, and the answers will be on the CV they sent last. Anybody else's leaves it alone.
 * Best effort: a failed read leaves the conversation with the first.
 */
export async function newerCvTakesTheChat(input: { candidateId: string; contactName: string | null; cvWamid: string; waId: string }): Promise<void> {
  const { data, error } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .select(CHAT_COLUMNS)
    .eq("wa_id", input.waId)
    .is("completed_at", null)
    .is("applied_candidate_id", null)
    .maybeSingle();
  if (error) throw error;
  const chat = data as unknown as Chat | null;
  const owner = chat && (await ownersOf([chat])).get(chat.id);
  if (!chat || !owner || owner === input.candidateId) return;
  const [theirs, read] = await Promise.all([cvsOnRecord(owner), cvsOnRecord(input.candidateId)]);
  if (!read.some((cv) => theirs.some((known) => clearlyOnePersonsCvs(known, cv, input.contactName)))) return;
  // Only while no job is chosen, and the write is what says so: they may be answering at this very moment.
  const { error: failed } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .update({ cv_wamid: input.cvWamid })
    .eq("id", chat.id)
    .is("job_title_family", null);
  if (failed) throw failed;
}
