/**
 * Phoenix CRM — where the customer's sign stands in his photo, for "Go to the sign" on Place checks (owner,
 * 26 Dec 2026).
 *
 * Nothing new is read: the sign reader has stored the place of every sign it saw since it was written. Drawn
 * over real photos that day, the boxes stood on their signs, a hand's breadth out at worst, so the screen
 * shows a margin round the box and never draws the box itself.
 *
 * 🔴 IT POINTS, IT NEVER JUDGES. Which sign is his is asked of the reader's own rules
 * (`signNamesCustomerOnSign`, then `chooseSignboard`), so the button can never disagree with the verdict
 * printed beside the photo.
 */

import type { PhotoPart } from "@/components/ui/photo-zoom-to-part";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";
import { buildingNamedOnSign, chooseSignboard, signNamesCustomerOnSign, type PhoenixCrmSign } from "@/lib/phoenix-crm/signboard-rules";

/** A sign that already fills this much of the photo needs no button: the photo is the sign. */
export const SIGN_FILLS_THE_PHOTO = 0.6;

const isShare = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

/** A stored sign, or null when it has no usable place. Rows are years of JSON: nothing is taken on trust. */
function placedSign(value: unknown): PhoenixCrmSign | null {
  if (!value || typeof value !== "object") return null;
  const sign = value as Partial<PhoenixCrmSign>;
  const box = sign.box;
  if (!box || !isShare(box.left) || !isShare(box.top) || !isShare(box.width) || !isShare(box.height) || box.width === 0 || box.height === 0) return null;
  const words = (list: unknown) => (Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : []);
  return {
    box,
    kind: sign.kind === "medical" || sign.kind === "other" ? sign.kind : "unknown",
    legibility: sign.legibility === "clear" || sign.legibility === "unreadable" ? sign.legibility : "partial",
    personNames: words(sign.personNames),
    placeNames: words(sign.placeNames),
    text: typeof sign.text === "string" ? sign.text : null,
  };
}

/**
 * The part of the WHOLE photo his sign stands in, or null when there is nothing worth going to.
 *
 * 🔴 THE READER SAW THE PHOTO WITHOUT PHOENIX'S CAPTION, so a box's top and height are shares of what was
 * left; `croppedFraction` turns them back. 🔴 A reading taken from another customer's photo of the same
 * board (`readFrom`) places the signs in THAT photo, so it answers null here.
 */
export function signSpotOf(
  stored: unknown,
  subject: { kind: "customer"; name: string | null; listType: PhoenixCrmListType } | { kind: "building"; name: string | null },
): PhotoPart | null {
  if (!stored || typeof stored !== "object") return null;
  const check = stored as { croppedFraction?: unknown; readFrom?: unknown; signs?: unknown };
  if (check.readFrom || !Array.isArray(check.signs)) return null;
  const signs = check.signs.map(placedSign).filter((sign): sign is PhoenixCrmSign => sign !== null);

  const named = signs.find((sign) =>
    subject.kind === "building"
      ? buildingNamedOnSign(subject.name, sign)
      : signNamesCustomerOnSign(sign, { customerName: subject.name, listType: subject.listType }).matches === true,
  );
  const box = (named ?? chooseSignboard(signs, subject.kind === "building" ? "AM" : subject.listType))?.box;
  if (!box) return null;

  const kept = 1 - (isShare(check.croppedFraction) && check.croppedFraction < 1 ? check.croppedFraction : 0);
  const part = {
    height: Math.min(box.height, 1 - box.top) * kept,
    left: box.left,
    top: box.top * kept,
    width: Math.min(box.width, 1 - box.left),
  };
  return part.width <= 0 || part.height <= 0 || part.width * part.height > SIGN_FILLS_THE_PHOTO ? null : part;
}
