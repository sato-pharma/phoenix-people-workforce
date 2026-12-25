import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import sharp from "sharp";

import { burnAt, duskAt, FLAME, FLAME_CANVAS } from "../src/lib/ui/hall-fire.ts";
import { HALL_PHOENIX, PHONE_PHOENIX } from "../src/lib/ui/living-phoenix-figures.ts";
import { stripComments } from "./support/comment-strip.ts";

const PICTURES = "public/brand/phoenix-bird";
const WIDE = "@media (min-width: 1024px) and (min-aspect-ratio: 5 / 4) {";
const CSS = stripComments(readFileSync("src/components/auth/auth-poster.module.css", "utf8"));
/** The metal in its own picture: 360 x 1200, its rim 80 down. The fire's box hangs on it in shares. */
const METAL = { height: 1200, rim: 80, width: 360 };

const alphaOf = async (file: string, width: number, height: number) =>
  sharp(`${PICTURES}/${file}`).resize(width, height, { fit: "fill" }).ensureAlpha().extractChannel(3).raw().toBuffer();

/** The first rule for a class in one half of the sheet, and one number from it. */
function figure(sheet: string, selector: string, property: string): number {
  const rule = new RegExp(`(?:^|\\n) *${selector.replace(/[.[\]"]/g, "\\$&")} \\{([^}]*)\\}`).exec(sheet)?.[1] ?? "";
  const found = new RegExp(`(?:^|\\n) *${property}: ([^;]+);`).exec(rule)?.[1];
  assert.ok(found, `${selector} says its ${property}`);
  const numbers = [...found.matchAll(/(-?)\s*(\d+(?:\.\d+)?) \* var\(--k\)/g)];
  return numbers.length ? Number(numbers[0][2]) * (numbers[0][1] ? -1 : 1) : Number.parseFloat(found);
}

function theFireIsCalm() {
  let least = 1;
  let most = 0;
  for (let step = 0; step < 60 * 600; step += 1) {
    const at = step / 60;
    for (const torch of [0, 1]) {
      const burn = burnAt(at, torch);
      least = Math.min(least, burn);
      most = Math.max(most, burn);
      assert.ok(Math.abs(burn - burnAt(at + 1 / 60, torch)) < 0.05, "a fire leans and leaps, it never jumps from one picture to the next");
    }
    // Light that flashes harms people: the wall never loses more than a third of the fires' light, and slowly.
    assert.ok(duskAt(at) >= 0 && duskAt(at) <= 0.37, "the wall only breathes");
    assert.ok(Math.abs(duskAt(at) - duskAt(at + 1 / 6)) < 0.13, "and never flashes");
  }
  assert.ok(least >= 0 && least < 0.12 && most <= 1 && most > 0.88, "it sinks and it leaps");
  assert.ok(Math.abs(burnAt(3, 0) - burnAt(3, 1)) > 0.02, "the two do not burn as one");
}

function theFireStandsOnItsRim() {
  const top = figure(CSS, ".flame", "top") / 100;
  const wide = (figure(CSS, ".flame", "width") / 100) * METAL.width;
  const [, across, down] = /\.flame \{[^}]*aspect-ratio: (\d+) \/ (\d+);/.exec(CSS) ?? [];
  assert.ok(across && down, "the fire's own shape is read from here");
  const tall = (wide * Number(down)) / Number(across);
  assert.ok(Math.abs(top * METAL.height + (FLAME.rim / FLAME.height) * tall - METAL.rim) < 4, "the fire's foot is at the basket's rim, or it hangs over the torch");
  assert.ok(tall > METAL.width * 1.3, "it stands as tall over its basket as he drew it");
  assert.ok(Number.parseFloat(FLAME_CANVAS.top) < -25 && Number.parseFloat(FLAME_CANVAS.left) < -12, "it has room to leap and to lean, or its tip is cut by its own box");
}

/** The torches hang where the owner drew them, and the phoenix is never in front of a fire. */
async function heNeverHidesTheFire() {
  const [phone, desk] = CSS.split(WIDE);
  assert.ok(desk, "the sheet has its two halls");
  const places = [
    { bird: { left: -166, top: 190, width: 441 }, figure: PHONE_PHOENIX, sheet: phone },
    { bird: { left: 92, top: 49, width: 696 }, figure: HALL_PHOENIX, sheet: desk },
  ];
  for (const { bird, figure: phoenix, sheet } of places) {
    const tall = Math.round((bird.width * phoenix.picture.height) / phoenix.picture.width);
    const him = await alphaOf(phoenix.files.still.split("/").at(-1) ?? "", bird.width, tall);
    const top = figure(sheet, ".torch", "top");
    const width = figure(sheet, ".torch", "width");
    const near = figure(sheet, ".torch", "left");
    const far = figure(sheet, '.torch[data-torch="far"]', "left");
    assert.ok(far - near > 400, "one on each side of him");
    for (const left of [near, far]) {
      let hidden = 0;
      for (let y = top - width * 1.05; y < top + width * 0.55; y += 1) {
        for (let x = left; x < left + width; x += 1) {
          const at = [Math.round(x - bird.left), Math.round(y - bird.top)];
          if (at[0] >= 0 && at[1] >= 0 && at[0] < bird.width && at[1] < tall && him[at[1] * bird.width + at[0]] > 40) hidden += 1;
        }
      }
      assert.equal(hidden, 0, "the fire and its basket are clear of his feathers");
    }
  }
}

/** On the wide page the form stands beside him, in every window that gets that page: never over his feathers or in a fire. */
function theFormStandsClear() {
  const desk = CSS.split(WIDE)[1];
  assert.match(desk, /--form: clamp\(360px, 32cqw, 530px\);[\s\S]*--from: min\(0px, \(100cqw - 1672 \* var\(--k\)\) \* 0\.2\);/, "these are the page's figures");
  assert.match(desk, /left: min\(var\(--from\) \+ 772\.4 \* var\(--k\), 95\.8cqw - var\(--form\) - 97\.2 \* var\(--k\) - 18px\);/, "the second torch steps aside for the form");
  for (let width = 1024; width <= 2560; width += 8) {
    for (let height = 500; height * 5 <= width * 4; height += 10) {
      const k = Math.max(height, 620) / 941;
      const stage = Math.min(width, 1672 * k);
      const form = 0.958 * stage - Math.min(530, Math.max(360, 0.32 * stage));
      const him = Math.min(0, (stage - 1672 * k) * 0.2) + (92 + 696) * k;
      assert.ok(him < form, `${width} x ${height}: the form begins ${Math.round(him - form)} px inside him; a window this tall is the phone page's`);
    }
  }
}

async function theFlameIsOnlyFire() {
  const { data, info } = await sharp(`${PICTURES}/flame.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [FLAME.width, FLAME.height], "the shader's figures are this picture's");
  let burning = 0;
  let cold = 0;
  for (let at = 0; at < data.length; at += 4) {
    const [red, green, blue, alpha] = data.subarray(at, at + 4);
    const column = (at / 4) % info.width;
    const row = Math.floor(at / 4 / info.width);
    if (column === 0 || column === info.width - 1 || row === 0) assert.ok(alpha < 8, "nothing of it is cut by the edge of its picture, or a straight line sways in the fire");
    if (alpha < 128) continue;
    burning += 1;
    if (green > red + 6 || blue > green + 6) cold += 1;
  }
  assert.ok(burning > 15_000, "there is a fire");
  assert.ok(cold / burning < 0.01, "and it is red, orange and yellow: a wall taken out of it too hard turns it green");
  for (const file of ["dusk.webp", "dusk-phone.webp"]) {
    const shade = await sharp(`${PICTURES}/${file}`).ensureAlpha().raw().toBuffer();
    let brightest = 0;
    let deepest = 0;
    let bare = 0;
    for (let at = 0; at < shade.length; at += 4) {
      brightest = Math.max(brightest, shade[at], shade[at + 1], shade[at + 2]);
      deepest = Math.max(deepest, shade[at + 3]);
      if (shade[at + 3] < 4) bare += 1;
    }
    assert.ok(brightest < 8, `${file}: it only darkens`);
    assert.ok(deepest > 170 && bare > shade.length / 4 / 5, `${file}: where the fires' light falls, and nowhere else`);
  }
}

function stillIsEnough() {
  const hall = stripComments(readFileSync("src/components/auth/auth-poster.tsx", "utf8"));
  assert.ok(hall.indexOf("<HallTorches />") > hall.indexOf("styles.hall}") && hall.indexOf("<HallTorches />") < hall.indexOf("styles.bird}"), "on the wall, and behind him");
  const torches = stripComments(readFileSync("src/components/auth/hall-torches.tsx", "utf8"));
  assert.match(torches, /prefers-reduced-motion: reduce/, "a person who asked for less movement sees a still fire");
  assert.match(torches, /aria-hidden="true"/, "and a screen reader is told nothing");
  assert.match(torches, /className=\{burning \? "invisible" : ""\} data-flame/, "the still flame is in the page the server sends, and leaves only when the living one is drawn");
}

export async function runHallTorchesTests() {
  theFireIsCalm();
  theFireStandsOnItsRim();
  theFormStandsClear();
  stillIsEnough();
  await Promise.all([heNeverHidesTheFire(), theFlameIsOnlyFire()]);
}
