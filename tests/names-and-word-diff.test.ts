import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { COUNTRIES, countryFromText, countryInBoth, currencyName } from "@/lib/i18n/names";
import { markChangedWords } from "@/lib/text/word-diff";

/**
 * Items 216 and 218 of the free integrations (25 Dec 2026): country and currency names in English and Arabic from Unicode
 * CLDR, and the words that changed in an employee's record marked side by side.
 */
export function runNamesAndWordDiffTests() {
  // ── 216: the names ──
  assert.ok(COUNTRIES.length > 200, `the list holds the world, not ${COUNTRIES.length}`);
  assert.equal(new Set(COUNTRIES.map((row) => row.code)).size, COUNTRIES.length, "one row per country");
  for (const row of COUNTRIES) {
    assert.ok(/^[A-Z]{2}$/.test(row.code) && row.en.trim() && /[؀-ۿ]/.test(row.ar), `${row.code} has both names`);
  }
  assert.deepEqual(countryFromText("Egypt"), { ar: "مصر", code: "EG", en: "Egypt" });
  assert.equal(countryFromText(" مصر ")?.code, "EG");
  assert.equal(countryFromText("ksa")?.code, "SA");
  assert.equal(countryFromText("Turkey")?.code, "TR", "the spelling everyone types still finds the place");
  assert.equal(countryInBoth("egypt"), "Egypt · مصر");
  assert.equal(countryInBoth(" Atlantis "), "Atlantis", "a name we do not know is shown as it was written, never dropped");
  assert.equal(countryInBoth(null), "");
  assert.equal(currencyName("EGP", "ar"), "جنيه مصري");
  assert.equal(currencyName("XXX", "en"), "XXX");
  assert.match(readFileSync("src/components/report-it/report-it-form.tsx", "utf8"), /COUNTRIES/, "Report It picks its country from the list");

  // ── 218: the words that changed ──
  const joined = (parts: ReadonlyArray<{ text: string }>) => parts.map((part) => part.text).join(" ");
  const area = markChangedWords("Alex West", "Alex East");
  assert.deepEqual(area, {
    after: [{ changed: false, text: "Alex" }, { changed: true, text: "East" }],
    before: [{ changed: false, text: "Alex" }, { changed: true, text: "West" }],
  });
  const longer = markChangedWords("Senior Medical Representative CNS", "Medical Representative Anti Infective");
  assert.deepEqual(longer?.before.filter((part) => part.changed).map((part) => part.text), ["Senior", "CNS"]);
  assert.deepEqual(longer?.after.filter((part) => part.changed).map((part) => part.text), ["Anti Infective"], "neighbouring words are one mark");
  assert.equal(joined(longer?.before ?? []), "Senior Medical Representative CNS", "not one word is lost");
  assert.equal(markChangedWords("Cairo", "Alexandria"), null, "nothing in common: read, not marked");
  assert.equal(markChangedWords("", "Alexandria"), null);
  assert.equal(markChangedWords("a ".repeat(201), "a"), null, "a long note is not compared word by word");
}
