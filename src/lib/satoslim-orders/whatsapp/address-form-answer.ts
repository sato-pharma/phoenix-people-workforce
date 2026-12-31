// The Satoslim address form: its design on Meta, and what a form sent back does to its chat. Pure.
//
// Checked against Meta's pages on 31 Dec 2026:
//   developers.facebook.com/docs/whatsapp/flows/guides/sendingaflow        the "flow" message, flow_message_version "3"
//   developers.facebook.com/docs/whatsapp/flows/reference/flowjson         a form with no endpoint, the "complete" action
//   developers.facebook.com/docs/whatsapp/flows/reference/components       the limits below
//   developers.facebook.com/docs/whatsapp/flows/guides/receiveflowresponse nfm_reply.response_json carries the flow_token
//   developers.facebook.com/docs/whatsapp/flows/changelogs                 7.3 is the recommended version
//
// 🔴 A PUBLISHED FORM CANNOT BE EDITED. Any change to `addressFormJson` takes a new SATOSLIM_ADDRESS_FORM_NAME, and the
// owner publishes it from the bot's page again; until he does, the bot asks the buyer to type (addressFormFlowId).
//
// 🔴 NO NAME, NO PHONE, NO HEALTH QUESTION IS ON IT.

import { SATOSLIM_GOVERNORATE_SPELLINGS } from "../normalize";
import {
  correctedAddressText,
  formAnswerOf,
  heldAddressForm,
  SATOSLIM_ADDRESS_FORM_SCREEN,
  SATOSLIM_ADDRESS_FORM_VALID_MS,
  type SatoslimCorrectedAddress,
} from "./address-form";
import { closeAfterChange, replyIn, type SatoslimConversationState, type SatoslimStep, type SatoslimStepContext } from "./rules";

const AREA_MAX = 60;
const STREET_MAX = 200;
const LANDMARK_MAX = 100;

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

/** The whole form, as Meta stores it. */
export function addressFormJson(): Record<string, unknown> {
  return {
    screens: [
      {
        data: {},
        id: SATOSLIM_ADDRESS_FORM_SCREEN,
        layout: {
          children: [
            {
              children: [
                { text: "العنوان اللي هيتبعت عليه الطلب", type: "TextBody" },
                { "data-source": SATOSLIM_FORM_GOVERNORATES, label: "المحافظة", name: "governorate", required: true, type: "Dropdown" },
                { "input-type": "text", label: "المنطقة أو المدينة", "max-chars": AREA_MAX, name: "area", required: true, type: "TextInput" },
                { "helper-text": "رقم العمارة واسم الشارع، والدور والشقة لو فيه", label: "الشارع والعمارة", "max-length": STREET_MAX, name: "street", required: true, type: "TextArea" },
                { "helper-text": "اختياري: مكان معروف قريب من العنوان", "input-type": "text", label: "علامة مميزة", "max-chars": LANDMARK_MAX, name: "landmark", required: false, type: "TextInput" },
                {
                  label: "إرسال العنوان",
                  "on-click-action": {
                    name: "complete",
                    payload: { area: "${form.area}", governorate: "${form.governorate}", landmark: "${form.landmark}", street: "${form.street}" },
                  },
                  type: "Footer",
                },
              ],
              name: "address",
              type: "Form",
            },
          ],
          type: "SingleColumnLayout",
        },
        terminal: true,
        title: "عنوان التوصيل",
      },
    ],
    version: "7.3",
  };
}

/** One typed answer: on one line, trimmed, cut to its limit. A place nobody filled can come back as its own reference. */
function typed(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return !text || text.startsWith("${") ? null : text.slice(0, max).trim();
}

/** The address in a form sent back, or null when a needed part is missing or is not one the form offers. */
export function readAddressForm(responseJson: string | null | undefined, at: string): SatoslimCorrectedAddress | null {
  const answer = formAnswerOf(responseJson);
  if (!answer) return null;
  const governorate = SATOSLIM_FORM_GOVERNORATES.find((option) => option.id === answer.governorate)?.title;
  const area = typed(answer.area, AREA_MAX);
  const street = typed(answer.street, STREET_MAX);
  return governorate && area && street ? { area, at, governorate, landmark: typed(answer.landmark, LANDMARK_MAX), street } : null;
}

export type AddressFormStep = (Omit<SatoslimStep, "outcome"> & { outcome: "address_corrected" | "form_late" | "form_unreadable" }) | { outcome: "form_ignored" };

/**
 * What a form sent back does to the chat its token names. 🔴 ONCE, AND ONLY FOR THAT CHAT: another chat's token, a second
 * answer or an order the buyer has cancelled changes nothing and is answered with nothing; a late or unreadable one
 * changes nothing and gives the buyer the team's number. The address goes to the store the way a change does, as a
 * private note (easy-orders-plan.ts), never as a replacement order.
 */
export function decideAddressForm(state: SatoslimConversationState, input: { token: string; responseJson: string; at: string }, ctx: SatoslimStepContext): AddressFormStep {
  const held = heldAddressForm(state.answers);
  if (!held || held.token !== input.token || held.answered_at || state.buyerDecision === "cancel") return { outcome: "form_ignored" };
  const nothingChanged = (outcome: "form_late" | "form_unreadable"): AddressFormStep => ({ outcome, patch: {}, send: [{ kind: "text", text: replyIn(ctx, "team_contact") }] });
  const age = Date.parse(input.at) - Date.parse(held.sent_at);
  if (!(age <= SATOSLIM_ADDRESS_FORM_VALID_MS)) return nothingChanged("form_late");
  const address = readAddressForm(input.responseJson, input.at);
  if (!address || !correctedAddressText({ corrected_address: address })) return nothingChanged("form_unreadable");
  const closed = closeAfterChange({ ...state.answers, address_form: { ...held, answered_at: input.at }, corrected_address: address }, ctx);
  return { outcome: "address_corrected", patch: { ...closed.patch, buyer_decision: "change" }, send: closed.send };
}
