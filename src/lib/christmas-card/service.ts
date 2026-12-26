// What goes on one person's Christmas card. Only ever the signed-in person's own (app/api/christmas-card/route.ts).

import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { dressedEmployeePhoto, streamDressedPhoto } from "@/lib/employees/employee-photo";
import { normalizeHrIdForAccess } from "@/lib/hr-id";
import { loadMilestonePhotoBytes } from "@/lib/milestones/service";

import { CARD_OPENING, type ChristmasCardData } from "./card";

/** Whose picture stands in the frame: theirs in the hat, theirs as it is on file, or the phoenix's. */
export type ChristmasCardPhoto = "dressed" | "own" | "none";

/** Their photo in the hat and the green jumper; else the photo on file (one put up after Christmas has no dressed copy). */
async function cardPhoto(hrId: string): Promise<{ bytes: Buffer | null; kind: ChristmasCardPhoto }> {
  const dressed = await dressedEmployeePhoto(hrId);
  const worn = dressed ? await streamDressedPhoto(dressed.path) : null;
  if (worn) return { bytes: worn, kind: "dressed" };
  const own = await loadMilestonePhotoBytes(hrId);
  return { bytes: own, kind: own ? "own" : "none" };
}

/**
 * Where a photo wider than the frame is cut, 0 its left edge and 100 its right: round the red hat, which stands on the
 * person wherever in the photo they are. Down the middle, one card in ten lost the hat's white ball.
 */
export function hatFocus(pixels: Uint8Array, width: number, height: number): number {
  const reds: number[] = [];
  for (let y = 0; y < height * 0.6; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 3;
      if (pixels[at] > 70 && pixels[at] > pixels[at + 1] * 2.6 && pixels[at] > pixels[at + 2] * 2.2) reds.push(x);
    }
  }
  const hidden = 1 - (CARD_OPENING.width / CARD_OPENING.height) / (width / height);
  if (reds.length < 20 || hidden <= 0) return 50;
  reds.sort((one, other) => one - other);
  const middle = (reds[Math.floor(reds.length * 0.02)] + reds[Math.floor(reds.length * 0.98)]) / 2 / width;
  return Math.round(Math.min(1, Math.max(0, (middle - (1 - hidden) / 2) / hidden)) * 100);
}

async function photoFocus(bytes: Buffer): Promise<number> {
  try {
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(bytes).resize({ width: 160 }).flatten().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
    return info.channels === 3 ? hatFocus(data, info.width, info.height) : 50;
  } catch {
    return 50;
  }
}

/** Null when the person signed in has no employee record: a card shows a name or it is not made. */
export async function loadChristmasCard(hrId: string): Promise<{ card: ChristmasCardData; photo: ChristmasCardPhoto } | null> {
  const key = normalizeHrIdForAccess(hrId);
  if (!key) return null;
  const [rows, photo] = await Promise.all([getEmployeeDirectoryRows(), cardPhoto(hrId)]);
  const person = rows.find((row) => normalizeHrIdForAccess(row.hrId) === key);
  if (!person) return null;
  return {
    card: {
      jobTitle: person.jobTitle?.trim() || null,
      name: person.displayName,
      // The browser reads what kind of picture it is from the bytes themselves.
      photo: photo.bytes ? `data:image/jpeg;base64,${photo.bytes.toString("base64")}` : null,
      photoFocus: photo.bytes && photo.kind === "dressed" ? await photoFocus(photo.bytes) : undefined,
    },
    photo: photo.kind,
  };
}
