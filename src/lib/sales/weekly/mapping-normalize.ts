// Shared key-normalization for Weekly Sales mapping lookups (product aliases + branch->region).
// The upload parser and the mapping importer MUST normalize identically, so a value mapped once
// joins the raw distributor file deterministically every week.

/** Uppercased, whitespace-collapsed key for codes (product codes, region codes, branch codes). */
export function normalizeCode(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/**
 * Lowercased, Arabic-folded join key for free-text values (product/item names, branch/outlet
 * names). Unifies alef-hamza forms and ya/alef-maqsura, strips Arabic diacritics/tatweel, and
 * collapses whitespace so the mapped value and the raw cell resolve to the same key.
 */
export function normalizeKey(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[أإآٱ]/g, "ا") // alef-hamza forms -> bare alef
    .replace(/ى/g, "ي") // alef-maqsura -> ya
    .replace(/[ً-ْٰـ]/g, "") // strip Arabic diacritics + tatweel
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Normalize an alias by kind: codes are upper-cased, names are Arabic-folded. */
export function normalizeAlias(value: unknown, kind: "code" | "name"): string {
  return kind === "code" ? normalizeCode(value) : normalizeKey(value);
}

/** The key without the trailing _ك and the "(New)" / "(2)" qualifiers, its trailing number still on. */
function withoutQualifiers(value: unknown): string {
  return normalizeKey(value)
    .replace(/[_\s]*ك$/, "")         // strip trailing _ك (with optional leading _ or spaces)
    .replace(/\s*\(.*?\)\s*/g, " ")  // strip parenthetical qualifiers, e.g. "(New)" "(2)"
    .trim();
}

/**
 * True for a distributor's short depot CODE ("A2", "T7", "AS", "B-1", "0201"), as opposed to a
 * branch NAME ("Mansoura2", "قنا 2"): it holds no word of three letters, or it is up to three Latin
 * letters joined to a number ("ALX2").
 *
 * In a name the trailing number is drift. In a code it IS the depot: Ibn Sina's A2 is Assiut 2
 * Warehouse and A3 is Cairo Central Warehouse. So a code is matched exactly or not at all.
 */
export function isShortDepotCode(value: unknown): boolean {
  const key = withoutQualifiers(value);
  if (!key) return false;
  return !/\p{L}{3}/u.test(key) || /^[a-z]{1,3}[._/-]?\d+$/.test(key);
}

/**
 * Soft/fuzzy normalization on top of normalizeKey — tolerates the kind of weekly header drift
 * PS (Overseas) distributors exhibit: trailing digit suffixes ("Mansoura2"), trailing _ك variants,
 * and parenthetical qualifiers ("(New)", "(2)"). Applied AFTER normalizeKey so Arabic folding is
 * still performed first. Used as a last-resort fallback when the exact normalizeKey lookup fails.
 *
 * A short depot code has NO soft key and answers "": stripping its number would make every depot
 * that shares a letter the same place. Both sides of the lookup read this one answer, so a code is
 * neither offered by the index nor looked up in it, and an unmapped depot blocks the upload.
 */
export function normalizeSoft(value: unknown): string {
  if (isShortDepotCode(value)) return "";
  return withoutQualifiers(value)
    .replace(/\s*\d+\s*$/, "")       // strip trailing digit suffix, e.g. "Mansoura2" → "Mansoura"
    .replace(/\s+/g, " ")
    .trim();
}
