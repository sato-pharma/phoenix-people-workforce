import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { findPaperCorners, type PaperCorners, type PaperPoint, type Pixels, straightenedSize, straightenPaper } from "../src/lib/images/straighten-paper.ts";
import { stripComments } from "./support/comment-strip.ts";

// "Straighten the paper" on a ticket or receipt photo in Expense Approvals (26 Dec 2026). Drawn
// photos here: a bright paper on a dark table, with a mark near one corner so that "level" and "the
// right way up" can be told apart. Real photos cannot be kept in a public repository.

type Colour = [number, number, number];
const TABLE: Colour = [70, 45, 30];
const PAPER: Colour = [225, 232, 215];
const INK: Colour = [30, 30, 40];

const inside = (corners: readonly PaperPoint[], x: number, y: number) =>
  corners.every((from, index) => {
    const to = corners[(index + 1) % corners.length];
    return (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x) >= 0;
  });

function photo(width: number, height: number, colourAt: (x: number, y: number) => Colour): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set([...colourAt(x, y), 255], (y * width + x) * 4);
  }
  return { data, height, width };
}

/** A paper `long` by `short`, turned by `degrees` around the middle of an 800 x 600 photo. */
function turned(degrees: number, long = 420, short = 240): PaperCorners {
  const angle = (degrees * Math.PI) / 180;
  const at = (dx: number, dy: number) => ({ x: 400 + dx * Math.cos(angle) - dy * Math.sin(angle), y: 300 + dx * Math.sin(angle) + dy * Math.cos(angle) });
  return [at(-long / 2, -short / 2), at(long / 2, -short / 2), at(long / 2, short / 2), at(-long / 2, short / 2)];
}

const between = (from: PaperPoint, to: PaperPoint, share: number) => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });

function assertCorners(found: PaperCorners | null, expected: PaperCorners, label: string) {
  assert.ok(found, `${label}: the paper is found`);
  found.forEach((corner, index) => {
    const off = Math.hypot(corner.x - expected[index].x, corner.y - expected[index].y);
    assert.ok(off < 14, `${label}: corner ${index + 1} is ${off.toFixed(1)} px from where it is`);
  });
}

export function runStraightenPaperTests() {
  for (const degrees of [0, 12, 35, -28]) {
    const corners = turned(degrees);
    // The ink mark sits by the paper's own top left corner.
    const mark = between(corners[0], corners[2], 0.12);
    const shot = photo(800, 600, (x, y) => (!inside(corners, x, y) ? TABLE : Math.hypot(x - mark.x, y - mark.y) < 14 ? INK : PAPER));
    const found = findPaperCorners(shot);
    assertCorners(found, corners, `turned ${degrees} degrees`);

    const size = straightenedSize(found!);
    assert.ok(Math.abs(size.width / size.height - 420 / 240) < 0.12, `turned ${degrees}: the flat paper keeps its own shape`);
    const flat = straightenPaper(shot, found!, size);
    const read = (share: number, down: number) => flat.data[(Math.floor(down * size.height) * size.width + Math.floor(share * size.width)) * 4];
    assert.ok(read(0.12, 0.12) < 90, `HEADLINE: turned ${degrees} degrees, the mark by the top left corner comes back at the top left`);
    assert.ok(read(0.88, 0.88) > 180 && read(0.5, 0.5) > 180, "and the rest is paper, with no table in it");
  }

  // Seen from a slant, one end is shorter than the other.
  const slanted: PaperCorners = [{ x: 210, y: 150 }, { x: 600, y: 190 }, { x: 640, y: 470 }, { x: 160, y: 500 }];
  assertCorners(findPaperCorners(photo(800, 600, (x, y) => (inside(slanted, x, y) ? PAPER : TABLE))), slanted, "seen from a slant");

  // -- what it must refuse: a wrong cut hides part of a receipt, a refusal costs nothing ------------
  const nothing = (shot: Pixels, why: string) => assert.equal(findPaperCorners(shot), null, why);
  nothing(photo(400, 300, () => [4, 3, 6]), "a black photo has no paper");
  nothing(photo(400, 300, () => PAPER), "a photo that is all paper has nothing to straighten");
  nothing(photo(400, 300, (x, y) => { const glow = Math.max(0, 200 - Math.hypot(x - 200, y - 150)); return [glow, glow, glow]; }), "a glow has no edge, so it is not a paper");
  nothing(photo(400, 300, (x, y) => (Math.hypot(x - 200, y - 150) < 90 ? PAPER : TABLE)), "a round shape is not a paper");
  nothing(photo(400, 300, (_x, y) => (y < 120 ? TABLE : PAPER)), "a bright table top that runs off the photo on three sides is not a paper");
  // Half of a ticket in shadow: the lit half is bright and square, but the shadow line is not its edge.
  const ticket: PaperCorners = [{ x: 60, y: 80 }, { x: 360, y: 80 }, { x: 360, y: 240 }, { x: 60, y: 240 }];
  const shaded = findPaperCorners(photo(400, 300, (x, y) => (!inside(ticket, x, y) ? [20, 20, 20] : x < 190 ? [196, 203, 190] : PAPER)));
  assert.ok(!shaded || shaded[0].x < 80, "a paper is never cut in two at a shadow line");

  // -- where it is offered --------------------------------------------------------------------------
  const code = (path: string) => stripComments(readFileSync(path, "utf8"));
  assert.match(code("src/components/outstation/trip-attachments.tsx"), /\bstraightenable\b/, "the approver's ticket tile offers it");
  const viewer = code("src/components/ui/zoomable-photo.tsx");
  assert.match(viewer, /await import\("@\/components\/ui\/straighten-photo"\)/, "loaded on the press, so no page carries it");
  assert.match(viewer, /The photo on file is not changed\./, "and the viewer says what is on screen is a copy");
  assert.match(viewer, /await straightenPhoto\(fullSrc\)/, "it straightens the photo itself, never the light copy a list draws");
  assert.match(viewer, /src=\{straightened \?\? fullSrc\}/, "and the full-screen photo shows that copy, or the photo itself");
  for (const path of ["src/components/outstation/mobile-outstation-wizard.tsx", "src/components/outstation/my-expense-submissions.tsx"]) {
    assert.doesNotMatch(code(path), /\bstraightenable\b/, `${path}: an employee's own screen never carries it`);
  }
}
