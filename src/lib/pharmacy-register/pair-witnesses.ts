/**
 * The pharmacy register: what speaks about each pair that waits for the Super Admin (owner, 26 Dec 2026).
 *
 * Three things are laid beside a pair: the checker's mark, which sorts the list; what Google makes of the two addresses;
 * and the rows of public lists that name the same pharmacy. 🔴 Of the three only the mark can tie two codes, from 0.97 and at
 * the end of the run (`surestPairs`).
 *
 * Pure: no read and no server, React or Next import.
 */

import { openDirectories, type DirectoryEntry, type DirectorySource, type DirectoryWitness } from "@/lib/pharmacy-register/directories";
import { googleSays, googleWords } from "@/lib/pharmacy-register/google-places";
import { nameRelation } from "@/lib/pharmacy-register/match-rules";
import { checkerSays, checkPair, sideAddresses, type CheckerPair, type CheckerSays, type CheckerSide, type GoogleSays } from "@/lib/pharmacy-register/pair-checker";
import type { PharmacyGroup, Tie } from "@/lib/pharmacy-register/pharmacy-groups";
import type { Pause, SheetShop, SheetWorld } from "@/lib/pharmacy-register/sheet-shops";

export type PairWitnesses = { mark: number; says: CheckerSays; google: GoogleSays | null; directories: DirectoryWitness[] };

const clean = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();
/** An address that only repeats the shop's name says nothing about where it stands. */
const addressOf = (shop: SheetShop) => (clean(shop.address) === clean(shop.name) ? "" : clean(shop.address));

const noPause: Pause = async () => {};

/** Each pair as a reader would have it in front of them, all but Google's answer. */
export async function pairsToCheck(questions: ReadonlyArray<Tie>, groups: ReadonlyArray<PharmacyGroup>, world: SheetWorld, pause: Pause = noPause): Promise<Array<Omit<CheckerPair, "google">>> {
  const groupOf = new Map<SheetShop, ReadonlyArray<SheetShop>>();
  for (const { shops } of groups) for (const shop of shops) groupOf.set(shop, shops);
  const othersOf = (shop: SheetShop) => (groupOf.get(shop) ?? [shop]).filter((other) => other !== shop);
  const sideOf = (shop: SheetShop): CheckerSide => ({ name: clean(shop.name), address: addressOf(shop), otherAddresses: othersOf(shop).map(addressOf), brickId: shop.brickId, tied: othersOf(shop).length });

  const pairs: Array<Omit<CheckerPair, "google">> = [];
  for (const { left, right, likelihood, reason } of questions) {
    await pause();
    const own = new Set([left, right, ...othersOf(left), ...othersOf(right)]);
    const answersTo = (shop: SheetShop, side: SheetShop) => {
      const relation = nameRelation(shop, side);
      return relation !== null && relation !== "family_name";
    };
    const near = [...(world.byBrick.get(left.brickId) ?? []), ...(left.brickId === right.brickId ? [] : (world.byBrick.get(right.brickId) ?? []))];
    pairs.push({
      likelihood: Math.min(1, Math.max(0.0001, Math.round(likelihood * 10000) / 10000)),
      reason,
      bricksElsewhere: Math.max(world.bricksElsewhere(left), world.bricksElsewhere(right)),
      left: sideOf(left),
      right: sideOf(right),
      rivals: near
        .filter((shop) => !own.has(shop) && ((shop.company === left.company && answersTo(shop, right)) || (shop.company === right.company && answersTo(shop, left))))
        .map((shop) => ({ name: clean(shop.name), address: clean(shop.address) })),
    });
  }
  return pairs;
}

/** What Google is asked for the two sides of a pair. */
export const wordsToAsk = (pair: Pick<CheckerPair, "left" | "right">, brickNames: ReadonlyMap<string, string>): [string, string] => [
  googleWords(pair.left, brickNames.get(pair.left.brickId) ?? ""),
  googleWords(pair.right, brickNames.get(pair.right.brickId) ?? ""),
];

export async function witnessesOf(
  questions: ReadonlyArray<Tie>,
  pairs: ReadonlyArray<Omit<CheckerPair, "google">>,
  held: {
    /** The ids Google gave, by the words it was asked. */
    places: ReadonlyMap<string, readonly string[]>;
    entries: ReadonlyArray<DirectoryEntry & { source: DirectorySource }>;
    brickNames: ReadonlyMap<string, string>;
    brickWords: ReadonlyMap<string, readonly string[]>;
  },
  pause: Pause = noPause,
): Promise<PairWitnesses[]> {
  const directories = openDirectories(held.entries);
  const out: PairWitnesses[] = [];
  for (const [at, { left, right }] of questions.entries()) {
    await pause();
    const pair = pairs[at];
    const [leftWords, rightWords] = wordsToAsk(pair, held.brickNames);
    const google = googleSays(held.places.get(leftWords), held.places.get(rightWords));
    const mark = Math.round(checkPair({ ...pair, google }) * 10000) / 10000;
    const town = [...new Set([...(held.brickWords.get(left.brickId) ?? []), ...(held.brickWords.get(right.brickId) ?? [])])];
    const written = (shop: SheetShop, side: CheckerSide) => ({ shop, address: sideAddresses(side).join(" ") });
    out.push({ mark, says: checkerSays(mark), google, directories: directories.rowsFor(written(left, pair.left), written(right, pair.right), town) });
  }
  return out;
}
