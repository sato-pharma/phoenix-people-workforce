/**
 * Phoenix CRM — grouping and filtering for the List tab's customer parts (To validate, Customers,
 * Left the list). Pure, so it is tested without React: the same brick grouping the board uses, but
 * over the CRM's own `ListCustomer` rather than the iReports360 mirror.
 *
 * Owner, 2026-09-25: the whole List tab reads the same way — bricks in colour, one group per brick,
 * the unmapped localities kept apart and named. This is the half of that a test can hold to.
 */

import { foldedWordsMatch } from "@/lib/phoenix-crm/name-fold";
import type { ListCustomer } from "@/lib/phoenix-crm/view-types";

export const NO_GRADE = "No grade";
export const UNSPECIFIED = "Unspecified";
/**
 * The heading of a brick the master holds no name for. The id stays the group KEY — never the
 * heading: a raw brick code is not a name, and it reached the board heading, the Brick filter and
 * the export (Phoenix CRM audit, 2026-10-02).
 */
export const UNNAMED_BRICK = "Brick name not recorded";

/** One brick or one unmapped locality, with the customers that fall in it. */
export type CustomerGroup = {
  /** Stable key — the brick id for a mapped brick, else a lowered locality name, else "none". */
  key: string;
  heading: string;
  areaName: string | null;
  /** True when this is a real brick; false for a locality nobody has mapped to one yet. */
  mapped: boolean;
  customers: ListCustomer[];
};

export const gradeOf = (customer: ListCustomer): string => customer.grade?.trim() || NO_GRADE;
export const specialityOf = (customer: ListCustomer): string => customer.speciality?.trim() || UNSPECIFIED;

/**
 * Which group a customer belongs to.
 *
 * His captured place decides it first — a validated customer has one, and where he has several the
 * first is the one the rep entered first.
 *
 * A pending customer has no place yet, but he is not placeless: iReports360 already carries the brick
 * he sits in. Owner, 2026-09-26 ("group the pending customers under their known brick with a
 * pending-capture tag"): group him under that KNOWN brick — a real, colour-tinted heading exactly
 * like a captured one — rather than under an amber "locality not yet mapped" note. He does have a
 * territory; it simply has not been confirmed on the spot. His row keeps the "Not validated yet" pill,
 * which is the pending-capture tag. In production every carried-over customer has a known brick, so
 * the two fallbacks below are for the rare row iReports360 has no brick for at all: his own locality
 * text, then nothing.
 */
export function groupOf(customer: ListCustomer): Omit<CustomerGroup, "customers"> {
  const place = customer.places[0] ?? null;
  if (place?.brickId) {
    return { key: place.brickId, heading: place.brickName?.trim() || UNNAMED_BRICK, areaName: place.areaName, mapped: true };
  }
  const reference = customer.reference;
  if (reference?.brickId) {
    return {
      key: reference.brickId,
      heading: reference.brickName?.trim() || UNNAMED_BRICK,
      areaName: reference.areaName,
      mapped: true,
    };
  }
  const locality = place?.zone ?? place?.brickName ?? reference?.city ?? reference?.zone ?? null;
  if (locality) {
    return { key: `loc:${locality.toLowerCase()}`, heading: locality, areaName: place?.areaName ?? null, mapped: false };
  }
  return { key: "none", heading: "No location yet", areaName: null, mapped: false };
}

/**
 * Accounts (AM) before doctors (PM) before pharmacies, then by name — the order a rep's own list keeps.
 *
 * 🔴 THREE LISTS, SO THREE RANKS. Written for AM and PM alone it answered "after" for a doctor against a
 * pharmacy in BOTH directions, which is no order at all: inside one brick the two came out mixed and neither
 * stayed in name order (code review, 23 Dec 2026).
 */
const LIST_TYPE_RANK: Record<ListCustomer["listType"], number> = { AM: 0, PM: 1, Pharmacy: 2 };

function byTypeThenName(left: ListCustomer, right: ListCustomer): number {
  return LIST_TYPE_RANK[left.listType] - LIST_TYPE_RANK[right.listType] || left.name.localeCompare(right.name);
}

/**
 * Build the groups in the order the customers first name them, so a brick's hue never moves as a
 * filter narrows the board — the colour is keyed off this order, not off what is on screen.
 */
export function buildGroups(customers: readonly ListCustomer[]): CustomerGroup[] {
  const order: string[] = [];
  const byKey = new Map<string, CustomerGroup>();
  for (const customer of customers) {
    const g = groupOf(customer);
    let group = byKey.get(g.key);
    if (!group) {
      group = { ...g, customers: [] };
      byKey.set(g.key, group);
      order.push(g.key);
    }
    group.customers.push(customer);
  }
  const groups = order.map((key) => byKey.get(key) as CustomerGroup);
  for (const group of groups) group.customers.sort(byTypeThenName);
  return groups;
}

/** Real bricks first, then unmapped localities, then "No location yet" last — territories before gaps. */
export function displayOrder(groups: readonly CustomerGroup[]): CustomerGroup[] {
  const rank = (group: CustomerGroup): number => (group.key === "none" ? 2 : group.mapped ? 0 : 1);
  return [...groups].sort((left, right) => rank(left) - rank(right) || left.heading.localeCompare(right.heading));
}

/** Distinct filter options, real values first and the placeholders ("No grade", "Unspecified") last. */
export function distinct(values: readonly string[]): string[] {
  const seen = new Set<string>(values);
  return [...seen].sort((left, right) => {
    const placeholder = (value: string) => (value === NO_GRADE || value === UNSPECIFIED ? 1 : 0);
    return placeholder(left) - placeholder(right) || left.localeCompare(right);
  });
}

export function matchesQuery(customer: ListCustomer, needle: string): boolean {
  if (!needle) return true;
  // Spelling folded (علي / على, عبدالسلام / عبد السلام, 26 Nov 2026) — the module's one rule for a name typed two ways.
  return foldedWordsMatch(needle, [
    customer.name,
    customer.speciality,
    customer.grade,
    customer.reference?.address ?? null,
    customer.reference?.city ?? null,
    customer.reference?.zone ?? null,
    ...customer.places.flatMap((place) => [place.label, place.address, place.zone, place.brickName]),
  ]);
}

/** The activity filter's two answers, read off the running month's visits. */
export function matchesActivity(customer: ListCustomer, choice: string): boolean {
  if (!choice) return true;
  if (choice === "unvisited") return customer.visitsThisMonth <= 0;
  return customer.visitsThisMonth > 0;
}
