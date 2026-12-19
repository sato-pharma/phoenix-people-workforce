/**
 * A Satoslim confirmation that Meta refused AFTER it accepted the send. Pure; the reads and writes are in ./delivery.ts.
 *
 * 🔴 WHY THIS EXISTS (19 Dec 2026). Meta answers the send itself "accepted", and only seconds later says, in a status
 * tick on the webhook, that the message failed. That tick was filed in the WhatsApp inbox and never reached the
 * Satoslim chat, so from 17 Dec 11:01 Cairo, when Meta began refusing every paid message because the WhatsApp Business
 * account had no payment method, 96 buyers got nothing while the dashboard and the export said "sent" and "No reply".
 * The owner's word: "Fix the refused flag" — the chat says "Not delivered", and he is told by Telegram.
 */

/** Every refused chat's label starts with this, so the export and the chats page tell it from "No reply". */
export const SATOSLIM_UNDELIVERED_PREFIX = "Not delivered";

/** How far back a refused confirmation is looked for: the chats page's own seven days. */
export const SATOSLIM_UNDELIVERED_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/** A refused message belongs to the chat of the same number whose template went out this close to it. Production on
 * 19 Dec 2026: all 108 refused confirmations of the week sat within one second of their chat's send, none beside two. */
export const SATOSLIM_UNDELIVERED_MATCH_MS = 2 * 60 * 1000;

/** One buyer's wrong number is not an alarm: Telegram is told only once this many were refused since the last alert
 * (and inside the alert window), which is a fault of the account or of Meta, never of one buyer. */
export const SATOSLIM_UNDELIVERED_ALERT_MIN = 3;

/** While the refusals go on, the alert comes again at most this often. */
export const SATOSLIM_UNDELIVERED_ALERT_EVERY_MS = 6 * 60 * 60 * 1000;

export type SatoslimRefusedMessage = {
  contact_wa_id: string | null;
  sent_at: string | null;
  failure_detail: string | null;
};

export type SatoslimDeliveryChat = {
  id: string;
  wa_id: string | null;
  status: string;
  last_inbound_at: string | null;
  template_sent_at: string | null;
};

function time(value: string | null | undefined): number {
  const at = value ? new Date(value).getTime() : Number.NaN;
  return Number.isFinite(at) ? at : Number.NaN;
}

/** Meta's reason in a few plain words: its links and "Visit … to resolve this issue" are dropped. Pure. */
export function undeliveredReason(detail: string | null | undefined): string {
  const text = (detail ?? "").replace(/\s+/g, " ").trim();
  if (/payment method/i.test(text)) return "the WhatsApp Business account has no payment method, so Meta refuses every confirmation";
  if (/undeliverable/i.test(text)) return "Meta could not deliver it to this number";
  const plain = text
    .replace(/\bVisit\b[\s\S]*?\bto resolve this issue\.?/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/, "");
  return plain ? `Meta refused it: ${plain.slice(0, 160)}` : "Meta refused it";
}

/** What the chat's `failure` holds once Meta refused its confirmation. Pure. */
export function undeliveredFailure(detail: string | null | undefined): string {
  return `${SATOSLIM_UNDELIVERED_PREFIX}: ${undeliveredReason(detail)}`.slice(0, 300);
}

/**
 * The chats whose confirmation Meta refused: for each refused message, the chat of the same number whose template
 * went out nearest to it, within SATOSLIM_UNDELIVERED_MATCH_MS. Only a chat still "sent" with no reply from the buyer
 * is marked — a buyer who answered plainly got the message. Each chat once. Pure.
 */
export function matchUndeliveredChats(
  chats: readonly SatoslimDeliveryChat[],
  refused: readonly SatoslimRefusedMessage[],
): Array<{ id: string; failure: string }> {
  const open = chats.filter((chat) => chat.status === "sent" && !chat.last_inbound_at && chat.wa_id && Number.isFinite(time(chat.template_sent_at)));
  const taken = new Set<string>();
  const marks: Array<{ id: string; failure: string }> = [];
  for (const message of refused) {
    const at = time(message.sent_at);
    if (!message.contact_wa_id || !Number.isFinite(at)) continue;
    let best: { id: string; gap: number } | null = null;
    for (const chat of open) {
      if (chat.wa_id !== message.contact_wa_id || taken.has(chat.id)) continue;
      const gap = Math.abs(time(chat.template_sent_at) - at);
      if (gap <= SATOSLIM_UNDELIVERED_MATCH_MS && (!best || gap < best.gap)) best = { gap, id: chat.id };
    }
    if (!best) continue;
    taken.add(best.id);
    marks.push({ failure: undeliveredFailure(message.failure_detail), id: best.id });
  }
  return marks;
}

/**
 * The refusals that would go in an alert now: those since the last alert (or, with none, the last
 * SATOSLIM_UNDELIVERED_ALERT_EVERY_MS), and only when the last alert is that long ago. Fewer than
 * SATOSLIM_UNDELIVERED_ALERT_MIN answers an empty list — no alert. Pure.
 */
export function refusalsToAlert(
  refused: readonly SatoslimRefusedMessage[],
  lastAlertAt: string | null,
  now: Date,
): SatoslimRefusedMessage[] {
  const last = time(lastAlertAt);
  if (Number.isFinite(last) && now.getTime() - last < SATOSLIM_UNDELIVERED_ALERT_EVERY_MS) return [];
  const since = Math.max(Number.isFinite(last) ? last : -Infinity, now.getTime() - SATOSLIM_UNDELIVERED_ALERT_EVERY_MS);
  const recent = refused.filter((message) => time(message.sent_at) > since);
  return recent.length >= SATOSLIM_UNDELIVERED_ALERT_MIN ? recent : [];
}

const CAIRO_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "short", timeZone: "Africa/Cairo" });

export const SATOSLIM_UNDELIVERED_ALERT_TITLE = "Satoslim buyers are not getting their WhatsApp confirmation";

/** The Telegram message: how many, since when, each reason with its count, and what fixes the commonest. Pure. */
export function undeliveredAlertMessage(refused: readonly SatoslimRefusedMessage[]): string {
  const first = Math.min(...refused.map((message) => time(message.sent_at)).filter(Number.isFinite));
  const reasons = new Map<string, number>();
  for (const message of refused) {
    const reason = undeliveredReason(message.failure_detail);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const lines = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `• ${count} × ${reason}`);
  const payment = refused.some((message) => /payment method/i.test(message.failure_detail ?? ""));
  return [
    `Meta refused ${refused.length} Satoslim order confirmations${Number.isFinite(first) ? ` since ${CAIRO_TIME.format(new Date(first))} Cairo` : ""}. Those buyers got no WhatsApp message, so they cannot confirm.`,
    lines.join("\n"),
    payment
      ? "To fix: add a payment method to the WhatsApp Business account in Meta Business Suite, Billing & payments. New orders are greeted again on their own."
      : "Those chats now read \"Not delivered\" on the Satoslim chats page and in the orders export.",
  ].join("\n\n");
}
