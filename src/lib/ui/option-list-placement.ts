/**
 * Where a type-to-search box draws its list: against the box, inside the screen.
 *
 * The numbers are SCREEN pixels, as `getBoundingClientRect` gives them, so the list must be drawn in a
 * portal on `document.body`. Drawn inside `main` it is wrong: `main` wears the display zoom
 * (display-scale.ts), which multiplies a fixed element's own `top` and `left` as well, and at 80% the
 * brick list on Sales Upload opened over the table header, up and to the left of its box (2026-12-24).
 */

export type ScreenBox = { bottom: number; left: number; top: number; width: number };

/** Exactly one of `top` and `bottom` is set: `bottom` when the list opens above its box. */
export type OptionListPlacement = { bottom?: number; left: number; maxHeight: number; top?: number; width: number };

const GAP = 2;
const EDGE = 8;
const MAX_HEIGHT = 240;
/** Under this much room below the box, the list opens above it when there is more room there. */
const ROOM_TO_READ = 160;

export function placeOptionList(box: ScreenBox, screen: { height: number; width: number }, minWidth: number): OptionListPlacement {
  const width = Math.min(Math.max(box.width, minWidth), screen.width - 2 * EDGE);
  const left = Math.max(EDGE, Math.min(box.left, screen.width - EDGE - width));
  const below = screen.height - box.bottom - GAP - EDGE;
  const above = box.top - GAP - EDGE;
  if (below < ROOM_TO_READ && above > below) {
    return { bottom: screen.height - box.top + GAP, left, maxHeight: Math.min(MAX_HEIGHT, above), width };
  }
  return { left, maxHeight: Math.min(MAX_HEIGHT, below), top: box.bottom + GAP, width };
}
