// Phoenix Support — a message the bot STARTED ITSELF that Telegram did not take, offered again later.
//
// Owner, 8 Dec 2026: "make Phoenix Support send its own lost messages again too". The replies on a ticket
// have been offered again for one hour since that morning (resend.ts). The four things the bot writes first
// to an employee were still one sending: a reminder of a returned request, a new joiner's page, an outage
// notice and "it works again" were claimed by their key, and on a failure kept as failed and never tried
// again — so a notice lost to a Telegram that was unwell for a minute reached nobody. Now a failure that can
// clear by itself keeps the message as it was offered (outreach.ts, outage.ts), and every fire of the watch
// (watch.ts, four times an hour) offers what is still owed, for the same ONE HOUR and under the same numbers.
//
// What one fire does with each owed message, oldest first:
//   • its hour has passed                                     → given up; it stays "not delivered"
//   • a reminder or a joiner's page outside the bot's hours   → left owed (so it lapses at its hour)
//   • the person may no longer be served                      → given up
//   • it is no longer true or allowed (rules.ts,
//     `supportOwnResendVerdict`): the notice is off, the page
//     is no longer approved, none of the requests it named
//     is still returned                                       → given up
//   • what it depends on could not be read                    → left owed; nothing is sent on a guess
//   • another fire is sending it right now                    → left alone
//   • otherwise it is CLAIMED (outreach-store.ts) and sent, exactly as it was first offered:
//       delivered                          → marked sent, late; an outage's count of people told is refreshed
//       refused for good (a blocked bot)   → given up, with Telegram's new reason
//       still not taken                    → stays owed for the next fire
//
// 🔴 WHAT IS SENT IS WHAT WAS KEPT, never a text written again.
// 🔴 A FIRE STOPS OFFERING AFTER THREE FAILURES, COUNTED WITH THE REPLIES' PASS (`failedAlready`): when the
// lost replies just met a Telegram that is still unwell, these wait for the next fire instead of costing up
// to 18 seconds each.
// 🔴 NOBODY IS TOLD WHEN ONE OF THESE IS GIVEN UP. The note to the desk is for a reply somebody is waiting
// for on a ticket (resend.ts); these are the bot's own first words, and the Report tab shows each one.
//
// The log line names counts and nothing else: no chat, no person, no words.

import { cairoDayOfWeek, cairoHourMinute } from "@/lib/crm/dates";
import { logError, logInfo } from "@/lib/observability/log";
import { liveSupportGuides, type SupportGuideApprovals } from "@/lib/support-bot/guides";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  claimOwedSupportOutreach,
  endOwedSupportOutreach,
  getSupportOutage,
  keepOwedSupportOutreach,
  listOwedSupportOutreach,
  markOwedSupportOutreachDelivered,
  refreshSupportOutageToldCount,
  type SupportOwedOutreach,
} from "@/lib/support-bot/outreach-store";
import { loadSupportGuideApprovals } from "@/lib/support-bot/owner-store";
import {
  SUPPORT_RESEND_BATCH,
  SUPPORT_RESEND_CLAIM_MINUTES,
  SUPPORT_RESEND_FAILURES_PER_FIRE,
  parseSupportOwnResendPayload,
  supportOutreachAllowedAt,
  supportOwnMessageKeepsHours,
  supportOwnMessageKind,
  supportOwnResendVerdict,
  supportResendIsOver,
} from "@/lib/support-bot/rules";
import { loadSupportReturnedRequests, type SupportReturnedRequest } from "@/lib/support-bot/self-service-live";
import { loadSupportPerson, type SupportPerson } from "@/lib/support-bot/store";
import { sendSupportBotMessage, type SupportBotSendInput, type SupportBotSendResult } from "@/lib/support-bot/telegram-api";

export type SupportOwnResendResult = {
  /** Reached the person on this fire. On a dry run: would have been offered. */
  delivered: number;
  dryRun: boolean;
  /** Given up: the hour passed, it is no longer true or allowed, or it can no longer be sent. */
  ended: number;
  /** How many owed messages this fire read. */
  owed: number;
  /** Offered and again not taken; still owed. */
  stillOwed: number;
  /** Not offered this fire: outside the bot's hours, not readable just now, another fire's, or after the fire stopped. */
  waiting: number;
};

export type SupportOwnResendPorts = {
  approvals(): Promise<SupportGuideApprovals>;
  claim(message: Pick<SupportOwedOutreach, "id" | "tries">, at: string): Promise<boolean>;
  delivered(id: string, input: { also: readonly string[]; at: string }): Promise<void>;
  end(id: string, sendError?: string | null): Promise<boolean>;
  keep(id: string, sendError: string): Promise<void>;
  list(limit: number): Promise<SupportOwedOutreach[]>;
  loadPerson(hrId: string): Promise<SupportPerson | null>;
  /** Is this outage's notice still on. */
  noticeOn(outageId: string): Promise<boolean>;
  refreshTold(outageId: string): Promise<number>;
  /** Null when the list could not be read: nothing is sent, and nothing given up, on a guess. */
  returnedRequests(hrId: string): Promise<SupportReturnedRequest[] | null>;
  send(input: SupportBotSendInput): Promise<SupportBotSendResult>;
};

type Outcome = "delivered" | "ended" | "still_owed" | "waiting";
type Fire = { allowedNow: boolean; dryRun: boolean; now: Date; ports: SupportOwnResendPorts };

async function offerAgain(message: SupportOwedOutreach, fire: Fire): Promise<Outcome> {
  const { allowedNow, dryRun, now, ports } = fire;
  const end = async (sendError: string | null = null): Promise<Outcome> => {
    if (!dryRun) await ports.end(message.id, sendError);
    return "ended";
  };

  const kind = supportOwnMessageKind(message.kind);
  const payload = parseSupportOwnResendPayload(message.payload);
  // Nothing readable to send, or nobody to send it to: it can only be given up.
  if (!kind || !payload || !message.chatId || !message.hrId) return end();
  if (supportResendIsOver(message.until, now)) return end();
  // Outside the bot's own hours nothing is read at all: the message waits, and lapses at its hour.
  if (supportOwnMessageKeepsHours(kind) && !allowedNow) return "waiting";
  // Somebody who has left, or whose login was switched off, is not written to — asked again here, per person.
  if (!(await ports.loadPerson(message.hrId))) return end();

  // Only the one fact this kind depends on is read.
  const noticeOn = kind === "outage" ? (message.outageId ? await ports.noticeOn(message.outageId) : false) : null;
  const guideLive = kind === "joiner_guide" ? (payload.guide ? liveSupportGuides(await ports.approvals()).some((guide) => guide.key === payload.guide) : false) : null;
  const returned = kind === "returned_reminder" ? ((await ports.returnedRequests(message.hrId))?.map((request) => request.key) ?? null) : null;
  const verdict = supportOwnResendVerdict({ allowedNow, guideLive, kind, noticeOn, now, payload, returned, until: message.until });
  if (verdict === "expired" || verdict === "stale") return end();
  if (verdict === "wait") return "waiting";

  // Another fire started on it a moment ago and may still be inside its tries.
  const claimedAt = message.claimedAt ? Date.parse(message.claimedAt) : Number.NaN;
  if (Number.isFinite(claimedAt) && now.getTime() - claimedAt < SUPPORT_RESEND_CLAIM_MINUTES * 60_000) return "waiting";
  if (dryRun) return "delivered";
  if (!(await ports.claim(message, now.toISOString()))) return "waiting";

  const sent = await ports.send({ chatId: message.chatId, text: payload.text });
  if (!sent.ok) {
    if (sent.mayPass === true) {
      await ports.keep(message.id, sent.error);
      return "still_owed";
    }
    return end(sent.error);
  }
  const at = new Date().toISOString();
  try {
    await ports.delivered(message.id, { also: payload.also, at });
  } catch {
    // The words are with the person. A row that still says "owed" would send them again on the next fire,
    // so the write gets one more try before the failure is let through.
    await ports.delivered(message.id, { also: payload.also, at });
  }
  // "It works again" goes to the people an outage's notice reached, and its count is what he reads: both
  // are taken from the rows, which now include this one. A failure here costs a count, never a message.
  if (kind === "outage" && message.outageId) {
    await ports.refreshTold(message.outageId).catch((error) => {
      logError("A Phoenix Support outage notice arrived late but the count of people told could not be refreshed.", { error: supportLoggable(error), labels: { event: "support_bot_resend_own_count_failed" } });
    });
  }
  return "delivered";
}

/**
 * One fire: offers again the bot's own messages that are still owed. Safe to run twice and to overlap itself.
 * `dryRun` reads and judges, and sends and writes nothing. `failedAlready`: how many messages Telegram did
 * not take earlier in this same fire (the lost replies, resend.ts) — the limit of three is one limit.
 */
export async function runSupportOwnResend(options: { dryRun?: boolean; failedAlready?: number; now?: Date } = {}, ports: SupportOwnResendPorts = liveSupportOwnResendPorts()): Promise<SupportOwnResendResult> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const owed = await ports.list(SUPPORT_RESEND_BATCH);
  const result: SupportOwnResendResult = { delivered: 0, dryRun, ended: 0, owed: owed.length, stillOwed: 0, waiting: 0 };
  const fire: Fire = { allowedNow: supportOutreachAllowedAt(cairoHourMinute(now).hour, cairoDayOfWeek(now)), dryRun, now, ports };
  let failures = Math.max(0, Math.trunc(options.failedAlready ?? 0));

  for (const message of owed) {
    if (failures >= SUPPORT_RESEND_FAILURES_PER_FIRE) {
      result.waiting += 1;
      continue;
    }
    let outcome: Outcome;
    try {
      outcome = await offerAgain(message, fire);
    } catch (error) {
      // One message that could not be worked on must not cost the others their try.
      logError("Phoenix Support could not offer one of its own lost messages again; it stays owed.", { error: supportLoggable(error), labels: { event: "support_bot_resend_own_message_failed" } });
      outcome = "waiting";
      failures += 1;
    }
    if (outcome === "delivered") result.delivered += 1;
    else if (outcome === "ended") result.ended += 1;
    else if (outcome === "still_owed") {
      result.stillOwed += 1;
      failures += 1;
    } else result.waiting += 1;
  }

  if (result.owed > 0) {
    logInfo("Phoenix Support offered its own lost messages again.", {
      labels: { delivered: result.delivered, dryRun, ended: result.ended, event: "support_bot_resend_own", owed: result.owed, stillOwed: result.stillOwed, waiting: result.waiting },
    });
  }
  return result;
}

// ── On the real services ──

export function liveSupportOwnResendPorts(): SupportOwnResendPorts {
  return {
    approvals: loadSupportGuideApprovals,
    claim: claimOwedSupportOutreach,
    delivered: markOwedSupportOutreachDelivered,
    end: endOwedSupportOutreach,
    keep: keepOwedSupportOutreach,
    list: listOwedSupportOutreach,
    loadPerson: loadSupportPerson,
    noticeOn: async (outageId) => (await getSupportOutage(outageId))?.status === "announced",
    refreshTold: refreshSupportOutageToldCount,
    returnedRequests: loadSupportReturnedRequests,
    send: (input) => sendSupportBotMessage(input),
  };
}
