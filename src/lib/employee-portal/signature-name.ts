/**
 * The name an identity banner signs with: the full name, with a middle name cut to its initial once
 * there are three parts or more — "First Middle Last" → "First M. Last".
 *
 * This is the portal banner's own rule (`displaySignatureName` in the design-locked
 * `identity-card.tsx`), restated here because that component exports nothing. The performance card's
 * banner must sign with the name the rep sees on his own portal, so `tests/rep-performance-card.test.ts`
 * pins this function AND the banner's copy of the rule — a change to one without the other fails it.
 *
 * Pure and dependency-free on purpose: the test imports it without loading the card's database layer.
 */
export function signatureNameFor(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 3) return parts.join(" ");
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}. ${parts[parts.length - 1]}`;
}

/**
 * How wide each letter of Pinyon Script (public/fonts/pinyon-script.woff2) is, in thousandths of the font size,
 * measured from the font in a browser on 25 Dec 2026. Joined letters differ from their sum by 2% at most.
 */
const SCRIPT_LETTER: Record<string, number> = {
  A: 795, B: 797, C: 628, D: 792, E: 485, F: 612, G: 527, H: 853, I: 651, J: 596, K: 843, L: 751, M: 935,
  N: 724, O: 548, P: 629, Q: 702, R: 857, S: 514, T: 550, U: 504, V: 502, W: 841, X: 851, Y: 630, Z: 779,
  a: 418, b: 384, c: 334, d: 441, e: 323, f: 333, g: 449, h: 443, i: 222, j: 188, k: 420, l: 223, m: 701,
  n: 509, o: 367, p: 421, q: 455, r: 333, s: 291, t: 209, u: 432, v: 396, w: 563, x: 442, y: 444, z: 339,
  ".": 197, "-": 337, "'": 185, " ": 231,
};
/** A letter the script has no width for is counted as a wide one, so the name comes out smaller, never cut. */
const UNKNOWN_LETTER = 900;

/**
 * The width of a name in the banner's script, in ems. The server uses it to draw a long name at a size that
 * fits, so the banner can arrive with the page instead of waiting for the browser to measure it.
 */
export function signatureNameEms(name: string): number {
  let total = 0;
  for (const letter of name) total += SCRIPT_LETTER[letter] ?? UNKNOWN_LETTER;
  return Math.max(total, 1_000) / 1_000;
}
