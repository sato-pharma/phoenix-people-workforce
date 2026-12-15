// Arabic name folding — one spelling for every way a person's name can be typed.
//
// ── WHERE THE RULES COME FROM ───────────────────────────────────────────────────────────────────
//
// Ported from CAMeL Tools (`camel_tools.utils.normalize` and `camel_tools.utils.dediac`), the Arabic
// NLP toolkit of the CAMeL Lab at New York University Abu Dhabi — https://github.com/CAMeL-Lab/camel_tools
//
//   MIT License
//   Copyright (c) New York University Abu Dhabi (the years are in the project's own LICENSE file)
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
//   associated documentation files (the "Software"), to deal in the Software without restriction,
//   including without limitation the rights to use, copy, modify, merge, publish, distribute,
//   sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions: The above copyright notice and this
//   permission notice shall be included in all copies or substantial portions of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
//   NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
//   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
//   OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
//
// Applied in CAMeL's order: `normalize_unicode` (NFKC here, which also unpacks the presentation-form
// ligatures a PDF hands us, ﻻ → لا), `dediac_ar` (the harakat, the superscript alef and tatweel),
// `normalize_alef_ar` (أ إ آ ٱ → ا), `normalize_alef_maksura_ar` (ى → ي) and
// `normalize_teh_marbuta_ar` (ة → ه). Then Latin is lower-cased and whitespace collapsed, so the same
// fold serves an English name typed in any case.
//
// ── WHAT IT IS FOR, AND WHAT IT MUST NOT REPLACE ────────────────────────────────────────────────
//
// NAME SEARCH. "احمد" must find "أحمد", "فاطمه" must find "فاطمة", and a name a CV wrote with full
// harakat must be found by somebody typing it bare. CV Lookup reaches it through the SQL twin,
// `public.phx_arabic_fold` (migration 20261215021605_cv_lookup_arabic_name_search.sql), which a
// PGroonga index is built over — so the two MUST fold identically, and `tests/arabic-fold.test.ts`
// reads that migration and goes red if its character maps drift from the constants below.
//
// 🔴 It does NOT replace the older normalisers — `geo/egypt-locations.ts`, `sales/weekly/governorates.ts`,
// `phoenix-crm/dictation-correct.ts`, `sales/normalizer/header-normalize.ts`, `satoslim-orders/whatsapp/rules.ts`.
// Each of those folds MORE (hamza carriers, bidi marks, Latin accents) and feeds a sales or CRM rule
// that is locked; "tidying" one onto this would move a mapping nobody asked to move.

/** `dediac_ar`: the harakat U+064B–U+0652, the superscript (dagger) alef U+0670 and tatweel U+0640.
 *  A regex SOURCE, because the SQL twin writes exactly this text into `regexp_replace`. */
export const ARABIC_DIACRITICS_PATTERN = "[\\u064B-\\u0652\\u0670\\u0640]";

/** The single-character maps, in CAMeL's order. Each `from` character becomes the `to` character at the
 *  same position — the shape of SQL's `translate()`, which the twin uses for each one. */
export const ARABIC_FOLD_TRANSLATIONS = [
  { rule: "normalize_alef_ar", from: "\u0623\u0625\u0622\u0671", to: "\u0627\u0627\u0627\u0627" },
  { rule: "normalize_alef_maksura_ar", from: "\u0649", to: "\u064A" },
  { rule: "normalize_teh_marbuta_ar", from: "\u0629", to: "\u0647" },
] as const;

const DIACRITICS = new RegExp(ARABIC_DIACRITICS_PATTERN, "g");

/** An Arabic LETTER — not an Arabic digit, not tatweel, not punctuation. */
const ARABIC_LETTER = /(?=\p{Script=Arabic})\p{L}/u;

function translate(value: string, from: string, to: string): string {
  let out = "";
  for (const char of value) {
    const at = from.indexOf(char);
    out += at < 0 ? char : to[at];
  }
  return out;
}

/** One spelling for a name, whatever the typist did with hamza, harakat, ta marbuta or capitals. */
export function foldArabic(text: string): string {
  let value = String(text ?? "").normalize("NFKC");
  value = value.replace(DIACRITICS, "");
  for (const map of ARABIC_FOLD_TRANSLATIONS) value = translate(value, map.from, map.to);
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the text holds at least one Arabic letter — the test that decides whether a folded search is worth a round trip. */
export function containsArabicLetter(text: string): boolean {
  return ARABIC_LETTER.test(String(text ?? ""));
}
