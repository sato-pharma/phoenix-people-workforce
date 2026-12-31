/**
 * Where Fino stands, and where his words, his news and his question box go beside him (owner, 27 Dec 2026: "I can hold
 * him with the mouse and move him to the place I want", and "even if I put him up there he falls: he is always
 * down"). Pure: numbers in, numbers out, so every width of every screen can be tested without a browser.
 *
 * He is always on the ground, the bottom of the screen; only left and right are a person's to choose. Everything of
 * his opens above him, and his words on the side that has room.
 */

export type FinoScreen = {
  /** What a phone's own bar takes at the bottom. */
  foot: number;
  height: number;
  /** A narrow screen, where the question box is the whole screen. */
  phone: boolean;
  /** Asleep in his corner, and small. */
  rest: boolean;
  size: number;
  width: number;
};

type Side = { left?: number; right?: number };

export type FinoPlace = {
  /** The ground under his feet, from the bottom of the screen (above `foot`). */
  bottom: number;
  box: Side & { bottom: number; maxHeight: number; width: number };
  /** `over`: neither side has room for a sentence, so his words stand over his head. */
  bubble: Side & { bottom: number; maxWidth: number; over: boolean };
  left: number;
  news: Side & { bottom: number; maxHeight: number; width: number };
  /** He stands on the left half, so everything of his opens to the right. */
  onLeft: boolean;
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), value));

const BOX_WIDTH = 760;
const NEWS_WIDTH = 470;
const SIDE = 24;
/** Below this width the portal draws its "+" in the right corner, 60px wide with its margin: he stands beside it. */
const PLUS_BELOW = 1024;
const PLUS = 68;

/** How far left and right he can stand: his picture has an empty margin of an eighth at each side. */
export function finoReach(screen: Pick<FinoScreen, "size" | "width">): { max: number; min: number } {
  return { max: screen.width - screen.size * 0.88, min: -screen.size * 0.12 };
}

/** His left edge in the corner he was drawn in. */
function cornerLeft({ phone, rest, size, width }: FinoScreen): number {
  if (phone) return rest ? 8 : 6;
  return width - size - (width < PLUS_BELOW ? PLUS : rest ? 12 : 30);
}

/** What is kept when he is put down: his centre as a share of the width, or null when that is his own corner again. */
export function finoSpotAt(screen: FinoScreen, left: number): number | null {
  return Math.abs(left - cornerLeft(screen)) < 12 ? null : (left + screen.size / 2) / screen.width;
}

export function finoPlace(screen: FinoScreen, spot: number | null): FinoPlace {
  const { foot, phone, rest, size, width } = screen;
  const height = screen.height - foot;
  const { max, min } = finoReach(screen);
  const left = clamp(spot === null ? cornerLeft(screen) : spot * width - size / 2, min, max);
  const bottom = rest || phone ? 8 : 14;
  const right = width - left - size;
  const onLeft = left + size / 2 < width / 2;
  const above = height - bottom - size;

  /** In line with his outer side, and never past the edge of the screen. */
  const across = (edge: number, wide: number): Side =>
    onLeft ? { left: clamp(left - 6, edge, width - edge - wide) } : { right: clamp(right - 6, edge, width - edge - wide) };

  const reach = onLeft ? left + size * 0.918 : right + size * 0.88;
  const beside = width - reach - 16;
  const over = beside < 190;
  const newsWidth = phone ? width - 24 : Math.min(NEWS_WIDTH, width - SIDE * 2);
  const boxWidth = Math.min(BOX_WIDTH, width - SIDE * 2);
  return {
    bottom,
    box: { ...across(SIDE, boxWidth), bottom: bottom + size + 6, maxHeight: above - 22, width: boxWidth },
    bubble: over
      ? { ...(onLeft ? { left: clamp(left, 12, width - 212) } : { right: clamp(right, 12, width - 212) }), bottom: bottom + size + 6, maxWidth: Math.min(300, width - 24), over }
      : { ...(onLeft ? { left: reach } : { right: reach }), bottom: bottom + size * 0.255, maxWidth: phone ? beside : Math.min(300, beside), over },
    left,
    news: { ...across(phone ? 12 : SIDE, newsWidth), bottom: bottom + size + (phone ? 12 : 8), maxHeight: above - 24, width: newsWidth },
    onLeft,
  };
}
