import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import sharp from "sharp";

import { blinkAt, MOODS, PICTURE, posePhoenix, ROOM, stepPhoenix, stillPhoenix, type PhoenixMood, type PhoenixState } from "../src/lib/ui/living-phoenix-pose.ts";

const COLUMNS = 36;
const ROWS = 20;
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
  posePhoenix(stillPhoenix(), points, posed);
  for (let at = 0; at < points.length; at += 1) assert.ok(Math.abs(posed[at] - points[at]) < 0.01, "the first moment moves nothing");
}

/** In every mood, for as long as a person might look: the picture never folds over itself, and stays on its canvas. */
async function neverTears() {
  // How much bird each cell of the net holds: empty paper may fold, nobody sees it.
  const bird = await sharp("public/brand/phoenix-bird/sign-in.webp").extractChannel(3).resize(COLUMNS, ROWS, { fit: "fill", kernel: "nearest" }).blur(0.6).raw().toBuffer();
  const edges = Float32Array.from([147, 2, 1330, 2, 0, 135, 1474, 135, 24, 60, 1450, 57, 100, 300, 1378, 300, 708, 810, 683, 16, 602, 60, 850, 140]);
  const edge = new Float32Array(edges.length);
  let seen = 0;
  for (const mood of Object.keys(MOODS) as PhoenixMood[]) {
    let state = after(1, "rest");
    for (let frame = 0; frame < 12 * 30; frame += 1) {
      state = stepPhoenix(state, mood, 1 / 30);
      if (frame % 5 !== 0) continue;
      posePhoenix(state, points, posed);
      for (let row = 0; row < ROWS; row += 1) for (let column = 0; column < COLUMNS; column += 1) {
        const a = (row * (COLUMNS + 1) + column) * 2;
        if (bird[row * COLUMNS + column] < 8) continue;
        seen += 1;
        const b = a + 2;
        const c = a + (COLUMNS + 1) * 2;
        const area = (posed[b] - posed[a]) * (posed[c + 1] - posed[a + 1]) - (posed[b + 1] - posed[a + 1]) * (posed[c] - posed[a]);
        assert.ok(area > 0, `${mood}: the picture folds over itself at ${points[a]}, ${points[a + 1]}`);
      }
      posePhoenix(state, edges, edge);
      for (let at = 0; at < edge.length; at += 2) {
        assert.ok(edge[at] > -ROOM.left && edge[at] < PICTURE.width + ROOM.right, `${mood}: ${edges[at]}, ${edges[at + 1]} leaves the canvas sideways at ${edge[at].toFixed(0)}`);
        assert.ok(edge[at + 1] > -ROOM.top && edge[at + 1] < PICTURE.height + ROOM.bottom, `${mood}: ${edges[at]}, ${edges[at + 1]} leaves the canvas at ${edge[at + 1].toFixed(0)}`);
      }
    }
  }
  assert.ok(seen > 50_000, "the bird was found in the picture, so the net was really checked");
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
  assert.ok([...Array(400).keys()].some((tick) => blinkAt(tick / 20) > 0.7) && blinkAt(1) === 0, "he blinks, and is not always blinking");
}

/** The movement is an extra: the server sends the still picture, and who asked for less movement keeps it. */
function stillIsEnough() {
  const source = readFileSync("src/components/auth/living-phoenix.tsx", "utf8");
  assert.match(source, /<Image [^>]*src=\{systemAssets\.loginPhoenix\}/, "the still picture is in the page the server sends");
  assert.match(source, /prefers-reduced-motion: reduce/, "a person who asked for less movement gets the still picture");
  assert.match(source, /aria-hidden="true"/, "and a screen reader is told nothing by either");
}

export async function runLivingPhoenixTests() {
  startsStill();
  await neverTears();
  moods();
  stillIsEnough();
}
