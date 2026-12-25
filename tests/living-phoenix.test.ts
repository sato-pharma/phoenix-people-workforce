import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import sharp from "sharp";

import { blinkAt, EYES, faceOf, HEAD_BOX, HEADS, MOODS, partOf, PARTS, PICTURE, posePhoenix, ROOM, stepPhoenix, stillPhoenix, type PhoenixMood, type PhoenixState } from "../src/lib/ui/living-phoenix-pose.ts";

const COLUMNS = 38;
const ROWS = 36;
const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
for (let row = 0, at = 0; row <= ROWS; row += 1) for (let column = 0; column <= COLUMNS; column += 1) {
  points[at++] = (column / COLUMNS) * PICTURE.width;
  points[at++] = (row / ROWS) * PICTURE.height;
}
const posed = new Float32Array(points.length);
const after = (seconds: number, mood: PhoenixMood, from: PhoenixState = stillPhoenix()) => {
  let state = from;
  for (let frame = 0; frame < seconds * 30; frame += 1) state = stepPhoenix(state, mood, 1 / 30);
  return state;
};

/** The living bird takes the still picture's place unseen, so its first moment is that picture to the pixel. */
function startsStill() {
  for (const part of PARTS) {
    posePhoenix(stillPhoenix(), part, points, posed);
    for (let at = 0; at < points.length; at += 1) assert.ok(Math.abs(posed[at] - points[at]) < 0.01, `the first moment moves nothing of his ${part}`);
  }
}

/** In every mood, for as long as a person might look: no layer folds over itself, and he stays on his canvas. */
async function neverTears() {
  // How much bird each cell of the net holds: empty paper may fold, nobody sees it.
  const bird = await sharp("public/brand/phoenix-bird/sign-in.webp").extractChannel(3).resize(COLUMNS, ROWS, { fit: "fill", kernel: "nearest" }).blur(0.6).raw().toBuffer();
  // The tips of him: both wings, the crest, the beak, a foot and the tail, each in the layer it is drawn in.
  const tips = [[18, 162], [22, 95], [66, 35], [112, 4], [190, 20], [32, 230], [1020, 5], [1075, 30], [1115, 90], [1119, 165], [1103, 230], [408, 95], [497, 57], [703, 184], [738, 552], [5, 590], [8, 795], [110, 1018], [320, 1066], [428, 955]] as const;
  const seen = { body: 0, head: 0, tail: 0 };
  for (const mood of Object.keys(MOODS) as PhoenixMood[]) {
    let state = after(1, "rest");
    for (let frame = 0; frame < 12 * 30; frame += 1) {
      state = stepPhoenix(state, mood, 1 / 30, frame % 240 > 120 ? { bow: 0.32, turn: frame % 480 > 240 ? 4 : 0 } : null);
      if (frame % 6 !== 0) continue;
      for (const part of PARTS) {
        posePhoenix(state, part, points, posed);
        for (let row = 0; row < ROWS; row += 1) for (let column = 0; column < COLUMNS; column += 1) {
          const a = (row * (COLUMNS + 1) + column) * 2;
          if (bird[row * COLUMNS + column] < 8) continue;
          if (partOf(((column + 0.5) / COLUMNS) * PICTURE.width, ((row + 0.5) / ROWS) * PICTURE.height) !== part) continue;
          seen[part] += 1;
          const b = a + 2;
          const c = a + (COLUMNS + 1) * 2;
          const area = (posed[b] - posed[a]) * (posed[c + 1] - posed[a + 1]) - (posed[b + 1] - posed[a + 1]) * (posed[c] - posed[a]);
          assert.ok(area > 0, `${mood}: his ${part} folds over itself at ${points[a].toFixed(0)}, ${points[a + 1].toFixed(0)}`);
        }
      }
      for (const [x, y] of tips) {
        const to = new Float32Array(2);
        posePhoenix(state, partOf(x, y), Float32Array.of(x, y), to);
        assert.ok(to[0] > -ROOM.left && to[0] < PICTURE.width + ROOM.right, `${mood}: the tip at ${x}, ${y} leaves the canvas sideways at ${to[0].toFixed(0)}`);
        assert.ok(to[1] > -ROOM.top && to[1] < PICTURE.height + ROOM.bottom, `${mood}: the tip at ${x}, ${y} leaves the canvas at ${to[1].toFixed(0)}`);
      }
    }
  }
  assert.ok(Math.min(...Object.values(seen)) > 5_000, "each layer was found in the picture, so all three were really checked");
}

/** Three layers that stand still are one bird: where they meet, neither has moved away from the other. */
function joinsHold() {
  const joints = [["tail", "body", 574, 455], ["tail", "body", 574, 520], ["head", "body", 560, 289], ["head", "body", 612, 289], ["head", "body", 700, 289]] as const;
  const one = new Float32Array(2);
  const other = new Float32Array(2);
  for (const mood of Object.keys(MOODS) as PhoenixMood[]) for (const seconds of [0.4, 1.3, 2.9, 5.2]) {
    const state = after(seconds, mood, after(2, "rest"));
    for (const [first, second, x, y] of joints) {
      posePhoenix(state, first, Float32Array.of(x, y), one);
      posePhoenix(state, second, Float32Array.of(x, y), other);
      const apart = Math.hypot(one[0] - other[0], one[1] - other[1]);
      assert.ok(apart < 9, `${mood}: his ${first} stands ${apart.toFixed(1)} away from his ${second} at ${x}, ${y}`);
    }
  }
}

/** What each mood says: the eye is shut for a password and only a peek when it is shown, and a refusal passes. */
function moods() {
  assert.ok(after(1, "private").lid > 0.97, "his eye is shut while a password is typed");
  const peek = after(1, "peek", after(1, "private")).lid;
  assert.ok(peek > 0.3 && peek < 0.6, "and half open when it is made visible");
  assert.ok(after(1, "watching").lid < 0.01, "he watches a name with his eye open");
  const refused = stepPhoenix(after(1, "private"), "refused", 1 / 30);
  assert.equal(refused.shake, 1, "a wrong password makes him shake his head");
  assert.ok(after(2.5, "private", refused).shake < 0.01, "and he stops");
  assert.ok(after(3, "leaving").rise > 40, "he takes off when the sign-in goes through");
  const follows = (mood: PhoenixMood, bow: number, turn: number) => [...Array(60).keys()].reduce((state) => stepPhoenix(state, mood, 1 / 30, { bow, turn }), stillPhoenix());
  assert.ok(follows("rest", 0.3, 0).bow > 0.25, "at rest he looks down at a pointer below him");
  assert.equal(faceOf(follows("rest", 0, 4)).head, HEADS - 1, "and turns eye to eye when it comes to him");
  const hidden = faceOf(follows("private", 0.3, 4));
  assert.ok(hidden.head === 0 && Math.min(...hidden.lids) > 0.97, "no pointer turns him or opens an eye while a password is typed");
  assert.ok([...Array(400).keys()].some((tick) => blinkAt(tick / 20) > 0.7) && blinkAt(1) === 0, "he blinks, and is not always blinking");
}

/** "bylf demagho w yelook eye to eye" (owner, 25 Dec 2026): he turns to the person by himself, and once in a while winks. */
async function eyeToEye() {
  let state = stillPhoenix();
  let met = 0;
  let winks = 0;
  const worn = new Set<number>();
  for (let frame = 0; frame < 20 * 60; frame += 1) {
    const before = faceOf(state).head;
    state = stepPhoenix(state, "rest", 1 / 60);
    const face = faceOf(state);
    assert.ok(Math.abs(face.head - before) <= 1, "he turns through every head in between, never with a jump");
    worn.add(face.head);
    if (face.head === HEADS - 1 && !met) met = frame / 60;
    if (face.head === HEADS - 1 && face.lids[1] > 0.9 && face.lids[0] < 0.1) winks += 1;
  }
  assert.ok(met > 1 && met < 2.5, `he looks at whoever arrives within a couple of seconds, not after ${met}`);
  assert.equal(worn.size, HEADS, "and all five heads are used");
  assert.ok(winks > 5, "he winks with one eye, long enough to be seen");
  const peek = faceOf(after(1.5, "peek", after(2, "private")));
  assert.ok(peek.head === HEADS - 1 && peek.lids[0] < 0.6, "a password made visible gets a look, eye to eye");
  // "the left eye has issue" (owner, 25 Dec 2026): it stood shut for as long as the password was shown.
  for (const mood of (Object.keys(MOODS) as PhoenixMood[]).filter((one) => one !== "rest")) {
    const [near, far] = faceOf(after(2, mood)).lids;
    assert.ok(Math.abs(near - far) < 0.02, `${mood} keeps his two eyes alike: only a wink that passes shuts one`);
  }

  assert.equal(EYES.length, HEADS, "each head knows where its eyes are, or a lid would close on a feather");
  const file = "public/brand/phoenix-bird/sign-in-heads.webp";
  assert.ok(existsSync(file), "the four turned heads are there to be worn");
  const { height = 0, width = 0 } = await sharp(file).metadata();
  const paper = (HEAD_BOX.right - HEAD_BOX.left) / (HEAD_BOX.bottom - HEAD_BOX.top);
  assert.ok(Math.abs(width / (HEADS - 1) / height - paper) < 0.01, "in a row of four, each on the paper the page expects");
  for (const [index, eyes] of EYES.entries()) for (const { ends } of eyes) {
    assert.ok(ends[0] < ends[2] && ends[0] > HEAD_BOX.left && ends[2] < HEAD_BOX.right, `head ${index}: an eye runs from its left corner to its right one, on the head's own paper`);
  }
}

/** The movement is an extra: the server sends the still picture, and who asked for less movement keeps it. */
function stillIsEnough() {
  const source = readFileSync("src/components/auth/living-phoenix.tsx", "utf8");
  assert.match(source, /<Image [^>]*src=\{systemAssets\.loginPhoenix\}/, "the still picture is in the page the server sends");
  assert.match(source, /prefers-reduced-motion: reduce/, "a person who asked for less movement gets the still picture");
  assert.match(source, /aria-hidden="true"/, "and a screen reader is told nothing by either");
  // He goes by where the focus is, and pressing Show moves it to the button: without both names he looks away instead.
  const page = readFileSync("src/components/auth/premium-login-page.tsx", "utf8");
  for (const field of ["login-id", "login-password", "login-show-password"]) {
    assert.ok(source.includes(`"${field}"`) && page.includes(`id="${field}"`), `he knows ${field} by the name the page gives it`);
  }
}

export async function runLivingPhoenixTests() {
  startsStill();
  await neverTears();
  joinsHold();
  moods();
  await eyeToEye();
  stillIsEnough();
}
