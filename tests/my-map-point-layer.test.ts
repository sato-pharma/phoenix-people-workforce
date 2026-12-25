import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { groupPins, spreadTiles, type MapGroup } from "@/lib/phoenix-crm/my-map-geometry";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Item 220 of the free integrations (25 Dec 2026): My map draws every pin as ONE layer on the graphics chip, and a town's
 * AM, PM and pharmacy counts stand side by side where one used to cover the other two.
 */
const STEP = 30;
const SIZE = (zoom: number) => 512 * 2 ** zoom;
const pixel = (lat: number, lon: number, zoom: number) => ({
  x: ((lon + 180) / 360) * SIZE(zoom),
  y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * SIZE(zoom),
});

const tile = (name: string, lat: number, lon: number, members = 5) => ({ lat, lon, members: Array.from({ length: members }, () => name) }) as unknown as MapGroup<string>;

export function runMyMapPointLayerTests() {
  const zoom = 7;
  const town = [tile("AM", 30, 31), tile("PM", 30.0001, 31.0001), tile("Pharmacy", 29.9999, 31.0002), tile("clear", 26, 32), tile("one pin", 30, 31, 1)];
  const spread = spreadTiles(town, zoom, STEP);
  const at = spread.map((group) => pixel(group.atLat, group.atLon, zoom));
  // The library's own tile may be 256 or 512 pixels; both are a fixed multiple, so the gap is read as a ratio of the step.
  const scale = Math.abs(at[1].x - at[0].x) / STEP;
  assert.ok(scale > 0.4 && scale < 2.1, `neighbouring tiles stand about one step apart, not ${scale}`);
  for (let one = 0; one < 3; one += 1) for (let two = one + 1; two < 3; two += 1) {
    const apart = Math.max(Math.abs(at[one].x - at[two].x), Math.abs(at[one].y - at[two].y));
    assert.ok(apart >= STEP * scale - 1, "no count covers another");
  }
  assert.ok(at[0].x < at[1].x && at[1].x < at[2].x, "AM, PM and pharmacies keep their order");
  for (const still of [3, 4]) assert.deepEqual([spread[still].atLat, spread[still].atLon], [town[still].lat, town[still].lon], "a tile standing clear, and a pin on its own, are not moved");
  assert.deepEqual(spread.map((group) => group.members.length), town.map((group) => group.members.length), "no count changes");
  assert.deepEqual(spread.map((group) => [group.lat, group.lon]), town.map((group) => [group.lat, group.lon]), "each group still knows where it really is");
  assert.deepEqual(spreadTiles([], zoom, STEP), []);
  assert.equal(typeof groupPins, "function");

  // One layer, and never a page element per pin again.
  const canvas = stripComments(readFileSync("src/components/phoenix-crm/my-map/my-map-canvas.tsx", "utf8"));
  assert.match(canvas, /PointLayer/, "the pins are one layer");
  assert.match(canvas, /spreadTiles\(/, "and its counts stand apart");
  const engine = stripComments(readFileSync("src/lib/maps/open-map.ts", "utf8"));
  const layer = engine.slice(engine.indexOf("class OpenPointLayer"), engine.indexOf("HexLayer: OpenHexLayer"));
  for (const event of ["mousedown", "touchstart", "click", "mousemove", "mouseleave"]) {
    assert.ok(layer.includes(`native.on("${event}"`) && layer.includes(`native.off("${event}"`), `${event} is let go of when the layer leaves the map`);
  }
}
