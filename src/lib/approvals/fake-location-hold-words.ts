/**
 * What a request on hold says, to the administrator and to everybody else. Pure and safe in the browser.
 *
 * 🔴 THE REASON IS THE ADMINISTRATOR'S ALONE. Everybody else reads {@link ON_HOLD_SENTENCE} and nothing more: no app, no
 * visit, no name (owner, 26 Dec 2026: "of course show why held to admin").
 */

/** Where a request stands and with whom, for a list that names both: "On hold", "the administrator". */
export const ON_HOLD = "On hold";
export const HELD_BY = "the administrator";
export const ON_HOLD_TITLE = "On hold with the administrator";
export const ON_HOLD_SENTENCE = "This request is on hold with the administrator. Nobody can approve, reject or return it until it is released.";
export const ON_HOLD_PAGE = "/admin/approvals/on-hold";

export type HoldKind = "marketing" | "direct_order";
export type HoldAction = "release" | "cancel";

/** One rep, one customer: what is on record. */
export type HoldReason = {
  customer: string;
  /** How the request names this customer. */
  how: string;
  person: string;
  /** "3 visits with a fake location, 1 try Phoenix refused" */
  what: string;
  /** "3 Nov 2026 to 21 Dec 2026", or the one day. */
  when: string;
};

export type RequestHold = {
  id: string;
  kind: HoldKind;
  /** Cairo time, in words. */
  since: string;
  /** Null for anyone but the administrator: he alone is told why, and he alone decides. */
  reasons: HoldReason[] | null;
};

/** One request on the On Hold page. */
export type HeldRequest = RequestHold & {
  reasons: HoldReason[];
  href: string;
  title: string;
  requester: string;
  customer: string | null;
  /** "EGP 12,000" */
  amount: string;
};

const LINKS: Record<string, string> = {
  customer: "The customer of this request",
  campaign: "The customer of the campaign this order came from",
  pharmacy_doctor: "The doctor this order's pharmacy was registered for",
  linked_pharmacy: "A customer linked to this order's pharmacy",
  validated_at_pharmacy: "A customer validated at this order's pharmacy",
};
const LINK_ORDER = ["customer", "pharmacy_doctor", "campaign", "validated_at_pharmacy", "linked_pharmacy"];

/** The closest of the ways a request names a customer. */
export function howLinked(links: readonly string[]): string {
  const link = LINK_ORDER.find((known) => links.includes(known));
  return link ? LINKS[link]! : "A customer of this request";
}

export function whatIsOnRecord(fakeVisits: number, refusedTries: number): string {
  const parts = [
    fakeVisits > 0 ? `${fakeVisits} ${fakeVisits === 1 ? "visit" : "visits"} with a fake location` : null,
    refusedTries > 0 ? `${refusedTries} ${refusedTries === 1 ? "try" : "tries"} Phoenix refused` : null,
  ].filter((part): part is string => part !== null);
  return parts.join(", ");
}

/** The notice to the administrator: who, how much, and why, in one read. */
export function heldNotice(held: Pick<HeldRequest, "title" | "requester" | "customer" | "amount" | "reasons">): { title: string; message: string } {
  const people = [...new Set(held.reasons.map((reason) => reason.person))];
  const why = held.reasons
    .slice(0, 3)
    .map((reason) => `${reason.person} at ${reason.customer}: ${reason.what}, ${reason.when}.`)
    .join(" ");
  const more = held.reasons.length > 3 ? ` And ${held.reasons.length - 3} more.` : "";
  return {
    title: `On hold for you: ${held.title}`,
    message:
      `${held.requester}, ${held.amount}${held.customer ? `, ${held.customer}` : ""}. ` +
      `A fake location was used on its customer${people.length > 1 ? ` by ${people.length} people` : ""}. ${why}${more} Release it or cancel it.`,
  };
}
