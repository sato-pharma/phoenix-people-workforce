/**
 * Straighten a photographed paper: find its four corners, then flatten it onto a rectangle.
 *
 * Pure arithmetic over RGBA pixels: no React, no canvas, no network and no library. The approver's
 * photo viewer runs it in the browser, on his press, on a copy; the stored photo is never touched.
 *
 * WHY NOT A LIBRARY. jscanify (MIT, OpenCV underneath, a 9 MB download) was tried first on 20 real
 * ticket and receipt photos (26 Dec 2026): of the 13 that hold a paper it framed 4 wrongly, the most
 * crooked one among them, because it takes the largest edge outline, and on a train ticket that is
 * the printed frame or a crease. A paper is a bright shape on a darker ground, so this looks for
 * that instead. On 45 real photos it straightened 17, all rightly, and answered null for the rest.
 *
 * HOW. On a small copy, every brightness level cuts the photo into bright shapes. A shape is a
 * paper when it fills its own four-sided outline almost completely. The
 * best-filled, largest one with a real edge on every side wins; a photo with none answers null, so
 * the viewer says so and shows the photo as it is. It never guesses.
 */

export type PaperPoint = { x: number; y: number };
/** Clockwise from the top left, in the photo's own pixels. */
export type PaperCorners = readonly [PaperPoint, PaperPoint, PaperPoint, PaperPoint];
export type Pixels = { data: Uint8ClampedArray; height: number; width: number };

/** The small copy's longer side: enough for an edge, few enough pixels to try many levels at once. */
const WORK_SIDE = 240;
/** A paper smaller than this share of the photo is not what the photo is of. */
const MIN_SHARE = 0.08;
/** Above this the outline is the photo's own frame, and there is nothing to straighten. */
const MAX_SHARE = 0.97;
/** How much of its four-sided outline a paper fills. A hand, a sleeve or a map fills far less. */
const MIN_FILL = 0.9;
const LEVELS = 16;
/** How much brighter (of 255) the paper is than what lies just outside each of its edges. */
const MIN_EDGE_STEP = 28;
/** A paper may run off the photo on two sides, never on more: past that its shape is not known. */
const MIN_PROVEN_SIDES = 2;

/** Grey copy, box-averaged down to WORK_SIDE. `scale` turns a small point back into a photo point. */
function smallGrey({ data, height, width }: Pixels): { grey: Uint8Array; height: number; scale: number; width: number } {
  const scale = Math.max(1, Math.max(width, height) / WORK_SIDE);
  const w = Math.max(1, Math.floor(width / scale));
  const h = Math.max(1, Math.floor(height / scale));
  const grey = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const top = Math.floor(y * scale);
    const bottom = Math.max(top + 1, Math.min(height, Math.floor((y + 1) * scale)));
    for (let x = 0; x < w; x += 1) {
      const left = Math.floor(x * scale);
      const right = Math.max(left + 1, Math.min(width, Math.floor((x + 1) * scale)));
      let sum = 0;
      let count = 0;
      for (let sy = top; sy < bottom; sy += 1) {
        for (let sx = left; sx < right; sx += 1) {
          const at = (sy * width + sx) * 4;
          // Green and blue, not red: skin, wood and red cloth are bright in red and dark in these two.
          sum += data[at] * 0.1 + data[at + 1] * 0.55 + data[at + 2] * 0.35;
          count += 1;
        }
      }
      grey[y * w + x] = Math.round(sum / count);
    }
  }
  return { grey, height: h, scale, width: w };
}

/** Grow (or shrink) a mask by a square of `radius`, one axis at a time. */
function spread(mask: Uint8Array, w: number, h: number, radius: number, grow: boolean): Uint8Array {
  const pass = (source: Uint8Array, step: number, length: number, lines: number, lineStep: number) => {
    const out = new Uint8Array(source.length);
    for (let line = 0; line < lines; line += 1) {
      const start = line * lineStep;
      let inside = 0;
      for (let i = -radius; i < length; i += 1) {
        const enters = i + radius;
        if (enters < length) inside += source[start + enters * step];
        const leaves = i - radius - 1;
        if (leaves >= 0) inside -= source[start + leaves * step];
        if (i < 0) continue;
        const window = Math.min(length - 1, i + radius) - Math.max(0, i - radius) + 1;
        out[start + i * step] = grow ? (inside > 0 ? 1 : 0) : inside === window ? 1 : 0;
      }
    }
    return out;
  };
  return pass(pass(mask, 1, w, h, w), w, h, w, 1);
}

const sideLength = (a: PaperPoint, b: PaperPoint) => Math.hypot(a.x - b.x, a.y - b.y);

const cross = (o: PaperPoint, a: PaperPoint, b: PaperPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function convexHull(points: PaperPoint[]): PaperPoint[] {
  const sorted = [...points].sort((left, right) => left.x - right.x || left.y - right.y);
  if (sorted.length < 3) return sorted;
  const half = (list: PaperPoint[]) => {
    const chain: PaperPoint[] = [];
    for (const point of list) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], point) <= 0) chain.pop();
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function polygonArea(points: ReadonlyArray<PaperPoint>): number {
  let twice = 0;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    twice += point.x * next.y - next.x * point.y;
  });
  return Math.abs(twice) / 2;
}

/** Where the lines a→b and d→c meet; null when they run apart. */
function meet(a: PaperPoint, b: PaperPoint, c: PaperPoint, d: PaperPoint): PaperPoint | null {
  const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/**
 * The four-sided outline around a hull: again and again, the edge whose removal adds the least area
 * is dropped and its two neighbours are run on until they meet. A cut or folded corner comes back
 * as the corner it was.
 */
function outlineOfFour(hull: PaperPoint[]): PaperPoint[] | null {
  let polygon = hull;
  while (polygon.length > 4) {
    let best: { added: number; at: number; point: PaperPoint } | null = null;
    for (let i = 0; i < polygon.length; i += 1) {
      const n = polygon.length;
      const before = polygon[(i + n - 1) % n];
      const from = polygon[i];
      const to = polygon[(i + 1) % n];
      const after = polygon[(i + 2) % n];
      const point = meet(before, from, to, after);
      if (!point) continue;
      // The two neighbours must meet on the far side of this edge, or removing it would cut the shape.
      if (cross(from, to, point) >= 0) continue;
      const added = polygonArea([from, point, to]);
      if (!best || added < best.added) best = { added, at: i, point };
    }
    if (!best) return null;
    const { at, point } = best;
    const next = (at + 1) % polygon.length;
    polygon = polygon.flatMap((entry, index) => (index === at ? [point] : index === next ? [] : [entry]));
  }
  return polygon.length === 4 ? polygon : null;
}

/**
 * The four corners clockwise, starting so that the first side runs as nearly left to right as it can:
 * a paper is turned level by the shorter way, never onto its side or its head.
 */
function clockwiseFromTopLeft(points: PaperPoint[]): PaperCorners {
  const cx = points.reduce((sum, point) => sum + point.x, 0) / 4;
  const cy = points.reduce((sum, point) => sum + point.y, 0) / 4;
  const around = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const rightward = (index: number) => {
    const from = around[index];
    const to = around[(index + 1) % 4];
    return (to.x - from.x) / (sideLength(from, to) || 1);
  };
  const first = [0, 1, 2, 3].reduce((best, index) => (rightward(index) > rightward(best) ? index : best), 0);
  return [0, 1, 2, 3].map((step) => around[(first + step) % 4]) as unknown as PaperCorners;
}

/** Every corner near a right angle and no side a sliver: a paper seen from above, however tilted. */
function looksLikePaper(corners: PaperCorners): boolean {
  const sides = corners.map((corner, index) => sideLength(corner, corners[(index + 1) % 4]));
  if (Math.min(...sides) < Math.max(...sides) * 0.12) return false;
  return corners.every((corner, index) => {
    const before = corners[(index + 3) % 4];
    const after = corners[(index + 1) % 4];
    const cosine =
      ((before.x - corner.x) * (after.x - corner.x) + (before.y - corner.y) * (after.y - corner.y)) /
      (sideLength(before, corner) * sideLength(after, corner) || 1);
    return Math.abs(cosine) < 0.5;
  });
}

/**
 * How many sides have a real edge: just inside brighter than just outside. A side that runs along the
 * photo's own frame has no outside to compare, so it proves nothing and refuses nothing; any other
 * side without an edge answers 0 at once. This is what refuses a glow, a frame that merely fades,
 * and the whole photo taken for a paper.
 */
function provenSides(corners: PaperCorners, grey: Uint8Array, w: number, h: number): number {
  const cx = corners.reduce((sum, corner) => sum + corner.x, 0) / 4;
  const cy = corners.reduce((sum, corner) => sum + corner.y, 0) / 4;
  let proven = 0;
  for (let index = 0; index < 4; index += 1) {
    const from = corners[index];
    const to = corners[(index + 1) % 4];
    const length = sideLength(from, to) || 1;
    let nx = (to.y - from.y) / length;
    let ny = (from.x - to.x) / length;
    if ((cx - from.x) * nx + (cy - from.y) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const steps: number[] = [];
    for (let i = 1; i < 20; i += 1) {
      const x = from.x + ((to.x - from.x) * i) / 20;
      const y = from.y + ((to.y - from.y) * i) / 20;
      const ox = Math.round(x + nx * 4);
      const oy = Math.round(y + ny * 4);
      const ix = Math.round(x - nx * 4);
      const iy = Math.round(y - ny * 4);
      if (ox < 0 || oy < 0 || ox >= w || oy >= h || ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      steps.push(grey[iy * w + ix] - grey[oy * w + ox]);
    }
    if (steps.length < 5) continue;
    steps.sort((a, b) => a - b);
    if (steps[Math.floor(steps.length / 2)] < MIN_EDGE_STEP) return 0;
    proven += 1;
  }
  return proven;
}

/** The paper's four corners in the photo's own pixels, or null when no paper stands out. */
export function findPaperCorners(photo: Pixels): PaperCorners | null {
  if (photo.width < 16 || photo.height < 16) return null;
  const { grey, height: h, scale, width: w } = smallGrey(photo);
  const total = w * h;
  const ordered = Uint8Array.from(grey).sort();
  const low = ordered[Math.floor(total * 0.02)];
  const high = ordered[Math.floor(total * 0.98)];
  // A black or a flat frame has no paper to find.
  if (high - low < 30) return null;

  let best: { corners: PaperCorners; score: number } | null = null;
  const seen = new Int32Array(total);
  let mark = 0;
  for (let level = 1; level < LEVELS; level += 1) {
    const threshold = low + ((high - low) * level) / LEVELS;
    let mask: Uint8Array = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) mask[i] = grey[i] > threshold ? 1 : 0;
    // Close the print inside the paper, then open to let go of a finger or a bright fold beside it.
    mask = spread(spread(mask, w, h, 2, true), w, h, 2, false);
    mask = spread(spread(mask, w, h, 4, false), w, h, 4, true);
    for (let start = 0; start < total; start += 1) {
      if (!mask[start] || seen[start] > mark) continue;
      // One shape: its pixel count and its row ends, which are all a hull needs.
      const id = mark + 1;
      const queue = [start];
      seen[start] = id;
      const left = new Int32Array(h).fill(w);
      const right = new Int32Array(h).fill(-1);
      let area = 0;
      while (queue.length > 0) {
        const at = queue.pop()!;
        const x = at % w;
        const y = (at - x) / w;
        area += 1;
        if (x < left[y]) left[y] = x;
        if (x > right[y]) right[y] = x;
        if (x > 0 && mask[at - 1] && seen[at - 1] !== id) { seen[at - 1] = id; queue.push(at - 1); }
        if (x < w - 1 && mask[at + 1] && seen[at + 1] !== id) { seen[at + 1] = id; queue.push(at + 1); }
        if (y > 0 && mask[at - w] && seen[at - w] !== id) { seen[at - w] = id; queue.push(at - w); }
        if (y < h - 1 && mask[at + w] && seen[at + w] !== id) { seen[at + w] = id; queue.push(at + w); }
      }
      const share = area / total;
      if (share < MIN_SHARE || share > MAX_SHARE) continue;
      const rowEnds: PaperPoint[] = [];
      for (let y = 0; y < h; y += 1) {
        if (right[y] < 0) continue;
        rowEnds.push({ x: left[y], y }, { x: right[y] + 1, y }, { x: left[y], y: y + 1 }, { x: right[y] + 1, y: y + 1 });
      }
      const four = outlineOfFour(convexHull(rowEnds));
      if (!four) continue;
      const fill = area / (polygonArea(four) || 1);
      if (fill < MIN_FILL) continue;
      const corners = clockwiseFromTopLeft(four);
      if (!looksLikePaper(corners)) continue;
      const sides = provenSides(corners, grey, w, h);
      if (sides < MIN_PROVEN_SIDES) continue;
      const score = fill * fill * Math.sqrt(share) * sides;
      if (!best || score > best.score) best = { corners, score };
    }
    mark += 1;
  }
  if (!best) return null;
  return best.corners.map((corner) => ({
    x: Math.min(photo.width, Math.max(0, corner.x * scale)),
    y: Math.min(photo.height, Math.max(0, corner.y * scale)),
  })) as unknown as PaperCorners;
}

/** The flat paper's size: its longer pair of opposite sides each way, held under `maxSide`. */
export function straightenedSize(corners: PaperCorners, maxSide = 1800): { height: number; width: number } {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  const width = Math.max(sideLength(topLeft, topRight), sideLength(bottomLeft, bottomRight));
  const height = Math.max(sideLength(topLeft, bottomLeft), sideLength(topRight, bottomRight));
  const shrink = Math.min(1, maxSide / Math.max(width, height, 1));
  return { height: Math.max(1, Math.round(height * shrink)), width: Math.max(1, Math.round(width * shrink)) };
}

/** The paper flattened onto `size`. Each new pixel is read from the photo, never invented. */
export function straightenPaper(photo: Pixels, corners: PaperCorners, size = straightenedSize(corners)): Pixels {
  const [p0, p1, p2, p3] = corners;
  // The square-to-quad map (Heckbert): u, v in 0..1 across the paper to a point in the photo.
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x;
  const dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / den;
  const k = (dx1 * sy - sx * dy1) / den;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;

  const { data, height, width } = photo;
  const out = new Uint8ClampedArray(size.width * size.height * 4);
  for (let y = 0; y < size.height; y += 1) {
    const v = (y + 0.5) / size.height;
    for (let x = 0; x < size.width; x += 1) {
      const u = (x + 0.5) / size.width;
      const w = g * u + k * v + 1;
      const px = Math.min(width - 1, Math.max(0, (a * u + b * v + p0.x) / w - 0.5));
      const py = Math.min(height - 1, Math.max(0, (d * u + e * v + p0.y) / w - 0.5));
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = px - x0;
      const fy = py - y0;
      const to = (y * size.width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const top = data[(y0 * width + x0) * 4 + channel] * (1 - fx) + data[(y0 * width + x1) * 4 + channel] * fx;
        const bottom = data[(y1 * width + x0) * 4 + channel] * (1 - fx) + data[(y1 * width + x1) * 4 + channel] * fx;
        out[to + channel] = top * (1 - fy) + bottom * fy;
      }
      out[to + 3] = 255;
    }
  }
  return { data: out, height: size.height, width: size.width };
}
