/**
 * The box an icon path spans, so open-map.ts can draw a Google-style symbol centred on its point the way
 * Google anchors one. Pure, with no browser and no MapLibre, so a test can call it directly.
 */

export type PathBox = { minX: number; minY: number; maxX: number; maxY: number };

/** The box an SVG path's coordinates span. Every icon path Phoenix draws is straight segments (M/L/z). */
export function iconPathBox(path: string): PathBox {
  const numbers = (path.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number).filter(Number.isFinite);
  if (numbers.length < 2) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    minX = Math.min(minX, numbers[index]);
    maxX = Math.max(maxX, numbers[index]);
    minY = Math.min(minY, numbers[index + 1]);
    maxY = Math.max(maxY, numbers[index + 1]);
  }
  return { minX, minY, maxX, maxY };
}
