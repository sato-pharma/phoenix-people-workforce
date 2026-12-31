import { findPaperCorners, straightenPaper } from "@/lib/images/straighten-paper";

/** The longest side worked on. A phone photo is larger than any receipt needs to be read. */
const MAX_SIDE = 2_000;

/**
 * A straightened COPY of a photographed paper, as an object URL the caller revokes; null when no
 * paper stands out in the photo. Runs in the browser, on the viewer's press: the stored photo is
 * only read. Loaded on that press (zoomable-photo.tsx), so no page carries it.
 */
export async function straightenPhoto(src: string): Promise<string | null> {
  const response = await fetch(src);
  if (!response.ok) throw new Error("The photo could not be read.");
  const picture = await createImageBitmap(await response.blob());
  const shrink = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * shrink));
  canvas.height = Math.max(1, Math.round(picture.height * shrink));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot straighten a photo.");
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();

  const photo = context.getImageData(0, 0, canvas.width, canvas.height);
  const corners = findPaperCorners(photo);
  if (!corners) return null;
  const flat = straightenPaper(photo, corners);
  canvas.width = flat.width;
  canvas.height = flat.height;
  const pixels = context.createImageData(flat.width, flat.height);
  pixels.data.set(flat.data);
  context.putImageData(pixels, 0, 0);
  const copy = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!copy) throw new Error("The straightened copy could not be drawn.");
  return URL.createObjectURL(copy);
}
