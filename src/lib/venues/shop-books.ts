/**
 * The books a distributor's sheet shop is kept under, and which line is offered which. Pure: the potential-vs-sales
 * rules read it without pulling in the shop placing rules (`distributor-shop-location.ts`, which re-exports it).
 */

import { PHARMACY_CODE_LINK_FAMILY, pharmacyCodeKey, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";

/**
 * 🔴 THE OTHER DISTRIBUTORS' SHOPS ARE THE CNS LINE'S ALONE (owner, 18 Dec 2026: "in CNS line only line CNS, any
 * distributor pharmacy can be linked. Suramco okay, Sofico okay, any distributor. CNS only."). Each book is one
 * company's list of customers, its tender or branch copy filing under the same codes. Never El Qema ("no el qema
 * no", the same day), which every sales read masks, and never EPDA-Pharmacies, whose codes repeat across bricks so a
 * code alone names no one shop (`CODE_NEEDS_BRICK`). `phx_distributor_shops_to_search` holds the same list in SQL,
 * and queues these shops only in a brick where a CNS customer has a clinic.
 */
export const OTHER_SHOP_BOOKS = {
  ramco: ["RM", "RM-T"],
  sofico: ["SF", "SF-T"],
  egd: ["EG", "EG-HOS", "EG-BR"],
  epda: ["EP", "EP-BK"],
  mec: ["MC"],
  el_ezaby: ["EZB"],
} as const satisfies Record<string, readonly string[]>;
export type OtherShopBook = keyof typeof OTHER_SHOP_BOOKS;
/** Every book a sheet shop is kept under: the two a rep may type a code of, and the CNS line's others. */
export type ShopBook = PharmacyCodeDistributor | OtherShopBook;

/** Every book's distributor codes. */
export const SHOP_BOOK_CODES: Readonly<Record<ShopBook, readonly string[]>> = { ...PHARMACY_CODE_LINK_FAMILY, ...OTHER_SHOP_BOOKS };

/** Each book's company as the rep reads it. */
export const SHOP_BOOK_NAME: Readonly<Record<ShopBook, string>> = {
  pharma_overseas: "Pharma Overseas",
  ibn_sina: "Ibn Sina",
  ramco: "Ramco",
  sofico: "Sofico",
  egd: "EGD",
  epda: "EPDA",
  mec: "MEC",
  el_ezaby: "El Ezaby",
};

/** The lines, by the organogram's line code, offered every distributor's shops. CNS alone. */
const ANY_DISTRIBUTOR_LINES: ReadonlySet<string> = new Set(["cns"]);

/** Whether a seat's line is offered the other distributors' shops. */
export function linksAnyDistributor(lineCode: string | null | undefined): boolean {
  return ANY_DISTRIBUTOR_LINES.has(String(lineCode ?? "").trim().toLowerCase());
}

/** Ibn Sina or Pharma Overseas: a book every line is offered, and the only two a person types a code of. */
export function isEveryLinesBook(book: ShopBook): book is PharmacyCodeDistributor {
  return book === "pharma_overseas" || book === "ibn_sina";
}

/**
 * 🔴 THE SHOPS OF ANOTHER BOOK THE OWNER NAMED FOR EVERY LINE, ONE SHOP AT A TIME (owner, 22 Dec 2026, of Mohamed
 * Hamed's Anti Infective doctors in Cairo East: "make an exception and put it under its EPDA code", for الصيدلي and
 * then طيبة). Neither shop is in Ibn Sina's or Pharma Overseas' book, and the rep named each for his doctors. An entry
 * is one shop by its own code, never its book or a line, and is added only by his own word about THAT shop: the rest
 * of the book stays the CNS line's alone (`linksAnyDistributor`).
 *
 * 🔴 A SHOP ON EPDA'S PHARMACIES LIST (EP-PHS) IS READ BY ITS CODE AND ITS BRICK ALONE (owner, 22 Dec 2026, of عبدالنبي
 * حجازي: "Build it into PR 1406"). EP-PHS gives one code to shops in different bricks (`CODE_NEEDS_BRICK`), so no
 * EP-PHS shop is in any book. A named one stands under EPDA's book with `sales` naming its channel and brick, and its
 * sales are read from that pair and no other (`otherBookPairs`): the book's own channels may hold the same code for
 * another shop.
 */
export const EVERY_LINES_NAMED_SHOPS: ReadonlyArray<{ book: OtherShopBook; code: string; shop: string; sales?: { distributorCode: string; brickId: string } }> = [
  { book: "epda", code: "164070", shop: "الصيدلى ايه بلس الزيتون (ميديتك), 17/25 ش العزيز بالله، الزيتون" },
  { book: "epda", code: "1504635", shop: "طيبة - عين شمس, 19 ش كامل البحيرى من ش العشرين" },
  { book: "epda", code: "1505752", shop: "عبد النبى عبد المنعم حجازى - عين شمس, ش بكر العطار متفرع من ش العشرين", sales: { distributorCode: "EP-PHS", brickId: "B11-11" } },
  // Owner, 22 Dec 2026, of Yara Youssef's Pedia doctors محمد الشريف and منصور المحلاوي in El Manzala: "Offer it to every
  // line". Their التعاون is 40-60 m from their clinics and has no Ibn Sina or Pharma Overseas code.
  { book: "ramco", code: "8070110", shop: "التعاون - المنزله, المنزله - ش. الانصاري" },
];

/**
 * 🔴 CODES OF ONE BOOK THE OWNER SAID ARE ONE SHOP (owner, 22 Dec 2026, of الشيماء عادل in نزلة البدرمان, chosen by
 * Ahmed Abd-Elnaim for Dr منصور سعودي امين: "Yes, one shop"). Two codes of one book at one place under two names are
 * held back as unknown (`eachBookIsOneShop`): Pharma Overseas files this shop as "ن.م الشيماء عادل البدرمان" and as
 * "الشيماء عادل الجديدة ـ البدرم". An entry is his word about THOSE codes alone, never a book, a name or a looser match.
 */
export const OWNER_ONE_SHOP_CODES: ReadonlyArray<{ book: ShopBook; codes: readonly string[]; shop: string }> = [
  { book: "pharma_overseas", codes: ["1581383", "1572095"], shop: "الشيماء عادل, نزلة البدرمان، ديرمواس" },
  // Owner, 22 Dec 2026, of Jonia Wageh's sheet for Dr منصور حسين احمد: "مكان ميرا ملاك هي نفس الصيدليه" — Ibn Sina
  // files Dr Mina Gorgy's shop on شارع بورسعيد, العدوة as "مينا جورجى" and as "ميرا ملاك".
  { book: "ibn_sina", codes: ["406104", "445691"], shop: "مينا جورجى / ميرا ملاك, ش بورسعيد، العدوة" },
];

/** Whether the owner said these codes of one book are one shop: every one of them is in one of his entries. */
export function ownerSaidOneShop(book: ShopBook, codes: readonly string[]): boolean {
  const keys = codes.map((code) => pharmacyCodeKey(code));
  return OWNER_ONE_SHOP_CODES.some((entry) => entry.book === book && keys.every((key) => entry.codes.some((code) => pharmacyCodeKey(code) === key)));
}

/** The sales channel and brick of a named shop off EPDA's own channels (EP-PHS), or null. */
export function namedShopSalesOf(book: string, code: string): { distributorCode: string; brickId: string } | null {
  const key = pharmacyCodeKey(code);
  return EVERY_LINES_NAMED_SHOPS.find((named) => named.book === book && pharmacyCodeKey(named.code) === key)?.sales ?? null;
}

/** Whether every line is offered this sheet shop: Ibn Sina's and Pharma Overseas' books, and the shops named above. */
export function isOfferedToEveryLine(shop: { book: ShopBook; code: string }): boolean {
  if (isEveryLinesBook(shop.book)) return true;
  const key = pharmacyCodeKey(shop.code);
  return EVERY_LINES_NAMED_SHOPS.some((named) => named.book === shop.book && pharmacyCodeKey(named.code) === key);
}

/** Any distributor's book, the CNS line's others included. */
export function shopBookOf(distributorCode: string): ShopBook | null {
  const code = distributorCode.trim().toUpperCase();
  return (Object.keys(SHOP_BOOK_CODES) as ShopBook[]).find((book) => SHOP_BOOK_CODES[book].includes(code)) ?? null;
}

export function isShopBook(value: string): value is ShopBook {
  return Object.prototype.hasOwnProperty.call(SHOP_BOOK_CODES, value);
}
