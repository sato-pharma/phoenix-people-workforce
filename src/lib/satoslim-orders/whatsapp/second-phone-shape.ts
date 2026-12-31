/**
 * A Satoslim buyer's SECOND phone. Pure; the reads, the claim and the send are in ./second-phone.ts.
 *
 * 🔴 WHY THIS EXISTS (23 Dec 2026). Easy Orders' checkout takes two phones (`phone`, `phone_alt`), and Phoenix sent the
 * confirmation to the first only. When Meta answers that the first cannot take WhatsApp ("Message Undeliverable": not
 * a WhatsApp number, an old WhatsApp, or its terms not accepted, by Meta's own error list), the buyer got nothing and
 * could not confirm, while a second number they had typed themselves sat unused. Read on production that day: 33
 * numbers refused that way since 8 Dec, none of them ever reached or heard from, seven tried more than once and
 * refused every time, so it is the number and never a passing fault; and of the nine orders refused on 22 and 23 Dec,
 * three carried a different second mobile.
 *
 * THE RULE. The same confirmation goes ONCE to the second phone when: Meta refused the first for the NUMBER (never a
 * payment outage or a passing error, which Phoenix resends itself), the buyer has not answered, the order is still
 * inside the greeting window (never an order older than two hours), and the second phone is a different Egyptian
 * mobile. The chat then lives on the second number, so the buyer's taps route as for any chat. The look is recorded
 * in `answers.second_phone` whatever it found, so the store is asked once per chat.
 */

import { egyptianMobileE164 } from "../normalize";
import { SATOSLIM_UNDELIVERABLE_FAILURE } from "./delivery-shape";
import { SATOSLIM_GREET_WITHIN_MS, waIdFromPhone, type SatoslimAnswers } from "./rules";

/** What the one look at the second phone came to. */
export type SatoslimSecondPhoneOutcome =
  /** The confirmation went to the second phone. */
  | "sent"
  /** The order has no second phone, or it is not an Egyptian mobile, or it is the first one typed again. */
  | "none"
  /** The second phone already had its confirmations for today (the daily cap). */
  | "cap"
  /** The order is no longer on the store. */
  | "gone"
  /** Meta refused the send to the second phone at once; the chat is back on the first, still not delivered. */
  | "refused";

export type SatoslimSecondPhoneRecord = {
  at: string;
  outcome: SatoslimSecondPhoneOutcome;
  /** The first phone's wa_id, kept when the chat moved off it. */
  first: string | null;
};

const OUTCOMES: readonly SatoslimSecondPhoneOutcome[] = ["sent", "none", "cap", "gone", "refused"];

/** The record of the look, or null when the second phone was never looked at. Pure. */
export function readSecondPhone(answers: SatoslimAnswers | null | undefined): SatoslimSecondPhoneRecord | null {
  const raw = answers?.second_phone;
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const outcome = OUTCOMES.find((candidate) => candidate === value.outcome);
  if (!outcome || typeof value.at !== "string") return null;
  return { at: value.at, first: typeof value.first === "string" ? value.first : null, outcome };
}

/** The chat's answers with the look laid on top; every other key is kept as it was. Pure. */
export function withSecondPhone(answers: SatoslimAnswers | null | undefined, record: SatoslimSecondPhoneRecord): SatoslimAnswers {
  return { ...(answers ?? {}), second_phone: record };
}

/**
 * The second phone as WhatsApp takes it ("201XXXXXXXXX"), or null when there is nothing to try: no second phone, not
 * an Egyptian mobile, or the first number typed again (three of the nine refused orders of 22 and 23 Dec). Pure.
 */
export function secondPhoneWaId(phoneAlt: string | null | undefined, firstWaId: string | null | undefined): string | null {
  const second = waIdFromPhone(egyptianMobileE164(phoneAlt));
  return second && second !== firstWaId ? second : null;
}

export type SatoslimSecondPhoneChat = {
  status: string;
  failure: string | null;
  buyer_decision: string | null;
  last_inbound_at: string | null;
  wa_id: string | null;
  answers: SatoslimAnswers | null;
};

/**
 * True when this chat's order is to be read from the store for its second phone. Only a chat Meta refused for the
 * buyer's NUMBER, still silent, still on the order's first phone, never looked at before, and whose order is inside
 * the greeting window. Pure.
 */
export function secondPhoneDue(chat: SatoslimSecondPhoneChat, order: { customer_phone: string | null; ordered_at: string }, now: Date): boolean {
  if (chat.status !== "failed" || chat.failure !== SATOSLIM_UNDELIVERABLE_FAILURE) return false;
  if (chat.buyer_decision || chat.last_inbound_at) return false;
  if (readSecondPhone(chat.answers)) return false;
  const first = waIdFromPhone(order.customer_phone);
  // A chat already on another number was moved to the second phone: it is never moved again.
  if (!first || chat.wa_id !== first) return false;
  const placed = Date.parse(order.ordered_at);
  return Number.isFinite(placed) && now.getTime() - placed <= SATOSLIM_GREET_WITHIN_MS;
}
