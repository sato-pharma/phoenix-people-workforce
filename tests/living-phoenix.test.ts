import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import sharp from "sharp";

import { along, AWAY, HALL_PHOENIX, HEADS, partOf, PARTS, PHONE, PHONE_PHOENIX, type PhoenixFigure, wearing } from "../src/lib/ui/living-phoenix-figures.ts";
import { blinkAt, faceOf, MOODS, posePhoenix, poseWorn, stepPhoenix, stillPhoenix, type PhoenixMood, type PhoenixState } from "../src/lib/ui/living-phoenix-pose.ts";

const COLUMNS = 38;
const ROWS = 36;
const ALL_MOODS = Object.keys(MOODS) as PhoenixMood[];

type Bird = {
  /** His claws, and the height of his soles. */
  claws: readonly number[];
  soles: number;
  figure: PhoenixFigure;
  name: string;
  /** Where his neck begins and ends along the line his head is parted at: only there does anything of him cross it. */
  neck: readonly [number, number];
  /** The tips of him: both wings, the crest, the beak, a claw and the tail. */
  tips: readonly (readonly [number, number])[];
};
const BIRDS: readonly Bird[] = [
  { figure: HALL_PHOENIX, name: "the hall's bird", neck: [745, 1090], claws: [760, 850, 960], soles: 870, tips: [[20, 880], [28, 1080], [60, 700], [240, 370], [560, 235], [604, 20], [690, 8], [960, 60], [1010, 270], [1150, 420], [1190, 640], [1100, 830], [730, 884], [1020, 884], [30, 1300], [500, 1410], [1010, 1370]] },
  { figure: PHONE_PHOENIX, name: "the phone's bird", neck: [322, 540], claws: [280, 340, 420, 470], soles: 940, tips: [[22, 790], [90, 1075], [170, 1015], [190, 135], [285, 75], [412, 23], [472, 51], [534, 150], [280, 393], [618, 590], [470, 824], [264, 952], [497, 965], [760, 1190], [958, 1265], [1025, 1357], [836, 1398]] },
];

/** The same two in the season's clothes: another picture on the same bird, so every rule of the bird holds for them. */
const DRESSED: readonly Bird[] = BIRDS.map((bird) => ({ ...bird, figure: wearing(bird.figure, "christmas"), name: `${bird.name} dressed for Christmas` }));

const netOf = ({ picture }: PhoenixFigure) => {
  const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  for (let row = 0, at = 0; row <= ROWS; row += 1) for (let column = 0; column <= COLUMNS; column += 1) {
    points[at++] = (column / COLUMNS) * picture.width;
    points[at++] = (row / ROWS) * picture.height;
  }
  return points;
};
const after = (seconds: number, mood: PhoenixMood, from: PhoenixState = stillPhoenix()) => {
  let state = from;
  for (let frame = 0; frame < seconds * 30; frame += 1) state = stepPhoenix(state, mood, 1 / 30);
  return state;
};
const file = (address: string) => `public${address}`;

/** The living bird takes the still picture's place unseen, so its first moment is that picture to the pixel. */
function startsStill({ figure, name }: Bird) {
  const points = netOf(figure);
  const posed = new Float32Array(points.length);
  for (const part of PARTS) {
    posePhoenix(figure, stillPhoenix(), part, points, posed);
    for (let at = 0; at < points.length; at += 1) assert.ok(Math.abs(posed[at] - points[at]) < 0.01, `the first moment moves nothing of ${name}'s ${part}`);
  }
}

/** In every mood, for as long as a person might look: no layer folds over itself, and he stays on his canvas. */
async function neverTears({ figure, name, tips }: Bird) {
  const { picture, room } = figure;
  const points = netOf(figure);
  const posed = new Float32Array(points.length);
  // How much bird each cell of the net holds: empty paper may fold, nobody sees it.
  const bird = await sharp(file(figure.files.still)).extractChannel(3).resize(COLUMNS, ROWS, { fit: "fill", kernel: "nearest" }).blur(0.6).raw().toBuffer();
  const seen = { body: 0, head: 0, wing: 0 };
  for (const mood of ALL_MOODS) {
    let state = after(1, "rest");
    for (let frame = 0; frame < 12 * 30; frame += 1) {
      state = stepPhoenix(state, mood, 1 / 30, frame % 240 > 120 ? { bow: 0.32, turn: frame % 480 > 240 ? AWAY : 0 } : null);
      if (frame % 6 !== 0) continue;
      for (const part of PARTS) {
        posePhoenix(figure, state, part, points, posed);
        for (let row = 0; row < ROWS; row += 1) for (let column = 0; column < COLUMNS; column += 1) {
          const a = (row * (COLUMNS + 1) + column) * 2;
          if (bird[row * COLUMNS + column] < 8) continue;
          if (partOf(figure, ((column + 0.5) / COLUMNS) * picture.width, ((row + 0.5) / ROWS) * picture.height) !== part) continue;
          seen[part] += 1;
          const b = a + 2;
          const c = a + (COLUMNS + 1) * 2;
          const area = (posed[b] - posed[a]) * (posed[c + 1] - posed[a + 1]) - (posed[b + 1] - posed[a + 1]) * (posed[c] - posed[a]);
          assert.ok(area > 0, `${mood}: ${name}'s ${part} folds over itself at ${points[a].toFixed(0)}, ${points[a + 1].toFixed(0)}`);
        }
      }
      for (const [x, y] of tips) {
        const to = new Float32Array(2);
        posePhoenix(figure, state, partOf(figure, x, y), Float32Array.of(x, y), to);
        assert.ok(to[0] > -room.left && to[0] < picture.width + room.right, `${mood}: ${name}'s tip at ${x}, ${y} leaves the canvas sideways at ${to[0].toFixed(0)}`);
        assert.ok(to[1] > -room.top && to[1] < picture.height + room.bottom, `${mood}: ${name}'s tip at ${x}, ${y} leaves the canvas at ${to[1].toFixed(0)}`);
      }
    }
  }
  assert.ok(Math.min(seen.body, seen.head) > 5_000 && (figure.wingRight === 0 || seen.wing > 5_000), `each layer of ${name} was found in the picture, so all were really checked`);
}

/** His layers are one bird: where the neck and the shoulder are parted, neither side moves away from the other, and his feet never move. */
function joinsHold({ claws, figure, name, neck, soles }: Bird) {
  const one = new Float32Array(2);
  const other = new Float32Array(2);
  const apart = (state: PhoenixState, first: (typeof PARTS)[number], second: (typeof PARTS)[number], x: number, y: number) => {
    posePhoenix(figure, state, first, Float32Array.of(x, y), one);
    posePhoenix(figure, state, second, Float32Array.of(x, y), other);
    return Math.hypot(one[0] - other[0], one[1] - other[1]);
  };
  for (const mood of ALL_MOODS) for (const seconds of [0.4, 1.3, 2.9, 5.2]) {
    const state = after(seconds, mood, after(2, "rest"));
    for (let x = neck[0]; x <= neck[1]; x += 15) {
      const gap = apart(state, "head", "body", x, along(figure.neckLine, x));
      assert.ok(gap < 9, `${mood}: ${name}'s head stands ${gap.toFixed(1)} away from his neck at ${x}`);
    }
    if (figure.wingRight) for (let y = figure.left.joint.y; y < along(figure.wingLine, figure.wingRight); y += 40) {
      const gap = apart(state, "wing", "body", figure.wingRight, y);
      assert.ok(gap < 9, `${mood}: ${name}'s wing stands ${gap.toFixed(1)} away from his shoulder at height ${y}`);
    }
    for (const x of claws) {
      posePhoenix(figure, state, "body", Float32Array.of(x, soles), one);
      assert.ok(Math.hypot(one[0] - x, one[1] - soles) < 2, `${mood}: ${name} stands still on his stone at ${x}`);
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
  assert.ok(after(1.5, "leaving").open > 0.95 && after(3, "rest", after(1.5, "leaving")).open < 0.05, "he opens his wings when the sign-in goes through, and folds them again");
  const follows = (mood: PhoenixMood, bow: number, turn: number) => [...Array(60).keys()].reduce((state) => stepPhoenix(state, mood, 1 / 30, { bow, turn }), stillPhoenix());
  assert.ok(follows("rest", 0.3, 0).bow > 0.25, "at rest he looks down at a pointer below him");
  assert.equal(faceOf(follows("rest", 0, AWAY)).head, AWAY, "and turns to one that is beside him");
  const hidden = faceOf(follows("private", 0.3, 0));
  assert.ok(hidden.head === AWAY && Math.min(...hidden.lids) > 0.97, "no pointer turns him or opens an eye while a password is typed");
  assert.ok([...Array(400).keys()].some((tick) => blinkAt(tick / 20) > 0.7) && blinkAt(1) === 0, "he blinks, and is not always blinking");
}

/** "bylf demagho w yelook eye to eye" (owner, 25 Dec 2026): he meets the person's eyes by himself, looks away and back, and once in a while winks. */
function eyeToEye() {
  let state = stillPhoenix();
  let meets = 0;
  let winks = 0;
  const worn = new Set<number>();
  for (let frame = 0; frame < 20 * 60; frame += 1) {
    const before = faceOf(state).head;
    state = stepPhoenix(state, "rest", 1 / 60);
    const face = faceOf(state);
    assert.ok(Math.abs(face.head - before) <= 1, "he turns through every head in between, never with a jump");
    worn.add(face.head);
    if (frame < 2 * 60) assert.equal(face.head, 0, "he is eye to eye with whoever arrives");
    if (face.head === 0) meets += 1;
    if (face.head === 0 && face.lids[1] > 0.9 && face.lids[0] < 0.1) winks += 1;
  }
  assert.ok(meets > 10 * 60, "and most of the time he looks at the person");
  assert.equal(worn.size, HEADS, "and all his heads are used");
  assert.ok(winks > 5, "he winks with one eye, long enough to be seen");
  const peek = faceOf(after(1.5, "peek", after(2, "private")));
  assert.ok(peek.head === 0 && peek.lids[0] < 0.6, "a password made visible gets a look, eye to eye");
  // "the left eye has issue" (owner, 25 Dec 2026): it stood shut for as long as the password was shown.
  for (const mood of ALL_MOODS.filter((one) => one !== "rest")) {
    const [near, far] = faceOf(after(2, mood)).lids;
    assert.ok(Math.abs(near - far) < 0.02, `${mood} keeps his two eyes alike: only a wink that passes shuts one`);
  }
}

/** "when the Phoenix is looking to you, his eyes to glow bright … and go and come" (owner, 25 Dec 2026). */
function eyesBurn() {
  assert.deepEqual(faceOf(stillPhoenix()).glow, [0, 0], "his first moment is the still picture, with no light in it");
  let state = stillPhoenix();
  let away = 0;
  let bright = 0;
  let wells = 0;
  let dark = true;
  for (let frame = 0; frame < 20 * 60; frame += 1) {
    state = stepPhoenix(state, "rest", 1 / 60);
    const { glow, head, lids } = faceOf(state);
    away = head === 0 ? 0 : away + 1;
    if (frame === 60) assert.ok(glow[0] > 0.85, "his eyes burn within a second of meeting the person's");
    if (away > 25) assert.ok(Math.max(...glow) < 0.03, "and he takes the light with him when he looks away");
    glow.forEach((light, eye) => assert.ok(light <= 1.001 - lids[eye], "a shut eye gives no light"));
    if (glow[0] > 0.9) bright += 1;
    if (glow[0] > 0.9 && dark) wells += 1;
    if (glow[0] > 0.9) dark = false;
    if (glow[0] < 0.1 && lids[0] < 0.1) dark = true;
  }
  assert.ok(wells >= 4 && bright > 3 * 60, `the light comes and goes while he looks (${wells} times, ${(bright / 60).toFixed(1)} seconds bright in 20)`);
  assert.ok(Math.max(...[...Array(300).keys()].slice(60).map((tick) => faceOf(after(tick / 60, "private")).glow[0])) < 0.02, "never while a password is typed");
  assert.match(readFileSync("src/lib/ui/living-phoenix-canvas.ts", "utf8"), /uniform2fv\(uniform\.glow, face\.glow\)/, "and the drawing is told how bright");
}

/** A lid closes where the figure says the eye is. Said wrong, the eye stays open for a password and the feathers beside it crease. */
async function eyesAreWhereTheySay({ figure, name }: Bird) {
  const { eyes, files, headBox, picture } = figure;
  const paper = { height: headBox.bottom - headBox.top, width: headBox.right - headBox.left };
  assert.equal(eyes.length, HEADS, `each head of ${name} knows its eyes`);
  // Dressed, the head that is eye to eye is in the row as well, without what hangs from it: that one is what the canvas draws.
  const inRow = figure.worn ? HEADS : HEADS - 1;
  const row = await sharp(file(files.heads)).metadata();
  assert.ok(Math.abs((row.width ?? 0) / inRow / (row.height ?? 1) - paper.width / paper.height) < 0.01, `${name}'s turned heads are in a row, each on the paper the page expects`);

  for (const [head, pair] of eyes.entries()) {
    const place = head - (HEADS - inRow);
    const own = place < 0 ? files.still : files.heads;
    const { width = 0 } = await sharp(file(own)).metadata();
    const scale = place < 0 ? width / picture.width : width / inRow / paper.width;
    const shift = place < 0 ? { x: 0, y: 0 } : { x: place * paper.width - headBox.left, y: -headBox.top };
    for (const { bottom, ends: [left, high, right, low], top } of pair) {
      assert.ok(left < right && left > headBox.left && right < headBox.right, `${name}, head ${head}: an eye runs from its left corner to its right one, on the head's own paper`);
      const long = Math.hypot(right - left, low - high);
      const deep = (bottom - top) / 2;
      const middle = { x: (left + right) / 2 - ((low - high) / long) * deep, y: (high + low) / 2 + ((right - left) / long) * deep };
      const half = 6;
      const box = { height: Math.round(half * 2 * scale), left: Math.round((middle.x + shift.x - half) * scale), top: Math.round((middle.y + shift.y - half) * scale), width: Math.round(half * 2 * scale) };
      const { data, info } = await sharp(file(own)).extract(box).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let gold = 0;
      let pupil = 0;
      for (let at = 0; at < data.length; at += info.channels) {
        const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
        if (r + g + b < 110) pupil += 1;
        else if (r > 130 && b < r * 0.3 && g > r * 0.42) gold += 1;
      }
      // Measured on both birds: an eye is 61 to 89 in a hundred pupil and gold. A dark brow or an orange feather is one of them, never both.
      const share = (of: number) => (of * info.channels) / data.length;
      assert.ok(share(pupil) > 0.15 && share(gold) > 0.18 && share(pupil + gold) > 0.6, `${name}, head ${head}: a pupil in its gold stands where the lid closes, not feathers (${share(pupil).toFixed(2)} and ${share(gold).toFixed(2)})`);
    }
  }
}

/** The movement is an extra: the server sends the still picture, a phone gets its own, and who asked for less movement keeps it. */
function stillIsEnough() {
  const source = readFileSync("src/components/auth/living-phoenix.tsx", "utf8");
  assert.match(source, /<HallPicture [^>]*phone=\{wearing\(PHONE_PHOENIX, season\)\.files\.still\} wide=\{wearing\(HALL_PHOENIX, season\)\.files\.still\}/, "each window has a still picture of its own");
  const picture = readFileSync("src/components/auth/hall-picture.tsx", "utf8");
  assert.match(picture, /<source media=\{PHONE\} srcSet=\{phone\} \/>\s*<img [^>]*src=\{wide\}/, "it is in the page the server sends, and a phone never loads the large one");
  // A window made wide on 25 Dec 2026 had the phone's bird in the air beside the hall's stone until the other picture came.
  assert.match(picture, /change = \(\) => setInPlace\(shown === small\.matches\)[\s\S]*addEventListener\("load", come\)[\s\S]*addEventListener\("change", change\)/, "a picture that belongs to the other window is known the moment the window changes");
  assert.match(picture, /inPlace \? "" : "opacity-0"/, "and is not shown until the right one has come");
  for (const file of ["living-phoenix", "auth-poster", "hall-torches"]) {
    assert.doesNotMatch(readFileSync(`src/components/auth/${file}.tsx`, "utf8"), /<source/, `${file}: a picture with two windows goes through HallPicture, or it stands in the wrong place for a moment`);
  }
  assert.match(source, /prefers-reduced-motion: reduce/, "a person who asked for less movement gets the still picture");
  assert.match(source, /aria-hidden="true"/, "and a screen reader is told nothing by either");
  const wide = /@media (\(min-width: \d+px\)[^{]*?) \{/.exec(readFileSync("src/components/auth/auth-poster.module.css", "utf8"))?.[1];
  assert.equal(PHONE, `not all and ${wide}`, "the bird and the hall change at one window, or the phone's bird sits on the hall's stone");
  // He goes by where the focus is, and pressing Show moves it to the button: without both names he looks away instead.
  const page = readFileSync("src/components/auth/premium-login-page.tsx", "utf8");
  for (const field of ["login-password", "login-show-password"]) {
    assert.ok(source.includes(`"${field}"`) && page.includes(`id="${field}"`), `he knows ${field} by the name the page gives it`);
  }
}

/**
 * "the chapeau of the Papa Noel to be moving. When he moves, it moves" (owner, 25 Dec 2026): the hat's ball and his beard are
 * left behind when his head sets off, swing, and come to rest; and they are still when he is.
 */
async function hangsAndSwings({ figure, name }: Bird) {
  const { picture, room, worn } = figure;
  assert.ok(worn && worn.pieces.length === 2, `${name} wears a hat and a beard that swing`);
  const { data, info } = await sharp(file(worn.file)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const wide = info.width / HEADS;
  const tall = info.height / worn.pieces.length;
  assert.ok(Math.abs(wide / tall - worn.size.width / worn.size.height) < 0.01, `${name}: a paper for each piece and each head`);
  const from = new Float32Array(2);
  for (const [row, piece] of worn.pieces.entries()) for (let head = 0; head < HEADS; head += 1) {
    // Its lowest painted point: the ball, or the foot of the beard. And a piece cut off by its paper would have a straight edge.
    let foot = { x: 0, y: 0 };
    let painted = 0;
    let edge = 0;
    for (let y = 0; y < tall; y += 1) for (let x = 0; x < wide; x += 1) {
      if (data[(row * tall + y) * info.width + head * wide + x] < 128) continue;
      painted += 1;
      if (x < 1 || y < 1 || x >= wide - 1 || y >= tall - 1) edge += 1;
      foot = { x, y };
    }
    assert.ok(painted > wide * tall * 0.08, `${name}, head ${head}: ${piece.swing} is painted`);
    assert.equal(edge, 0, `${name}, head ${head}: ${piece.swing} is whole on its paper`);
    const paper = piece.papers[head];
    const point = Float32Array.of(paper.x + (foot.x / wide) * worn.size.width, paper.y + (foot.y / tall) * worn.size.height);
    const at = (state: PhoenixState) => {
      poseWorn(figure, state, piece, head, point, from);
      return [from[0], from[1]] as const;
    };
    const [x, y] = at(stillPhoenix());
    assert.ok(Math.hypot(x - point[0], y - point[1]) < 0.01, `${name}, head ${head}: the first moment moves nothing of the ${piece.swing}`);
    for (const mood of ALL_MOODS) {
      let state = after(1, "rest");
      for (let frame = 0; frame < 6 * 30; frame += 1) {
        state = stepPhoenix(state, mood, 1 / 30, frame % 40 > 20 ? { bow: 0.32, turn: AWAY } : { bow: -0.2, turn: 0 });
        const [across, down] = at(state);
        assert.ok(across > -room.left && across < picture.width + room.right && down > -room.top, `${mood}: ${name}'s ${piece.swing} stays on his canvas`);
      }
    }
  }
}

/** The ball flies out when he turns and settles by itself, the same on a slow computer as on a quick one. */
function ballFollows() {
  const run = (rate: number, seconds: number, from = stillPhoenix(), turn: number = AWAY) => {
    let state = from;
    let most = 0;
    for (let frame = 0; frame < seconds * rate; frame += 1) {
      state = stepPhoenix(state, "rest", 1 / rate, { bow: 0, turn });
      if (Math.abs(state.swings.hat.at) > Math.abs(most)) most = state.swings.hat.at;
    }
    return { most, state };
  };
  const quick = run(60, 1);
  const slow = run(20, 1);
  assert.ok(quick.most > 0.2, `turning away throws the ball back (${quick.most.toFixed(2)})`);
  assert.ok(Math.abs(quick.most - slow.most) < 0.12, `as far at twenty frames a second as at sixty (${quick.most.toFixed(2)} and ${slow.most.toFixed(2)})`);
  assert.ok(run(60, 1, run(60, 4).state, 0).most < -0.2, "and turning back throws it the other way");
  assert.ok(Math.abs(run(60, 5).state.swings.hat.at) < 0.01, "then it hangs still");
  assert.ok(Math.abs(quick.state.swings.beard.at) < Math.abs(quick.most), "a beard is stiffer than a hat");
}

export async function runLivingPhoenixTests() {
  for (const bird of DRESSED) await hangsAndSwings(bird);
  ballFollows();
  for (const bird of [...BIRDS, ...DRESSED]) {
    startsStill(bird);
    await neverTears(bird);
    joinsHold(bird);
    await eyesAreWhereTheySay(bird);
  }
  moods();
  eyeToEye();
  eyesBurn();
  stillIsEnough();
}
