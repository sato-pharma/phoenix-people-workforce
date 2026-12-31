import assert from "node:assert/strict";

import { finoPlace, finoReach, finoSpotAt, type FinoScreen } from "../src/lib/fino/place.ts";
import { finoPointer } from "../src/lib/fino/pointer.ts";

/**
 * Fino can be carried to any spot along the ground (owner, 27 Dec 2026). Wherever he stands, all of him, his words,
 * his news and his question box stay on the screen, and nothing of his covers him.
 */

const SCREENS: Array<Omit<FinoScreen, "foot" | "rest" | "size">> = [
  { height: 640, phone: true, width: 360 },
  { height: 844, phone: true, width: 390 },
  { height: 1180, phone: false, width: 820 },
  { height: 620, phone: false, width: 1280 },
  { height: 760, phone: false, width: 1366 },
  { height: 1080, phone: false, width: 1920 },
];

function inside(name: string, place: { left?: number; right?: number }, wide: number, width: number) {
  const left = place.left ?? width - (place.right ?? 0) - wide;
  assert.ok(left >= -0.5 && left + wide <= width + 0.5, `${name} runs off the side: ${left} to ${left + wide} of ${width}`);
}

export function runFinoPlaceTests() {
  // The window still receives pointer moves while the bird is out of the layout.
  const bird: Parameters<typeof finoPointer>[0] = {
    offsetLeft: 100, offsetTop: 60, offsetWidth: 190, offsetHeight: 190, offsetParent: null,
  };
  assert.equal(finoPointer(bird, 250, 140), null, "ignore a move with no layout parent");
  bird.offsetParent = { getBoundingClientRect: () => ({ left: 20, top: 10 }) };
  assert.deepEqual(finoPointer(bird, 250, 140), { x: 35, y: -25 }, "resume at the first measurable move");

  for (const base of SCREENS) {
    for (const foot of [0, 56]) {
      const screen: FinoScreen = { ...base, foot, rest: false, size: base.phone ? 146 : 190 };
      for (let spot = 0; spot <= 1.0001; spot += 0.05) {
        const name = `${base.width}x${base.height} at ${spot.toFixed(2)}`;
        const place = finoPlace(screen, spot);
        const { max, min } = finoReach(screen);
        assert.ok(place.left >= min && place.left <= max, `${name}: he is off the side`);
        assert.equal(place.bottom, base.phone ? 8 : 14, `${name}: he stands on the ground`);
        assert.equal(place.onLeft, place.left + screen.size / 2 < screen.width / 2, name);
        assert.ok(place.bubble.maxWidth >= 190, `${name}: no room for a sentence`);
        inside(`${name}: his words`, place.bubble, 200, base.width);
        inside(`${name}: his news`, place.news, place.news.width, base.width);
        inside(`${name}: his box`, place.box, place.box.width, base.width);
        for (const card of [place.news, place.box]) {
          assert.ok(card.bottom >= place.bottom + screen.size, `${name}: a card stands on him`);
          assert.ok(card.bottom + card.maxHeight <= base.height - foot, `${name}: a card runs off the top`);
          assert.ok(card.maxHeight >= 200, `${name}: a card is only ${card.maxHeight} high`);
        }
      }
    }
  }

  // Never moved, he is in the corner he was drawn in, with everything where the drawing has it.
  const desk: FinoScreen = { foot: 0, height: 900, phone: false, rest: false, size: 190, width: 1440 };
  const drawn = finoPlace(desk, null);
  assert.deepEqual([drawn.left, drawn.bottom, drawn.onLeft], [1440 - 190 - 30, 14, false]);
  assert.deepEqual(drawn.box, { bottom: 210, maxHeight: 674, right: 24, width: 760 });
  assert.deepEqual([drawn.news.right, drawn.news.bottom, drawn.news.width], [24, 212, 470]);
  assert.equal(drawn.bubble.over, false);
  const phone: FinoScreen = { foot: 56, height: 780, phone: true, rest: false, size: 146, width: 360 };
  assert.deepEqual([finoPlace(phone, null).left, finoPlace(phone, null).bottom, finoPlace(phone, null).onLeft], [6, 8, true]);

  // Up to 1023px the portal keeps its "+" in the right corner (12px from the side, 48px wide): he stands beside it.
  for (const width of [768, 820, 1023]) for (const rest of [false, true]) {
    const size = rest ? 62 : 190;
    const { left } = finoPlace({ ...desk, rest, size, width }, null);
    assert.ok(left + size <= width - 60 && left > width / 2, `${width}: he stands under the "+"`);
  }
  assert.equal(finoPlace({ ...desk, rest: true, size: 62, width: 1024 }, null).left, 1024 - 62 - 12);

  // Put down beside his own corner he is in it; anywhere else the spot is kept, and it moves with the window.
  assert.equal(finoSpotAt(desk, drawn.left - 10), null);
  assert.notEqual(finoSpotAt(desk, drawn.left - 40), null, "a real move is kept");
  const spot = finoSpotAt(desk, 300);
  assert.ok(spot !== null && Math.abs(finoPlace(desk, spot).left - 300) < 0.01, "he stands exactly where he was let go");
  assert.ok(finoPlace({ ...desk, width: 1000 }, spot).left < 300);
}
