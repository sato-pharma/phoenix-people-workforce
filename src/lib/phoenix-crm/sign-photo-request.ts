/**
 * Phoenix CRM — "New signboard photo needed", said on the rep's VISIT as well as on the List.
 *
 * 🔴 WHY (owner, 25 Dec 2026: "Show it on the visit"). The request was drawn on the clinic's own card on the
 * List and nowhere else. Measured that day: 17 clinics had waited since October, reps had made 83 visits to
 * 16 of them since they were asked, and not one new photo had come in. He is at the door with the phone in
 * his hand when he logs a visit, so that is where he reads it.
 *
 * It adds no step and no press to the visit (Add visit's own rule): the form says it under the customer's
 * name, and the button comes on the day screen once the visit is saved. Only the territory's own rep is
 * told, because only he may take the photo (`retakePlaceSignboard`). The sentence is the one the List
 * shows him: what to photograph differently, and nothing about how it was judged.
 */

export const SIGN_PHOTO_NEEDED_TITLE = "New signboard photo needed";
export const SIGN_PHOTO_BUTTON = "Retake the signboard photo";
/** On the visit form: where the button is, so he never leaves a visit half written to look for it. */
export const SIGN_PHOTO_AFTER_THE_VISIT = "The button to take it comes as soon as this visit is saved.";

export type SignPhotoRequest = {
  placeId: string;
  /** The sentence that says what to photograph differently. */
  advice: string;
  /** Which clinic, only when the customer has more than one. */
  where: string | null;
};

export type PlaceWithSignPhotoRequest = { placeId: string; label: string | null; address: string | null; signboardRetake?: string | null };

/**
 * What the visit form carries of a clinic's request. Nothing on a manager's form, whose photo the save would
 * refuse, and nothing for a customer seated in a building, whose place carries the building's photo, not his.
 */
export function signPhotoForVisit(place: { signboardRetake?: string | null; sharedPlaceId?: string | null }, enteredAs: "rep" | "manager"): { signboardRetake?: string } {
  return enteredAs === "rep" && place.signboardRetake && !place.sharedPlaceId ? { signboardRetake: place.signboardRetake } : {};
}

/**
 * What the day screen asks for once the visit is saved. Nothing after a visit kept as too far away: the photo is
 * taken at the clinic or not at all, so asking there would only be refused.
 */
export function signPhotosAfterVisit(visit: { farHoldNote: string | null }, places: ReadonlyArray<PlaceWithSignPhotoRequest>): SignPhotoRequest[] {
  return visit.farHoldNote ? [] : signPhotoRequestsOf(places);
}

/** The clinics of one customer that wait on a new signboard photo. Empty for nearly everyone. */
export function signPhotoRequestsOf(places: ReadonlyArray<PlaceWithSignPhotoRequest>): SignPhotoRequest[] {
  return places.flatMap((place) =>
    place.signboardRetake ? [{ placeId: place.placeId, advice: place.signboardRetake, where: places.length > 1 ? (place.label ?? place.address) : null }] : [],
  );
}
