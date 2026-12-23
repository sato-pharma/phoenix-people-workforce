// Recruitment / ATS — sending the one-page screening form and taking it back (owner, 22 Dec 2026).
//
// The conversation is the same one (whatsapp-classify-session.ts): the role is still one tap in the
// chat, and the form then carries every question left for that role. With the switch off nothing here
// runs and the chat asks one question at a time, exactly as before.
//
// THE CHAT IS ALWAYS UNDERNEATH. Whatever happens to the form, the applicant can still be asked:
//   * the form could not be sent, or WhatsApp reports it undelivered -> the chat asks at once;
//   * they write or send a voice note instead of opening it          -> the chat asks (an old WhatsApp
//     cannot open a form);
//   * the form left a question unanswered                            -> the chat asks it afterwards.
//
// ONE DOOR FROM THE FORM TO THE CHAT: `askInChatInstead`. It turns `form_waiting` off in one write that
// only one caller can win, so two messages in the same second never bring two questions; and it asks
// nobody who is rejected, hired or in a conversation with HR (whatsapp-conversation-hold.ts).
//
// NOTHING IS TAKEN ON TRUST. The form names its conversation in a token; it must have come from that
// conversation's own number, each answer is checked against what was offered, and one delivery is taken
// once. WhatsApp lets them open the form again, change an answer and send it: the last one sent counts.
//
// NOTHING SENT IS LOST. A form that arrives late, after the chat finished, or while the applicant has
// started again, still counts, and one interrupted half-way is finished by the intake tick.
//
// NEVER THROWS INTO THE WEBHOOK, like every file of this conversation.

import { logError, logWarning } from "@/lib/observability/log";
import { candidateRegionLabels, type CandidateRegionCode } from "@/lib/recruitment/candidate-region";
import { recruitmentDb } from "@/lib/recruitment/db";
import { applyFormAnswersToCandidate } from "@/lib/recruitment/inbound/whatsapp-answer-sync";
import {
  areaMenu,
  areaOtherPromptText,
  backgroundMenu,
  experienceMenu,
  regionMenu,
  salaryPromptText,
  type ClassifyMenu,
} from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import { firstUnansweredBuiltIn } from "@/lib/recruitment/inbound/whatsapp-classify-resume-plan";
import { candidateIsClosed, conversationHold } from "@/lib/recruitment/inbound/whatsapp-conversation-hold";
import {
  askBuiltInQuestion,
  closeSession,
  isWhatsAppClassifyEnabled,
  loadAreasByRegion,
  loadSavedAudiences,
  sessionAreaLabel,
} from "@/lib/recruitment/inbound/whatsapp-classify-session";
import type { SessionRow } from "@/lib/recruitment/inbound/whatsapp-classify-session-row";
import {
  buildScreeningFormData,
  endingMessage,
  formQuestionCount,
  openBuiltInQuestions,
  parseSubmittedForm,
  readFormAnswers,
  screeningFormToken,
  type FormAnswers,
  type ScreeningFormInput,
  type SubmittedForm,
} from "@/lib/recruitment/inbound/whatsapp-form-data";
import { FORM_PAGE_ONE } from "@/lib/recruitment/inbound/whatsapp-form-definition";
import { publishedScreeningFormId } from "@/lib/recruitment/inbound/whatsapp-form-publish";
import { INTERRUPTED_AFTER_MS, sentAgain, writtenBeforeTheForm } from "@/lib/recruitment/inbound/whatsapp-form-waiting";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";
import type { BuiltInQuestionKey } from "@/lib/recruitment/inbound/whatsapp-question-audience";
import { applyPromptOverride, resolvePromptBody } from "@/lib/recruitment/inbound/whatsapp-question-prompts";
import { loadQuestionPromptOverrides } from "@/lib/recruitment/inbound/whatsapp-question-prompts-store";
import { nextActiveQuestion } from "@/lib/recruitment/inbound/whatsapp-screening-questions";
import {
  EXTRA_SESSION_COLUMNS,
  finishExtraQuestionLoop,
  listActiveScreeningQuestions,
  loadAllQuestions,
  startExtraQuestionLoop,
  type ExtraSessionRow,
} from "@/lib/recruitment/inbound/whatsapp-screening-questions-session";
import { isScreeningFormEnabled, screeningFormWords } from "@/lib/recruitment/recruitment-settings-db";
import { findWhatsAppInboxLine } from "@/lib/whatsapp-inbox/lines";
import { parseInboxDelivery } from "@/lib/whatsapp-inbox/webhook-parse";

const SESSIONS_TABLE = "ats_whatsapp_classification_sessions";

/** One question alone is quicker answered in the chat than by opening a form. */
export const FORM_MIN_QUESTIONS = 2;

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────

async function heldExtraAnswers(sessionId: string): Promise<Record<string, string>> {
  const { data, error } = await recruitmentDb()
    .from(SESSIONS_TABLE)
    .select("extra_answers")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) throw error;
  return ((data as { extra_answers: Record<string, string> | null } | null)?.extra_answers ?? {}) as Record<string, string>;
}

/** Everything this applicant's form is filled from, in the owner's wording as it stands now. */
async function formInputFor(session: SessionRow): Promise<ScreeningFormInput> {
  const [overrides, audiences, areasByRegion, questions, heldAnswers, words] = await Promise.all([
    loadQuestionPromptOverrides(),
    loadSavedAudiences(),
    loadAreasByRegion(),
    listActiveScreeningQuestions(session.job_title_family),
    heldExtraAnswers(session.id),
    screeningFormWords(),
  ]);
  const areaMenus = new Map<string, ClassifyMenu>();
  for (const [region, areas] of areasByRegion) {
    const label = candidateRegionLabels[region as CandidateRegionCode];
    if (!label || areas.length === 0) continue;
    areaMenus.set(region, applyPromptOverride(areaMenu(region as CandidateRegionCode, areas), overrides, label));
  }
  return {
    areaMenus,
    areaTypedText: areaOtherPromptText(),
    builtIns: openBuiltInQuestions(session, audiences),
    hasRegion: Boolean(session.region_code || session.region_other_text),
    heldAnswers,
    menus: {
      background: applyPromptOverride(backgroundMenu(), overrides),
      experience: applyPromptOverride(experienceMenu(), overrides),
      region: applyPromptOverride(regionMenu(), overrides),
    },
    questions,
    regionCode: session.region_code,
    salaryText: resolvePromptBody({ defaultBody: salaryPromptText(), key: "salary", overrides }),
    words,
  };
}

/** The chat question the conversation waits on underneath the form. */
function parkedUnderForm(next: BuiltInQuestionKey | null, form: ScreeningFormInput): Record<string, unknown> | null {
  if (next === "area") {
    const listed = Boolean(form.regionCode && form.areaMenus.has(form.regionCode));
    return { step: listed ? "area" : "area_other" };
  }
  if (next) return { step: next };
  const first = nextActiveQuestion(form.questions, new Set(Object.keys(form.heldAnswers)), form.heldAnswers);
  return first ? { extra_current_question_key: first.questionKey, step: "extra" } : null;
}

/**
 * Sends the form for everything still to ask. True when it reached them; false when the chat should
 * ask instead — the switch is off, one question is left, or the form could not be sent.
 */
export async function sendScreeningForm(input: {
  /** The conversation as it is after the answer just given. */
  session: SessionRow;
  /** The next built-in question, or null when only the extra ones are left. */
  next: BuiltInQuestionKey | null;
  phoneNumberId: string | null;
  /** Writes the parked question onto the conversation, with whatever answer led here. */
  park: (columns: Record<string, unknown>) => Promise<void>;
}): Promise<boolean> {
  const { session } = input;
  try {
    if (!(await isScreeningFormEnabled())) return false;
    const line = findWhatsAppInboxLine(session.phone_number_id ?? input.phoneNumberId);
    if (!line) return false;

    const form = await formInputFor(session);
    if (formQuestionCount(form) < FORM_MIN_QUESTIONS) return false;
    const parked = parkedUnderForm(input.next, form);
    if (!parked) return false;
    const formId = await publishedScreeningFormId(line);
    if (!formId) return false;

    // The question before it is no longer the last one sent. Empty until the form's own id is written below,
    // which is how a delivery failure that arrives first is told from another message's (handleUndeliveredForms).
    await input.park({ ...parked, form_sent_at: new Date().toISOString(), form_waiting: true, last_prompt_wamid: null });
    const sent = await sendWhatsAppPayload({
      event: "whatsapp_screening_form_send",
      message: {
        interactive: {
          action: {
            name: "flow",
            parameters: {
              flow_action: "navigate",
              flow_action_payload: { data: buildScreeningFormData(form), screen: FORM_PAGE_ONE },
              flow_cta: form.words.open,
              flow_id: formId,
              flow_message_version: "3",
              flow_token: screeningFormToken(session.id),
            },
          },
          body: { text: form.words.invite },
          type: "flow",
        },
        type: "interactive",
      },
      phoneNumberId: line.phoneNumberId,
      toWaId: session.wa_id,
    });

    await recruitmentDb()
      .from(SESSIONS_TABLE)
      .update(
        sent.ok
          ? { last_prompt_wamid: sent.wamid, updated_at: new Date().toISOString() }
          : { form_sent_at: null, form_waiting: false },
      )
      .eq("id", session.id)
      // The chat may already have taken over: a delivery failure can arrive before this line does.
      .eq("form_waiting", true);
    return sent.ok;
  } catch (error) {
    logError("The WhatsApp screening form could not be sent; the chat asks instead", {
      error,
      labels: { event: "whatsapp_screening_form_send_failed" },
    });
    await stopWaitingForForm(session.id);
    return false;
  }
}

/** The form is no longer what they were last sent. Best effort. */
async function stopWaitingForForm(sessionId: string): Promise<void> {
  try {
    await recruitmentDb().from(SESSIONS_TABLE).update({ form_waiting: false }).eq("id", sessionId);
  } catch (error) {
    logError("A conversation could not be taken off the screening form", {
      error,
      labels: { event: "whatsapp_screening_form_unpark_failed" },
    });
  }
}

// ── From the form to the chat ────────────────────────────────────────────────────────────────────

type FormSessionRow = ExtraSessionRow & {
  completed_at: string | null;
  form_answered_at: string | null;
  form_sent_at: string | null;
  updated_at: string | null;
};

// A function, not a constant: this file and its neighbours import each other.
const formSessionColumns = () => `${EXTRA_SESSION_COLUMNS},completed_at,form_answered_at,form_sent_at,updated_at`;

/** Asks the first question still unanswered, or finishes when there is none (or an answer ended it). */
async function askNextOrFinish(
  session: ExtraSessionRow,
  phoneNumberId: string | null,
  endedWith: string | null = null,
): Promise<{ outcome: "advanced" | "completed"; sent: boolean }> {
  if (endedWith) {
    await finishExtraQuestionLoop(session, phoneNumberId, endedWith);
    return { outcome: "completed", sent: true };
  }
  const held = session.extra_answers ?? {};
  const missing = firstUnansweredBuiltIn({ ...session, extra_answers: held }, await loadSavedAudiences());
  if (missing) {
    const asked = await askBuiltInQuestion({
      next: missing,
      park: async (step) => {
        await recruitmentDb()
          .from(SESSIONS_TABLE)
          .update({ step, updated_at: new Date().toISOString() })
          .eq("id", session.id);
      },
      phoneNumberId,
      session,
    });
    return { outcome: "advanced", sent: asked.sent };
  }
  const active = await listActiveScreeningQuestions(session.job_title_family);
  if (nextActiveQuestion(active, new Set(Object.keys(held)), held)) {
    return { outcome: "advanced", sent: await startExtraQuestionLoop(session, phoneNumberId, active) };
  }
  await finishExtraQuestionLoop({ ...session, extra_answers: held }, phoneNumberId);
  return { outcome: "completed", sent: true };
}

/**
 * `asked`: the chat asked its next question. `already_asked`: another message a moment ago made it.
 * `person` and `closed`: nobody is asked (whatsapp-conversation-hold.ts). `failed`: it could not be
 * sent, and the form still waits, so the next message tries again.
 */
export type AskInChatOutcome = "asked" | "already_asked" | "person" | "closed" | "failed";

/** The chat asks what is still unanswered, because the form is not going to. The form still counts if it comes back. */
export async function askInChatInstead(
  session: SessionRow & { updated_at?: string | null },
  phoneNumberId: string | null,
): Promise<AskInChatOutcome> {
  const hold = await conversationHold(session);
  if (hold === "closed") {
    await closeSession(session.id, "candidate_closed");
    return "closed";
  }
  if (hold) return hold;

  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .update({ form_waiting: false, updated_at: new Date().toISOString() })
    .eq("id", session.id)
    .eq("form_waiting", true)
    .is("completed_at", null)
    .select(EXTRA_SESSION_COLUMNS);
  if (error) throw error;
  const claimed = ((data ?? []) as unknown as ExtraSessionRow[])[0];
  if (!claimed) return "already_asked";

  let sent = false;
  try {
    sent = (await askNextOrFinish(claimed, phoneNumberId)).sent;
  } finally {
    if (!sent) await waitForFormAgain(session.id);
  }
  return sent ? "asked" : "failed";
}

/** The chat question did not reach them, so the form is still what they were last sent. Best effort. */
async function waitForFormAgain(sessionId: string): Promise<void> {
  try {
    await recruitmentDb().from(SESSIONS_TABLE).update({ form_waiting: true }).eq("id", sessionId).is("completed_at", null);
  } catch (error) {
    logError("A conversation could not be put back on the screening form", {
      error,
      labels: { event: "whatsapp_screening_form_rewait_failed" },
    });
  }
}

/**
 * A voice note, a location or a shared contact while the form waits: they are trying to say something the
 * form did not let them, so the chat asks. Null when no form waits, and the message goes on as usual.
 */
export async function handleWordlessWhileFormWaits(input: {
  waId: string;
  phoneNumberId: string | null;
  sentAt: string | null;
}): Promise<AskInChatOutcome | "waiting_on_form" | null> {
  if (!isWhatsAppClassifyEnabled()) return null;
  try {
    const { data, error } = await recruitmentDb()
      .from(SESSIONS_TABLE)
      .select(formSessionColumns())
      .eq("wa_id", input.waId)
      .eq("form_waiting", true)
      .is("completed_at", null)
      .maybeSingle();
    if (error) throw error;
    const session = data as unknown as FormSessionRow | null;
    if (!session) return null;
    if (writtenBeforeTheForm(session, input.sentAt)) return "waiting_on_form";
    return await askInChatInstead(session, input.phoneNumberId);
  } catch (error) {
    logError("A voice note sent instead of the screening form could not be answered", {
      error,
      labels: { event: "whatsapp_screening_form_wordless_failed" },
    });
    return null;
  }
}

/** A failure this soon after sending can arrive before the form's own message id is on the conversation. */
const FAILURE_BEFORE_ID_MS = 60_000;

/**
 * WhatsApp accepts a form first and may report a moment later that it could not be delivered: an old
 * app, or a number that cannot take forms. They saw nothing, so the chat asks. Never throws.
 */
export async function handleUndeliveredForms(payload: unknown): Promise<number> {
  if (!isWhatsAppClassifyEnabled()) return 0;
  let asked = 0;
  try {
    const failed = parseInboxDelivery(payload).statuses.filter((status) => status.status === "failed");
    for (const status of failed) {
      const waiting = () =>
        recruitmentDb().from(SESSIONS_TABLE).select(formSessionColumns()).eq("form_waiting", true).is("completed_at", null);
      let found = await waiting().eq("last_prompt_wamid", status.wamid).limit(1);
      if (!found.error && (found.data ?? []).length === 0 && status.recipient) {
        // Only while the form's own id is not on the conversation yet: once it is, a failure that does not
        // name it is another message's (HR's, the CV acknowledgement), and the form was delivered.
        found = await waiting()
          .eq("wa_id", status.recipient)
          .is("last_prompt_wamid", null)
          .gt("form_sent_at", new Date(Date.now() - FAILURE_BEFORE_ID_MS).toISOString())
          .limit(1);
      }
      if (found.error) throw found.error;
      const session = ((found.data ?? []) as unknown as FormSessionRow[])[0];
      if (!session) continue;
      logWarning("WhatsApp could not deliver a screening form; the chat asks instead", {
        context: { reason: status.failureDetail },
        labels: { event: "whatsapp_screening_form_undelivered" },
      });
      if ((await askInChatInstead(session, null)) === "asked") asked += 1;
    }
  } catch (error) {
    logError("An undelivered screening form could not be replaced by the chat", {
      error,
      labels: { event: "whatsapp_screening_form_undelivered_failed" },
    });
  }
  return asked;
}

// ── Taking it back ───────────────────────────────────────────────────────────────────────────────

export type ScreeningFormReplyOutcome =
  | "disabled"
  | "not_ours"
  | "no_session"
  | "wrong_sender"
  | "already_answered"
  | "failed"
  | "saved"
  | "advanced"
  | "completed";

/** Tries at saving a submitted form before giving up: they pressed Send and believe it went. */
const SAVE_ATTEMPTS = 3;
const SAVE_RETRY_MS = 300;

type SavedForm = {
  session: ExtraSessionRow;
  answers: FormAnswers;
  /** Another region on the form left the chat's area behind; the candidate must not keep it. */
  areaDropped: boolean;
  endedWith: string | null;
};

/**
 * Takes a submitted form: saves every answer at once, on the conversation and on the candidate, then
 * finishes the conversation or asks in the chat whatever the form did not cover.
 *
 * `senderKeys` are the sender's phone number and WhatsApp user id: a conversation is keyed on either.
 * `sentAt` is when they pressed Send, by Meta's clock: it tells a corrected form from a repeat delivery.
 * `failed` means the answers are NOT saved, and WhatsApp should deliver the form again.
 */
export async function handleScreeningFormReply(input: {
  responseJson: string;
  senderKeys: readonly string[];
  phoneNumberId: string | null;
  sentAt?: string | null;
}): Promise<ScreeningFormReplyOutcome> {
  if (!isWhatsAppClassifyEnabled()) return "disabled";
  const submitted = parseSubmittedForm(input.responseJson);
  if (!submitted) return "not_ours";

  let saved: SavedForm | ScreeningFormReplyOutcome | null = null;
  for (let attempt = 1; saved === null; attempt += 1) {
    try {
      saved = await saveSubmittedForm(submitted, input.senderKeys, input.sentAt);
    } catch (error) {
      if (attempt < SAVE_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * SAVE_RETRY_MS));
        continue;
      }
      logError("A submitted WhatsApp screening form could not be saved", {
        error,
        labels: { event: "whatsapp_screening_form_reply_failed" },
      });
      return "failed";
    }
  }
  if (typeof saved === "string") return saved;

  // The answers are on the conversation from here on. Cut short, the intake tick picks it up.
  try {
    const { answers, areaDropped, endedWith, session } = saved;
    const builtIns = areaDropped ? [...answers.answeredBuiltIns, "area" as const] : answers.answeredBuiltIns;
    await applyFormAnswersToCandidate(session, builtIns, answers.extras);
    if (await candidateIsClosed(session)) {
      await closeSession(session.id, "candidate_closed");
      return "saved";
    }
    return (await askNextOrFinish(session, input.phoneNumberId, endedWith)).outcome;
  } catch (error) {
    logError("A saved WhatsApp screening form could not be answered", {
      error,
      labels: { event: "whatsapp_screening_form_answer_failed" },
    });
    return "saved";
  }
}

/** Reads the form against its conversation and writes the answers there, once. Throws on a database error. */
async function saveSubmittedForm(
  submitted: SubmittedForm,
  senderKeys: readonly string[],
  sentAt: string | null | undefined,
): Promise<SavedForm | ScreeningFormReplyOutcome> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .select(formSessionColumns())
    .eq("id", submitted.sessionId)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as FormSessionRow | null;
  if (!row) return "no_session";
  if (!senderKeys.includes(row.wa_id)) {
    logWarning("A screening form came back from another number and was not read", {
      labels: { event: "whatsapp_screening_form_wrong_sender" },
    });
    return "wrong_sender";
  }
  const corrected = Boolean(row.form_answered_at);
  if (row.form_answered_at && !sentAgain(row.form_answered_at, sentAt)) return "already_answered";

  const held = row.extra_answers ?? {};
  const [areasByRegion, questions, asked] = await Promise.all([
    loadAreasByRegion(),
    loadAllQuestions(),
    listActiveScreeningQuestions(row.job_title_family),
  ]);
  const answers = readFormAnswers({
    areasByRegion,
    questions,
    regionCode: row.region_code,
    roleFamily: row.job_title_family,
    values: submitted.values,
  });
  // An answer in the CHAT already ended this application and they were told why. The form does not undo
  // it: the rest of its answers are kept and they are told the same again. An ending that came from the
  // form itself is theirs to correct: a wrong tap on it is put right by sending the form again.
  const endedBefore = row.completed_at && !corrected ? endingMessage(asked, held) : null;
  const extras = endedBefore ? { ...answers.extras, ...held } : { ...held, ...answers.extras };

  const nowIso = new Date().toISOString();
  const columns = {
    ...answers.patch,
    extra_answers: extras,
    extra_current_question_key: null,
    form_answered_at: nowIso,
    form_waiting: false,
    updated_at: nowIso,
  };
  // Taken once: WhatsApp repeats a delivery, and a form can be sent twice. A conversation that closed
  // meanwhile (24 hours passed, or the chat asked everything) opens again for these answers.
  const claim = (extra: Record<string, unknown>) => {
    const update = supabase
      .from(SESSIONS_TABLE)
      .update({ ...columns, ...extra })
      .eq("id", row.id);
    return (row.form_answered_at ? update.eq("form_answered_at", row.form_answered_at) : update.is("form_answered_at", null)).select("id");
  };
  let claimed = await claim({ completed_at: null, step: "extra" });
  const startedAgain = Boolean(row.completed_at) && (claimed.error as { code?: string } | null)?.code === "23505";
  if (startedAgain) claimed = await claim({});
  if (claimed.error) throw claimed.error;
  if ((claimed.data ?? []).length === 0) return "already_answered";

  const session: ExtraSessionRow = {
    ...row,
    ...answers.patch,
    extra_answers: extras,
    extra_current_question_key: null,
    form_waiting: false,
    step: "extra",
  };
  const endedWith = endedBefore ?? answers.endedWith;
  const areaDropped = Boolean(sessionAreaLabel(row)) && !sessionAreaLabel(session);
  if (!startedAgain) return { answers, areaDropped, endedWith, session };
  return { answers, areaDropped, endedWith, session: (await moveIntoOpenConversation(session, answers)) ?? session };
}

/**
 * They had already started another conversation (a new CV) when the old form came back. One number has
 * one open conversation, so the answers go into that one and it carries on from there.
 */
async function moveIntoOpenConversation(old: ExtraSessionRow, answers: FormAnswers): Promise<ExtraSessionRow | null> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .select(EXTRA_SESSION_COLUMNS)
    .eq("wa_id", old.wa_id)
    .is("completed_at", null)
    .maybeSingle();
  if (error) throw error;
  const open = data as unknown as ExtraSessionRow | null;
  if (!open) return null;
  const columns = {
    ...answers.patch,
    ...(open.job_title_family
      ? {}
      : { job_title_family: old.job_title_family, job_title_other_text: old.job_title_other_text }),
    extra_answers: { ...open.extra_answers, ...answers.extras },
    extra_current_question_key: null,
    form_waiting: false,
    step: "extra",
  };
  const { error: writeError } = await supabase
    .from(SESSIONS_TABLE)
    .update({ ...columns, updated_at: new Date().toISOString() })
    .eq("id", open.id);
  if (writeError) throw writeError;
  return { ...open, ...columns } as ExtraSessionRow;
}

// ── Finishing what was cut short ─────────────────────────────────────────────────────────────────

const INTERRUPTED_UNTIL_MS = 24 * 60 * 60 * 1000;
const INTERRUPTED_PER_TICK = 10;

/** Answers saved and no question named; the last salary in and nothing after it; or a form on its way out that never went. */
const INTERRUPTED = [
  "and(step.eq.extra,extra_current_question_key.is.null,form_waiting.eq.false)",
  "and(step.eq.salary,expected_salary.not.is.null,form_waiting.eq.false)",
  "and(form_waiting.eq.true,form_sent_at.is.null)",
].join(",");

/**
 * Carries on conversations cut short because the server restarted in the middle of answering: the
 * applicant did their part and would hear nothing for ever. Once per intake tick, only while WhatsApp
 * still lets us write.
 */
export async function resumeInterruptedConversations(): Promise<number> {
  if (!isWhatsAppClassifyEnabled()) return 0;
  let resumed = 0;
  try {
    const supabase = recruitmentDb();
    const { data, error } = await supabase
      .from(SESSIONS_TABLE)
      .select(formSessionColumns())
      .is("completed_at", null)
      .or(INTERRUPTED)
      .lt("updated_at", new Date(Date.now() - INTERRUPTED_AFTER_MS).toISOString())
      .gt("updated_at", new Date(Date.now() - INTERRUPTED_UNTIL_MS).toISOString())
      .limit(INTERRUPTED_PER_TICK);
    if (error) throw error;
    for (const session of (data ?? []) as unknown as FormSessionRow[]) {
      // HR's message is counted from `updated_at`, so a chat HR is writing in is left exactly as it was read:
      // taking it moves that time, and the next tick would no longer see HR's message and would ask over HR.
      const hold = await conversationHold(session);
      if (hold === "person") continue;
      // Taken by one tick only: the time it was read with must still be on it.
      const { data: taken, error: takeError } = await supabase
        .from(SESSIONS_TABLE)
        .update({ updated_at: new Date().toISOString() })
        .eq("id", session.id)
        .eq("updated_at", session.updated_at as string)
        .select("id");
      if (takeError) throw takeError;
      if ((taken ?? []).length === 0) continue;
      if (session.form_waiting) {
        if ((await askInChatInstead(session, null)) === "asked") resumed += 1;
        continue;
      }
      if (hold === "closed") await closeSession(session.id, "candidate_closed");
      if (hold) continue;
      const asked = await listActiveScreeningQuestions(session.job_title_family);
      await askNextOrFinish(session, null, endingMessage(asked, session.extra_answers ?? {}));
      resumed += 1;
    }
    if (resumed > 0) {
      logWarning("WhatsApp conversations cut short after an answer were carried on", {
        context: { resumed },
        labels: { event: "whatsapp_interrupted_resumed" },
      });
    }
  } catch (error) {
    logError("WhatsApp conversations cut short could not be carried on", {
      error,
      labels: { event: "whatsapp_interrupted_resume_failed" },
    });
  }
  return resumed;
}
