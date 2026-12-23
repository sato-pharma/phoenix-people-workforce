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
 * (and inside the alert window), which is a fault of the account or of Meta, never of one buyer. 🔴 And several
 * buyers' wrong numbers are not one either: `confirmationRefusalsToAlert` counts a refusal about the NUMBER only
 * while those outnumber the confirmations that went through. */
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

/** Meta's "Message Undeliverable": the buyer's number cannot take WhatsApp (easy-orders-plan.ts notes it for the agency). */
export const SATOSLIM_UNDELIVERABLE_REASON = "Meta could not deliver it to this number";

/** A refused chat's whole `failure` when the trouble is the buyer's number: what the note to the store, the second
 * phone (second-phone-shape.ts) and the store's read all match on. */
export const SATOSLIM_UNDELIVERABLE_FAILURE = `${SATOSLIM_UNDELIVERED_PREFIX}: ${SATOSLIM_UNDELIVERABLE_REASON}`;

/** Meta's reason in a few plain words: its links and "Visit … to resolve this issue" are dropped. Pure. */
export function undeliveredReason(detail: string | null | undefined): string {
  const text = (detail ?? "").replace(/\s+/g, " ").trim();
  if (/no payment method/i.test(text)) return "the WhatsApp Business account has no payment method, so Meta refuses every confirmation";
  // Meta's wording once a card is on the account but not yet usable (19 Dec 2026, 19:22 Cairo, minutes after it was added).
  if (/payment method/i.test(text)) return "Meta could not charge the WhatsApp Business account's payment method";
  if (/undeliverable/i.test(text)) return SATOSLIM_UNDELIVERABLE_REASON;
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
  return matchByTime(chats, refused, (chat) => chat.template_sent_at, undeliveredFailure);
}

function matchByTime<Chat extends Pick<SatoslimDeliveryChat, "id" | "wa_id" | "status" | "last_inbound_at">>(
  chats: readonly Chat[],
  refused: readonly SatoslimRefusedMessage[],
  sentAt: (chat: Chat) => string | null | undefined,
  failure: (detail: string | null) => string,
): Array<{ id: string; failure: string }> {
  const open = chats.filter((chat) => chat.status === "sent" && !chat.last_inbound_at && chat.wa_id && Number.isFinite(time(sentAt(chat))));
  const taken = new Set<string>();
  const marks: Array<{ id: string; failure: string }> = [];
  for (const message of refused) {
    const at = time(message.sent_at);
    if (!message.contact_wa_id || !Number.isFinite(at)) continue;
    let best: { id: string; gap: number } | null = null;
    for (const chat of open) {
      if (chat.wa_id !== message.contact_wa_id || taken.has(chat.id)) continue;
      const gap = Math.abs(time(sentAt(chat)) - at);
      if (gap <= SATOSLIM_UNDELIVERED_MATCH_MS && (!best || gap < best.gap)) best = { gap, id: chat.id };
    }
    if (!best) continue;
    taken.add(best.id);
    marks.push({ failure: failure(message.failure_detail), id: best.id });
  }
  return marks;
}

/**
 * 🔴 A REFUSED REMINDER (19 Dec 2026 audit): the reminder (`satoslim_order_reminder`) is a paid template too, and Meta
 * refuses it the same way. Its chat keeps "sent", because the FIRST message did reach the buyer, but the failure says
 * the reminder did not, so the export reads "No reply (reminder not delivered: …)" and never a plain "No reply".
 */
export const SATOSLIM_REMINDER_UNDELIVERED_PREFIX = "Reminder not delivered";

/** What the chat's `failure` holds once Meta refused its reminder. Pure. */
export function reminderUndeliveredFailure(detail: string | null | undefined): string {
  return `${SATOSLIM_REMINDER_UNDELIVERED_PREFIX}: ${undeliveredReason(detail).replace(/every confirmation$/, "every paid message")}`.slice(0, 300);
}

export type SatoslimReminderChat = Pick<SatoslimDeliveryChat, "id" | "wa_id" | "status" | "last_inbound_at"> & { reminder_sent_at: string | null; failure?: string | null };

/** The chats whose reminder Meta refused: matched on `reminder_sent_at` the way a confirmation is on its send; a chat
 * already marked is left alone. Pure. */
export function matchUndeliveredReminders(chats: readonly SatoslimReminderChat[], refused: readonly SatoslimRefusedMessage[]): Array<{ id: string; failure: string }> {
  const unmarked = chats.filter((chat) => !(chat.failure ?? "").startsWith(SATOSLIM_REMINDER_UNDELIVERED_PREFIX));
  return matchByTime(unmarked, refused, (chat) => chat.reminder_sent_at, reminderUndeliveredFailure);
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
  min: number = SATOSLIM_UNDELIVERED_ALERT_MIN,
): SatoslimRefusedMessage[] {
  const since = alertWindowStart(lastAlertAt, now);
  if (since === null) return [];
  const recent = refused.filter((message) => time(message.sent_at) > since);
  return recent.length >= min ? recent : [];
}

/** Where an alert's window starts: the last alert, or one window ago when that is later. Null = told too recently. */
function alertWindowStart(lastAlertAt: string | null, now: Date): number | null {
  const last = time(lastAlertAt);
  if (Number.isFinite(last) && now.getTime() - last < SATOSLIM_UNDELIVERED_ALERT_EVERY_MS) return null;
  return Math.max(Number.isFinite(last) ? last : -Infinity, now.getTime() - SATOSLIM_UNDELIVERED_ALERT_EVERY_MS);
}

/** True when Meta's refusal is about the buyer's NUMBER (it cannot take WhatsApp), never about the account. Pure. */
export function isNumberRefusal(detail: string | null | undefined): boolean {
  return undeliveredReason(detail) === SATOSLIM_UNDELIVERABLE_REASON;
}

/**
 * 🔴 BUYERS' WRONG NUMBERS ARE NEVER AN OUTAGE (owner, 23 Dec 2026, on the alert itself: three numbers that could not
 * take WhatsApp, on a day when 30 of 36 confirmations arrived, told him "Satoslim buyers are not getting their
 * WhatsApp confirmation"). The confirmations' refusals that go in an alert now:
 *  - a refusal about the ACCOUNT (payment, a paused template, any other words of Meta's) counts as before;
 *  - a refusal about the NUMBER (`isNumberRefusal`) counts only while those are at least the threshold AND more than
 *    the confirmations that went through since the same moment: then it is no longer the buyers' numbers.
 * `wentThrough` holds the confirmations Meta did not refuse. Fewer than the threshold answers none. Pure.
 */
export function confirmationRefusalsToAlert(
  refused: readonly SatoslimRefusedMessage[],
  wentThrough: ReadonlyArray<{ sent_at: string | null }>,
  lastAlertAt: string | null,
  now: Date,
): SatoslimRefusedMessage[] {
  const since = alertWindowStart(lastAlertAt, now);
  if (since === null) return [];
  const recent = refused.filter((message) => time(message.sent_at) > since);
  const numbers = recent.filter((message) => isNumberRefusal(message.failure_detail));
  const through = wentThrough.filter((message) => time(message.sent_at) > since).length;
  const numbersAreNews = numbers.length >= SATOSLIM_UNDELIVERED_ALERT_MIN && numbers.length > through;
  const counted = numbersAreNews ? recent : recent.filter((message) => !isNumberRefusal(message.failure_detail));
  return counted.length >= SATOSLIM_UNDELIVERED_ALERT_MIN ? counted : [];
}

/** How many of these refusals are about the buyer's number and inside the longest window an alert can have: under
 * the threshold, the confirmations that went through need not be read at all. Pure. */
export function numberRefusalsInWindow(refused: readonly SatoslimRefusedMessage[], now: Date): number {
  const since = now.getTime() - SATOSLIM_UNDELIVERED_ALERT_EVERY_MS;
  return refused.filter((message) => time(message.sent_at) > since && isNumberRefusal(message.failure_detail)).length;
}

/**
 * 🔴 A REFUSED TEAM ALERT IS NEWS ON ITS OWN (19 Dec 2026: the alerts for orders 25735 and 25751 were refused and
 * stamped as sent, so nobody called those buyers). One is enough to tell him, in the same throttled message.
 */
export const SATOSLIM_TEAM_ALERT_REFUSED_MIN = 1;

/** The order number a refused team alert was about, read from the template's first body parameter. Pure. */
export function teamAlertOrderNumber(payload: unknown): number | null {
  const template = (payload as { template?: { components?: Array<{ type?: string; parameters?: Array<{ text?: unknown }> }> } } | null)?.template;
  const body = template?.components?.find((component) => component?.type === "body");
  const value = Number(String(body?.parameters?.[0]?.text ?? "").trim());
  return Number.isInteger(value) && value > 0 ? value : null;
}

const CAIRO_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "short", timeZone: "Africa/Cairo" });

export const SATOSLIM_UNDELIVERED_ALERT_TITLE = "Satoslim buyers are not getting their WhatsApp confirmation";
export const SATOSLIM_TEAM_ALERT_REFUSED_TITLE = "The Satoslim team was not told about a buyer who needs a person";

export const SATOSLIM_REMINDER_REFUSED_TITLE = "Satoslim reminders are not reaching silent buyers";

/** The alert's title: the confirmations when any were refused, else the team alerts, else the reminders. Pure. */
export function undeliveredAlertTitle(confirmations: readonly SatoslimRefusedMessage[], teamAlerts = 1): string {
  if (confirmations.length > 0) return SATOSLIM_UNDELIVERED_ALERT_TITLE;
  return teamAlerts > 0 ? SATOSLIM_TEAM_ALERT_REFUSED_TITLE : SATOSLIM_REMINDER_REFUSED_TITLE;
}

/** The Telegram message: how many, since when, each reason with its count, and what fixes the commonest. Pure. */
export function undeliveredAlertMessage(
  refused: readonly SatoslimRefusedMessage[],
  teamOrders: readonly (number | null)[] = [],
  reminders: readonly SatoslimRefusedMessage[] = [],
): string {
  const team = teamAlertLine(teamOrders, refused.length > 0);
  const reminder = reminderLine(reminders, refused.length > 0 || teamOrders.length > 0, refused.length === 0);
  if (refused.length === 0) return [team, reminder].filter(Boolean).join("\n\n");
  const first = Math.min(...refused.map((message) => time(message.sent_at)).filter(Number.isFinite));
  const reasons = new Map<string, number>();
  for (const message of refused) {
    const reason = undeliveredReason(message.failure_detail);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const lines = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `• ${count} × ${reason}`);
  const noPayment = refused.some((message) => /no payment method/i.test(message.failure_detail ?? ""));
  const payment = noPayment || refused.some((message) => /payment method/i.test(message.failure_detail ?? ""));
  return [
    `Meta refused ${refused.length} Satoslim order confirmations${Number.isFinite(first) ? ` since ${CAIRO_TIME.format(new Date(first))} Cairo` : ""}. Those buyers got no WhatsApp message, so they cannot confirm.`,
    lines.join("\n"),
    payment
      ? `To fix: ${noPayment ? "add a payment method to" : "check the card on"} the WhatsApp Business account in Meta Business Suite, Billing & payments. New orders are greeted again on their own.`
      : "Those chats now read \"Not delivered\" on the Satoslim chats page and in the orders export.",
    ...(team ? [team] : []),
    ...(reminder ? [reminder] : []),
  ].join("\n\n");
}

function reminderLine(reminders: readonly SatoslimRefusedMessage[], also: boolean, fix: boolean): string {
  if (reminders.length === 0) return "";
  const reasons = [...new Set(reminders.map((message) => undeliveredReason(message.failure_detail)))];
  const payment = reminders.some((message) => /payment method/i.test(message.failure_detail ?? ""));
  return [
    `Meta ${also ? "also " : ""}refused ${reminders.length} reminder${reminders.length === 1 ? "" : "s"} to buyers who had not answered (${reasons.join("; ")}). Their first message did reach them; those chats read "No reply (reminder not delivered)".`,
    ...(payment && fix ? ["To fix: check the payment method on the WhatsApp Business account in Meta Business Suite, Billing & payments."] : []),
  ].join("\n");
}

function teamAlertLine(teamOrders: readonly (number | null)[], also: boolean): string {
  if (teamOrders.length === 0) return "";
  const known = [...new Set(teamOrders.filter((order): order is number => order !== null))].sort((a, b) => a - b);
  const which = known.length > 0 ? ` (order${known.length === 1 ? "" : "s"} ${known.join(", ")})` : "";
  return `Meta ${also ? "also " : ""}refused ${teamOrders.length} alert${teamOrders.length === 1 ? "" : "s"} to the team's line 01050277042${which}, so nobody there was told that these buyers asked for a person. Their questions wait on the Satoslim chats page until someone presses "Answered".`;
}
