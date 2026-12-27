// Market Watch — one pack read from its own printed name: the name in whole words, how much is in it, and what one
// tablet, sachet, 10 ml or 100 g costs (owner, 2026-12-27: "price per tablet"). Pure.

import { foldText } from "./fold";
import type { StoredPrice } from "./types";

const EGP = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function egpNumber(value: number): string {
  return EGP.format(value);
}

export function egp(value: number): string {
  return `${EGP.format(value)} EGP`;
}

/** "tavanic 500mg 5 f.c.tab" → "Tavanic 500 mg 5 film-coated tablets": the site's shorthand in whole words. */
export function packName(name: string): string {
  const written = name
    .replace(/(\d)\s*(mg|mcg|gm|g|ml|iu|i\.u\.)\b/gi, (_, digit: string, unit: string) => `${digit} ${unit.toLowerCase()}`)
    .replace(/\b(?:scored\s+|s\.\s?)(?=f)/gi, "")
    .replace(/(\d)[.,](\d{3})\s*i\.?\s?u\b\.?/gi, "$1,$2 IU")
    .replace(/\bi\.\s?([mv])\b\.?/gi, (_, way: string) => `I${way.toUpperCase()}`)
    .replace(/\binj\b\.?/gi, "injection")
    .replace(/\binf\b\.?/gi, "infusion")
    .replace(/\bsol\b\.?/gi, "solution")
    .replace(/\beff\b\.?/gi, "effervescent")
    .replace(/\bdis\.\s?(?=tab)/gi, "dissolving ")
    .replace(/\bh\.\s?g\.\s?(?=cap)/gi, "hard gelatin ")
    .replace(/\bpaed\.?\s?supp\b\.?/gi, "children's suppositories")
    .replace(/(\d)\s*gm\b/gi, "$1 g")
    .replace(/\bf\.?\s?c\.?\s*tab(?:let)?s?\b\.?/gi, "film-coated tablets")
    .replace(/(\d)\s*\/\s*(?=(?:tab|cap)s?\b)/gi, "$1 ")
    .replace(/\btabs?\b\.?/gi, "tablets")
    .replace(/\bcaps?\b\.?/gi, "capsules")
    .replace(/\bsyp\b\.?|\bsyrp\b/gi, "syrup")
    .replace(/\bsoln\b\.?|\bsloution\b/gi, "solution")
    .replace(/(\d)(?=[a-z]{3})/gi, "$1 ")
    .replace(/\bvitamin ([a-ek])(?=\d|\b)-?/gi, (_, letter: string) => `vitamin ${letter.toUpperCase()}`)
    .replace(/\s+/g, " ")
    .replace(/[\s.]+$/, "")
    .trim();
  return written.charAt(0).toUpperCase() + written.slice(1);
}

/** Two listings of one pack: the same brand and form, and the same numbers. */
export function samePack(name: string): string {
  const folded = foldText(packName(name));
  return `${folded.split(" ")[0]} ${/drop|syrup|solution|vial|inj|amp|sachet|cream|gel|milk/.exec(folded)?.[0] ?? ""} ${folded.match(/\d+/g)?.join(" ") ?? folded}`;
}

export type PackKind = "solid" | "sachet" | "liquid" | "milk" | "vial" | "other";
export type PackSize = {
  kind: PackKind;
  /** "500 mg", "1 mg/ml", or the milk's stage. Null when the name gives none. */
  strength: string | null;
  /** What one price is for: "tablet", "10 ml", "100 g". */
  unit: string;
  /** How many of them the pack holds. */
  count: number;
};

/** Every way the site writes a form between the number and the word: "20 scored f.c. tabs", "10 oral dis.tab". */
const FILLER = "(?:(?:h\\.?\\s?g|s?\\.?\\s?f\\.?\\s?c|scored|soft|hard|gelatine?|oral|dis|disintegrating|dissolving|eff|effervescent|sprinkle|chewable|chocolate|filter|paed|film|coated|film-coated|rapid|\\/)\\.?\\s*)*";
const COUNTED = new RegExp(`(?<![\\d.,/])(\\d+)\\s*${FILLER}(tab|cap|softgel|pill|sachet|lozenge|supp|tea\\s?bag|bag)`, "i");
const COUNTED_AS: Record<string, { kind: PackKind; unit: string }> = {
  bag: { kind: "other", unit: "tea bag" },
  cap: { kind: "solid", unit: "capsule" },
  lozenge: { kind: "other", unit: "lozenge" },
  pill: { kind: "other", unit: "pill" },
  sachet: { kind: "sachet", unit: "sachet" },
  softgel: { kind: "solid", unit: "capsule" },
  supp: { kind: "other", unit: "suppository" },
  tab: { kind: "solid", unit: "tablet" },
};

function solidStrength(name: string): string | null {
  const units = /(\d+)[.,](\d{3})\s*i\.?\s?u\b/i.exec(name);
  if (units) return `${units[1]},${units[2]} IU`;
  const weight = /(\d+(?:\.\d+)?)\s*(mg|mcg)\b/i.exec(name);
  return weight ? `${Number(weight[1])} ${weight[2]!.toLowerCase()}` : null;
}

/** A milk is compared with its own kind: "Milk Formula Stage 1", "Lactose Free Milk Formula". */
function milkKind(contents: string): string | null {
  const stage = /stage\s*(\d)/i.exec(contents);
  if (stage) return `stage ${stage[1]}`;
  return /^(.*?)\s*milk formula/i.exec(contents)?.[1]?.trim().toLowerCase() || null;
}

/** What is in a pack, read from the name the site prints. Null when it does not say: then no price per unit is shown. */
export function packSize({ contents, name }: Pick<StoredPrice, "name" | "contents">): PackSize | null {
  const counted = COUNTED.exec(name);
  if (counted) {
    const { kind, unit } = COUNTED_AS[counted[2]!.toLowerCase().replace(/^tea\s?/, "")]!;
    const count = Number(counted[1]);
    return count > 0 ? { count, kind, strength: solidStrength(name), unit } : null;
  }
  const grams = /(?<![\d./])(\d+)\s*gm?\b/i.exec(name);
  if (grams && /milk|powder/i.test(`${name} ${contents}`)) return { count: Number(grams[1]) / 100, kind: "milk", strength: milkKind(contents), unit: "100 g" };
  if (/\b(?:vials?|inf|inj|infusion|injection|amps?|ampoules?)\b/i.test(name)) {
    return { count: Number(/(?<![\d./])(\d+)\s*(?:vials?|amp)/i.exec(name)?.[1] ?? 1), kind: "vial", strength: solidStrength(name), unit: "vial" };
  }
  // "1mg/ml syrup 100ml": the bottle is the last volume, and one after a slash is part of the strength.
  const volume = [...name.matchAll(/(?<![\d./])(\d+)\s*ml\b/gi)].at(-1);
  if (!volume || name.includes("*")) return null;
  const dose = /(\d+(?:\.\d+)?)\s*mg\s*\/\s*ml/i.exec(name);
  return { count: Number(volume[1]) / 10, kind: "liquid", strength: dose ? `${Number(dose[1])} mg/ml` : null, unit: "10 ml" };
}
