import type { QuarterTurns } from "@/components/ui/photo-rotation";

// ─────────────────────────────────────────────────────────────────
// Taking the full-screen photo straight to one part of it (owner, 26 Dec 2026: "Go to the sign").
//
// The viewer draws a photo as translate(offset) scale(scale) rotate(turns), about the stage's centre. This
// answers the scale and the offset that put a part of the photo in the middle of the stage, as large as it
// fits, whichever way the photo has been turned. Pure, so the arithmetic is pinned by a test.
// ─────────────────────────────────────────────────────────────────

/** A part of a photo, as fractions of its whole width and height, from its top left corner. */
export type PhotoPart = { left: number; top: number; width: number; height: number };

type Size = { width: number; height: number };

/** The part never touches the edges: what is just outside it is what proves it is the right part. */
const STAGE_FILLED = 0.8;

/**
 * `photo` is the size the photo is drawn at BEFORE any zoom or turn (an element's offsetWidth and
 * offsetHeight, which a transform never changes), `stage` the room it is shown in.
 */
export function zoomToPart(input: { part: PhotoPart; photo: Size; stage: Size; turns: QuarterTurns; maxScale: number }): { scale: number; offset: { x: number; y: number } } | null {
  const { part, photo, stage, turns } = input;
  const width = part.width * photo.width;
  const height = part.height * photo.height;
  if (!(width > 0) || !(height > 0) || !(stage.width > 0) || !(stage.height > 0)) return null;

  const onItsSide = turns % 2 === 1;
  const fitted = Math.min((stage.width * STAGE_FILLED) / (onItsSide ? height : width), (stage.height * STAGE_FILLED) / (onItsSide ? width : height));
  const scale = Math.min(input.maxScale, Math.max(1, fitted));

  // The part's centre, from the photo's own centre, then turned as the photo is (clockwise, y pointing down).
  const x = (part.left + part.width / 2 - 0.5) * photo.width;
  const y = (part.top + part.height / 2 - 0.5) * photo.height;
  const turned = turns === 0 ? { x, y } : turns === 1 ? { x: -y, y: x } : turns === 2 ? { x: -x, y: -y } : { x: y, y: -x };
  return { offset: { x: -turned.x * scale || 0, y: -turned.y * scale || 0 }, scale };
}
