// Phoenix Support — the desk on the real services: this app's database, Telegram, the AI door, the speech
// engines and the owner's alerts. desk.ts holds every decision; this file only plugs it in.

import { logError } from "@/lib/observability/log";
import { ApiRateLimitError, assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { liveSupportAssistant } from "@/lib/support-bot/assistant-live";
import { handleSupportOwnerUpdate, liveSupportConsolePorts } from "@/lib/support-bot/console";
import { handleSupportBotFailure, handleSupportBotUpdate, type SupportDeskOutcome, type SupportDeskPorts } from "@/lib/support-bot/desk";
import { notifySupportOwner, supportNowIsNight } from "@/lib/support-bot/handover";
import { liveSupportIdentityCodes } from "@/lib/support-bot/identity-code";
import { sendSupportIdentityCodeEmail } from "@/lib/support-bot/identity-email";
import { startSupportClaudeSession } from "@/lib/support-bot/fix-session";
import { pressSupportFixButton, proposeSupportFix } from "@/lib/support-bot/fixes";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { pressSupportOutageButton, tellSupportWriterOfOutages } from "@/lib/support-bot/outage";
import { countSupportAnswerSent, loadActiveSupportAnswers, loadSupportGuideApprovals, loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import { readSupportPicture } from "@/lib/support-bot/picture-reader";
import { SUPPORT_BOT_CONNECT_PATH } from "@/lib/support-bot/rules";
import { liveSupportSelfService } from "@/lib/support-bot/self-service-live";
import {
  claimSupportUpdate,
  consumeSupportHelpLink,
  createSupportConversation,
  findHandedOverSupportConversation,
  findNotificationHrIds,
  findOpenSupportConversation,
  findSupportIdentity,
  listSupportConversationsOfChat,
  loadSupportPerson,
  loadSupportWordingOverrides,
  recordSupportMessage,
  saveSupportIdentity,
  touchSupportIdentity,
  updateSupportConversation,
} from "@/lib/support-bot/store";
import { answerSupportBotTap, sendSupportBotMessage, sendSupportBotTyping, supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";
import { parseSupportBotUpdate } from "@/lib/support-bot/telegram-update";
import { understandSupportMessage } from "@/lib/support-bot/understanding";
import { writeOutSupportVoice } from "@/lib/support-bot/voice";

/**
 * How much one chat may send before the bot stops answering it for a while. A person in trouble sends a
 * handful of messages; forty in ten minutes is a stuck key or somebody leaning on the bot, and each one
 * would otherwise cost a model reading.
 */
export const SUPPORT_CHAT_LIMIT = 40;
export const SUPPORT_CHAT_WINDOW_MS = 10 * 60 * 1000;
/** Telegram re-delivers within hours, never weeks: an update number this old can never be needed again. */
const UPDATE_KEEP_DAYS = 14;

async function claimThrottle(chatId: string): Promise<boolean> {
  try {
    await assertApiRateLimit({ identifier: chatId, limit: SUPPORT_CHAT_LIMIT, scope: "support_bot_chat", windowMs: SUPPORT_CHAT_WINDOW_MS });
    return true;
  } catch (error) {
    if (error instanceof ApiRateLimitError) return false;
    throw error;
  }
}

export function liveSupportDeskPorts(): SupportDeskPorts {
  // The outage, correction and Claude buttons are plugged in here, so console.ts never imports outage.ts or
  // fixes.ts (which read the alert rules of handover.ts, which in turn reads console.ts).
  const consolePorts = {
    ...liveSupportConsolePorts(),
    claudeTap: startSupportClaudeSession,
    fixTap: pressSupportFixButton,
    outageTap: pressSupportOutageButton,
  };
  return {
    assistant: liveSupportAssistant(),
    answerTap: (callbackQueryId) => answerSupportBotTap(callbackQueryId),
    claimThrottle,
    connectUrl: () => supportBotPhoenixUrl(SUPPORT_BOT_CONNECT_PATH),
    consumeHelpLink: consumeSupportHelpLink,
    countAnswerSent: countSupportAnswerSent,
    createConversation: createSupportConversation,
    findHandedOver: findHandedOverSupportConversation,
    findIdentity: findSupportIdentity,
    findNotificationHrIds,
    findOpen: findOpenSupportConversation,
    guideApprovals: loadSupportGuideApprovals,
    identityCodes: liveSupportIdentityCodes({ sendEmail: sendSupportIdentityCodeEmail }),
    // The desk's hours never throw: unreadable settings are the defaults (owner-store.ts).
    isNight: async (now) => supportNowIsNight(await loadSupportOwnerDesk(), now),
    listOfChat: listSupportConversationsOfChat,
    loadPerson: loadSupportPerson,
    loadWording: loadSupportWordingOverrides,
    notifyOwner: notifySupportOwner,
    now: () => new Date(),
    ownerConsole: (input) => handleSupportOwnerUpdate(input, consolePorts),
    phoenixUrl: (path) => supportBotPhoenixUrl(path),
    proposeFix: (proposal) => proposeSupportFix(proposal),
    tellOfOutages: (input) => tellSupportWriterOfOutages(input),
    readPicture: (fileId) => readSupportPicture(fileId),
    recordMessage: recordSupportMessage,
    saveIdentity: saveSupportIdentity,
    savedAnswers: async () => (await loadActiveSupportAnswers()).map(({ answerText, id, question, timesSent }) => ({ answerText, id, question, timesSent })),
    selfService: liveSupportSelfService(),
    send: (input) => sendSupportBotMessage(input),
    touchIdentity: touchSupportIdentity,
    transcribe: (fileId, mimeType) => writeOutSupportVoice(fileId, mimeType),
    typing: (chatId) => sendSupportBotTyping(chatId),
    understand: understandSupportMessage,
    updateConversation: updateSupportConversation,
  };
}

/**
 * Forgets update numbers too old to be re-delivered. These rows hold a number and a time and nothing about
 * anybody, so this is housekeeping of the desk's own de-duplication list — not the retention of chats,
 * which is the owner's decision alone and is not made here. Once in two hundred updates; never throws.
 */
async function forgetOldUpdateNumbers(updateId: number): Promise<void> {
  if (updateId % 200 !== 0) return;
  const before = new Date(Date.now() - UPDATE_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await getSupabaseAdmin().from("support_bot_updates").delete().lt("received_at", before);
  if (error) logError("Phoenix Support could not clear old update numbers.", { error: supportLoggable(error), labels: { event: "support_bot_update_cleanup_failed" } });
}

export type SupportReceiveOutcome = SupportDeskOutcome | "duplicate" | "failed" | "failed_told" | "unreadable";

/**
 * One webhook body, start to finish. The update number is claimed BEFORE anything is done, so a slow
 * answer Telegram retries is never answered twice. A failure to claim throws — the route then answers 500
 * and Telegram delivers the update again later, which is right: nothing was done with it. A failure AFTER
 * the claim never throws; the desk's own failure path decides what the person may truthfully be told.
 */
export async function receiveSupportBotUpdate(body: unknown): Promise<SupportReceiveOutcome> {
  const update = parseSupportBotUpdate(body);
  if (!update) return "unreadable";
  if (!(await claimSupportUpdate(update.updateId))) return "duplicate";
  const ports = liveSupportDeskPorts();
  try {
    const outcome = await handleSupportBotUpdate(update, ports);
    await forgetOldUpdateNumbers(update.updateId);
    return outcome;
  } catch (error) {
    logError("Phoenix Support failed while answering a message.", { error: supportLoggable(error), labels: { event: "support_bot_update_failed", kind: update.kind } });
    return (await handleSupportBotFailure(update, ports)) ? "failed_told" : "failed";
  }
}
