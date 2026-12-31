import type { NewEasyOrder } from "../easy-orders-client";
import { easyOrdersPhone, egyptianMobileE164, satoslimUnits, type EasyOrdersOrder } from "../normalize";
import { correctedAddressText } from "./address-form";
import { SATOSLIM_UNDELIVERABLE_REASON, SATOSLIM_UNDELIVERED_PREFIX } from "./delivery-shape";
import { formatEgp, offerName, satoslimOfferChoice, SATOSLIM_OFFERS, SATOSLIM_ROUTE_WINDOW_MS, SATOSLIM_SKIP_WORDS, type SatoslimAnswers, type SatoslimOffer } from "./rules";

/**
 * WHAT THE WHATSAPP BOT OWES EASY ORDERS — pure, so the tests load it (owner, 8 Dec 2026: "an offer picked on WhatsApp
 * doesn't register in Easy Orders"; his pick: "Note + confirm/cancel status").
 *
 * Every chat owes the agency's store what the buyer said:
 *
 *   - Confirmed → the order's status becomes **confirmed**, only while Easy Orders still reads "pending", and a note.
 *   - Cancelled → the status becomes **canceled**, only while it reads "pending" or "confirmed". Once the agency has
 *     moved the order on (processing, in delivery, delivered…) the status is left alone; the note still tells the team.
 *   - Change → a note, and each change the buyer typed is a note of its own.
 *   - A corrected address, sent on the address page → a note. 🔴 Easy Orders has no call that changes an address, and an
 *     address never replaces an order: the team reads the note.
 *   - An offer picked → a note ("3 علب بـ 660 جنيه") AND, when the order's boxes differ, THE ORDER IS REPLACED (owner,
 *     8 Dec 2026, 17:05: "I made the order as one box … I choose the 3 boxes offer. In easy order doesn't change"; his
 *     pick "Replace the order"). Easy Orders has no call that changes an order's boxes or total, so Phoenix creates a
 *     NEW order for the same buyer with the offer's boxes and price, confirms it when the buyer confirmed, cancels the
 *     old one, and notes both with each other's number (easy-orders-writes.ts). Only an order Easy Orders still reads
 *     "pending" or "confirmed", cash on delivery and unpaid, holding SatoSlim alone, is replaced (`replacementBlocker`);
 *     any other keeps its boxes and the note tells the team.
 *
 * 🔴 A STATUS NEVER MOVES BACKWARDS FROM WHAT THE AGENCY SET: each write is decided against a FRESH read of the order.
 * Every note is PRIVATE. Each write has a key; a key written (or settled with nothing to write) is recorded in
 * `answers.easy_orders.done` and never sent again, so a buyer who changes their mind adds only what is new. The
 * replacement is settled by its boxes (`settled_boxes`), so a buyer who picks 3 boxes and then 5 is replaced twice.
 *
 * The bot itself never calls Easy Orders: the two-minute sync does (easy-orders-writes.ts), and only for chats whose
 * template went out in the last seven days.
 */

export const EASY_ORDERS_WRITE_WINDOW_MS = SATOSLIM_ROUTE_WINDOW_MS;
/** Chats written per sync run: each costs a fresh read plus its writes, out of the run's Easy Orders budget. */
export const EASY_ORDERS_CHATS_PER_RUN = 3;
/** Easy Orders calls the writes may take from one run (the rest stays with the order reads). */
export const EASY_ORDERS_WRITE_CALLS_PER_RUN = 12;

/**
 * 🔴 THE LEAST RECENTLY TRIED CHAT GOES FIRST (19 Dec 2026 audit: the queue ran oldest first, 3 a run, so three chats
 * stuck waiting — for the key's tick, or for a replacement's copy — took every run's places and held back every newer
 * buyer's answer for up to 7 days). A chat never tried comes first, then the one whose last try (`easy_orders.at`) is
 * oldest; a tie keeps the order it was read in (oldest message first). Pure; the input is never changed.
 */
export function easyOrdersQueue<Chat extends { answers: SatoslimAnswers | null }>(chats: readonly Chat[]): Chat[] {
  const triedAt = (chat: Chat): number => {
    const at = Date.parse(readEasyOrdersRecord(chat.answers).at ?? "");
    return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
  };
  return chats
    .map((chat, index) => ({ at: triedAt(chat), chat, index }))
    .sort((a, b) => (a.at === b.at ? a.index - b.index : a.at - b.at))
    .map((entry) => entry.chat);
}
/** Failed runs before a chat's waiting writes are given up (a refusal, never a missing permission). */
export const EASY_ORDERS_MAX_TRIES = 6;
/** Calls a replacement may take: a read of the old order, the create, the cancel, the note and the confirm. */
export const EASY_ORDERS_REPLACE_CALLS = 5;
/**
 * A create whose answer never came back MAY have made the order (Easy Orders' docs: every create is a new order). The
 * sync brings every new order into Phoenix within minutes, so Phoenix looks for it there for this long, and only then
 * creates again.
 */
export const EASY_ORDERS_LOST_CREATE_MS = 15 * 60 * 1000;
/** After a 401/403 on a create (the key's `orders:create` is not ticked), it is asked again after this long. */
export const EASY_ORDERS_CREATE_RETRY_MS = 10 * 60 * 1000;
const NOTE_TEXT_MAX = 500;
const ORDER_NOTE_MAX = 1000;
/** A new order placed this long before the create was sent still counts as that create's order (clocks differ). */
const CLOCK_SLACK_MS = 2 * 60 * 1000;

export type EasyOrdersStatusTarget = "confirmed" | "canceled";

export type EasyOrdersWrite =
  | { key: string; kind: "status"; status: EasyOrdersStatusTarget }
  | { key: string; kind: "note"; note: string }
  | { key: string; kind: "replace"; boxes: number; price: number };

export type SatoslimEasyOrdersState = "sent" | "waiting" | "no_permission" | "refused";

/** The order Phoenix made in place of another, and how far the swap has gone. */
export type SatoslimReplacement = {
  order_id: string;
  /** The new order's number; null only until the sync has read it, when Easy Orders' answer did not carry it. */
  order_number: number | null;
  boxes: number;
  price: number;
  /** The order it replaced: the buyer's own, or an earlier replacement. */
  replaces_id: string;
  replaces_number: number;
  at: string;
  /** The buyer's number the order was created with (+20…), or null. */
  phone: string | null;
  old_canceled: boolean;
  old_noted: boolean;
  confirmed: boolean;
  /** The agency moved the old order on before it could be cancelled, so the replacement was cancelled instead. */
  undone: boolean;
};

/**
 * A create sent and not yet answered for sure — saved BEFORE the call, so a lost answer is never created twice.
 * 🔴 `phone` is the number the create was SENT with, read fresh from Easy Orders (+20…): the agency may have changed
 * the order's phone since the chat (25477, 8 Dec 2026), so the new order is looked for — and recognised by the
 * greeter — by this number, never by the chat's.
 */
export type SatoslimReplacing = { boxes: number; price: number; replaces_id: string; replaces_number: number; at: string; phone: string | null };

/** What the sync has done for one chat, kept in `answers.easy_orders`. */
export type SatoslimEasyOrdersRecord = {
  /** Keys written, or settled with nothing to write (a status the agency had already moved on). */
  done: string[];
  /** Keys given up after EASY_ORDERS_MAX_TRIES refusals; a NEW key (the buyer said something new) is still tried. */
  gave_up: string[];
  state: SatoslimEasyOrdersState | null;
  /** Failed runs since the last write that went through. */
  tries: number;
  /** Easy Orders' own words for the last refusal. */
  last_error: string | null;
  at: string | null;
  /** The boxes the live order was last settled at: replaced to, found already so, or kept for a reason. */
  settled_boxes: number | null;
  /** Why the order kept its boxes although the buyer picked another offer; null when it did not need to. */
  kept: string | null;
  replacement: SatoslimReplacement | null;
  replacing: SatoslimReplacing | null;
  /** When Easy Orders last refused a create for the key's permission. */
  create_waiting_at: string | null;
};

export type SatoslimEasyOrdersChat = { buyer_decision: string | null; answers: SatoslimAnswers | null; status?: string | null; failure?: string | null };

/**
 * 🔴 A BUYER WHATSAPP CANNOT REACH IS NOTED FOR THE AGENCY (owner, 19 Dec 2026: "write an Easy Orders note when
 * WhatsApp can't reach a Satoslim buyer"). Only the buyer's NUMBER: Meta's "Message Undeliverable" on the
 * confirmation, or an order with no usable mobile. Never Phoenix's own trouble — a payment outage, a passing Meta
 * error, a late order, the daily cap — which Phoenix fixes and resends, so a note would tell the agency the wrong
 * thing. A chat that later reached the buyer (a resend, "sent") is no longer one. Pure.
 */
export function unreachableOnWhatsApp(chat: Pick<SatoslimEasyOrdersChat, "status" | "failure">): "undeliverable" | "no_phone" | null {
  if (chat.status === "failed" && chat.failure === `${SATOSLIM_UNDELIVERED_PREFIX}: ${SATOSLIM_UNDELIVERABLE_REASON}`) return "undeliverable";
  if (chat.status === "skipped" && chat.failure === SATOSLIM_SKIP_WORDS.no_phone) return "no_phone";
  return null;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const STATES: readonly SatoslimEasyOrdersState[] = ["sent", "waiting", "no_permission", "refused"];

function readReplacing(raw: unknown): SatoslimReplacing | null {
  const value = (raw ?? {}) as Record<string, unknown>;
  const boxes = count(value.boxes);
  const price = count(value.price);
  const replacesNumber = count(value.replaces_number);
  const replacesId = text(value.replaces_id);
  const at = text(value.at);
  if (boxes === null || price === null || replacesNumber === null || !replacesId || !at) return null;
  return { at, boxes, phone: text(value.phone), price, replaces_id: replacesId, replaces_number: replacesNumber };
}

function readReplacement(raw: unknown): SatoslimReplacement | null {
  const value = (raw ?? {}) as Record<string, unknown>;
  const base = readReplacing(value);
  const orderId = text(value.order_id);
  if (!base || !orderId) return null;
  return {
    ...base,
    confirmed: value.confirmed === true,
    old_canceled: value.old_canceled === true,
    old_noted: value.old_noted === true,
    order_id: orderId,
    order_number: count(value.order_number),
    undone: value.undone === true,
  };
}

export function readEasyOrdersRecord(answers: SatoslimAnswers | null | undefined): SatoslimEasyOrdersRecord {
  const raw = (answers?.easy_orders ?? {}) as Record<string, unknown>;
  const state = STATES.find((value) => value === raw.state) ?? null;
  return {
    at: typeof raw.at === "string" ? raw.at : null,
    create_waiting_at: text(raw.create_waiting_at),
    done: strings(raw.done),
    gave_up: strings(raw.gave_up),
    kept: text(raw.kept),
    last_error: typeof raw.last_error === "string" ? raw.last_error : null,
    replacement: readReplacement(raw.replacement),
    replacing: readReplacing(raw.replacing),
    settled_boxes: count(raw.settled_boxes),
    state,
    tries: typeof raw.tries === "number" && Number.isFinite(raw.tries) ? raw.tries : 0,
  };
}

/** True once a replacement needs nothing more: the old order cancelled and noted, the new one confirmed if asked. */
export function replacementFinished(replacement: SatoslimReplacement, decision: string | null): boolean {
  if (replacement.undone) return true;
  return replacement.old_canceled && replacement.old_noted && (replacement.confirmed || decision !== "confirmed");
}

/** A short, stable key for a typed text, so a second, different change is a new note and the same one is not. */
function textKey(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

const offerFor = (boxes: number, price: number): SatoslimOffer => SATOSLIM_OFFERS.find((offer) => offer.boxes === boxes) ?? { boxes: boxes as SatoslimOffer["boxes"], price, was: price };

export const EASY_ORDERS_NOTES = {
  /** The address the buyer sent on the address page, on the order that ships. */
  address: (address: string) => `العنوان الجديد اللي العميل كتبه على واتساب: ${address}`,
  cancel: "العميل طلب إلغاء الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  change: "العميل طلب تعديل الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  changeText: (typed: string) => `التعديل اللي العميل كتبه على واتساب: ${typed}`,
  confirmed: "العميل أكد الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  offer: (boxes: string, price: string) => `العميل اختار على واتساب: ${boxes} بـ ${price} جنيه.`,
  /** On the NEW order, as its order note. */
  replacement: (oldNumber: number, boxes: number, price: number) =>
    `بديل للطلب رقم ${oldNumber}: العميل اختار على واتساب ${offerName(offerFor(boxes, price))} بـ ${formatEgp(price)} جنيه (رسالة ساتوسليم الآلية من فينكس).`,
  /** On the OLD order, once it is cancelled. */
  replaced: (newNumber: number | null, boxes: number, price: number) =>
    `الطلب ده اتلغى واتعمل بداله ${newNumber ? `الطلب رقم ${newNumber}` : "طلب جديد"}: العميل اختار على واتساب ${offerName(offerFor(boxes, price))} بـ ${formatEgp(price)} جنيه (رسالة ساتوسليم الآلية من فينكس).`,
  /** On a cancelled order whose buyer confirmed again on WhatsApp: the status stays, a person calls (19 Dec 2026). */
  wantsAgain: "العميل رجع أكد الطلب على واتساب بعد ما طلب إلغاءه، والطلب لسه ملغي. اتحول لفريق ساتوسليم يتواصل معاه (رسالة ساتوسليم الآلية من فينكس).",
  /** On an order whose buyer WhatsApp could not reach (`unreachableOnWhatsApp`): a person calls instead. */
  unreachable: {
    no_phone: "رقم الموبايل اللي في الطلب مش صالح للواتساب، فرسالة التأكيد ما اتبعتتش. برجاء التأكيد مع العميل بالتليفون (رسالة ساتوسليم الآلية من فينكس).",
    undeliverable: "رسالة تأكيد الواتساب ما وصلتش للعميل: الرقم مش بيستقبل واتساب. برجاء التأكيد معاه بالتليفون (رسالة ساتوسليم الآلية من فينكس).",
  },
  /** On a replacement cancelled because the agency had already moved the old order on. */
  undone: (oldNumber: number) => `الطلب ده اتلغى: كان بديل للطلب رقم ${oldNumber}، بس الطلب ده كان اتحرك قبل ما يتلغى، فهو اللي هيكمل (فينكس).`,
} as const;

/**
 * Everything one chat owes Easy Orders, in the order it is written: the replacement first (so what follows lands on
 * the order that will be delivered), then the status, then the notes. Pure. A status or note already done is still
 * listed here; `pendingEasyOrdersWrites` leaves those out. The replacement is listed only while it is unsettled.
 */
export function owedToEasyOrders(chat: SatoslimEasyOrdersChat): EasyOrdersWrite[] {
  const answers = chat.answers ?? {};
  const record = readEasyOrdersRecord(answers);
  const writes: EasyOrdersWrite[] = [];
  const decision = chat.buyer_decision;
  const offer = satoslimOfferChoice(answers);
  const unfinished = record.replacement && !replacementFinished(record.replacement, decision) ? record.replacement : null;
  if (unfinished) writes.push({ boxes: unfinished.boxes, key: `replace:${unfinished.boxes}`, kind: "replace", price: unfinished.price });
  // A buyer who never confirmed or asked to change keeps the note only; a cancel cancels whatever order is live.
  else if (offer && (decision === "confirmed" || decision === "change") && record.settled_boxes !== offer.boxes) {
    writes.push({ boxes: offer.boxes, key: `replace:${offer.boxes}`, kind: "replace", price: offer.price });
  }
  if (decision === "confirmed") writes.push({ key: "status:confirmed", kind: "status", status: "confirmed" });
  if (decision === "cancel") writes.push({ key: "status:canceled", kind: "status", status: "canceled" });
  if (decision === "confirmed") writes.push({ key: "note:confirmed", kind: "note", note: EASY_ORDERS_NOTES.confirmed });
  if (decision === "cancel") writes.push({ key: "note:cancel", kind: "note", note: EASY_ORDERS_NOTES.cancel });
  // A re-confirm after the cancel: never a status (never backwards), only this note for the agency.
  if (decision === "cancel" && answers.wants_again === true) writes.push({ key: "note:wants_again", kind: "note", note: EASY_ORDERS_NOTES.wantsAgain });
  if (decision === "change") writes.push({ key: "note:change", kind: "note", note: EASY_ORDERS_NOTES.change });
  if (offer) writes.push({ key: `note:offer:${offer.boxes}`, kind: "note", note: EASY_ORDERS_NOTES.offer(offerName(offer), formatEgp(offer.price)) });
  const typed = typeof answers.change_request === "string" ? oneLine(answers.change_request).slice(0, NOTE_TEXT_MAX) : "";
  // An offer picked while changing writes the offer's name as the change: the offer's own note already says it.
  if (typed && !(offer && typed === offerName(offer))) writes.push({ key: `note:change:${textKey(typed)}`, kind: "note", note: EASY_ORDERS_NOTES.changeText(typed) });
  const address = correctedAddressText(answers);
  if (address) writes.push({ key: `note:address:${textKey(address)}`, kind: "note", note: EASY_ORDERS_NOTES.address(address) });
  const unreachable = decision ? null : unreachableOnWhatsApp(chat);
  if (unreachable) writes.push({ key: "note:unreachable", kind: "note", note: EASY_ORDERS_NOTES.unreachable[unreachable] });
  return writes;
}

/** What is still to be written for one chat: owed, not done, not given up. Pure. */
export function pendingEasyOrdersWrites(chat: SatoslimEasyOrdersChat): EasyOrdersWrite[] {
  const record = readEasyOrdersRecord(chat.answers);
  const settled = new Set([...record.done, ...record.gave_up]);
  return owedToEasyOrders(chat).filter((write) => !settled.has(write.key));
}

/**
 * 🔴 NEVER BACKWARDS. Confirmed only from "pending"; canceled only from "pending" or "confirmed". Anything the agency
 * has moved the order on to (processing, in delivery, delivered, returned…) is left exactly as it is.
 */
export function statusWriteAllowed(target: EasyOrdersStatusTarget, current: string | null | undefined): boolean {
  const now = (current ?? "").trim().toLowerCase();
  if (target === "confirmed") return now === "pending";
  return now === "pending" || now === "confirmed";
}

/** True when the order already reads the status the buyer asked for. */
export function statusAlreadySet(target: EasyOrdersStatusTarget, current: string | null | undefined): boolean {
  return (current ?? "").trim().toLowerCase() === target;
}

/**
 * Why this order may NOT be replaced by Phoenix, in words for the chats page; null when it may. Pure. 🔴 Only an order
 * the agency has not moved on (pending or confirmed), cash on delivery and unpaid, holding SatoSlim alone with its
 * product id, and with a name, phone and address to copy. A paid order is never replaced: money already taken is the
 * agency's to settle.
 */
export function replacementBlocker(order: EasyOrdersOrder): string | null {
  const status = (order.status ?? "").trim().toLowerCase();
  if (status !== "pending" && status !== "confirmed") return `The agency had already moved the order on (${status || "no status"}).`;
  if ((order.payment_method ?? "").trim().toLowerCase() !== "cod") return "The order is not cash on delivery.";
  if ((order.payment_status ?? "").trim().toLowerCase() === "paid") return "The order is already paid.";
  const items = order.cart_items ?? [];
  const item = items[0];
  if (items.length !== 1 || !item || !/sato\s*slim/i.test(item.product?.name ?? "") || !text(item.product_id)) return "The order holds more than one SatoSlim line, or Easy Orders gave no product id.";
  if (!text(order.full_name) || !text(order.phone) || !text(order.address)) return "The order has no name, phone or address to copy.";
  if (!easyOrdersPhone(order.phone)) return "The order's phone is not one Easy Orders accepts, so a replacement cannot be made.";
  return null;
}

/** The SatoSlim boxes an order holds, as Phoenix counts them. */
export function orderBoxes(order: EasyOrdersOrder): number {
  return satoslimUnits(order.cart_items);
}

const amount = (value: number | null | undefined): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/**
 * The body of the order that replaces `order` with the buyer's offer — same buyer, address, payment and shipping, the
 * offer's boxes at the offer's price (the store's own way: one box's price is the offer's price over its boxes, as
 * 247.5 for two boxes at 495). Its note names the order it replaces, keeps the buyer's own checkout note and carries the
 * address the buyer corrected on WhatsApp: that address's own note may be on the order this one replaces. Pure; call it
 * only when `replacementBlocker` answered null.
 */
export function replacementOrderBody(order: EasyOrdersOrder, offer: { boxes: number; price: number }, correctedAddress = ""): NewEasyOrder {
  const item = (order.cart_items ?? [])[0]!;
  const shipping = amount(order.shipping_cost);
  const buyerNote = order.note ? oneLine(order.note) : "";
  const note = [EASY_ORDERS_NOTES.replacement(order.short_id, offer.boxes, offer.price), correctedAddress ? EASY_ORDERS_NOTES.address(correctedAddress) : "", buyerNote ? `ملاحظة العميل على الطلب الأصلي: ${buyerNote}` : ""].filter(Boolean).join("\n").slice(0, ORDER_NOTE_MAX);
  const tracking = order.metadata && typeof order.metadata === "object" ? (order.metadata as { tracking?: unknown }).tracking : undefined;
  const government = text(order.government);
  // 🔴 Both phones go as Easy Orders's API takes them: its checkout keeps Arabic digits as typed, its create refuses them.
  // A second phone that still cannot be taken is left off; the order keeps its main one.
  const phoneAlt = easyOrdersPhone(text(order.phone_alt));
  const utmSource = text(order.utm_source);
  const utmCampaign = text(order.utm_campaign);
  const variantId = text(item.variant_id);
  return {
    address: order.address!.trim(),
    full_name: order.full_name!.trim(),
    ...(government ? { government } : {}),
    metadata: { phoenix: { reason: "satoslim_whatsapp_offer", replaces_order: order.short_id }, ...(tracking && typeof tracking === "object" ? { tracking } : {}) },
    note,
    payment_method: order.payment_method!.trim(),
    phone: easyOrdersPhone(order.phone)!,
    ...(phoneAlt ? { phone_alt: phoneAlt } : {}),
    products: [{ price: Math.round((offer.price / offer.boxes) * 100) / 100, product_id: item.product_id!.trim(), quantity: offer.boxes, ...(variantId ? { variant_id: variantId } : {}) }],
    ref: `phoenix-satoslim-${order.short_id}-${offer.boxes}`,
    shipping_cost: shipping,
    total_cost: offer.price + shipping,
    ...(utmCampaign ? { utm_campaign: utmCampaign } : {}),
    ...(utmSource ? { utm_source: utmSource } : {}),
  };
}

/**
 * 🔴 THE BOT NEVER GREETS ITS OWN REPLACEMENT. True when a chat records `order` as the order Phoenix made in place of
 * another, or has a create in flight that this order may be the answer to. Pure.
 *
 * `chats` holds this number's chats AND every chat with a replacement on record (`otherNumber: true`): on 8 Dec 2026
 * the agency had changed 25477's phone before it was replaced, so its replacement 25486 came in on a number with no
 * chat and was greeted. A recorded replacement matches by its order id, whatever the number; a create in flight
 * matches by the number it was sent with, or — for a record saved before that number was kept — only on the chat's own.
 */
export function isPhoenixReplacementOrder(
  order: { easy_orders_id: string; ordered_at: string; customer_phone?: string | null },
  chats: ReadonlyArray<{ answers?: SatoslimAnswers | null; otherNumber?: boolean }>,
): boolean {
  const placed = Date.parse(order.ordered_at);
  const phone = egyptianMobileE164(order.customer_phone);
  for (const chat of chats) {
    const record = readEasyOrdersRecord(chat.answers);
    if (record.replacement?.order_id === order.easy_orders_id) return true;
    const replacing = record.replacing;
    if (!replacing) continue;
    const sameNumber = replacing.phone ? phone !== null && egyptianMobileE164(replacing.phone) === phone : !chat.otherNumber;
    const sent = Date.parse(replacing.at);
    if (sameNumber && Number.isFinite(sent) && Number.isFinite(placed) && placed >= sent - CLOCK_SLACK_MS && placed <= sent + EASY_ORDERS_LOST_CREATE_MS + CLOCK_SLACK_MS) return true;
  }
  return false;
}

/** The earliest moment a new order may still count as the answer to a create sent at `at`. */
export function lostCreateSince(at: string): string {
  return new Date(Date.parse(at) - CLOCK_SLACK_MS).toISOString();
}

/** True while a chat may still be written: its template went out inside the window. */
export function insideEasyOrdersWindow(templateSentAt: string | null, now: Date): boolean {
  const sent = templateSentAt ? new Date(templateSentAt).getTime() : Number.NaN;
  return Number.isFinite(sent) && now.getTime() - sent <= EASY_ORDERS_WRITE_WINDOW_MS;
}

/**
 * "Sent to Easy Orders", in one phrase, for the orders export and the chats page: blank when the chat owes nothing,
 * "Sent" (with the replacement order's number, or why the boxes were kept), "Waiting", "Waiting for the Easy Orders
 * key", "Refused: …" or "Not sent". Pure.
 */
export function easyOrdersSentLabel(chat: SatoslimEasyOrdersChat & { template_sent_at: string | null }, now: Date): string {
  const owed = owedToEasyOrders(chat);
  const record = readEasyOrdersRecord(chat.answers);
  const replacement = record.replacement;
  if (owed.length === 0 && !replacement) return "";
  const done = new Set(record.done);
  const left = owed.filter((write) => !done.has(write.key));
  if (left.length === 0) {
    if (replacement && !replacement.undone) return replacement.order_number ? `Sent · replaced by order ${replacement.order_number}` : "Sent · replaced by a new order";
    return record.kept ? `Sent · boxes kept: ${record.kept}` : "Sent";
  }
  if (left.every((write) => record.gave_up.includes(write.key))) return record.last_error ? `Refused: ${record.last_error}` : "Refused";
  if (record.state === "no_permission") return "Waiting for the Easy Orders key";
  if (!insideEasyOrdersWindow(chat.template_sent_at, now)) return "Not sent";
  return "Waiting";
}
