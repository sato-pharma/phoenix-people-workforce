// What "the same name" means when somebody types into a dropdown.
//
// The doctor أشرف إدهام is stored with three spaces between his names, so typing them with one found
// nobody and the box offered to add him as "not on the list"; typing اشرف missed أشرف the same way
// (production, 2026-12-15). The browser hides both causes: it paints a run of spaces as one.
//
// `foldArabic` settles spaces, capitals, harakat, the alefs, ى and ة. It stops at the hamza carriers
// because its SQL twin does, so the three left over are settled here, for dropdowns only.

import { foldArabic } from "@/lib/text/arabic-fold";

/** The hamza written on a waw, on a yaa, and alone: فؤاد is typed فواد, وائل is typed وايل, علاء is typed علا. */
const HAMZA_CARRIERS: Readonly<Record<string, string>> = { "\u0624": "\u0648", "\u0626": "\u064A", "\u0621": "" };

/** One spelling for a label or a typed search. Never shown and never saved: it only compares. */
export function searchKey(text: string): string {
  return foldArabic(text)
    .replace(/[\u0621\u0624\u0626]/g, (letter) => HAMZA_CARRIERS[letter])
    .replace(/\s+/g, " ")
    .trim();
}

/** True when two names are one name to a person reading them. Two blanks are not a name. */
export function isSameTypedText(left: string, right: string): boolean {
  const key = searchKey(left);
  return key !== "" && key === searchKey(right);
}

export type SearchableOption = { label: string; lowerLabel: string; lowerValue: string };

/**
 * The rows a typed text finds, in the list's own order. A row is found when it holds the text exactly
 * as typed, OR when the two match once spelled one way. The first half is what every dropdown did
 * before, so no search can find less than it used to. `labelKeys` is `searchKey` of every label, by position.
 */
export function filterOptionsByTypedText<T extends SearchableOption>(
  options: readonly T[],
  typed: string,
  labelKeys: readonly string[],
): T[] {
  const asTyped = typed.trim().toLowerCase();
  if (!asTyped) return [...options];
  const key = searchKey(typed);
  return options.filter((option, index) =>
    option.lowerValue.includes(asTyped)
    || option.lowerLabel.includes(asTyped)
    || (key !== "" && (labelKeys[index] ?? "").includes(key)));
}
