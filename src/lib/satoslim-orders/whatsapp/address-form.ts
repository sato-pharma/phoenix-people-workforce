// The Satoslim address form (owner, 31 Dec 2026: "WhatsApp forms: the buyer corrects the address in the chat") — when it
// is offered, how it is sent, and what it leaves on the chat. Pure, and light enough for a screen to load: the reading of
// its answer is in ./address-form-answer.ts, the page itself in ./address-page.ts.
//
// THE FORM IS OUR OWN PAGE (owner, 1 Jan 2027: "Same questions on our own page, opened by a button in the chat"). Meta
// blocks a form inside the chat on this account ("WABA is below mid trust tier"), so the bot sends one free message with a
// button that opens the page. Meta's rules for that button: 20 characters at most, one address.
//
// 🔴 THE CHAT IS ALWAYS UNDERNEATH. With the switch off, or a send Meta refuses, the buyer is asked to type the change
// exactly as before.
//
// ONE FORM A CHAT. Its token is made here for that chat (inbound.ts), kept in `answers.address_form`, and never logged. It
// is the whole key to the page: random, and it names neither the buyer nor the order.

import { systemDeployment } from "@/config/system-settings";

import type { SatoslimAnswers } from "./rules";

/** The words on the button that opens it (Meta: at most 20 characters, no emoji). */
export const SATOSLIM_ADDRESS_FORM_BUTTON = "تعديل العنوان";
/** A page opened later than this takes nothing: the buyer is given the team's number instead. */
export const SATOSLIM_ADDRESS_FORM_VALID_MS = 24 * 60 * 60 * 1000;

/** 24 random bytes in base64url. Anything else in the page's address is turned away before the database is asked. */
export const SATOSLIM_ADDRESS_TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function addressPagePath(token: string): string {
  return `/api/public/satoslim-address/${token}`;
}

export function addressPageUrl(token: string): string {
  return `${systemDeployment.productionUrl}${addressPagePath(token)}`;
}

// ── What it leaves on the chat ──

export type HeldAddressForm = { token: string; sent_at: string; answered_at: string | null };

export function heldAddressForm(answers: SatoslimAnswers | null | undefined): HeldAddressForm | null {
  const held = answers?.address_form as { token?: unknown; sent_at?: unknown; answered_at?: unknown } | null | undefined;
  if (!held || typeof held.token !== "string" || typeof held.sent_at !== "string") return null;
  return { answered_at: typeof held.answered_at === "string" ? held.answered_at : null, sent_at: held.sent_at, token: held.token };
}

export type SatoslimCorrectedAddress = { governorate: string; area: string; street: string; landmark: string | null; at: string };

/** The address the buyer sent on the form, or null. */
export function correctedAddressOf(answers: unknown): SatoslimCorrectedAddress | null {
  const held = (answers as { corrected_address?: Record<string, unknown> | null } | null | undefined)?.corrected_address;
  if (!held || typeof held !== "object") return null;
  const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
  const [governorate, area, street, at] = [text(held.governorate), text(held.area), text(held.street), text(held.at)];
  return governorate && area && street && at ? { area, at, governorate, landmark: text(held.landmark), street } : null;
}

/** The corrected address on one line, for the store's private note and the orders export; empty when there is none. */
export function correctedAddressText(answers: unknown): string {
  const address = correctedAddressOf(answers);
  if (!address) return "";
  return [address.governorate, address.area, address.street, address.landmark ? `علامة مميزة: ${address.landmark}` : null].filter(Boolean).join(" - ");
}

// ── Sending it ──

/** What the bot needs to send the form to one chat, made by inbound.ts; absent = the buyer types, as before. */
export type SatoslimAddressFormOffer = { token: string; at: string };

export function addressFormMessage(input: { body: string; token: string }): Record<string, unknown> & { type: string } {
  return {
    interactive: {
      action: { name: "cta_url", parameters: { display_text: SATOSLIM_ADDRESS_FORM_BUTTON, url: addressPageUrl(input.token) } },
      body: { text: input.body },
      type: "cta_url",
    },
    type: "interactive",
  };
}

// ── Reading "my address is wrong" ──

const ADDRESS_WORD = /^(?:[وف]?(?:ال|بال|لل|ل|ب)?عنوان(?:ي|نا|ه|ها)?|address|(?:el)?3enwa?n)$/;
const CHANGE_WORDS = new Set([
  "غلط", "بالغلط", "خطا", "ناقص", "غير", "غيرو", "غيروا", "غيرلي", "اغير", "اغيره", "نغير", "تغيير", "تغير", "يتغير", "اتغير", "بدل", "ابدل", "نبدل", "عدل", "عدلو", "عدلوا", "اعدل", "اعدله", "نعدل", "تعديل", "اصلح", "صلحو", "صلحوا", "صحح", "تصحيح", "جديد", "تاني", "مظبوط", "مضبوط",
  "wrong", "change", "edit", "correct", "update", "new", "different", "ghalat", "8alat", "aghayar", "a8ayar", "agayar",
]);
/** The buyer is already writing the address itself: it is kept as typed, and no form is sent over it. */
const DETAIL_WORD = /^(?:و?(?:ال)?(?:شارع|ش|عماره|برج|شقه|الدور|دور|ميدان|قريه|مدينه|حي|كمباوند|عزبه|مركز|بجوار|جنب|امام|قدام|خلف|ورا)|street|building|flat|apartment|floor)$/;

/**
 * True when the buyer says the address must change and does not write the new one. `flat` is the message as
 * normaliseArabic leaves it. After the bot has asked "what should change?", the word alone ("العنوان") is enough.
 */
export function asksForAddressChange(flat: string, atChangeStep: boolean): boolean {
  const words = flat.split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 14 || !words.some((word) => ADDRESS_WORD.test(word))) return false;
  // A number on its own is a house number; one inside a word is Franco-Arabic ("3enwan").
  if (words.some((word) => DETAIL_WORD.test(word) || /^\p{N}+$/u.test(word))) return false;
  return words.some((word) => CHANGE_WORDS.has(word)) || (atChangeStep && words.length <= 2);
}
