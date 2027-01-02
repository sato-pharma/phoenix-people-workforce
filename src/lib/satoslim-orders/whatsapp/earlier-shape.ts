// The message to earlier buyers (owner, 1 Jan 2027: "the people who bought from us more than once ... and those who bought
// once, a while ago. One box: write to them again. Two boxes, two months ago: offer three"). The rules, with no database,
// no network and no clock; the run is ./reorder.ts, the reads ./earlier-store.ts, the buyer's answer ./reorder-chat.ts.
//
// 🔴 HARDLY ANY OF THEM EVER WROTE TO US ON WHATSAPP, AND THE LINE THAT WRITES TO THEM CARRIES THE ORDER CONFIRMATIONS. So it
// has its own switch (default OFF), it takes only what the reorder reminder leaves of the one daily cap, it stops the
// moment Meta no longer calls the number healthy, and every doubt means no message. No claim, no figure of weight.

import { healthConditionsIn } from "./health-conditions";
import { healthStop, keptWords, SATOSLIM_NOT_KEPT, SATOSLIM_REORDER_BOXES_MAX, SATOSLIM_REORDER_TEMPLATE, twoButtonMessage, twoButtonSubmission } from "./reorder-shape";
import { formatEgp, normaliseArabic, offerName, SATOSLIM_NAME_FALLBACK, SATOSLIM_OFFERS, type SatoslimAnswers, type SatoslimOffer } from "./rules";

export const SATOSLIM_EARLIER_EVENT = "satoslim_earlier_buyers_template";

/** {{1}} is the first name, {{2}} the offer in words, filled from SATOSLIM_OFFERS, so it is always the store's own price. */
export const SATOSLIM_EARLIER_TEMPLATE = {
  body: "أهلاً {{1}} 🌿\nمعاك فريق ساتوسليم، وشكرًا على طلبك اللي فات.\nالعرض المرة دي: {{2}}.\nلطلب جديد: زرار «أطلب تاني».\nولو الرسايل دي مش مناسبة ليك: زرار «وقف الرسايل».",
  buttons: SATOSLIM_REORDER_TEMPLATE.buttons,
  language: "ar",
  name: "satoslim_earlier_buyers",
} as const;

/** The store's own shipping, to every governorate. */
const SHIPPING_EGP = 75;

// ── What is offered ──

/** One box last time: two now. Two: three. Three stays three, and four or five is the five. */
const NEXT_BOXES: Record<number, SatoslimOffer["boxes"]> = { 1: 2, 2: 3, 3: 3, 4: 5, 5: 5 };

export function earlierOffer(boxes: number): SatoslimOffer | null {
  return SATOSLIM_OFFERS.find((offer) => offer.boxes === NEXT_BOXES[boxes]) ?? null;
}

/** "3 علب بـ 660 جنيه بدل 990، والشحن 75 جنيه": the numbers the offers list under أطلب تاني shows too. */
export function earlierOfferWords(offer: SatoslimOffer): string {
  return `${offerName(offer)} بـ ${formatEgp(offer.price)} جنيه بدل ${formatEgp(offer.was)}، والشحن ${SHIPPING_EGP} جنيه`;
}

// ── To whom ──

const DAY_MS = 24 * 60 * 60 * 1000;
/** A month for each box, as the owner counts it. At two tablets a day a box ends sooner, so nobody is written to early. */
export const SATOSLIM_EARLIER_DAYS_PER_BOX = 30;
/** Older than this the number may be somebody else's by now. */
export const SATOSLIM_EARLIER_OLDEST_DAYS = 240;

export type EarlierRefusal =
  | "no_number"
  | "boxes_unknown"
  | "not_on_whatsapp"
  | "too_soon"
  | "too_old"
  | "already_written_to"
  | "cancelled"
  | "returned"
  | "opted_out"
  | "do_not_take_it"
  | "side_effect"
  | "illness";

/** One buyer as the message judges them: the latest order, and whatever any of their orders says against it. */
export type EarlierFacts = {
  waId: string | null;
  orderedAt: string;
  boxes: number;
  /** The Easy Orders statuses of ALL their orders. */
  statuses: readonly (string | null)[];
  /** Any of their orders is on the returns sheet. */
  returned: boolean;
  /** They cancelled any order on WhatsApp. */
  cancelledInChat: boolean;
  /** One of our messages to them could not be delivered. */
  unreachable: boolean;
  optedOut: boolean;
  /** Their latest order already had its one paid message, the reorder reminder's included. */
  writtenTo: boolean;
  /** What each of their chats keeps. */
  answers: readonly (SatoslimAnswers | null)[];
};

/** Stricter than the reminder's: any illness a buyer ever named keeps an offer from them, not the three "do not take it". */
export function earlierHealthStop(texts: readonly string[]): "do_not_take_it" | "side_effect" | "illness" | null {
  return healthStop(texts) ?? (texts.some((text) => healthConditionsIn(normaliseArabic(text)).length > 0) ? "illness" : null);
}

/** Why this earlier buyer is not written to now, or null. */
export function earlierRefusal(facts: EarlierFacts, now: Date): EarlierRefusal | null {
  if (!facts.waId) return "no_number";
  const ordered = Date.parse(facts.orderedAt);
  if (!Number.isFinite(ordered) || !Number.isInteger(facts.boxes) || facts.boxes < 1 || facts.boxes > SATOSLIM_REORDER_BOXES_MAX) return "boxes_unknown";
  if (facts.writtenTo) return "already_written_to";
  if (facts.cancelledInChat || facts.statuses.length === 0 || facts.statuses.some((status) => !status || SATOSLIM_NOT_KEPT.has(status.trim().toLowerCase()))) return "cancelled";
  if (facts.returned) return "returned";
  if (facts.unreachable) return "not_on_whatsapp";
  if (facts.optedOut) return "opted_out";
  if (facts.answers.some((answers) => answers?.told_not_to_take === true)) return "do_not_take_it";
  const said = earlierHealthStop(facts.answers.flatMap(keptWords));
  if (said) return said;
  const days = (now.getTime() - ordered) / DAY_MS;
  if (days < facts.boxes * SATOSLIM_EARLIER_DAYS_PER_BOX) return "too_soon";
  return days > SATOSLIM_EARLIER_OLDEST_DAYS ? "too_old" : null;
}

/** Who goes first: whoever bought more than once, then the latest order. */
export function earlierFirst(a: { orders: number; orderedAt: string }, b: { orders: number; orderedAt: string }): number {
  return Number(b.orders > 1) - Number(a.orders > 1) || Date.parse(b.orderedAt) - Date.parse(a.orderedAt);
}

// ── The message ──

export function earlierSubmissionRequest(): Record<string, unknown> {
  return twoButtonSubmission(SATOSLIM_EARLIER_TEMPLATE, ["منى", earlierOfferWords(earlierOffer(2)!)]);
}

/** Null when there is no offer for that many boxes. */
export function earlierMessage(firstName: string | null, boxes: number): (Record<string, unknown> & { type: string }) | null {
  const offer = earlierOffer(boxes);
  return offer ? twoButtonMessage(SATOSLIM_EARLIER_TEMPLATE, [firstName?.trim() || SATOSLIM_NAME_FALLBACK, earlierOfferWords(offer)]) : null;
}
