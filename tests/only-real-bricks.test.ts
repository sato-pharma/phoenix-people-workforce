import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { typedOptionCode, valueAfterTyping } from "@/lib/sales/typed-option";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The brick and product box of Sales Upload, SoS Mapping and Master Database (owner, 2026-12-24: "Only
 * real bricks"). It handed every keystroke over as the answer, so typing "العباس" ticked the row and
 * offered "Save 1 mapping" with no brick chosen.
 */
const BRICKS = [
  { code: "B10-1", name: "المنيا" },
  { code: "B10-11", name: "المنيا الجديدة" },
  { code: "B16-24", name: "العباسيه" },
  { code: "B30-1", name: "الخطاطبة" },
  { code: "B31-2", name: "الخطاطبة" },
];

/** Every keystroke of `text`, the way the box sees them. */
function typing(text: string, held: string): string[] {
  return [...text].map((_, i) => valueAfterTyping(text.slice(0, i + 1), held, BRICKS));
}

export function runOnlyRealBricksTests() {
  assert.ok(typing("العباس", "").every((value) => value === ""), "🔴 part of a brick's name is never an answer, at any keystroke");
  assert.ok(typing("شارع النصر", "").every((value) => value === ""), "nor is a name no brick has");
  assert.equal(typedOptionCode("العباسيه", BRICKS), "B16-24", "a full name only one brick has is that brick");
  assert.equal(typedOptionCode(" b16-24 ", BRICKS), "B16-24", "a full code is that brick, in either case, stored as the list writes it");
  assert.equal(typedOptionCode("الخطاطبة", BRICKS), null, "🔴 a name two bricks share picks neither");
  assert.equal(typedOptionCode("", BRICKS), null);

  assert.equal(typing("B10-11", "").at(-1), "B10-11", "a longer code replaces the shorter one it passes through");
  assert.equal(typing("B10-1x", "").at(-1), "", "🔴 and a brick passed through on the way is not left behind");

  assert.ok(typing("العب", "B10-1").every((value) => value === "B10-1"), "a search given up leaves the brick already chosen");
  assert.equal(valueAfterTyping("", "B10-1", BRICKS), "", "emptying the box clears it");
  assert.equal(valueAfterTyping("B16-24", "", []), "", "with no list loaded nothing is accepted");

  const box = stripComments(readFileSync("src/components/sales/mapping-combobox.tsx", "utf8"));
  assert.doesNotMatch(box, /onChange\(e\.target\.value\)/, "🔴 the box never hands over raw text");
  const handler = box.slice(box.indexOf("function typed("), box.indexOf("const q ="));
  assert.match(handler, /const next = valueAfterTyping\(text, heldRef\.current, options\);\s*if \(next !== value\) onChange\(next\);/, "it hands over a real option, and only when the answer changed: an abandoned search never ticks a row again");
}
