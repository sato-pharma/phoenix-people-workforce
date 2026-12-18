/**
 * Phoenix CRM — the customer potential on the approval windows (owner, 18 Dec 2026).
 *
 * His words: *"In marketing requests and direct orders, the customer potential must appear in the approvers window.
 * Okay, the full customer potential for this customer, his pharmacies, his achievement in every pharmacy."* His picks
 * the same night: a direct order shows **every Phoenix CRM customer who linked the order's pharmacy** (plus the doctor
 * of the campaign it came from), and the months are **the same as Potential vs sales**.
 *
 * THE RULES, each decided here and nowhere else:
 *   - The figures are Potential vs sales' own (`buildPotentialSales` through `loadPotentialSalesOfCustomers`): one Rx
 *     a month is a target of one box, the half of the newest published closing, a shared pharmacy split by
 *     prescriptions, an unpublished month "not closed yet", CNS on its invoiced rows (the page's default). Never a
 *     second calculation.
 *   - A marketing request shows the request's own customer, when he is a Phoenix CRM customer with a potential.
 *   - A direct order shows every customer with a potential whose linked pharmacies include the order's pharmacy —
 *     the same SHOP, so a shared code, the venue itself or a venue merged into it all count — and the doctor of the
 *     marketing campaign it came from.
 *   - The pharmacy the request is for is marked on each customer, by shop: on a marketing request every pharmacy the
 *     request targets, on a direct order the order's pharmacy.
 *   - It informs, it never blocks; nothing is ever shown as a zero when it is not known.
 *   - Who reads it: whoever already reads that approval window, EXCEPT the person who raised the request — Golden Rule
 *     #1, the rep never feels checked, and an order's pharmacy can carry another rep's customers.
 *
 * Pure — no read and no server, React or Next import — so the rules are tested without a database.
 */

import { pairKey, salesPair, type PotentialSalesCustomer, type SalesPair } from "@/lib/phoenix-crm/potential-sales-rules";

export type ApprovalPotentialKind = "marketing" | "direct_order";

/** What a request is for, as a shop: its pairs, its direct-order venues, its marketing pharmacies. */
export type ApprovalShopProbe = {
  pairKeys: ReadonlySet<string>;
  venueIds: ReadonlySet<string>;
  marketingPharmacyIds: ReadonlySet<string>;
};

export const EMPTY_PROBE: ApprovalShopProbe = { pairKeys: new Set(), venueIds: new Set(), marketingPharmacyIds: new Set() };

/** The probe of a set of codes and ids; a code that is not proof of a shop on its own (no brick) is left out. */
export function shopProbe(input: {
  codes: ReadonlyArray<{ distributorCode: unknown; customerCode: unknown; brickId?: unknown }>;
  venueIds?: ReadonlyArray<string | null | undefined>;
  marketingPharmacyIds?: ReadonlyArray<string | null | undefined>;
}): ApprovalShopProbe {
  const pairs = input.codes.flatMap((code) => salesPair(code.distributorCode, code.customerCode, code.brickId ?? null) ?? []);
  const ids = (list: ReadonlyArray<string | null | undefined> | undefined) => new Set((list ?? []).flatMap((id) => (id ? [String(id)] : [])));
  return { pairKeys: new Set(pairs.map(pairKey)), venueIds: ids(input.venueIds), marketingPharmacyIds: ids(input.marketingPharmacyIds) };
}

/** One raw pharmacy link, as far as the probe asks. */
export type ProbeLinkRow = { sourceKind: string | null; sourceId: string | null; directOrderPharmacyId: string | null };

/** The link names the request's own venue or marketing pharmacy. */
export function linkTouchesProbe(row: ProbeLinkRow, probe: ApprovalShopProbe): boolean {
  if (row.directOrderPharmacyId && probe.venueIds.has(row.directOrderPharmacyId)) return true;
  if (!row.sourceId) return false;
  if (row.sourceKind === "direct_order" && probe.venueIds.has(row.sourceId)) return true;
  return row.sourceKind === "marketing_pharmacy" && probe.marketingPharmacyIds.has(row.sourceId);
}

/** The shops the request is for: a shop sharing a code with the probe, or holding a link to its venue or pharmacy. */
export function shopsOnProbe(
  shops: ReadonlyMap<string, { pairs: ReadonlyArray<SalesPair> }>,
  rowsOfShop: ReadonlyMap<string, ReadonlyArray<ProbeLinkRow>>,
  probe: ApprovalShopProbe,
): Set<string> {
  const out = new Set<string>();
  for (const [shopId, shop] of shops) {
    if (shop.pairs.some((pair) => probe.pairKeys.has(pairKey(pair))) || (rowsOfShop.get(shopId) ?? []).some((row) => linkTouchesProbe(row, probe))) out.add(shopId);
  }
  return out;
}

// ── The panel ──────────────────────────────────────────────────────────────────────────────────

export type ApprovalPotentialReason = "request_customer" | "linked_pharmacy" | "campaign_customer";

export type ApprovalPotentialCustomer = {
  customer: PotentialSalesCustomer;
  /** Why he is on this window. */
  why: string;
  /** His pharmacies (shop keys) that the request is for. */
  onRequest: string[];
};

export type ApprovalPotentialPanel = {
  kind: ApprovalPotentialKind;
  intro: string;
  /** The half shown, "July to December 2026". */
  halfLabel: string;
  /** The badge on the pharmacy the request is for. */
  badge: string;
  customers: ApprovalPotentialCustomer[];
  /** Said when nobody is shown; never a table of zeros. */
  empty: string | null;
  targetRule: string;
};

export const APPROVAL_POTENTIAL_INTRO: Record<ApprovalPotentialKind, string> = {
  marketing:
    "What this customer prescribes a month, every pharmacy the rep linked to this customer in Customer potential, and what each one bought against it in the published Monthly Closing.",
  direct_order:
    "Every Phoenix CRM customer who linked this order's pharmacy in Customer potential: what each customer prescribes a month, every pharmacy linked to that customer, and what each one bought against it in the published Monthly Closing.",
};

export const APPROVAL_POTENTIAL_BADGE: Record<ApprovalPotentialKind, string> = {
  marketing: "On this request",
  direct_order: "This order's pharmacy",
};

export const APPROVAL_POTENTIAL_TARGET_RULE =
  "Each prescription a month is a target of one box of that product, every month. A pharmacy shared by several customers is split between them by their prescriptions. A month not published yet says so, and a pharmacy with no code on file is never counted as not buying. The same figures as Potential vs sales.";

/** Why nobody is shown, in words the approver can act on. */
export type ApprovalPotentialAbsence =
  | { kind: "marketing"; reason: "not_on_crm_list"; customerName: string | null }
  | { kind: "marketing"; reason: "no_potential"; customerName: string | null }
  | { kind: "direct_order"; reason: "no_linked_customer" };

export function approvalPotentialEmptyText(absence: ApprovalPotentialAbsence): string {
  if (absence.kind === "direct_order") {
    return "No Phoenix CRM customer with a saved potential has linked this pharmacy yet, so there is no customer potential to show for this order.";
  }
  const name = absence.customerName?.trim() || "This customer";
  return absence.reason === "not_on_crm_list"
    ? `${name} is not linked to a customer on a rep's Phoenix CRM list, so there is no customer potential to show.`
    : `No customer potential has been saved for ${name} yet. The rep fills it on Customer potential once two pharmacies are linked.`;
}

const WHY_TEXT: Record<ApprovalPotentialReason, string> = {
  request_customer: "The customer of this request",
  linked_pharmacy: "Linked this order's pharmacy",
  campaign_customer: "The customer of the campaign this order came from",
};

/** The reasons of one customer as one line: "Linked this order's pharmacy · The customer of the campaign …". */
export function approvalPotentialWhy(reasons: ReadonlyArray<ApprovalPotentialReason>): string {
  const order: ApprovalPotentialReason[] = ["request_customer", "campaign_customer", "linked_pharmacy"];
  return order.filter((reason) => reasons.includes(reason)).map((reason) => WHY_TEXT[reason]).join(" · ");
}

/**
 * The customers in the window's order: the request's (or campaign's) own customer first, then by the value split to
 * him in the newest published month, then by name.
 */
export function orderApprovalCustomers(customers: ReadonlyArray<ApprovalPotentialCustomer & { reasons: ReadonlyArray<ApprovalPotentialReason> }>): ApprovalPotentialCustomer[] {
  const first = (reasons: ReadonlyArray<ApprovalPotentialReason>) => (reasons.includes("request_customer") || reasons.includes("campaign_customer") ? 0 : 1);
  return [...customers]
    .sort(
      (left, right) =>
        first(left.reasons) - first(right.reasons) ||
        right.customer.newestValue - left.customer.newestValue ||
        left.customer.customerName.localeCompare(right.customer.customerName),
    )
    .map(({ customer, onRequest, why }) => ({ customer, onRequest, why }));
}

/**
 * The two who oversee every marketing request (owner, 18 Dec 2026: "Yes, add it"): the Super Admin and the CEO read
 * the panel on the request's own page — its Case File — at any stage, not only while a rung of theirs is current. A
 * View as Seat is never an overseer: it wears the seat's role, never his.
 */
export const APPROVAL_POTENTIAL_OVERSEERS: readonly string[] = ["Super Admin", "CEO"];

export function approvalPotentialOverseer(access: { role: string | null | undefined; seatView?: unknown }): boolean {
  return !access.seatView && APPROVAL_POTENTIAL_OVERSEERS.includes(String(access.role ?? ""));
}

/** May this viewer see the panel? Whoever reads the window, never the person who raised the request. */
export function approvalPotentialVisible(viewerHrId: string | null | undefined, requesterHrId: string | null | undefined): boolean {
  const viewer = String(viewerHrId ?? "").trim().toUpperCase();
  const requester = String(requesterHrId ?? "").trim().toUpperCase();
  return viewer.length > 0 && viewer !== requester;
}
