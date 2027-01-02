// The reorder reminder (owner, 31 Dec 2026: "WhatsApp reorder reminder, before the box ends"): ONE paid message to a buyer
// shortly before the boxes run out. The rules, with no database, no network and no clock; the run is ./reorder.ts, the
// reads ./reorder-store.ts, the buyer's answer ./reorder-chat.ts. Light enough for the bot's page to load.
//
// 🔴 IT IS MARKETING, SO EVERY DOUBT MEANS NO MESSAGE. It goes only to a buyer who confirmed, and `reorderRefusal` lists
// every reason not to. The wording carries no health claim, no figure of weight, no result, no price, no delivery time
// and nothing about eating.

import { buildTemplateMessage, type InboxTemplate } from "@/lib/whatsapp-inbox/graph";
import { DO_NOT_TAKE_IT, healthConditionsIn, reportsSideEffect } from "./health-conditions";
import { normaliseArabic, replyIn, SATOSLIM_NAME_FALLBACK, SATOSLIM_OFFERS, type SatoslimAnswers, type SatoslimOutgoing, type SatoslimStepContext } from "./rules";

export const SATOSLIM_REORDER_EVENT = "satoslim_reorder_reminder_template";

/**
 * Meta keeps one template per name: a reworded one goes in under a new name (_v2). {{1}} is the first name. Written so it
 * reads the same to a woman and to a man: no verb is addressed to either.
 */
export const SATOSLIM_REORDER_TEMPLATE = {
  body: "أهلاً {{1}} 🌿\nمعاك فريق ساتوسليم. ممكن يكون طلبك الأخير قرب يخلص.\nلطلب جديد: زرار «أطلب تاني»، ونبعت لك العروض هنا.\nولو الرسايل دي مش مناسبة ليك: زرار «وقف الرسايل».",
  buttons: { again: "أطلب تاني", stop: "وقف الرسايل" },
  language: "ar",
  name: "satoslim_reorder_reminder",
} as const;

export const SATOSLIM_REORDER_PAYLOADS = { again: "SATOSLIM_REORDER", stop: "SATOSLIM_STOP_REMINDERS" } as const;

/** A tap on one of the reminder's own two buttons. */
export function isReorderTap(inbound: { replyId: string | null }): boolean {
  return Object.values<string | null>(SATOSLIM_REORDER_PAYLOADS).includes(inbound.replyId);
}

/** What Meta charges for one marketing message to Egypt, in US dollars (the owner's figure, 31 Dec 2026). */
export const SATOSLIM_REORDER_COST_USD = 0.0644;

// ── When ──

const DAY_MS = 24 * 60 * 60 * 1000;
/** 30 tablets, two a day. */
const DAYS_PER_BOX = 15;
const DAYS_TO_ARRIVE = 3;
const DAYS_BEFORE_THE_END = 3;
/** Never later than this after it was due, so switching it on never messages a backlog. */
export const SATOSLIM_REORDER_LATE_MS = 5 * DAY_MS;
/** The biggest offer. A bigger order is a shop's, and is never reminded. */
export const SATOSLIM_REORDER_BOXES_MAX = Math.max(...SATOSLIM_OFFERS.map((offer) => offer.boxes));
/** The oldest confirmation a reminder can still be due for: the biggest offer, the late days, and the week a buyer had to confirm in. */
export const SATOSLIM_REORDER_LOOKBACK_MS = (SATOSLIM_REORDER_BOXES_MAX * DAYS_PER_BOX + 5 + 7) * DAY_MS;
/** The soonest one can be due after its confirmation. */
export const SATOSLIM_REORDER_SOONEST_MS = DAYS_PER_BOX * DAY_MS;

/**
 * When the reminder is due. Nobody marks an order delivered in the store, so it is counted from the buyer's confirmation:
 * 15 days a box, about 3 days for it to arrive, less 3 days before the last tablet. Null for no whole number of boxes.
 */
export function reorderDueAt(confirmedAt: string, boxes: number): Date | null {
  const from = Date.parse(confirmedAt);
  if (!Number.isFinite(from) || !Number.isInteger(boxes) || boxes < 1 || boxes > SATOSLIM_REORDER_BOXES_MAX) return null;
  return new Date(from + (boxes * DAYS_PER_BOX + DAYS_TO_ARRIVE - DAYS_BEFORE_THE_END) * DAY_MS);
}

// ── To whom ──

export type ReorderRefusal =
  | "not_confirmed"
  | "no_number"
  | "boxes_unknown"
  | "not_due_yet"
  | "too_late"
  | "already_reminded"
  | "cancelled"
  | "returned"
  | "ordered_again"
  | "opted_out"
  | "do_not_take_it"
  | "side_effect";

/** One confirmed order as the reminder judges it: the order that stands (Phoenix's replacement of it, when there is one). */
export type ReorderFacts = {
  decision: string | null;
  waId: string | null;
  confirmedAt: string | null;
  boxes: number;
  /** Easy Orders' status of the order that stands; null when Phoenix holds no copy of it. */
  orderStatus: string | null;
  reminded: boolean;
  returned: boolean;
  orderedAgain: boolean;
  optedOut: boolean;
  answers: SatoslimAnswers | null;
};

/** The order is off, on its way back, or its money is: nothing of it is being used up. */
export const SATOSLIM_NOT_KEPT: ReadonlySet<string> = new Set(["canceled", "paid_failed", "returning_from_delivery", "request_refund", "refund_in_progress", "refunded"]);

/** Every word of the buyer's that a chat keeps: later messages, what went to the team, the change, voice notes. */
export function keptWords(answers: SatoslimAnswers | null): string[] {
  const values = [answers?.later_messages, answers?.needs_human, answers?.unanswered, answers?.change_request, answers?.voice_notes];
  return values.flatMap((value) => (value && typeof value === "object" ? Object.values(value) : [value])).filter((value): value is string => typeof value === "string");
}

/** Why the buyer's own words rule the reminder out, or null. Asked of what the chat keeps, then of the whole inbox. */
export function healthStop(texts: readonly string[]): "do_not_take_it" | "side_effect" | null {
  const flat = texts.map(normaliseArabic).filter(Boolean);
  if (flat.some((text) => healthConditionsIn(text).some((key) => DO_NOT_TAKE_IT.includes(key)))) return "do_not_take_it";
  return flat.some(reportsSideEffect) ? "side_effect" : null;
}

/** Why this buyer gets no reorder reminder now, or null when one is due. */
export function reorderRefusal(facts: ReorderFacts, now: Date): ReorderRefusal | null {
  if (facts.decision !== "confirmed" || !facts.confirmedAt) return "not_confirmed";
  if (!facts.waId) return "no_number";
  const due = reorderDueAt(facts.confirmedAt, facts.boxes);
  if (!due) return "boxes_unknown";
  if (facts.reminded) return "already_reminded";
  if (!facts.orderStatus || SATOSLIM_NOT_KEPT.has(facts.orderStatus.trim().toLowerCase())) return "cancelled";
  if (facts.returned) return "returned";
  if (facts.orderedAgain) return "ordered_again";
  if (facts.optedOut) return "opted_out";
  if (facts.answers?.told_not_to_take === true) return "do_not_take_it";
  const said = healthStop(keptWords(facts.answers));
  if (said) return said;
  if (now.getTime() < due.getTime()) return "not_due_yet";
  return now.getTime() - due.getTime() > SATOSLIM_REORDER_LATE_MS ? "too_late" : null;
}

/** True when this turn sent an approved "do not take it" answer: kept on the chat, so the buyer is never asked to buy again. */
export function toldNotToTake(send: readonly SatoslimOutgoing[], ctx: SatoslimStepContext): boolean {
  const stops = DO_NOT_TAKE_IT.map((key) => replyIn(ctx, `health_${key}`));
  return send.some((outgoing) => outgoing.kind === "text" && stops.some((stop) => outgoing.text.includes(stop)));
}

// ── How many ──

/** The line may start 250 chats in 24 hours, and the order confirmations come first: past this many no reminder goes. */
export const SATOSLIM_REORDER_STARTED_CHATS_STOP = 150;
/** The most one hourly run sends. */
export const SATOSLIM_REORDERS_PER_RUN = 10;

/** How many this run may send: the day's cap, the line's room and the run's own limit, whichever is nearest. */
export function reorderRoom(input: { cap: number; sentToday: number; startedChats: number }): number {
  return Math.max(0, Math.min(SATOSLIM_REORDERS_PER_RUN, input.cap - input.sentToday, SATOSLIM_REORDER_STARTED_CHATS_STOP - input.startedChats));
}

/** Of the buyers whose reminder falls due at these times, how many are messaged in the next 30 days under the daily cap. */
export function reorderForecast(dueTimes: readonly number[], cap: number, now: Date, days = 30): { buyers: number; costUsd: number } {
  const waiting = [...dueTimes].sort((a, b) => a - b);
  let buyers = 0;
  for (let day = 0; day < days; day += 1) {
    const start = now.getTime() + day * DAY_MS;
    while (waiting.length > 0 && start - waiting[0]! > SATOSLIM_REORDER_LATE_MS) waiting.shift();
    const today = Math.min(cap, waiting.filter((due) => due < start + DAY_MS).length);
    waiting.splice(0, today);
    buyers += today;
  }
  return { buyers, costUsd: Math.round(buyers * SATOSLIM_REORDER_COST_USD * 100) / 100 };
}

// ── The message ──

type TwoButtonTemplate = { body: string; buttons: { again: string; stop: string }; language: string; name: string };

/** The request body that submits one of the two paid messages for Meta's review, as marketing. `example` fills its blanks. */
export function twoButtonSubmission(template: TwoButtonTemplate, example: readonly string[]): Record<string, unknown> {
  const { body, buttons, language, name } = template;
  return {
    category: "MARKETING",
    components: [
      { example: { body_text: [[...example]] }, text: body, type: "BODY" },
      { buttons: [buttons.again, buttons.stop].map((text) => ({ text, type: "QUICK_REPLY" })), type: "BUTTONS" },
    ],
    language,
    name,
  };
}

/** One of them as the Cloud API sends it: its blanks filled in order, and the two buttons' payloads. */
export function twoButtonMessage(source: TwoButtonTemplate, values: readonly string[]): Record<string, unknown> & { type: string } {
  const blanks = values.map((_value, index) => ({ example: null, key: `body:${index + 1}`, label: `Message blank ${index + 1}`, name: String(index + 1) }));
  const template: InboxTemplate = {
    bodyFields: blanks,
    bodyText: source.body,
    category: "MARKETING",
    footerText: null,
    headerFields: [],
    headerText: null,
    language: source.language,
    name: source.name,
    parameterFormat: "positional",
    unsupportedReason: null,
  };
  const message = buildTemplateMessage(template, Object.fromEntries(values.map((value, index) => [`body:${index + 1}`, value])));
  const inner = message.template as { components?: Array<Record<string, unknown>> };
  inner.components = [
    ...(inner.components ?? []),
    ...[SATOSLIM_REORDER_PAYLOADS.again, SATOSLIM_REORDER_PAYLOADS.stop].map((payload, index) => ({ index: String(index), parameters: [{ payload, type: "payload" }], sub_type: "quick_reply", type: "button" })),
  ];
  return message;
}

export const reorderSubmissionRequest = (): Record<string, unknown> => twoButtonSubmission(SATOSLIM_REORDER_TEMPLATE, ["منى"]);

/** The reminder as it is sent: the first name and the two buttons. */
export const reorderMessage = (firstName: string | null): Record<string, unknown> & { type: string } => twoButtonMessage(SATOSLIM_REORDER_TEMPLATE, [firstName?.trim() || SATOSLIM_NAME_FALLBACK]);

// ── The link in the answer to «أطلب تاني» ──

/**
 * The store's order form, for a buyer who would rather finish alone: opened at the boxes of the last order when the store
 * sells an offer of that many, else at the form's own choice. 🔴 It carries no phone, name, order number or id, and it goes
 * only in the chat, never in the paid template. Pure.
 */
export function reorderLink(boxes: number | null | undefined): string {
  const offered = SATOSLIM_OFFERS.some((offer) => offer.boxes === boxes);
  return `https://satoslim.myeasyorders.com/products/SatoSlim?${offered ? `boxes=${boxes}&` : ""}utm_source=whatsapp&utm_medium=again&utm_campaign=order_again#sx-order`;
}

// ── "Stop these messages" ──

const MESSAGES_WORD = /^(?:ال|بال)?(?:رسايل|رسائل|مسجات|messages|msgs)$/;
const STOP_WORDS = new Set(["بلاش", "وقف", "وقفو", "وقفوا", "اوقف", "اوقفو", "اوقفوا", "توقف", "ايقاف", "كفايه", "الغي", "الغاء", "متبعتش", "متبعتوش", "ماتبعتش", "ماتبعتوش", "stop", "no"]);
const NOT_WANTED = ["مش عايز", "مش عايزه", "مش عاوز", "مش عاوزه", "مش محتاج", "مش محتاجه"];
const BARE_STOP = new Set(["وقف", "وقفو", "وقفوا", "توقف", "ايقاف", "stop", "unsubscribe"]);

/**
 * True when the buyer asks for no more messages: the button, or words that name the messages ("بلاش رسايل"). A bare
 * "وقف" counts only where `bareStop` says so: while the order itself waits for an answer it may mean "stop the order".
 */
export function asksToStopMessages(inbound: { replyId: string | null; text: string | null }, bareStop: boolean): boolean {
  if (inbound.replyId) return inbound.replyId === SATOSLIM_REORDER_PAYLOADS.stop;
  const flat = normaliseArabic(inbound.text ?? "");
  const words = flat.split(" ").filter(Boolean);
  if (words.length === 1) return bareStop && BARE_STOP.has(words[0]!);
  if (words.length === 0 || words.length > 8 || !words.some((word) => MESSAGES_WORD.test(word))) return false;
  return words.some((word) => STOP_WORDS.has(word)) || NOT_WANTED.some((phrase) => ` ${flat} `.includes(` ${phrase} `));
}
