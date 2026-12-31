/**
 * The pharmacy register: whether two sheet addresses are one place (owner, 24 Dec 2026).
 *
 * Two rows never write an address alike ("17 ش مصطفى نصار من شارع زهراء" / "رقم 17 ش مصطفى نصار"), so what counts is how
 * much RARE text they share: a piece half the brick writes says nothing, one that two rows write says almost all.
 *
 * Pure: no read and no server, React or Next import.
 */

import type { AddressVerdict } from "@/lib/pharmacy-register/match-rules";
import type { SheetShop } from "@/lib/pharmacy-register/sheet-shops";
import { addressPieces, soundOf, wordsMatch } from "@/lib/pharmacy-register/sheet-text";

/** A village or street that at most 1 in 8 of the rows writes. */
const VILLAGE_BITS = 3;

/** A sheet that repeats the shop's own name in the address column has written no address. */
function writesNoAddress(shop: SheetShop): boolean {
  const own = [...shop.words, ...shop.place];
  return shop.addressRead.numbers.length === 0 && shop.addressRead.words.every((word) => own.some((said) => wordsMatch(word, said)));
}

/**
 * Whether the numbers agree: most of the shorter list must. "وحدة 66 بلوك 12" and "وحدة 12 قطعة 16/17" share a 12 and are
 * two units of two malls, so half is not enough and says nothing either way.
 */
function compareNumbers(left: readonly string[], right: readonly string[]): -1 | 0 | 1 {
  const fewer = Math.min(left.length, right.length);
  if (fewer === 0) return 0;
  const shared = left.filter((number) => right.includes(number)).length;
  return shared === 0 ? -1 : shared * 2 > fewer ? 1 : 0;
}

export type AddressBook = {
  compare: (left: SheetShop, right: SheetShop) => { address: AddressVerdict; houseNumbers: -1 | 0 | 1 };
  sameVillage: (left: SheetShop, right: SheetShop) => boolean;
};

/** The addresses of `shops`, weighed against each other. `common` holds the words every one of them may write. */
export function openAddressBook(shops: ReadonlyArray<SheetShop>, common: ReadonlySet<string>): AddressBook {
  const pieces = new Map<number, Set<string>>();
  const holders = new Map<string, number>();
  const placeHolders = new Map<string, number>();
  const placeWords = (shop: SheetShop) => new Set([...shop.addressRead.words, ...shop.place].map(soundOf));
  for (const shop of shops) {
    const own = addressPieces(shop.address, common);
    pieces.set(shop.index, own);
    for (const piece of own) holders.set(piece, (holders.get(piece) ?? 0) + 1);
    for (const word of placeWords(shop)) placeHolders.set(word, (placeHolders.get(word) ?? 0) + 1);
  }
  const size = Math.max(shops.length, 30);
  const bits = (piece: string) => Math.log2(size / (holders.get(piece) ?? 1));
  const weigh = (own: ReadonlySet<string>) => [...own].reduce((sum, piece) => sum + bits(piece), 0);

  return {
    compare(left, right) {
      if (writesNoAddress(left) || writesNoAddress(right)) return { address: "none", houseNumbers: 0 };
      const houseNumbers = compareNumbers(left.addressRead.numbers, right.addressRead.numbers);
      const [mine, theirs] = [pieces.get(left.index) ?? new Set<string>(), pieces.get(right.index) ?? new Set<string>()];
      if (mine.size < 2 || theirs.size < 2) return { address: "none", houseNumbers };
      const shared = [...mine].reduce((sum, piece) => (theirs.has(piece) ? sum + bits(piece) : sum), 0);
      const cover = shared / Math.max(1, Math.min(weigh(mine), weigh(theirs)));
      const same = (shared >= 14 && cover >= 0.5) || (shared >= 9 && cover >= 0.7) || (houseNumbers === 1 && shared >= 7 && cover >= 0.4);
      return { address: same ? "same" : shared >= 6 && cover >= 0.3 ? "partly" : "different", houseNumbers };
    },
    sameVillage(left, right) {
      const names = new Set([...left.words, ...right.words].map(soundOf));
      const theirs = placeWords(right);
      return [...placeWords(left)].some(
        (word) => word.length >= 3 && theirs.has(word) && !names.has(word) && Math.log2(size / (placeHolders.get(word) ?? 1)) >= VILLAGE_BITS,
      );
    },
  };
}
