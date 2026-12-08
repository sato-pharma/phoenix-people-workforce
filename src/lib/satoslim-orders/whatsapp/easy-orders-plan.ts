import { formatEgp, offerName, satoslimOfferChoice, SATOSLIM_ROUTE_WINDOW_MS, type SatoslimAnswers } from "./rules";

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
 *   - An offer picked → a note ("3 علب بـ 660 جنيه"). Easy Orders has no call that changes the boxes or the total; the
 *     agency changes the order and the next read brings the new quantity into Phoenix.
 *
 * 🔴 A STATUS NEVER MOVES BACKWARDS FROM WHAT THE AGENCY SET: each write is decided against a FRESH read of the order.
 * Every note is PRIVATE. Each write has a key; a key written (or settled with nothing to write) is recorded in
 * `answers.easy_orders.done` and never sent again, so a buyer who changes their mind adds only what is new.
 *
 * The bot itself never calls Easy Orders: the two-minute sync does (easy-orders-writes.ts), and only for chats whose
 * template went out in the last seven days.
 */

export const EASY_ORDERS_WRITE_WINDOW_MS = SATOSLIM_ROUTE_WINDOW_MS;
/** Chats written per sync run: each costs a fresh read plus its writes, out of the run's Easy Orders budget. */
export const EASY_ORDERS_CHATS_PER_RUN = 3;
/** Easy Orders calls the writes may take from one run (the rest stays with the order reads). */
export const EASY_ORDERS_WRITE_CALLS_PER_RUN = 12;
/** Failed runs before a chat's waiting writes are given up (a refusal, never a missing permission). */
export const EASY_ORDERS_MAX_TRIES = 6;
const NOTE_TEXT_MAX = 500;

export type EasyOrdersStatusTarget = "confirmed" | "canceled";

export type EasyOrdersWrite =
  | { key: string; kind: "status"; status: EasyOrdersStatusTarget }
  | { key: string; kind: "note"; note: string };

export type SatoslimEasyOrdersState = "sent" | "waiting" | "no_permission" | "refused";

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
};

export type SatoslimEasyOrdersChat = { buyer_decision: string | null; answers: SatoslimAnswers | null };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const STATES: readonly SatoslimEasyOrdersState[] = ["sent", "waiting", "no_permission", "refused"];

export function readEasyOrdersRecord(answers: SatoslimAnswers | null | undefined): SatoslimEasyOrdersRecord {
  const raw = (answers?.easy_orders ?? {}) as Record<string, unknown>;
  const state = STATES.find((value) => value === raw.state) ?? null;
  return {
    at: typeof raw.at === "string" ? raw.at : null,
    done: strings(raw.done),
    gave_up: strings(raw.gave_up),
    last_error: typeof raw.last_error === "string" ? raw.last_error : null,
    state,
    tries: typeof raw.tries === "number" && Number.isFinite(raw.tries) ? raw.tries : 0,
  };
}

/** A short, stable key for a typed text, so a second, different change is a new note and the same one is not. */
function textKey(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

export const EASY_ORDERS_NOTES = {
  cancel: "العميل طلب إلغاء الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  change: "العميل طلب تعديل الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  changeText: (text: string) => `التعديل اللي العميل كتبه على واتساب: ${text}`,
  confirmed: "العميل أكد الطلب على واتساب (رسالة ساتوسليم الآلية من فينكس).",
  offer: (boxes: string, price: string) => `العميل اختار على واتساب: ${boxes} بـ ${price} جنيه.`,
} as const;

/**
 * Everything one chat owes Easy Orders, in the order it is written: the status first, then the notes. Pure. A
 * write already done is still listed here; `pendingEasyOrdersWrites` leaves those out.
 */
export function owedToEasyOrders(chat: SatoslimEasyOrdersChat): EasyOrdersWrite[] {
  const answers = chat.answers ?? {};
  const writes: EasyOrdersWrite[] = [];
  const decision = chat.buyer_decision;
  if (decision === "confirmed") writes.push({ key: "status:confirmed", kind: "status", status: "confirmed" });
  if (decision === "cancel") writes.push({ key: "status:canceled", kind: "status", status: "canceled" });
  if (decision === "confirmed") writes.push({ key: "note:confirmed", kind: "note", note: EASY_ORDERS_NOTES.confirmed });
  if (decision === "cancel") writes.push({ key: "note:cancel", kind: "note", note: EASY_ORDERS_NOTES.cancel });
  if (decision === "change") writes.push({ key: "note:change", kind: "note", note: EASY_ORDERS_NOTES.change });
  const offer = satoslimOfferChoice(answers);
  if (offer) writes.push({ key: `note:offer:${offer.boxes}`, kind: "note", note: EASY_ORDERS_NOTES.offer(offerName(offer), formatEgp(offer.price)) });
  const typed = typeof answers.change_request === "string" ? oneLine(answers.change_request).slice(0, NOTE_TEXT_MAX) : "";
  // An offer picked while changing writes the offer's name as the change: the offer's own note already says it.
  if (typed && !(offer && typed === offerName(offer))) writes.push({ key: `note:change:${textKey(typed)}`, kind: "note", note: EASY_ORDERS_NOTES.changeText(typed) });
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

/** True while a chat may still be written: its template went out inside the window. */
export function insideEasyOrdersWindow(templateSentAt: string | null, now: Date): boolean {
  const sent = templateSentAt ? new Date(templateSentAt).getTime() : Number.NaN;
  return Number.isFinite(sent) && now.getTime() - sent <= EASY_ORDERS_WRITE_WINDOW_MS;
}

/**
 * "Sent to Easy Orders", in one phrase, for the orders export and the chats page: blank when the chat owes nothing,
 * "Sent", "Waiting", "Waiting for the Easy Orders key", "Refused: …" or "Not sent". Pure.
 */
export function easyOrdersSentLabel(chat: SatoslimEasyOrdersChat & { template_sent_at: string | null }, now: Date): string {
  const owed = owedToEasyOrders(chat);
  if (owed.length === 0) return "";
  const record = readEasyOrdersRecord(chat.answers);
  const done = new Set(record.done);
  const left = owed.filter((write) => !done.has(write.key));
  if (left.length === 0) return "Sent";
  if (left.every((write) => record.gave_up.includes(write.key))) return record.last_error ? `Refused: ${record.last_error}` : "Refused";
  if (record.state === "no_permission") return "Waiting for the Easy Orders key";
  if (!insideEasyOrdersWindow(chat.template_sent_at, now)) return "Not sent";
  return "Waiting";
}
