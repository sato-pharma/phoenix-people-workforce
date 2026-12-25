/**
 * Everybody's photo in Papa Noel's clothes, until 10 January 2027 (owner, 25 Dec 2026: "all the photos of people, all of
 * them", then "every image must be tailored … each photo fit for the person in it").
 *
 * THE PHOTO A PERSON SENT IS NEVER CHANGED. The dressed picture is a second file, made by hand from the first and kept in
 * a folder of its own in the same private bucket. Its name carries the name of the photo it was made from, so a person who
 * puts up a new photo is shown that photo, never an old one in a hat, and no list has to be kept.
 *
 * It ends with the season (src/lib/theme/season.ts): from that moment no address asks for a dressed picture and the route
 * gives none. Account: docs/christmas-theme.md. Pinned by tests/season-photos.test.ts.
 */

import type { Season } from "@/lib/theme/season";

/** In the private "employee-photos" bucket, beside the folders of the people themselves. */
export const SEASON_PHOTO_FOLDER = "season-christmas-2026";

/** Said in the address, never guessed: whatever does not ask for it (a printed card, the insurer's file) gets the photo itself. */
export const WEAR_PARAM = "wear";

/** The dressed file of one photo. A person with no uploaded photo is shown the one that ships with the app. */
export function seasonPhotoName(key: string, photoPath: string | null): string {
  const made = photoPath ? (photoPath.split("/").pop() ?? "").replace(/\.[^.]*$/, "") : "bundled";
  return `${key}__${made}.jpg`;
}

/** The address of a photo on a screen that wears the season; as it was on one that does not. */
export function wornPhoto(src: string, season: Season | null): string {
  return season ? `${src}${src.includes("?") ? "&" : "?"}${WEAR_PARAM}=${season}` : src;
}
