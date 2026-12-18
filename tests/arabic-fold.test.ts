import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  ARABIC_DIACRITICS_PATTERN,
  ARABIC_FOLD_TRANSLATIONS,
  containsArabicLetter,
  foldArabic,
} from "../src/lib/text/arabic-fold.ts";

/**
 * ARABIC NAME FOLDING — CAMeL Tools' normalisation, and its SQL twin.
 *
 * CV Lookup finds an Arabic name however it was typed by folding BOTH sides to one spelling. The
 * stored side is folded in SQL (`public.phx_arabic_fold`, which a PGroonga index is built over); the
 * TypeScript `foldArabic` is the same rules for the app. Two copies of one rule drift unless something
 * reads both, so the last block here reads the migration's text and compares its character maps with
 * the exported constants — a map edited on one side only goes red here, not as a name that quietly
 * stops being found.
 */
export function runArabicFoldTests() {
  // ── EACH CAMeL RULE, ON ITS OWN ─────────────────────────────────────────────────────────────────
  // normalize_alef_ar: أ إ آ ٱ → ا
  for (const alef of ["\u0623", "\u0625", "\u0622", "\u0671"]) {
    assert.equal(foldArabic(`${alef}حمد`), "احمد", `normalize_alef_ar: U+${alef.codePointAt(0)?.toString(16)} must fold to a bare alef`);
  }
  // normalize_alef_maksura_ar: ى → ي
  assert.equal(foldArabic("ليلى"), "ليلي", "normalize_alef_maksura_ar: ى folds to ي — ليلى and ليلي are one name");
  // normalize_teh_marbuta_ar: ة → ه
  assert.equal(foldArabic("فاطمة"), "فاطمه", "normalize_teh_marbuta_ar: ة folds to ه — فاطمة and فاطمه are one name");
  // dediac_ar: every haraka U+064B–U+0652, the superscript alef U+0670, and tatweel U+0640
  for (let code = 0x064b; code <= 0x0652; code += 1) {
    const mark = String.fromCodePoint(code);
    assert.equal(foldArabic(`مح${mark}مد`), "محمد", `dediac_ar: U+${code.toString(16)} must be removed`);
  }
  assert.equal(foldArabic("هٰذا"), "هذا", "dediac_ar: the superscript (dagger) alef U+0670 is removed");
  assert.equal(foldArabic("محـــمد"), "محمد", "tatweel U+0640 is decoration, never part of a name");
  assert.equal(foldArabic("أَحْمَد"), "احمد", "a fully vowelled name folds to the bare one a person types");
  // normalize_unicode (NFKC): a presentation-form ligature, as a PDF hands it over, unpacks
  assert.equal(foldArabic("\uFEFB"), "لا", "NFKC unpacks the lam-alef ligature ﻻ to لا");
  assert.equal(foldArabic("\u0627\u0654"), "ا", "NFKC composes alef + hamza above into أ, which then folds to ا");

  // ── WHITESPACE AND CASE ────────────────────────────────────────────────────────────────────────
  assert.equal(foldArabic("  أحمد \t\n  علي  "), "احمد علي", "whitespace collapses to one space and is trimmed");
  assert.equal(foldArabic("Ahmed ALI"), "ahmed ali", "Latin is lower-cased");
  assert.equal(foldArabic(""), "", "an empty name folds to empty");
  assert.equal(foldArabic(null as unknown as string), "", "a null from a loose row folds to empty, never throws");

  // ── LATIN IS OTHERWISE UNTOUCHED ───────────────────────────────────────────────────────────────
  for (const latin of ["mohamed", "o'brien", "el-sayed", "mary-jane 2", "dr. a.b."]) {
    assert.equal(foldArabic(latin), latin, `an already-lower Latin name passes through unchanged: "${latin}"`);
  }

  // ── IDEMPOTENT ─────────────────────────────────────────────────────────────────────────────────
  for (const sample of ["أَحْمَد  فاطمة", "إسلام ليلى", "Ahmed  أحمد", "\uFEFB", "آمنة"]) {
    const once = foldArabic(sample);
    assert.equal(foldArabic(once), once, `folding twice must equal folding once: "${sample}"`);
  }

  // ── WHO RUNS THE FOLDED SEARCH ─────────────────────────────────────────────────────────────────
  assert.equal(containsArabicLetter("احمد"), true);
  assert.equal(containsArabicLetter("Ahmed أحمد"), true, "a mixed query holds an Arabic letter");
  assert.equal(containsArabicLetter("Ahmed"), false, "a Latin query never pays for the folded search");
  assert.equal(containsArabicLetter("٠١٢٣"), false, "Arabic-Indic DIGITS are not letters — a phone number is not a name");
  assert.equal(containsArabicLetter("ـــ"), false, "tatweel alone is not a letter");

  // ── THE SQL TWIN USES EXACTLY THE SAME MAPS ────────────────────────────────────────────────────
  const MIGRATION = "supabase/migrations/20261215021605_cv_lookup_arabic_name_search.sql";
  const sql = readFileSync(path.join(process.cwd(), MIGRATION), "utf8");
  const start = sql.indexOf("create or replace function public.phx_arabic_fold(");
  assert.ok(start >= 0, `${MIGRATION} must define public.phx_arabic_fold`);
  const body = sql.slice(start, sql.indexOf("$$;", start));

  assert.match(body, /\bimmutable\b/, "phx_arabic_fold must be IMMUTABLE — a PGroonga index is built over it");
  assert.match(body, /\bparallel safe\b/, "phx_arabic_fold must be PARALLEL SAFE");
  assert.match(body, /normalize\(coalesce\(p_text, ''\), NFKC\)/, "the SQL twin must start with NFKC, as foldArabic does");
  assert.ok(
    body.includes(`regexp_replace(normalize(coalesce(p_text, ''), NFKC), '${ARABIC_DIACRITICS_PATTERN}', '', 'g')`),
    `the SQL twin's diacritics pattern must be exactly ${ARABIC_DIACRITICS_PATTERN}, applied right after NFKC`,
  );
  assert.match(body, /\blower\(/, "the SQL twin must lower-case, as foldArabic does");
  assert.match(body, /'\\s\+', ' ', 'g'/, "the SQL twin must collapse whitespace");
  assert.match(body, /\bbtrim\(/, "the SQL twin must trim");

  const decode = (escaped: string) =>
    escaped.replace(/\\([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));
  const pairs = [...body.matchAll(/U&'((?:\\[0-9A-Fa-f]{4})+)',\s*U&'((?:\\[0-9A-Fa-f]{4})+)'/g)].map((match) => ({
    from: decode(match[1]),
    to: decode(match[2]),
  }));
  // translate() nests, and each call's map is written after the call it wraps, so the pairs read in
  // the order they are applied — which must be CAMeL's: alef, alef maksura, teh marbuta.
  assert.deepEqual(
    pairs,
    ARABIC_FOLD_TRANSLATIONS.map(({ from, to }) => ({ from, to })),
    "the SQL twin's translate() maps must equal ARABIC_FOLD_TRANSLATIONS, in the same order — edit both or neither",
  );
  for (const map of ARABIC_FOLD_TRANSLATIONS) {
    assert.equal([...map.from].length, [...map.to].length, `${map.rule}: translate() needs one target per source character`);
  }
}
