import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { blockedFileWords, CUSTOMER_FIX_IMPORT, notReadyWords } from "@/lib/sales/upload-blocked-words";

/**
 * Sales Upload on a blocked file (owner, 2026-12-24: "Fix the instructions"). An EGD Branch file with two
 * unmapped pharmacies told him to click "Customer fix template", a button shown for unmapped customers
 * alone, and to use a "Mapping tab" this page does not have.
 */
export function runUploadBlockedWordsTests() {
  const names = blockedFileWords(0, 2);
  assert.equal(names.headline, "2 names in this file have no brick — upload is blocked.");
  assert.doesNotMatch(names.steps.join(" "), /customer|template/i, "🔴 with no unmapped customer, the customer template is never mentioned: its button is not there");
  assert.equal(names.steps.length, 1);

  const customers = blockedFileWords(1, 0);
  assert.equal(customers.headline, "1 customer has no brick — upload is blocked.");
  assert.match(customers.steps.join(" "), /Customer fix template/, "a file with unmapped customers still names it");
  assert.equal(blockedFileWords(1200, 1).headline, "1,200 customers and 1 name in this file have no brick — upload is blocked.");
  for (const words of [names, customers]) assert.doesNotMatch(words.steps.join(" "), /Mapping tab/, "🔴 this page has no Mapping tab");

  const clear = { errorsInValidation: false, ignoredToReview: false, monthMissing: false, unmapped: 0 };
  assert.match(notReadyWords({ ...clear, monthMissing: true, unmapped: 3 }), /brick/, "unmapped items come first");
  assert.match(notReadyWords({ ...clear, errorsInValidation: true }), /Strict validation/);
  assert.match(notReadyWords({ ...clear, ignoredToReview: true }), /ignored products/, "🔴 an unanswered ignored product is never called an unmapped customer");
  assert.match(notReadyWords({ ...clear, monthMissing: true }), /month/, "🔴 nor is a missing month");

  const screen = readFileSync("src/components/sales/sales-upload-workspace.tsx", "utf8");
  assert.match(screen, /blockedFileWords\(analysis\?\.data\?\.unknownCustomers\.length \?\? 0, analysis\?\.data\?\.unknownTerritories\.length \?\? 0\)/, "the screen counts each kind apart");
  assert.match(screen, /\{blockedWords\.headline\}[\s\S]*blockedWords\.steps\.map/, "and prints these words");
  assert.match(screen, /notReadyWords\(\{ errorsInValidation: validationBlocks, ignoredToReview: ignoredUnreviewed, monthMissing, unmapped: blockerUnknowns \}\)/);
  assert.doesNotMatch(screen, /Mapping tab/, "no other line on the screen sends him there");
  assert.match(screen, /customers\.length > 0 \? \(\s*<ExportXlsxButton/, "the template button is still shown for customers alone; if that changes, so must the words");

  assert.match(screen, /exclCount > 0 \? `Exclude \$\{exclCount\}` : "Save mappings"/, "with nothing picked yet the button never offers to exclude nothing");

  // Where the words send the filled template: that tab, that button, and the import that reads the sheet.
  const mapping = readFileSync("src/components/sales/mapping-database-workspace.tsx", "utf8");
  const [page, tab, button] = CUSTOMER_FIX_IMPORT.split(" → ");
  assert.ok(readFileSync("src/config/system-navigation.ts", "utf8").includes(`label: "${page}"`), "the page is in the menu under that name");
  assert.ok(mapping.includes(`>${tab}</TabButton>`) && mapping.includes(` ${button}`), "the tab and the button carry those names");
  assert.match(mapping, /uploadUrl="\/api\/sales\/monthly-import\/customer-mapping"/);
}
