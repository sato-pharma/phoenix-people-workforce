// Market Watch — our price beside every competitor's, for one tablet and not for one box (owner, 2026-12-27). Packs are
// compared only with their own kind: the same form and the same strength. Pure.

import { priceMentions } from "./names";
import type { PricedBox } from "./our-boxes";
import { packName, packSize, samePack, type PackKind, type PackSize } from "./packs";
import { packUrl } from "./price-site";
import type { PriceChange, StoredPrice, WatchedProduct } from "./types";

export type PackRow = {
  key: string;
  name: string;
  maker: string;
  price: number;
  /** The price of one tablet, sachet, 10 ml or 100 g. Null when the pack does not say how many it holds, or is old. */
  each: number | null;
  unit: string | null;
  ours: boolean;
  /** Ours, and the site's price is below what we ourselves sell it for. */
  old: boolean;
  /** Its page on the price site. Null for a price from our own list. */
  url: string | null;
  change: { from: number; day: string } | null;
};
export type PackGroup = { label: string; unit: string | null; ours: boolean; rows: PackRow[] };
/** One pack of ours and where it stands among its own kind. */
export type OurPack = { row: PackRow; others: number; cheaper: number; low: number | null; high: number | null };
export type PriceTable = { watchId: string | null; productName: string; ingredients: string[]; packs: number; groups: PackGroup[]; ours: OurPack[] };

const FORMS: Record<Exclude<PackKind, "solid" | "milk">, string> = { liquid: "Syrups and drops", other: "Other forms", sachet: "Sachets", vial: "Vials" };

type Sized = { row: PackRow; size: PackSize | null };

function groupKey(size: PackSize | null): string {
  return size ? `${size.kind} ${size.strength ?? ""}` : "none";
}

function groupLabel(packs: readonly Sized[]): string {
  const size = packs[0]!.size;
  if (!size) return "Size not given";
  if (size.kind === "milk") return size.strength ? `Milk, ${size.strength}` : "Milk";
  const units = new Set(packs.map((pack) => pack.size!.unit));
  const form = size.kind !== "solid" ? FORMS[size.kind] : units.size > 1 ? "Tablets and capsules" : units.has("capsule") ? "Capsules" : "Tablets";
  return size.strength ? `${form}, ${size.strength}` : form;
}

/**
 * No medicine of ours leaves the factory this near to what the patient pays, so a listed price that is this near is one
 * from before our last price change.
 */
const OLD_WHEN_FACTORY_IS_OVER = 0.75;

function each(price: number, size: PackSize | null): number | null {
  return size ? price / size.count : null;
}

/** Our own packs: our price list first, and the site's only for what the list has no public price for. */
function ourPacks(listed: readonly Sized[], boxes: readonly PricedBox[]): Sized[] {
  let kept = [...listed];
  const own: Sized[] = [];
  for (const box of boxes) {
    const size = packSize(box);
    const alike = kept.filter((pack) => groupKey(pack.size) === groupKey(size));
    if (box.publicPrice !== null) {
      kept = kept.filter((pack) => !alike.includes(pack));
      own.push({ row: { change: null, each: each(box.publicPrice, size), key: box.code, maker: "Sato Pharma", name: packName(box.name), old: false, ours: true, price: box.publicPrice, unit: size?.unit ?? null, url: null }, size });
      continue;
    }
    // The site keeps a pack of 10 at the price of our 30: what we do not sell goes when what we sell is there.
    const real = alike.filter((pack) => pack.size?.count === size?.count);
    if (real.length > 0) kept = kept.filter((pack) => !alike.includes(pack) || real.includes(pack));
    if (box.factoryPrice === null || !size) continue;
    const factoryEach = box.factoryPrice / size.count;
    kept = kept.map((pack) => (alike.includes(pack) && pack.row.each !== null && factoryEach > pack.row.each * OLD_WHEN_FACTORY_IS_OVER ? { ...pack, row: { ...pack.row, each: null, old: true } } : pack));
  }
  return [...own, ...kept];
}

function byName(left: PackRow, right: PackRow): number {
  return left.name.localeCompare(right.name, "en", { numeric: true });
}

/** The cheapest for one tablet first, ours in its own place; what has no price for one stands last. */
function byEach(left: PackRow, right: PackRow): number {
  if (left.each === null || right.each === null) return Number(left.each === null) - Number(right.each === null) || byName(left, right);
  return left.each - right.each || Number(right.ours) - Number(left.ours) || byName(left, right);
}

function groupsOf(packs: readonly Sized[]): PackGroup[] {
  const groups = new Map<string, Sized[]>();
  for (const pack of packs) groups.set(groupKey(pack.size), [...(groups.get(groupKey(pack.size)) ?? []), pack]);
  return [...groups.values()]
    .map((group) => ({ label: groupLabel(group), ours: group.some((pack) => pack.row.ours), rows: group.map((pack) => pack.row).sort(byEach), unit: group[0]!.size?.unit ?? null }))
    .sort((left, right) => Number(right.ours) - Number(left.ours) || Number(left.unit === null) - Number(right.unit === null) || left.label.localeCompare(right.label, "en", { numeric: true }));
}

function standingOf(row: PackRow, group: PackGroup): OurPack {
  const others = group.rows.flatMap((other) => (other.ours || other.each === null ? [] : [other.each]));
  return { cheaper: row.each === null ? 0 : others.filter((price) => price < row.each!).length, high: others.at(-1) ?? null, low: others[0] ?? null, others: others.length, row };
}

export function buildPriceTables(packs: readonly StoredPrice[], changes: readonly PriceChange[], products: readonly WatchedProduct[], boxes: readonly PricedBox[] = []): PriceTable[] {
  const latest = new Map<number, PriceChange>();
  for (const change of changes) if ((latest.get(change.itemId)?.changedOn ?? "") < change.changedOn) latest.set(change.itemId, change);

  /** Every pack listed under each product. One listed twice is one: the site's prices mostly rise, so the higher is the later. */
  const found = new Map<string, Map<string, Sized>>(products.filter((product) => product.watchId !== null).map((product) => [product.productName, new Map()]));
  for (const pack of packs) {
    const change = latest.get(pack.id);
    const size = packSize(pack);
    for (const mention of priceMentions(pack, products)) {
      const listed = found.get(mention.productName);
      const known = listed?.get(samePack(pack.name));
      if (!listed || (known && known.row.price >= pack.price)) continue;
      listed.set(samePack(pack.name), {
        row: {
          change: change ? { day: change.changedOn, from: change.oldPrice } : null,
          each: each(pack.price, size),
          key: String(pack.id),
          maker: pack.contents.split(" · ").at(-1)!.trim(),
          name: packName(pack.name),
          old: false,
          ours: mention.kind === "ours",
          price: pack.price,
          unit: size?.unit ?? null,
          url: packUrl(pack.id),
        },
        size,
      });
    }
  }

  const ownBoxes = new Map<string, PricedBox[]>();
  for (const box of boxes) {
    const [mention] = priceMentions({ contents: box.contents, name: box.name, nameAr: "" }, products);
    if (mention?.kind === "ours") ownBoxes.set(mention.productName, [...(ownBoxes.get(mention.productName) ?? []), box]);
  }

  return products.flatMap((product) => {
    const listed = [...(found.get(product.productName)?.values() ?? [])];
    if (product.watchId === null) return [];
    const every = [...ourPacks(listed.filter((pack) => pack.row.ours), ownBoxes.get(product.productName) ?? []), ...listed.filter((pack) => !pack.row.ours)];
    const groups = groupsOf(every);
    const ours = groups.flatMap((group) => group.rows.filter((row) => row.ours).map((row) => standingOf(row, group))).sort((left, right) => byName(left.row, right.row));
    return [{ groups, ingredients: product.ingredients, ours, packs: every.length, productName: product.productName, watchId: product.watchId }];
  });
}
