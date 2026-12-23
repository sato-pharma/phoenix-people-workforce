/**
 * Phoenix CRM — is the hospital a rep is adding already on his list, under another name?
 *
 * Owner, 23 Dec 2026 ("Warn on same spot"): hospitals had just been merged that reps held twice,
 * most added by the rep himself with the name written another way (with and without العام, say).
 * The name check at the door (`phoenix_crm_same_name`) compares spellings and cannot see those; the
 * place he is standing at can.
 *
 * 🔴 A QUESTION, NEVER A REFUSAL. Chest, fever and general hospitals really do stand beside each other,
 * so one tap saves it as a different place. The question names the hospital and nothing else: no
 * distance and no reading reaches him (golden rule #1).
 *
 * Pure, so the screen asks before the save leaves the phone, from the list it already holds.
 */

import { distanceMeters, isUsableFix, type GeoPoint } from "@/lib/phoenix-crm/geo";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";

/**
 * How near counts as the same spot. Measured on production, 23 Dec 2026: seven of the ten merged doubles
 * with two saved places were within 33 m, and about 1 in 13 hospitals added by a rep has another one of
 * his within 50 m, against more than 1 in 5 within 100 m.
 */
export const SAME_SPOT_METERS = 50;

export type SameSpotCandidate = {
  name: string;
  listType: PhoenixCrmListType;
  places: ReadonlyArray<{ lat: number; lon: number; sharedPlaceId?: string | null }>;
};

/**
 * The hospitals and accounts already held at the spot being captured, nearest first.
 *
 * AM only: two doctors in one building are two doctors. A customer SEATED in a building stands on the
 * building's own point, so his seat is no evidence either. The same name is left to the door's own name
 * check, which offers to add the place to that customer — one question for one double, never two.
 */
export function sameSpotCustomers<Customer extends SameSpotCandidate>(input: {
  listType: PhoenixCrmListType | null;
  name: string;
  point: GeoPoint | null;
  customers: ReadonlyArray<Customer>;
}): Customer[] {
  const { point } = input;
  if (input.listType !== "AM" || !point || !isUsableFix(point.lat, point.lon)) return [];
  const nameKey = customerNameKey(input.name);
  return input.customers
    .flatMap((customer) => {
      if (customer.listType !== "AM" || customerNameKey(customer.name) === nameKey) return [];
      const metres = customer.places
        .filter((place) => !place.sharedPlaceId && isUsableFix(place.lat, place.lon))
        .map((place) => distanceMeters(point, place));
      const nearest = Math.min(...metres);
      return nearest <= SAME_SPOT_METERS ? [{ customer, nearest }] : [];
    })
    .sort((left, right) => left.nearest - right.nearest)
    .map((entry) => entry.customer);
}
