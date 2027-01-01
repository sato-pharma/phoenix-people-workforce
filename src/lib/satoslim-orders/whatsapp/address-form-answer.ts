// The Satoslim address form: its four questions, and what an answer does to its chat. Pure. The page that asks them is
// ./address-page.ts.
//
// 🔴 NO NAME, NO PHONE, NO HEALTH QUESTION IS ON IT, and it never shows what the order already holds.

import { SATOSLIM_GOVERNORATE_SPELLINGS } from "../normalize";
import { correctedAddressText, heldAddressForm, SATOSLIM_ADDRESS_FORM_VALID_MS, type SatoslimCorrectedAddress } from "./address-form";
import { closeAfterChange, type SatoslimConversationState, type SatoslimStep, type SatoslimStepContext } from "./rules";

/** The four answers as the page sends them, unread. 🔴 They are an address: never logged. */
export type SatoslimAddressFields = { governorate: string; area: string; street: string; landmark: string };
export type SatoslimAddressField = keyof SatoslimAddressFields;

export const SATOSLIM_ADDRESS_LIMITS = { area: 60, landmark: 100, street: 200 } as const;

/** The biggest first, as a buyer looks for them; the rest by the Arabic alphabet. */
const FIRST = ["القاهرة", "الجيزة", "الإسكندرية", "القليوبية"];

/** Every governorate in the store's own Arabic spelling; the English name is only the answer's code. */
export const SATOSLIM_FORM_GOVERNORATES: ReadonlyArray<{ id: string; title: string }> = Object.entries(SATOSLIM_GOVERNORATE_SPELLINGS)
  .filter(([name]) => /^[A-Za-z ]+$/.test(name))
  .map(([name, title]) => ({ id: name.toLowerCase().replace(/ /g, "_"), title }))
  .sort((a, b) => {
    const rank = (title: string) => (FIRST.includes(title) ? FIRST.indexOf(title) : FIRST.length);
    return rank(a.title) - rank(b.title) || a.title.localeCompare(b.title, "ar");
  });

/** One typed answer: on one line, trimmed, cut to its limit. */
function typed(value: string, max: number): string | null {
  return value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max).trim() || null;
}

function read(fields: SatoslimAddressFields) {
  return {
    area: typed(fields.area, SATOSLIM_ADDRESS_LIMITS.area),
    governorate: SATOSLIM_FORM_GOVERNORATES.find((option) => option.id === fields.governorate)?.title ?? null,
    street: typed(fields.street, SATOSLIM_ADDRESS_LIMITS.street),
  };
}

/** The questions still to answer, in the page's order; empty when the address can be taken. */
export function missingAddressFields(fields: SatoslimAddressFields): SatoslimAddressField[] {
  const answers = read(fields);
  return (["governorate", "area", "street"] as const).filter((field) => answers[field] === null);
}

export function readAddressForm(fields: SatoslimAddressFields, at: string): SatoslimCorrectedAddress | null {
  const { area, governorate, street } = read(fields);
  return governorate && area && street ? { area, at, governorate, landmark: typed(fields.landmark, SATOSLIM_ADDRESS_LIMITS.landmark), street } : null;
}

/**
 * Where a page stands for the chat its token was found in. "done" = already answered. "closed" = never sent to this chat,
 * more than 24 hours old, or an order the buyer has cancelled since.
 */
export function addressPageStanding(state: Pick<SatoslimConversationState, "answers" | "buyerDecision">, token: string, at: string): "form" | "done" | "closed" {
  const held = heldAddressForm(state.answers);
  if (!held || held.token !== token || state.buyerDecision === "cancel") return "closed";
  if (held.answered_at) return "done";
  const age = Date.parse(at) - Date.parse(held.sent_at);
  return age <= SATOSLIM_ADDRESS_FORM_VALID_MS ? "form" : "closed";
}

export type AddressFormStep = (Omit<SatoslimStep, "outcome"> & { outcome: "address_corrected" }) | { outcome: "form_answered" | "form_closed" | "form_incomplete" };

/**
 * What an answer does to the chat its token names. 🔴 ONCE, AND ONLY FOR THAT CHAT: a second answer, a late one, another
 * chat's token, an order the buyer has cancelled or a missing part changes nothing and sends nothing; the page says so
 * itself. The address goes to the store the way a change does, as a private note (easy-orders-plan.ts), never as a
 * replacement order.
 */
export function decideAddressForm(state: SatoslimConversationState, input: { token: string; fields: SatoslimAddressFields; at: string }, ctx: SatoslimStepContext): AddressFormStep {
  const standing = addressPageStanding(state, input.token, input.at);
  if (standing !== "form") return { outcome: standing === "done" ? "form_answered" : "form_closed" };
  const address = readAddressForm(input.fields, input.at);
  if (!address || !correctedAddressText({ corrected_address: address })) return { outcome: "form_incomplete" };
  const closed = closeAfterChange({ ...state.answers, address_form: { ...heldAddressForm(state.answers)!, answered_at: input.at }, corrected_address: address }, ctx);
  return { outcome: "address_corrected", patch: { ...closed.patch, buyer_decision: "change" }, send: closed.send };
}
