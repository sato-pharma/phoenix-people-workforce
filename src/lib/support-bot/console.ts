// Phoenix Support — the owner's console: his own chat with the Phoenix Support bot, where a hand-over
// arrives with buttons under it and he answers without opening Phoenix (Phase 2: "a drafted reply he can
// send, edit, or take over", "a reply sent from his own Telegram").
//
// WHO THIS OBEYS. The person behind the chat, as the desk has just identified them (desk.ts, steps 2 and 3),
// when that person is — AT THAT MOMENT — the Super Admin, or the stand-in he named while his away switch
// is on (`supportDeskRoleOfAccount`). Asked afresh on every button and every reply, from the account's own
// row: the day he is back, the stand-in's buttons stop working with the switch. Anybody else who presses a
// copied button, or swipes a forwarded message, is an employee and is answered as one.
//
// WHAT COUNTS AS HIS REPLY. Only two things, so that he can still write to the bot as any person does:
//   - a text sent as a REPLY (a swipe) to one of the bot's own messages about a ticket, in this chat;
//   - the next text after he pressed "Write my own reply", for ten minutes.
// Anything else he types is read like anybody's message.
//
// NOTHING HERE WRITES TO AN EMPLOYEE. Sending, taking and saving are admin.ts's functions — the same ones
// the screen calls — so a reply from Telegram is refused, recorded and audited exactly like one from Phoenix.
//
// The console speaks English, like the Phoenix Support screen it stands in for. Its words are the owner's
// (or the stand-in's) to read and are never sent to an employee, so they are not part of wording.ts.

import { hrIdLookupKeys, hrIdsMatch, canonicalHrIdKey } from "@/lib/hr-id";
import { ApiError } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { replyToSupportTicket, saveSupportAnswerFromTicket, takeSupportTicket, type SupportDeskActor } from "@/lib/support-bot/admin";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  clearSupportReplyPrompts,
  findSupportConsoleMessage,
  findSupportReplyPrompt,
  loadSupportOwnerDesk,
  recordSupportConsoleMessage,
  type SupportConsoleMessage,
} from "@/lib/support-bot/owner-store";
import {
  SUPPORT_BOT_ADMIN_PATH,
  SUPPORT_REPLY_PROMPT_MINUTES,
  decodeSupportClaudeTap,
  decodeSupportFixTap,
  decodeSupportOutageTap,
  decodeSupportOwnerTap,
  encodeSupportClaudeTap,
  encodeSupportOwnerTap,
  formatSupportTicket,
  supportDeskRoleOfAccount,
  supportPreviewLine,
  type SupportClaudeTap,
  type SupportDeskRole,
  type SupportFixAction,
  type SupportOutageAction,
  type SupportOwnerAction,
} from "@/lib/support-bot/rules";
import { getSupportConversation, type SupportConversation, type SupportPerson } from "@/lib/support-bot/store";
import {
  answerSupportBotTap,
  sendSupportBotMessage,
  type SupportBotButton,
  type SupportBotSendInput,
  type SupportBotSendResult,
} from "@/lib/support-bot/telegram-api";
import type { SupportBotUpdate } from "@/lib/support-bot/telegram-update";

// ── What the console says (pure) ──

const whoOf = (personName: string | null | undefined): string => personName?.trim() || "An employee";

function ownerButton(action: SupportOwnerAction, conversationId: string, label: string): SupportBotButton {
  return { data: encodeSupportOwnerTap({ action, conversationId }), kind: "tap", label };
}

function openInPhoenix(conversationId: string, url: (path: string) => string | null): SupportBotButton[][] {
  const link = url(`${SUPPORT_BOT_ADMIN_PATH}?ticket=${encodeURIComponent(conversationId)}`);
  return link ? [[{ kind: "link", label: "Open in Phoenix", url: link }]] : [];
}

export type SupportConsoleTicket = {
  conversationId: string;
  /** The reply drafted for whoever answers, or null. Shown here; sent to nobody until Send is pressed. */
  draft: string | null;
  kind: "follow_up" | "handover";
  personName: string | null;
  summary: string;
  ticketNumber: number;
};

/**
 * The message a hand-over (or a follow-up on one) arrives as, in the owner's own chat. `claude` adds "Ask Claude
 * to look into it" under a hand-over: the caller offers it only when the task is set up, and only to the Super
 * Admin — a stand-in never sees it.
 */
export function supportConsoleTicketMessage(ticket: SupportConsoleTicket, url: (path: string) => string | null, options: { claude?: boolean } = {}): { buttons: SupportBotButton[][]; text: string } {
  const number = formatSupportTicket(ticket.ticketNumber);
  const who = whoOf(ticket.personName);
  const id = ticket.conversationId;
  if (ticket.kind === "follow_up") {
    return {
      buttons: [[ownerButton("edit", id, "Write a reply")], ...openInPhoenix(id, url)],
      text: [`${number} · ${who} wrote again`, ticket.summary, "", "To answer from here, press the button, or reply to this message with your own words."].join("\n"),
    };
  }
  const draft = ticket.draft?.trim();
  const lines = [`${number} · ${who} needs you`, ticket.summary, ""];
  if (draft) lines.push("Suggested reply. Nothing is sent until you press Send:", draft, "");
  lines.push("To answer from here, press a button, or reply to this message with your own words.");
  const buttons: SupportBotButton[][] = draft
    ? [[ownerButton("send", id, "Send this reply")], [ownerButton("edit", id, "Write my own reply")], [ownerButton("mine", id, "I'll handle it")]]
    : [[ownerButton("edit", id, "Write a reply")], [ownerButton("mine", id, "I'll handle it")]];
  const claude: SupportBotButton[][] = options.claude ? [[{ data: encodeSupportClaudeTap({ id, source: "ticket" }), kind: "tap", label: "Ask Claude to look into it" }]] : [];
  return { buttons: [...buttons, ...claude, ...openInPhoenix(id, url)], text: lines.join("\n") };
}

export type SupportConsoleDigestLine = { personName: string | null; summary: string | null; ticketNumber: number; waitingSinceText: string | null };

/** How many tickets one digest names; the rest are a count, and the screen holds them all. */
export const SUPPORT_DIGEST_LINES = 12;
/**
 * The longest a digest may be. One Telegram message holds 4,096 characters and refuses a longer one whole —
 * the digest would then not arrive in his chat at all. Kept well under, so the count line always fits.
 */
export const SUPPORT_DIGEST_MAX_CHARS = 3_500;

/**
 * The digest: what is still waiting for an answer, oldest first. Null when nothing is waiting.
 * Each ticket is ONE short line (a long summary is cut and says "(more)", never dots), and a ticket whose
 * line would not fit is counted in "And N more" — the screen holds them all.
 */
export function supportConsoleDigestText(kind: "morning" | "repeat", tickets: readonly SupportConsoleDigestLine[]): string | null {
  if (tickets.length === 0) return null;
  const count = `${tickets.length} ${tickets.length === 1 ? "chat is" : "chats are"}`;
  const head = kind === "morning" ? `Phoenix Support — good morning. ${count} waiting for you.` : `Phoenix Support — ${count} still waiting for you.`;
  const lines: string[] = [];
  let length = head.length + 1;
  for (const ticket of tickets.slice(0, SUPPORT_DIGEST_LINES)) {
    const since = ticket.waitingSinceText ? ` (since ${ticket.waitingSinceText})` : "";
    const line = `• ${formatSupportTicket(ticket.ticketNumber)} · ${whoOf(ticket.personName)}${since}: ${supportPreviewLine(ticket.summary) ?? "Needs you"}`;
    if (length + line.length + 1 > SUPPORT_DIGEST_MAX_CHARS) break;
    lines.push(line);
    length += line.length + 1;
  }
  const more = tickets.length > lines.length ? [`And ${tickets.length - lines.length} more, on the Phoenix Support screen.`] : [];
  return [head, "", ...lines, ...more].join("\n");
}

// ── The console itself ──

export type SupportConsolePorts = {
  /** Stops the spinner on a pressed button. Never throws. */
  answerTap(callbackQueryId: string): Promise<void>;
  clearReplyPrompts(chatId: string): Promise<void>;
  /** The person's place on the desk, read afresh from their own account. Null for everybody else. */
  deskRole(person: SupportPerson): Promise<SupportDeskRole | null>;
  findConsoleMessage(chatId: string, telegramMessageId: string): Promise<SupportConsoleMessage | null>;
  findReplyPrompt(chatId: string, since: Date): Promise<SupportConsoleMessage | null>;
  getConversation(id: string): Promise<SupportConversation | null>;
  keepAnswer(input: { actor: SupportDeskActor; conversationId: string }): Promise<{ already: boolean; answer?: { question: string } | null; pending?: boolean }>;
  /** A cheap first answer, allowed to be a minute old: false means "certainly not the desk". Never throws. */
  maybeDesk(person: SupportPerson): Promise<boolean>;
  now(): Date;
  /**
   * One of the three buttons under an outage proposal (outage.ts), answered with the sentence to say back.
   * Plugged in by live.ts — this file does not import outage.ts — and called for the Super Admin only.
   */
  outageTap?(input: { action: SupportOutageAction; actorHrId: string; outageId: string }): Promise<{ buttons: SupportBotButton[][]; text: string }>;
  /** Approve, Do not approve or Undo under a correction a person asked for (fixes.ts). Plugged in by live.ts; the Super Admin only. */
  fixTap?(input: { action: SupportFixAction; actorHrId: string; fixId: string }): Promise<{ buttons: SupportBotButton[][]; text: string }>;
  /** "Ask Claude to look into it" (fix-session.ts). Plugged in by live.ts; the Super Admin only. */
  claudeTap?(input: { actorHrId: string; tap: SupportClaudeTap }): Promise<{ buttons: SupportBotButton[][]; text: string }>;
  recordConsoleMessage(input: { chatId: string; conversationId: string; kind: SupportConsoleMessage["kind"]; telegramMessageId: string }): Promise<void>;
  reply(input: { actor: SupportDeskActor; conversationId: string; text: string }): Promise<{ delivered: boolean; error: string | null; unrecorded?: boolean }>;
  send(input: SupportBotSendInput): Promise<SupportBotSendResult>;
  take(input: { actor: SupportDeskActor; conversationId: string }): Promise<{ delivered: boolean; error: string | null }>;
};

// 🔴 This sentence is said when something failed PART WAY, so it never claims that nothing was sent: a
// reply may already be with the person when the step after it fails. It sends him to look before he retries.
const FAILED = "That did not finish just now. Open the ticket in Phoenix to see what was sent before you try again.";
const NOT_CHECKED = "I could not check who is writing just now, so nothing was done and nothing was sent. Please try again in a moment.";

/** A refusal written for the owner to read (a closed ticket, an empty reply) is said as it is; anything else is not shown. */
function problemText(error: unknown): string {
  if (error instanceof ApiError && error.status < 500) return error.message;
  logError("The Phoenix Support owner console failed.", { error: supportLoggable(error), labels: { event: "support_bot_console_failed" } });
  return FAILED;
}

type Turn = { actor: SupportDeskActor; chatId: string; ports: SupportConsolePorts; role: SupportDeskRole };

/** Says something in the console, and remembers which ticket the message stands for so a swipe on it is a reply. */
async function say(turn: Turn, text: string, options: { buttons?: SupportBotButton[][]; conversationId?: string; kind?: SupportConsoleMessage["kind"] } = {}): Promise<void> {
  const sent = await turn.ports.send({ buttons: options.buttons ?? null, chatId: turn.chatId, text });
  if (sent.ok && sent.messageId && options.conversationId) {
    const conversationId = options.conversationId;
    const kind = options.kind ?? "ticket";
    try {
      await turn.ports.recordConsoleMessage({ chatId: turn.chatId, conversationId, kind, telegramMessageId: sent.messageId });
    } catch (error) {
      // The "type your reply" prompt IS its record: without it the next message would be read as his own
      // question to the bot, so that one failure is told. Any other message was said; only a swipe on it is lost.
      if (kind === "reply_prompt") throw error;
      logError("A Phoenix Support console message was said but could not be remembered; a swipe on it will not be read as a reply.", {
        error: supportLoggable(error),
        labels: { event: "support_bot_console_record_failed" },
      });
    }
  }
}

/** Sends `text` to the employee as this actor's reply, and tells the console what happened. */
async function sendReply(turn: Turn, conversation: SupportConversation, text: string): Promise<void> {
  const ticket = formatSupportTicket(conversation.ticketNumber);
  const who = whoOf(conversation.personName);
  const result = await turn.ports.reply({ actor: turn.actor, conversationId: conversation.id, text });
  // 🔴 From here the reply is decided — delivered or kept as not delivered. Nothing below may turn that into
  // "it failed": a reply box that cannot be closed is said in words, with the button that closes it.
  const boxClosed = await turn.ports.clearReplyPrompts(turn.chatId).then(
    () => true,
    (error) => {
      logError("Phoenix Support could not close the owner's reply box after a reply.", { error: supportLoggable(error), labels: { event: "support_bot_console_prompt_clear_failed" } });
      return false;
    },
  );
  const boxOpen = boxClosed
    ? []
    : [`I could not close the reply box. If you pressed “Write my own reply” in the last ${SUPPORT_REPLY_PROMPT_MINUTES} minutes, the next message you type here still goes to ${who}. Press Cancel to close it.`];
  const cancel = boxClosed ? [] : [[ownerButton("cancel", conversation.id, "Cancel")]];
  if (!result.delivered) {
    await say(turn, [`Not delivered to ${who} on ${ticket}. ${result.error ?? "Telegram refused it."} Your reply is kept on the ticket, marked not delivered.`, ...boxOpen].join("\n\n"), {
      buttons: cancel.length > 0 ? cancel : undefined,
      conversationId: conversation.id,
    });
    return;
  }
  if (result.unrecorded) {
    await say(turn, [`Sent to ${who} on ${ticket}, and it reached them. Phoenix could not keep it on the ticket, so the ticket may still show as waiting. Do not send it again.`, ...boxOpen].join("\n\n"), {
      buttons: cancel.length > 0 ? cancel : undefined,
      conversationId: conversation.id,
    });
    return;
  }
  // Saving an answer for the bot to give again is the Super Admin's alone (admin.ts), so only he is offered it.
  const keep = turn.role === "owner" ? [[ownerButton("keep", conversation.id, "Save this answer for next time")]] : [];
  const buttons = [...keep, ...cancel];
  await say(turn, [`Sent to ${who} on ${ticket}. Reply to this message to write to them again.`, ...boxOpen].join("\n\n"), { buttons: buttons.length > 0 ? buttons : undefined, conversationId: conversation.id });
}

async function pressed(turn: Turn, action: SupportOwnerAction, conversationId: string): Promise<void> {
  if (action === "cancel") {
    await turn.ports.clearReplyPrompts(turn.chatId);
    await say(turn, "Cancelled. Nothing was sent.");
    return;
  }
  const conversation = await turn.ports.getConversation(conversationId);
  if (!conversation) {
    await say(turn, "That ticket could not be found.");
    return;
  }
  const ticket = formatSupportTicket(conversation.ticketNumber);
  const who = whoOf(conversation.personName);
  switch (action) {
    case "send": {
      const draft = conversation.draft?.trim();
      if (!draft) {
        await say(turn, `There is no suggested reply on ${ticket} any more. Press “Write my own reply”, or reply to the ticket's message with your own words.`, {
          buttons: [[ownerButton("edit", conversation.id, "Write my own reply")]],
          conversationId: conversation.id,
        });
        return;
      }
      await sendReply(turn, conversation, draft);
      return;
    }
    case "edit": {
      if (conversation.status !== "handed_over") {
        await say(turn, conversation.status === "closed" ? `${ticket} is closed. ${who} can write to the bot again to open a new one.` : `The bot is still helping with ${ticket}. It reaches you if the bot cannot solve it.`);
        return;
      }
      await turn.ports.clearReplyPrompts(turn.chatId);
      await say(turn, `Type your reply to ${who} on ${ticket} now. The next message you send here in the next ${SUPPORT_REPLY_PROMPT_MINUTES} minutes goes to them as your reply.`, {
        buttons: [[ownerButton("cancel", conversation.id, "Cancel")]],
        conversationId: conversation.id,
        kind: "reply_prompt",
      });
      return;
    }
    case "mine": {
      const result = await turn.ports.take({ actor: turn.actor, conversationId: conversation.id });
      await say(turn, result.delivered ? `You are handling ${ticket}. ${who} has been told somebody has seen it.` : `You are handling ${ticket}. ${who} could not be told: ${result.error ?? "Telegram refused it."}`, { conversationId: conversation.id });
      return;
    }
    case "keep": {
      const saved = await turn.ports.keepAnswer({ actor: turn.actor, conversationId: conversation.id });
      if (saved.pending) {
        // No typed question of the person's on this ticket: kept, switched off, until he writes one.
        await say(turn, "Saved, but switched off: this ticket has no typed question to file it under. Write the question on the Saved answers tab of Phoenix Support, then switch it on.");
        return;
      }
      // The question it was saved under is shown, so he sees what the bot will match it to and can change it.
      const question = saved.answer?.question?.trim();
      const under = question ? ` It is saved under the question: “${supportPreviewLine(question)}”.` : "";
      await say(
        turn,
        saved.already
          ? `That answer is already saved.${under}`
          : `Saved.${under} The bot will give this answer when somebody asks the same question. You can change it or switch it off on the Saved answers tab of Phoenix Support.`,
      );
      return;
    }
  }
}

/**
 * One update from an identified person. True when it was one of the desk's own buttons or replies and has
 * been dealt with; false for everything else, which the desk then reads as any person's message.
 * NEVER THROWS: a failure is told to the owner in a sentence and is never passed on as an employee's message.
 */
export async function handleSupportOwnerUpdate(input: { person: SupportPerson; update: SupportBotUpdate }, ports: SupportConsolePorts): Promise<boolean> {
  const { person, update } = input;
  if (!update.isPrivate) return false;
  const tap = update.kind === "tap" ? decodeSupportOwnerTap(update.data) : null;
  const outageTap = update.kind === "tap" ? decodeSupportOutageTap(update.data) : null;
  const fixTap = update.kind === "tap" ? decodeSupportFixTap(update.data) : null;
  const claudeTap = update.kind === "tap" ? decodeSupportClaudeTap(update.data) : null;
  const anyTap = Boolean(tap || outageTap || fixTap || claudeTap);
  const typed = update.kind === "text" || update.kind === "voice" || update.kind === "photo";
  // Everything that is not one of the desk's buttons, a typed message or a file is nobody's console action.
  if (!anyTap && !typed) return false;
  if (!(await ports.maybeDesk(person))) return false;

  let role: SupportDeskRole | null;
  try {
    role = await ports.deskRole(person);
  } catch (error) {
    logError("The Phoenix Support owner console could not check who is writing.", { error: supportLoggable(error), labels: { event: "support_bot_console_role_failed" } });
    // 🔴 Not known to be the desk, so NOTHING is done — and that is said. A button that silently does
    // nothing leaves him believing a reply went; a typed reply handed on as "anybody's message" would be
    // read by the bot as his own question. The sentence names no ticket and nobody: this chat was the
    // desk's a minute ago (`maybeDesk`), and it may not be now.
    if (anyTap && update.kind === "tap") await ports.answerTap(update.callbackQueryId);
    await ports.send({ chatId: update.chatId, text: NOT_CHECKED }).catch(() => undefined);
    return true;
  }
  if (!role) return false;

  const turn: Turn = { actor: { hrId: person.hrId, loginId: null, name: person.fullName, role }, chatId: update.chatId, ports, role };
  try {
    if (tap && update.kind === "tap") {
      await ports.answerTap(update.callbackQueryId);
      await pressed(turn, tap.action, tap.conversationId);
      return true;
    }
    if (outageTap && update.kind === "tap") {
      await ports.answerTap(update.callbackQueryId);
      // 🔒 The Super Admin alone decides an outage notice: by his answer of 6 Dec 2026 the stand-in does
      // employees' chats and nothing else. A stand-in who presses a forwarded button is told so, in words.
      if (role !== "owner" || !ports.outageTap) {
        await say(turn, "Only the Super Admin decides an outage notice. Nothing was done and nothing was sent.");
        return true;
      }
      const answer = await ports.outageTap({ action: outageTap.action, actorHrId: person.hrId, outageId: outageTap.outageId });
      await say(turn, answer.text, { buttons: answer.buttons.length > 0 ? answer.buttons : undefined });
      return true;
    }
    if (fixTap && update.kind === "tap") {
      await ports.answerTap(update.callbackQueryId);
      // 🔒 A change to a person's record is the Super Admin's alone, like an outage notice (his answer of 6 Dec 2026).
      if (role !== "owner" || !ports.fixTap) {
        await say(turn, "Only the Super Admin decides a change to a person's record. Nothing was changed.");
        return true;
      }
      const answer = await ports.fixTap({ action: fixTap.action, actorHrId: person.hrId, fixId: fixTap.fixId });
      await say(turn, answer.text, { buttons: answer.buttons.length > 0 ? answer.buttons : undefined });
      return true;
    }
    if (claudeTap && update.kind === "tap") {
      await ports.answerTap(update.callbackQueryId);
      if (role !== "owner" || !ports.claudeTap) {
        await say(turn, "Only the Super Admin can ask Claude to look into something. Nothing was started.");
        return true;
      }
      const answer = await ports.claudeTap({ actorHrId: person.hrId, tap: claudeTap });
      await say(turn, answer.text, { buttons: answer.buttons.length > 0 ? answer.buttons : undefined });
      return true;
    }

    // A swipe on one of the bot's messages about a ticket, else the "type your reply" prompt still running.
    const swiped = update.replyToMessageId ? await ports.findConsoleMessage(update.chatId, update.replyToMessageId) : null;
    const target = swiped ?? (await ports.findReplyPrompt(update.chatId, new Date(ports.now().getTime() - SUPPORT_REPLY_PROMPT_MINUTES * 60_000)));
    if (!target) return false;
    if (update.kind !== "text") {
      await say(turn, "Type the reply as text. A voice note or a picture cannot be passed on from here.", { conversationId: target.conversationId });
      return true;
    }
    const conversation = await ports.getConversation(target.conversationId);
    if (!conversation) {
      await say(turn, "That ticket could not be found.");
      return true;
    }
    await sendReply(turn, conversation, update.text);
    return true;
  } catch (error) {
    await ports.send({ chatId: update.chatId, text: problemText(error) }).catch(() => undefined);
    return true;
  }
}

// ── On the real services ──

const SUPER_ADMINS_CACHE_MS = 60_000;
let superAdminKeys: { at: number; keys: Set<string | null> } | null = null;

async function cachedSuperAdminKeys(): Promise<Set<string | null>> {
  if (superAdminKeys && Date.now() - superAdminKeys.at < SUPER_ADMINS_CACHE_MS) return superAdminKeys.keys;
  const keys = new Set((await resolveSuperAdminRecipients()).map((recipient) => canonicalHrIdKey(recipient.hrId)).filter(Boolean));
  superAdminKeys = { at: Date.now(), keys };
  return keys;
}

async function liveMaybeDesk(person: SupportPerson): Promise<boolean> {
  try {
    const desk = await loadSupportOwnerDesk();
    if (desk.away && desk.standInHrId && hrIdsMatch(person.hrId, desk.standInHrId)) return true;
    const key = canonicalHrIdKey(person.hrId);
    return key !== null && (await cachedSuperAdminKeys()).has(key);
  } catch (error) {
    logError("Phoenix Support could not tell whether a chat is the desk's; it is read as an employee's.", { error: supportLoggable(error), labels: { event: "support_bot_console_maybe_failed" } });
    return false;
  }
}

/** The role on the person's own ACTIVE, non-test account, read now. The desk has already refused a leaver. */
async function liveDeskRole(person: SupportPerson): Promise<SupportDeskRole | null> {
  const { data, error } = await getSupabaseAdmin().from("app_auth_users").select("role,is_active,is_test_persona").in("hr_id", hrIdLookupKeys(person.hrId));
  if (error) throw error;
  const accounts = ((data ?? []) as Array<Record<string, unknown>>).filter((row) => row.is_active === true && row.is_test_persona !== true);
  if (accounts.length === 0) return null;
  const role = accounts.some((row) => row.role === "Super Admin") ? "Super Admin" : typeof accounts[0]!.role === "string" ? (accounts[0]!.role as string) : null;
  return supportDeskRoleOfAccount({ hrId: person.hrId, role }, await loadSupportOwnerDesk({ fresh: true }));
}

export function liveSupportConsolePorts(): SupportConsolePorts {
  return {
    answerTap: (callbackQueryId) => answerSupportBotTap(callbackQueryId),
    clearReplyPrompts: clearSupportReplyPrompts,
    deskRole: liveDeskRole,
    findConsoleMessage: findSupportConsoleMessage,
    findReplyPrompt: findSupportReplyPrompt,
    getConversation: getSupportConversation,
    keepAnswer: saveSupportAnswerFromTicket,
    maybeDesk: liveMaybeDesk,
    now: () => new Date(),
    recordConsoleMessage: recordSupportConsoleMessage,
    reply: replyToSupportTicket,
    send: (input) => sendSupportBotMessage(input),
    take: takeSupportTicket,
  };
}
