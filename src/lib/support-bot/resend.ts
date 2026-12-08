// Phoenix Support — a lost reply, offered again later.
//
// Owner, 8 Dec 2026: "make Phoenix Support send a lost reply again later". The one sender tries a message
// three times inside about 18 seconds (telegram-api.ts). When Telegram was unwell for longer than that, the
// reply used to stay on its ticket as "not delivered" and reach nobody. Now a message kept on a ticket that
// failed in a way that can clear by itself is kept with its exact text and buttons, and every fire of the
// watch (watch.ts, four times an hour) offers what is still owed again. His two answers: for ONE HOUR, and
// for BOTH the bot's replies and the ones he or his stand-in type.
//
// What one fire does with each owed message, oldest first:
//   • its hour has passed                                   → given up; it stays "not delivered"
//   • the conversation went on without it (rules.ts,
//     `supportResendVerdict`), its guide page is no longer
//     approved, or the person may no longer be served      → given up
//   • another fire is sending it right now                  → left alone
//   • otherwise it is CLAIMED (resend-store.ts) and sent, exactly as it was first offered:
//       delivered                          → marked delivered late; a typed reply also marks the ticket answered
//       refused for good (a blocked bot)   → given up, with Telegram's new reason
//       still not taken                    → stays owed for the next fire
//
// 🔴 A TICKET'S MESSAGES KEEP THEIR ORDER. Once one message of a ticket is left owed in a fire, the later
// ones of that ticket wait too: "did that solve it?" never arrives before the answer it asks about.
// 🔴 A FIRE STOPS OFFERING AFTER THREE FAILURES. Telegram is still unwell, each try costs up to 18 seconds,
// and the rest are a few minutes from the next fire.
// 🔴 WHAT IS SENT IS WHAT WAS KEPT, never a text written again: the words the person would have read then.
// The one check made again is the approval of a guide page, because a page he withdrew reaches nobody.
//
//
// 🔴 A GIVE-UP THAT LEAVES THE PERSON WITHOUT THE REPLY IS TOLD TO THE DESK, ONCE (owner, 8 Dec 2026: "make
// Phoenix Support tell me when a lost reply is given up"). One note a fire, whatever the number of tickets,
// by the hand-over's own channel rule (handover.ts): the recipient's own chat with the bot, the bell and the
// phone; the notification bot only for somebody with no such chat; at night the bell alone; never email. It
// names the ticket, the person, what kind of message and why — never the words of the reply. It is NOT sent
// when the conversation simply went on without the message: nobody is left waiting then. Only the fire whose
// own statement ended the message tells (resend-store.ts), so two fires on one row tell once.
//
// The log line names counts and nothing else: no chat, no person, no words.

import { createSystemNotification } from "@/lib/notifications/system";
import { logError, logInfo } from "@/lib/observability/log";
import { liveSupportGuides } from "@/lib/support-bot/guides";
import { SUPPORT_BOT_NOTIFICATION_MODULE, loadSupportAlertRecipients, supportAlertChannels, supportNowIsNight, supportTicketAdminUrl } from "@/lib/support-bot/handover";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadSupportGuideApprovals, loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import {
  claimOwedSupportMessage,
  endOwedSupportMessage,
  keepOwedSupportMessage,
  listOwedSupportMessages,
  listSupportTalkSince,
  markOwedSupportMessageDelivered,
  type SupportOwedMessage,
} from "@/lib/support-bot/resend-store";
import {
  SUPPORT_BOT_ADMIN_PATH,
  SUPPORT_RESEND_BATCH,
  SUPPORT_RESEND_CLAIM_MINUTES,
  SUPPORT_RESEND_FAILURES_PER_FIRE,
  parseSupportResendPayload,
  supportGivenUpNotice,
  supportGivenUpTickets,
  supportResendVerdict,
  type SupportGivenUpMessage,
  type SupportGivenUpReason,
  type SupportGivenUpTicket,
} from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, getSupportConversation, loadSupportPerson, updateSupportConversation } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";

export type SupportResendResult = {
  /** Reached the person on this fire. On a dry run: would have been offered. */
  delivered: number;
  dryRun: boolean;
  /** Given up: the hour passed, the conversation moved on, or it can no longer be sent. */
  ended: number;
  /** Tickets whose given-up reply the desk was told about on this fire. On a dry run: would have been told. */
  toldAbout: number;
  /** How many owed messages this fire read. */
  owed: number;
  /** Offered and again not taken; still owed. */
  stillOwed: number;
  /** Not offered this fire: behind an earlier message of its ticket, being sent by another fire, or after the fire stopped. */
  waiting: number;
};

const GUIDE_KEY = /^guide_(.+)$/;

/** True when the message was a guide page and that page may no longer be sent (withdrawn, or rewritten and not approved again). */
async function guideWithdrawn(message: SupportOwedMessage): Promise<boolean> {
  const key = GUIDE_KEY.exec(message.wordingKey ?? "")?.[1];
  if (!key) return false;
  return !liveSupportGuides(await loadSupportGuideApprovals()).some((guide) => guide.key === key);
}

type Outcome = "delivered" | "ended" | "still_owed" | "waiting";
/** What one message came to. `givenUp` is set when it was given up with the person left without it: the desk is told. */
type Offered = { givenUp?: SupportGivenUpMessage; outcome: Outcome };

async function offerAgain(message: SupportOwedMessage, options: { dryRun: boolean; now: Date }): Promise<Offered> {
  const { dryRun, now } = options;
  const payload = parseSupportResendPayload(message.payload);
  const conversation = await getSupportConversation(message.conversationId);
  const end = async (reason: SupportGivenUpReason | "moved_on", sendError: string | null = null): Promise<Offered> => {
    // Told only when THIS fire's own statement ended it: another fire that read the same row has told already.
    const endedHere = dryRun ? true : await endOwedSupportMessage(message.id, sendError);
    // With no ticket there is nobody to name; when the conversation went on without it, nobody is left waiting.
    if (!endedHere || reason === "moved_on" || !conversation) return { outcome: "ended" };
    return {
      givenUp: {
        conversationId: conversation.id,
        hrId: conversation.hrId,
        kind: payload?.kind ?? null,
        messageId: message.id,
        personName: conversation.personName,
        reason,
        sendError,
        ticketNumber: conversation.ticketNumber,
      },
      outcome: "ended",
    };
  };

  // Nothing readable to send, or no ticket to send it on: it can only be given up.
  if (!payload || !conversation) return end("unreadable");
  const later = await listSupportTalkSince({ chatId: conversation.chatId, conversationId: conversation.id, since: message.createdAt });
  const verdict = supportResendVerdict({ kind: payload.kind, later, now, until: message.until });
  if (verdict !== "send") return end(verdict === "expired" ? "hour" : "moved_on");
  // Somebody who has left, or whose login was switched off, is not written to — the desk's own rule, asked again here.
  if (!(await loadSupportPerson(conversation.hrId))) return end("not_served");
  if (await guideWithdrawn(message)) return end("page_withdrawn");

  // Another fire started on it a moment ago and may still be inside its tries.
  const claimedAt = message.claimedAt ? Date.parse(message.claimedAt) : Number.NaN;
  if (Number.isFinite(claimedAt) && now.getTime() - claimedAt < SUPPORT_RESEND_CLAIM_MINUTES * 60_000) return { outcome: "waiting" };
  if (dryRun) return { outcome: "delivered" };
  if (!(await claimOwedSupportMessage(message, now.toISOString()))) return { outcome: "waiting" };

  const sent = await sendSupportBotMessage({ buttons: payload.buttons, chatId: conversation.chatId, text: payload.text });
  if (!sent.ok) {
    if (sent.mayPass === true) {
      await keepOwedSupportMessage(message.id, sent.error);
      return { outcome: "still_owed" };
    }
    return end("refused", sent.error);
  }
  const at = new Date().toISOString();
  try {
    await markOwedSupportMessageDelivered(message.id, { at, telegramMessageId: sent.messageId });
  } catch {
    // The words are with the person. A row that still says "owed" would send them again on the next fire,
    // so the write gets one more try before the failure is let through.
    await markOwedSupportMessageDelivered(message.id, { at, telegramMessageId: sent.messageId });
  }
  // His own words reached the person: the ticket stops being repeated to him as waiting, as it would have
  // on a first sending (admin.ts). A failure here costs one repeat in a digest, never a second message.
  if (payload.kind === "reply") {
    await updateSupportConversation(conversation, { answeredAt: at }).catch((error) => {
      logError("A Phoenix Support reply arrived late but its ticket could not be marked answered.", { error: supportLoggable(error), labels: { event: "support_bot_resend_answered_failed" } });
    });
  }
  return { outcome: "delivered" };
}

/**
 * Tells whoever answers the desk that replies were given up: ONE note, by the hand-over's own channel rule
 * (`supportAlertChannels`). Returns how many tickets somebody was told about — 0 when nobody could be.
 * A recipient who could not be told costs the others nothing.
 */
async function tellTheDesk(tickets: readonly SupportGivenUpTicket[], now: Date): Promise<number> {
  const notice = supportGivenUpNotice(tickets);
  const first = tickets[0];
  if (!notice || !first) return 0;
  // The database's own answer, not the half-minute copy: who is told changes the moment he switches away on or off.
  const desk = await loadSupportOwnerDesk({ fresh: true });
  const night = supportNowIsNight(desk, now);
  const recipients = await loadSupportAlertRecipients(desk);
  // One ticket opens on that ticket; several open the screen that lists them.
  const only = tickets.length === 1 ? first : null;
  const path = only ? supportTicketAdminUrl(only.conversationId) : SUPPORT_BOT_ADMIN_PATH;
  const link = supportBotPhoenixUrl(path);
  let told = 0;
  for (const recipientHrId of recipients) {
    try {
      const chatId = night ? null : await findSupportChatOfPerson(recipientHrId);
      const sent = chatId
        ? await sendSupportBotMessage({ buttons: link ? [[{ kind: "link", label: only ? "Open the ticket" : "Open Phoenix Support", url: link }]] : null, chatId, text: notice.text })
        : null;
      // It is in their own chat: they were told, whatever happens to the bell below.
      if (sent?.ok === true) told = tickets.length;
      await createSystemNotification({
        actionUrl: path,
        category: "general",
        channels: supportAlertChannels({ inOwnChat: sent?.ok === true, night }),
        // Written out here, not through a variable, so the notification-type registry's reader can follow it.
        eventType: "support_bot_reply_given_up",
        message: notice.text,
        // A message is given up once, so the first one of the note names the note.
        metadata: { idempotencyKey: `support_bot:given_up:${first.messageId}:${recipientHrId}` },
        module: SUPPORT_BOT_NOTIFICATION_MODULE,
        priority: "high",
        recipientHrId,
        ...(only ? { recordId: only.conversationId, subjectHrId: only.hrId } : {}),
        title: notice.title,
      });
      told = tickets.length;
    } catch (error) {
      logError("Phoenix Support could not tell one recipient that a lost reply was given up.", { error: supportLoggable(error), labels: { event: "support_bot_resend_note_failed" } });
    }
  }
  return told;
}

/**
 * One fire: offers again the messages that are still owed. Safe to run twice and to overlap itself.
 * `dryRun` reads and judges, and sends and writes nothing.
 */
export async function runSupportResend(options: { dryRun?: boolean; now?: Date } = {}): Promise<SupportResendResult> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const owed = await listOwedSupportMessages(SUPPORT_RESEND_BATCH);
  const result: SupportResendResult = { delivered: 0, dryRun, ended: 0, owed: owed.length, stillOwed: 0, toldAbout: 0, waiting: 0 };
  /** Tickets with a message left owed in this fire: their later messages wait, so the order holds. */
  const held = new Set<string>();
  /** Given up on this fire with the person left without the reply: the desk is told of these, in one note. */
  const givenUp: SupportGivenUpMessage[] = [];
  let failures = 0;

  for (const message of owed) {
    if (failures >= SUPPORT_RESEND_FAILURES_PER_FIRE || held.has(message.conversationId)) {
      result.waiting += 1;
      continue;
    }
    let outcome: Outcome;
    try {
      const offered = await offerAgain(message, { dryRun, now });
      outcome = offered.outcome;
      if (offered.givenUp) givenUp.push(offered.givenUp);
    } catch (error) {
      // One message that could not be worked on must not cost the others their try.
      logError("Phoenix Support could not offer a lost reply again; it stays owed.", { error: supportLoggable(error), labels: { event: "support_bot_resend_message_failed" } });
      outcome = "waiting";
      failures += 1;
    }
    if (outcome === "delivered") result.delivered += 1;
    else if (outcome === "ended") result.ended += 1;
    else {
      held.add(message.conversationId);
      if (outcome === "still_owed") {
        result.stillOwed += 1;
        failures += 1;
      } else result.waiting += 1;
    }
  }

  if (givenUp.length > 0) {
    const tickets = supportGivenUpTickets(givenUp);
    // The give-ups are already written. A note that cannot be sent is logged and costs the fire nothing:
    // each reply stays on its ticket as not delivered, where the screen shows it.
    result.toldAbout = dryRun
      ? tickets.length
      : await tellTheDesk(tickets, now).catch((error) => {
          logError("Phoenix Support gave up lost replies and could not tell the desk; they are on their tickets as not delivered.", { error: supportLoggable(error), labels: { event: "support_bot_resend_note_failed" } });
          return 0;
        });
  }

  if (result.owed > 0) {
    logInfo("Phoenix Support offered its lost replies again.", {
      labels: { delivered: result.delivered, dryRun, ended: result.ended, event: "support_bot_resend", owed: result.owed, stillOwed: result.stillOwed, toldAbout: result.toldAbout, waiting: result.waiting },
    });
  }
  return result;
}
