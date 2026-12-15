import { googlePlaceLocation, type GooglePointAnswer } from "@/lib/google-maps/server";
import { NoTicketFareUnavailableError, noTicketFareRecord, resolveNoTicketFare, type GeoPoint } from "@/lib/outstation/train-fare";
import type { OutstationNoTicketFare } from "@/lib/outstation/types";

/**
 * A medical rep's "No ticket" trip (owner, 2026-12-15: "make an option no ticket that calculates like it
 * does with DMs, only if no ticket"). The fare is the SAME one a district manager is paid —
 * `resolveNoTicketFare`, never a second calculation: the lowest second-class AC fare between the stations
 * nearest the home and the destination, there and back, set by the server and never typed.
 *
 * Only the destination's position is found differently. A manager captures where he stands; a rep's form
 * has no capture step, so the place he CHOSE from the list is looked up by its Google id. A place that
 * was only typed has no position, so it cannot be priced and the rep is told to choose one.
 *
 * The preview on the form and the saved claim both come through here, so they can never differ.
 */

const REP_OTHER_WAY = "Ticket";

export const NO_TICKET_PLACE_REQUIRED_MESSAGE =
  "The destination must be chosen from the list, so the train fare can be worked out.";

export async function priceMedicalRepNoTicketFare(input: {
  home: GeoPoint | null;
  /** Injected by the test; production always asks Google. */
  locatePlace?: (placeId: string) => Promise<GooglePointAnswer>;
  placeId: string | null | undefined;
}): Promise<OutstationNoTicketFare> {
  const placeId = String(input.placeId ?? "").trim();
  if (!placeId) throw new NoTicketFareUnavailableError(NO_TICKET_PLACE_REQUIRED_MESSAGE);

  const place = await (input.locatePlace ?? googlePlaceLocation)(placeId);
  if (place.status === "failed") {
    throw new NoTicketFareUnavailableError(
      "The map did not answer, so the train fare could not be worked out. Try again in a moment.",
    );
  }
  if (place.status === "none") {
    throw new NoTicketFareUnavailableError(
      "This place is no longer on the map. Choose the destination from the list again.",
    );
  }

  const fare = resolveNoTicketFare({
    destination: { latitude: place.lat, longitude: place.lng },
    home: input.home,
    otherWays: REP_OTHER_WAY,
  });
  if (fare.status !== "priced") throw new NoTicketFareUnavailableError(fare.reason);
  return noTicketFareRecord(fare);
}
