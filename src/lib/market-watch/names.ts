// Market Watch — does this text name our product, or a competitor's? Pure.
//
// The Authority types product names by hand ("DiclacAmpoule 75 mg", "TAVANIC 500 MG5 Film"), so on a notice a
// name counts from the start of a word, whatever is glued after it. In the news it must stand as its own word,
// with the short letters Arabic joins to a word allowed in front of it. A name written another way is heard by its
// sound (spelling.ts), and a medicine of the same ingredient is known by its other names (written-names.ts).

import { foldText } from "./fold";
import { bookOf, heardNames, type SpellingBook } from "./spelling";
import type { LetterFacts, ListedNotice, Mention, NewsHeadline, StoredPrice, StoredReport, WatchedProduct } from "./types";
import { writtenNamesOf } from "./written-names";

const ARABIC = /[\u0600-\u06ff]/;
/** و ف ب ك ل, and ال with or without one of them, as they are written joined to a word. */
const JOINED = "(?:وال|فال|بال|كال|ال|لل|و|ف|ب|ك|ل)?";
const patterns = new Map<string, RegExp | null>();
const foldedNames = new Map<string, string>();

/** The same few hundred names are folded for every pack and every notice, so each is folded once. */
function foldName(name: string): string {
  const known = foldedNames.get(name);
  if (known !== undefined) return known;
  const folded = foldText(name);
  if (foldedNames.size >= 20_000) foldedNames.clear();
  foldedNames.set(name, folded);
  return folded;
}

function pattern(name: string, gluedAfter: boolean): RegExp | null {
  const key = `${gluedAfter} ${name}`;
  const known = patterns.get(key);
  if (known !== undefined) return known;
  const folded = foldName(name);
  // The fold leaves letters, digits and spaces only, so nothing here has a meaning of its own in a pattern.
  const made = folded.length < 3 ? null : new RegExp(`(?:^| )${ARABIC.test(folded) ? JOINED : ""}${folded}${gluedAfter ? "" : "(?: |$)"}`, "u");
  patterns.set(key, made);
  return made;
}

const productBooks = new WeakMap<readonly WatchedProduct[], SpellingBook>();

/** Every name of every product in one book, so a word goes to the medicine it is nearest to. */
function productBook(products: readonly WatchedProduct[]): SpellingBook {
  const book =
    productBooks.get(products) ??
    bookOf(
      products.flatMap((product) => [...product.ownNames, ...product.ingredients, ...product.competitorNames]),
      products.flatMap((product) => product.sameIngredient.map((other) => other.name)),
    );
  productBooks.set(products, book);
  return book;
}

type Reader = (name: string) => boolean;

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Packs for the eye, however the leave-out word is written: "ophth. drops", "intraocular", "نقط للعين". */
const EYE = /(?:^| )(?:ophth|eye|ocular|intraocular|للعين|عين)/u;
const CHILDREN = /(?:^| )(?:child|kid|infant|baby|babies|junior|p(?:a)?ediatr|للاطفال|اطفال|للرضع|رضع)/u;

function isLeftOut(folded: string, product: WatchedProduct): boolean {
  return product.leaveOut.some((word) => pattern(word, false)?.test(folded)) || (product.leaveOut.includes("eye") && EYE.test(folded));
}

function competitor(product: WatchedProduct, name: string, ingredient: string | null): Mention {
  return { ingredient, kind: "competitor", name: capital(name), productName: product.productName, watchId: product.watchId, why: ingredient ? `Same ingredient: ${ingredient}` : `Found by the name ${capital(name)}` };
}

/** Our own company, as a letter prints a maker. */
const OUR_COMPANY = /(?:^| )(?:sato pharma|satopharma|ساتو فارما)/u;

function mentions(input: { text: string; maker: string | null; gluedAfter: boolean }, products: readonly WatchedProduct[]): Mention[] {
  const text = foldText(input.text);
  const heard = heardNames(text, productBook(products));
  const carries: Reader = (name) => heard.has(name) || (pattern(name, input.gluedAfter)?.test(text) ?? false);
  const ours: Mention[] = [];
  for (const { ownNames, productName, watchId } of products) {
    const name = ownNames.find(carries);
    if (name) ours.push({ ingredient: null, kind: "ours", name, productName, watchId, why: "Our product" });
  }
  if (ours.length === 0 && input.maker && OUR_COMPANY.test(foldText(input.maker))) return [{ ingredient: null, kind: "ours", name: "Sato Pharma", productName: "Sato Pharma", watchId: null, why: "Made by us" }];

  const found: Mention[] = [];
  for (const product of products) {
    if (product.watchId === null || ours.some((mention) => mention.watchId === product.watchId)) continue;
    if (isLeftOut(text, product)) continue;
    const brand = product.competitorNames.find(carries);
    // Beside a product of ours an ingredient is its own: our Tebofortin is not a competitor of our Saginko.
    const shares = ours.length === 0 && (!product.childrenOnly || CHILDREN.test(text));
    const other = shares ? product.sameIngredient.find((item) => carries(item.name)) : undefined;
    const ingredient = shares ? product.ingredients.find(carries) : undefined;
    if (ingredient) found.push(competitor(product, brand ?? ingredient, ingredient));
    else if (other) found.push(competitor(product, brand ?? other.name, other.ingredient));
    else if (brand) found.push(competitor(product, brand, null));
  }
  return [...ours, ...found];
}

export function noticeMentions(notice: Pick<ListedNotice, "product"> & Pick<LetterFacts, "maker">, products: readonly WatchedProduct[]): Mention[] {
  return mentions({ gluedAfter: true, maker: notice.maker, text: notice.product }, products);
}

/** The headline, the page's own summary and the sentences kept from the article: a list of 40 medicines names them only inside. */
export function newsMentions(news: Pick<NewsHeadline, "title" | "about"> & { named?: readonly string[] }, products: readonly WatchedProduct[]): Mention[] {
  return mentions({ gluedAfter: false, maker: null, text: [news.title, news.about, ...(news.named ?? [])].join(" . ") }, products);
}

/** What a regulator abroad wrote about a medicine: by our ingredient, or by a name on Marketing's list. */
export function reportMentions(report: Pick<StoredReport, "title" | "detail">, products: readonly WatchedProduct[]): Mention[] {
  return mentions({ gluedAfter: false, maker: null, text: `${report.title} ${report.detail}` }, products);
}

/** Made for the skin or the hair: no product of ours is. */
const ON_THE_SKIN = /(?:^| )(?:cream|gel|lotion|shampoo|spray|serum|mask|massage|ointment|soap|topical|hair|كريم|جل|شامبو|لوشن|مساج)(?: |$)/u;

/** The ingredient of ours this pack is made of, as the price site prints it: "موكسيفلوكساسين 400 مجم · Egpi". */
function packIngredient(pack: Pick<StoredPrice, "name" | "nameAr" | "contents">, product: WatchedProduct): string | null {
  const named = foldName(`${pack.name} ${pack.nameAr}`);
  const parts = pack.contents.split(" · ").slice(0, -1).join(" ").split("+").map(foldName);
  if (ON_THE_SKIN.test(named) || (product.childrenOnly && !CHILDREN.test(`${named} ${parts.join(" ")}`))) return null;
  for (const written of writtenNamesOf(product.ingredients)) {
    if (!written.mixed && parts.length !== 1) continue;
    if (parts.some((part) => written.onPacks.printed.some((name) => pattern(name, false)?.test(part)))) return written.of[0]!;
  }
  return null;
}

/**
 * A pack is named by how its name BEGINS: "Tavanic 500 mg", never a pack that only mentions Tavanic. Our own first; a
 * competitor is a pack of our ingredient, or one Marketing named. Two products of ours with one competitor each get it.
 */
export function priceMentions(pack: Pick<StoredPrice, "name" | "nameAr" | "contents">, products: readonly WatchedProduct[]): Mention[] {
  const names = [foldName(pack.name), foldName(pack.nameAr)].filter(Boolean);
  const heard = new Set(names.flatMap((text) => [...heardNames(text, productBook(products), true)]));
  const begins = (list: readonly string[]) =>
    list.find((name) => {
      const wanted = foldName(name);
      return heard.has(name) || (wanted.length >= 3 && names.some((text) => text === wanted || text.startsWith(`${wanted} `)));
    }) ?? null;
  const own = products.flatMap(({ ownNames, productName, watchId }): Mention[] => {
    const name = begins(ownNames);
    return name ? [{ ingredient: null, kind: "ours", name, productName, watchId, why: "Our product" }] : [];
  });
  if (own.length > 0) return own;
  const whole = foldName(`${pack.name} ${pack.nameAr} ${pack.contents}`);
  return products.flatMap((product): Mention[] => {
    if (product.watchId === null || isLeftOut(whole, product)) return [];
    const ingredient = packIngredient(pack, product);
    const brand = begins(product.competitorNames);
    return ingredient || brand ? [competitor(product, brand ?? packBrand(pack.name), ingredient)] : [];
  });
}

/** Where a pack's name ends and its form begins. */
const FORMS = new Set("tab tabs tablet tablets f c scored cap caps capsule capsules hard soft syrup syp susp suspension sachet sachets vial amp ampoule ampoules sol soln solution drops powder milk oral inj injection for with sugar effervescent lozenges gummies adult children infants eff sr xr mr قرص اقراص شراب كبسول كبسوله كبسولات كيس اكياس نقط محلول امبول امبولات فيال فوار لبن بودره اطفال للاطفال معلق حقن".split(" "));

/** "Octovent plus syrup 100 ml" → "octovent plus" */
export function packBrand(name: string): string {
  const words = foldText(name).split(" ");
  const end = words.findIndex((word) => /\p{N}/u.test(word) || FORMS.has(word));
  return (end < 0 ? words : words.slice(0, end)).join(" ");
}

/** Words that stand in any story, so a pack called that is not looked for. */
const ORDINARY = new Set(["brain", "nutrition", "healthy diet", "active", "growth", "omega", "vitamin", "vitamin k", "super omega"]);

/** What the price site taught us: the packs of one ingredient, by the name they are sold under, in both scripts. */
export function brandsFromPacks(packs: readonly Pick<StoredPrice, "name" | "nameAr" | "contents">[], product: WatchedProduct): WatchedProduct["sameIngredient"] {
  const known = [...product.ownNames, ...product.ingredients, ...product.competitorNames, ...product.sameIngredient.map((other) => other.name)].map(foldName);
  const brands = new Map<string, { name: string; ingredient: string }>();
  for (const pack of packs) {
    const ingredient = packIngredient(pack, product);
    if (!ingredient || isLeftOut(foldText(`${pack.name} ${pack.nameAr} ${pack.contents}`), product)) continue;
    for (const brand of [packBrand(pack.name), packBrand(pack.nameAr)]) {
      if (brand.replaceAll(" ", "").length < 5 || ORDINARY.has(brand) || known.some((name) => name === brand || ` ${name} `.includes(` ${brand} `))) continue;
      brands.set(brand, { ingredient, name: brand });
    }
  }
  return [...brands.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** Does this text carry one of these names as its own word, however it is spelled? */
export function carriesName(text: string, names: readonly string[]): boolean {
  const folded = foldText(text);
  return names.some((name) => pattern(name, false)?.test(folded)) || heardNames(folded, bookOf(names)).size > 0;
}

/** The name itself, for a caller that says which one it was. */
export function nameCarried(text: string, names: readonly string[]): string | null {
  const folded = foldText(text);
  const exact = names.find((name) => pattern(name, false)?.test(folded));
  return exact ?? [...heardNames(folded, bookOf(names))][0] ?? null;
}

export const MAX_NAMES = 40;

/** What a person typed in one box: names with a comma or a new line between them. */
export function readNames(value: unknown): { ok: true; names: string[] } | { ok: false; message: string } {
  const parts = (Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(/[,،;\n]/) : []).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  const names = [...new Map(parts.map((part) => [foldText(part), part])).values()];
  const bad = names.find((name) => foldText(name).replaceAll(" ", "").length < 4 || name.length > 60);
  if (bad) return { message: `"${bad.slice(0, 60)}" is too ${bad.length > 60 ? "long" : "short"} to look for. Write the full name.`, ok: false };
  if (names.length > MAX_NAMES) return { message: `Use at most ${MAX_NAMES} names in each box.`, ok: false };
  return { names, ok: true };
}
