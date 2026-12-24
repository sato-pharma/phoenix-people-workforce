import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { validationHeadline } from "@/lib/sales/upload-validation-headline";
import { placeOptionList } from "@/lib/ui/option-list-placement";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The brick list on Sales Upload, SoS Mapping and Master Database (owner, 2026-12-24: "Fix the brick
 * list"). At the app's 80% display scale it opened over the table header, up and to the left of its
 * box; on a phone its 360px ran 102px past the right edge. The same screen said "you can still import"
 * under "upload is blocked".
 */
function theListSitsAgainstItsBoxInsideTheScreen() {
  const desktop = { height: 900, width: 1425 };
  assert.deepEqual(
    placeOptionList({ bottom: 297, left: 992, top: 265, width: 180 }, desktop, 360),
    { left: 992, maxHeight: 240, top: 299, width: 360 },
    "with room on every side it hangs from the box's own left edge, just below it",
  );

  // Measured on the phone, 2026-12-24: the box spans 117 to 282px and ends at 778px of 812px.
  const phone = { height: 812, width: 375 };
  const low = placeOptionList({ bottom: 778, left: 117, top: 738, width: 165 }, phone, 360);
  assert.equal(low.width, 359, "a screen narrower than the list narrows the list");
  assert.equal(low.left, 8, "🔴 and pulls it back inside the right edge");
  assert.deepEqual([low.top, low.bottom], [undefined, 812 - 738 + 2], "🔴 with 34px left below, it opens above the box");

  const tight = placeOptionList({ bottom: 800, left: 1300, top: 100, width: 100 }, desktop, 360);
  assert.equal(tight.left + tight.width, 1425 - 8, "near the right edge it moves left, never off the screen");

  for (const screen of [desktop, phone, { height: 400, width: 667 }]) {
    for (let top = 64; top < screen.height - 40; top += 37) {
      for (let left = 0; left < screen.width - 100; left += 61) {
        const list = placeOptionList({ bottom: top + 36, left, top, width: 100 }, screen, 360);
        const edge = list.top === undefined ? screen.height - (list.bottom ?? 0) - list.maxHeight : list.top;
        const where = `box at ${left},${top} on ${screen.width}x${screen.height}`;
        assert.ok(list.left >= 8 && list.left + list.width <= screen.width - 8, `${where}: inside both sides`);
        assert.ok(edge >= 8 && edge + list.maxHeight <= screen.height - 8, `${where}: inside top and bottom`);
        assert.ok(edge >= top + 36 || edge + list.maxHeight <= top, `${where}: never over its own box`);
      }
    }
  }
}

function theListIsDrawnOutsideTheScaledPage() {
  const code = stripComments(readFileSync("src/components/sales/source-of-sales-mapping-tab.tsx", "utf8"));
  const box = code.slice(code.indexOf("function MappingCombobox("), code.indexOf("function UnknownTable("));
  assert.ok(box.length > 500, "MappingCombobox moved; re-check where its list is drawn");
  assert.match(box, /createPortal\([\s\S]*style=\{pos\}[\s\S]*document\.body,\s*\)/, "🔴 the list is drawn on document.body: inside `main` the display scale moves it off its box");
  assert.doesNotMatch(box, /position: "fixed"/, "and no second copy of it is drawn beside the input");
}

function theHeadlineNeverContradictsTheStop() {
  const warned = { errorCount: 0, warningCount: 3 };
  const blocked = validationHeadline(warned, 2).text;
  assert.doesNotMatch(blocked, /can still import/, "🔴 a file held by unmapped pharmacies is never called importable");
  assert.match(blocked, /^3 warning\(s\) to review\. Upload is blocked/);
  assert.match(validationHeadline({ errorCount: 0, warningCount: 0 }, 1).text, /^Upload is blocked/, "nor called passed");
  assert.match(validationHeadline(warned, 0).text, /you can still import/, "warnings alone never block, and it says so");
  assert.match(validationHeadline({ errorCount: 0, warningCount: 0 }, 0).text, /passed/);
  assert.match(validationHeadline({ errorCount: 1, warningCount: 3 }, 2).text, /^1 issue\(s\) block/);
  const screen = readFileSync("src/components/sales/sales-upload-workspace.tsx", "utf8");
  assert.match(screen, /<ValidationPanel report=\{validation\} unmapped=\{blockerUnknowns\} \/>/, "the screen hands over the count its own stop uses");
}

export function runBrickListUnderItsBoxTests() {
  theListSitsAgainstItsBoxInsideTheScreen();
  theListIsDrawnOutsideTheScaledPage();
  theHeadlineNeverContradictsTheStop();
}
