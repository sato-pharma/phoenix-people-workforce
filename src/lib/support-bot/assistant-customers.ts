// Phoenix Support — finding the customer a rep names, in the rep's OWN List. Pure: no I/O (the read is
// assistant-live.ts).
//
// Owner, 9 Dec 2026: "I cannot validate Dr. Muhammad Borsi" → the bot finds that doctor and walks the rep
// through, "with links". His pick the same day: "Yes, his own list only" — the bot reads only what the rep's own
// List screen already shows him (`loadTerritoryList`, which is blinded for a rep by `blindTerritoryList`), and
// from that only the name, AM or PM, where the customer stands in the List's own words, the reason on a Validate
// again notice in the app's own words, and the speciality and address the row prints. 🔒 Never a measurement, a
// location reading, a review, a reviewer, a note or anything about another rep.

import { PHOENIX_CRM_PORTAL_BASE } from "@/lib/phoenix-crm/modules";
import { customerNameKey, foldSearchText } from "@/lib/phoenix-crm/name-fold";
import { placeNameKey } from "@/lib/geo/arabic-name-key";
import {
  LOCATION_CHECKING_PILL,
  LOCATION_NOT_CONFIRMED_PILL,
  LOCATION_NOT_CONFIRMED_TEXT,
  NOT_VALIDATED_YET_TITLE,
} from "@/lib/phoenix-crm/google-place-rules";
import { validationRefusalRepText } from "@/lib/phoenix-crm/validation-feedback";
import type { SupportCustomerFact } from "@/lib/support-bot/assistant";

/** The little of a List row the bot may use. Every field is one the rep's own row already prints. */
export type SupportListCustomer = {
  address: string | null;
  customerId: string;
  customerType: string | null;
  listType: string;
  locationCheck: "checking" | "not_confirmed" | null;
  name: string;
  referenceContactCrmId: number | null;
  speciality: string | null;
  status: string;
  validateAgainReason: string | null;
};

/** The rep's List page, as the portal's own menu links it. */
export const SUPPORT_CRM_LIST_PATH = `${PHOENIX_CRM_PORTAL_BASE}/list`;

/** The most customers handed to Claude for one message: more than this and the rep is asked which. */
export const SUPPORT_CUSTOMER_MATCHES_MAX = 5;

const awaitsValidation = (customer: SupportListCustomer): boolean => customer.status === "pending" && customer.listType !== "Pharmacy";

/** Where the customer stands, in the List's own words. */
export function supportCustomerStatus(customer: SupportListCustomer): { appSays: string | null; status: string } {
  if (awaitsValidation(customer)) {
    if (customer.locationCheck === "checking") return { appSays: null, status: `${LOCATION_CHECKING_PILL} (under To validate; nothing to do but wait)` };
    if (customer.locationCheck === "not_confirmed") {
      return { appSays: validationRefusalRepText(customer.validateAgainReason) ?? LOCATION_NOT_CONFIRMED_TEXT, status: `${LOCATION_NOT_CONFIRMED_PILL} (under To validate)` };
    }
    return { appSays: null, status: `${NOT_VALIDATED_YET_TITLE} (under To validate)` };
  }
  if (customer.status === "active" || customer.status === "pending") return { appSays: null, status: "Validated — on Your list" };
  if (customer.status === "outside") return { appSays: null, status: "Validated outside the list, waiting to be added" };
  if (customer.status === "dropped") return { appSays: null, status: "In the Archive" };
  return { appSays: null, status: "On the List" };
}

/**
 * The address that opens this customer's validation for the rep: the List's own hand-off (`?validate=` with the
 * customer's reference id and name, phoenix-crm-app.tsx), which only a carried-over customer has. Any other
 * customer — and one being checked or already validated — gets the List itself.
 */
export function supportCustomerPath(customer: SupportListCustomer): string {
  if (awaitsValidation(customer) && customer.locationCheck !== "checking" && customer.referenceContactCrmId !== null) {
    return `${SUPPORT_CRM_LIST_PATH}?validate=${customer.referenceContactCrmId}&name=${encodeURIComponent(customer.name)}`;
  }
  return SUPPORT_CRM_LIST_PATH;
}

export function supportCustomerFact(customer: SupportListCustomer, url: (path: string) => string | null): SupportCustomerFact {
  const { appSays, status } = supportCustomerStatus(customer);
  const where = [customer.customerType, customer.speciality, customer.address].map((part) => (part ?? "").trim()).filter(Boolean).join(" · ");
  return {
    appSays,
    id: customer.customerId,
    link: url(supportCustomerPath(customer)),
    listType: customer.listType === "AM" || customer.listType === "PM" ? customer.listType : null,
    name: customer.name,
    status,
    where: where || null,
  };
}

// ── Whose List is read ──

/**
 * Every customer of the territories the person holds THEMSELF, or null when they hold none in an open line (a
 * manager's own List does not exist: "could not be read", never "not on your List").
 *
 * The territory is always named. The List screen sends its own and `loadTerritoryList` has no default, so a
 * read without one is refused for everybody ("This territory is not in the organogram"). Never
 * `scopeTerritories`: that is a manager's whole team, and the owner's pick is "his own list only".
 */
export async function supportOwnListCustomers<Customer>(
  viewer: { ownTerritories: ReadonlyArray<{ seatId: string }> },
  loadList: (seatId: string) => Promise<{ customers: readonly Customer[] }>,
): Promise<Customer[] | null> {
  if (viewer.ownTerritories.length === 0) return null;
  const lists = await Promise.all(viewer.ownTerritories.map((seat) => loadList(seat.seatId)));
  return lists.flatMap((list) => [...list.customers]);
}

// ── Matching what the rep wrote to a name on the List ──

/** Words that are never part of a doctor's name here, in either script, after the folds. */
const NOT_A_NAME = new Set([
  "i", "cant", "cannot", "can", "not", "validate", "validation", "the", "a", "an", "of", "for", "to", "my", "is", "it", "with", "and", "in", "on", "at", "help", "me", "please", "problem", "customer", "doctor", "dr", "clinic", "hospital",
  "مش", "قادر", "عارف", "اعرف", "اوثق", "توثيق", "اسجل", "تسجيل", "فاليديت", "دكتور", "الدكتور", "د", "عند", "مع", "في", "على", "من", "ال", "مشكله", "عيادة", "عياده", "مستشفي", "مستشفى", "يا", "انا", "ممكن", "لو", "سمحت",
]);

const wordsOf = (text: string): string[] => customerNameKey(text).split(" ").filter((word) => word.length >= 2 && !NOT_A_NAME.has(word));

/** A word's consonant skeleton, the same in Arabic and in English letters ("Morsi" and "مرسي"). Empty is none. */
const skeleton = (word: string): string => placeNameKey(word).replace(/\s+/g, "");

/**
 * How many words of the customer's name the message carries, as a written word or as the same name in the other
 * script. A customer counts only when TWO of its words are there (or its one word, for a one-word name): "محمد"
 * alone names half of every rep's list.
 */
export function supportCustomerMatchScore(message: string, customerName: string): number {
  const said = wordsOf(message);
  if (said.length === 0) return 0;
  // A space is a spelling too (name-fold.ts): "abdel salam", "abdelsalam", "عبد السلام" and "عبدالسلام" are one
  // name, so each word AND each pair of neighbouring words joined is a key.
  const saidPairs = said.slice(1).map((word, index) => `${said[index]}${word}`);
  const saidFolded = new Set([...said, ...saidPairs].map((word) => foldSearchText(word)));
  const saidSkeletons = new Set([...said, ...saidPairs].map(skeleton).filter((key) => key.length >= 2));
  const has = (word: string): boolean => {
    const key = skeleton(word);
    return saidFolded.has(foldSearchText(word)) || (key.length >= 2 && saidSkeletons.has(key));
  };
  const nameWords = wordsOf(customerName);
  if (nameWords.length === 0) return 0;
  let found = 0;
  for (let index = 0; index < nameWords.length; index += 1) {
    const word = nameWords[index]!;
    const next = nameWords[index + 1];
    if (has(word)) found += 1;
    else if (next && has(`${word}${next}`)) {
      found += 2;
      index += 1;
    }
  }
  const needed = Math.min(2, nameWords.length);
  return found >= needed ? found : 0;
}

/** The customers of the List the message names, best first. */
export function supportMatchCustomers(message: string, customers: readonly SupportListCustomer[]): SupportListCustomer[] {
  return customers
    .map((customer) => ({ customer, score: supportCustomerMatchScore(message, customer.name) }))
    .filter((entry) => entry.score > 0)
    // A customer still to validate is the likelier one when two names score the same.
    .sort((a, b) => b.score - a.score || Number(awaitsValidation(b.customer)) - Number(awaitsValidation(a.customer)) || a.customer.name.localeCompare(b.customer.name))
    .slice(0, SUPPORT_CUSTOMER_MATCHES_MAX)
    .map((entry) => entry.customer);
}
