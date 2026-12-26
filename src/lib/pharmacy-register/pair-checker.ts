/**
 * The pharmacy register: a second look at the pairs the rules cannot settle (owner, 26 Dec 2026).
 *
 * On that day all 10,024 waiting pairs were read one by one. This checker learned from those readings: it takes the same
 * things a reader looks at and gives the chance the reading would end in "one pharmacy". It sorts the pairs that wait, and
 * a night links those from `CHECKER_SAYS_ONE_FROM` (the Super Admin, the same day: "Yes, link them"). 🔴 Never a pair a
 * person read and left open: both its wrong marks of 454 stood among those.
 *
 * Judged on bricks it had not learned from; the shares are beside `CHECKER_SAYS_ONE_FROM`. The trees are in
 * `pair-checker-model.json`, made by `scripts/pharmacy-register/train-pair-checker.py` (docs/pharmacy-register-witnesses.md).
 *
 * Pure: no read and no server, React or Next import.
 */

import { addressPieces, foldSheetText, readSheetAddress, sheetWords, soundOf } from "@/lib/pharmacy-register/sheet-text";
import model from "@/lib/pharmacy-register/pair-checker-model.json";

export type CheckerSide = {
  name: string;
  /** Its own address as its list writes it; empty when it writes none. */
  address: string;
  /** Those of the codes already tied to it. */
  otherAddresses: readonly string[];
  brickId: string;
  /** Codes already tied to it. */
  tied: number;
};
export type CheckerPair = {
  likelihood: number;
  reason: string;
  /** Bricks of other areas that hold the name. */
  bricksElsewhere: number;
  left: CheckerSide;
  right: CheckerSide;
  /** Other shops of that name in the brick, at either distributor. */
  rivals: ReadonlyArray<{ name: string; address: string }>;
  /** What Google makes of the two addresses; null when it was not asked or does not know one of them. */
  google: GoogleSays | null;
};

/** What Google was asked: `same`, one first place for both addresses; `near`, another place in common; `apart`, none. */
export type GoogleSays = "same" | "near" | "apart";
const GOOGLE: Readonly<Record<GoogleSays, number>> = { apart: 0, near: 1, same: 2 };

/** Every address written for a side, its own first and the others in one order whatever order they were read in. */
export const sideAddresses = ({ address, otherAddresses }: Pick<CheckerSide, "address" | "otherAddresses">): string[] => [address, ...[...otherAddresses].sort()].filter((written) => written.trim() !== "");

const NOTHING: ReadonlySet<string> = new Set();
const NEW_SHOP = /جديد|حديث|كبر|\(\s*ج\s*\)|(^|[\s\-–])ج(?=[\s\-–]|$)/;
const ADDRESS_SAYS_NOTHING = new Set("ش شارع من م قريه مركز بجوار امام طريق ملك بم مدينه".split(" "));

const pieces = (text: string): Set<string> => {
  const sound = ` ${sheetWords(text).map(soundOf).join("")} `;
  const out = new Set<string>();
  for (let at = 0; at + 3 <= sound.length; at += 1) out.add(sound.slice(at, at + 3));
  return out;
};
const wordsOf = (text: string) => new Set(sheetWords(text).filter((word) => !ADDRESS_SAYS_NOTHING.has(word)));
const both = (left: ReadonlySet<string>, right: ReadonlySet<string>) => {
  let count = 0;
  for (const own of left) if (right.has(own)) count += 1;
  return count;
};
/** The share of everything the two hold that both hold. */
const alike = (left: ReadonlySet<string>, right: ReadonlySet<string>) => {
  const shared = both(left, right);
  const all = left.size + right.size - shared;
  return all === 0 ? 0 : shared / all;
};
/** The share of the shorter one that the longer one holds: a sheet cuts an address short. -1 when one says nothing. */
const within = (left: ReadonlySet<string>, right: ReadonlySet<string>) => (left.size === 0 || right.size === 0 ? -1 : both(left, right) / Math.min(left.size, right.size));

/** What a reader looks at, in the order the trees read it. */
export function pairFeatures(pair: CheckerPair): number[] {
  const { left, right, rivals, reason } = pair;
  const [leftAddress, rightAddress] = [sideAddresses(left).join(" "), sideAddresses(right).join(" ")];
  const [leftRead, rightRead] = [readSheetAddress(leftAddress), readSheetAddress(rightAddress)];
  const [leftNumbers, rightNumbers] = [new Set(leftRead.numbers), new Set(rightRead.numbers)];
  const [leftWords, rightWords] = [new Set(leftRead.words), new Set(rightRead.words)];
  const [leftName, rightName] = [new Set(sheetWords(left.name)), new Set(sheetWords(right.name))];
  const [leftSound, rightSound] = [pieces(left.name), pieces(right.name)];
  const [leftStreet, rightStreet] = [addressPieces(leftAddress, NOTHING), addressPieces(rightAddress, NOTHING)];
  const [leftAll, rightAll] = [pieces(`${left.name} ${leftAddress}`), pieces(`${right.name} ${rightAddress}`)];
  const nearestRival = rivals.reduce((most, rival) => {
    const said = pieces(`${rival.name} ${rival.address}`);
    return Math.max(most, within(leftAll, said), within(rightAll, said));
  }, -1);
  const isNew = (name: string) => NEW_SHOP.test(foldSheetText(name));
  return [
    pair.likelihood,
    pair.bricksElsewhere,
    rivals.length,
    nearestRival,
    alike(leftSound, rightSound),
    within(leftSound, rightSound),
    Math.min(leftName.size, rightName.size),
    both(leftName, rightName),
    within(leftName, rightName),
    alike(leftStreet, rightStreet),
    within(leftStreet, rightStreet),
    both(leftWords, rightWords),
    within(leftWords, rightWords),
    both(leftNumbers, rightNumbers),
    leftNumbers.size,
    rightNumbers.size,
    Math.min(leftAddress.length, rightAddress.length),
    Math.max(leftAddress.length, rightAddress.length),
    alike(leftAll, rightAll),
    within(wordsOf(`${left.name} ${leftAddress}`), wordsOf(`${right.name} ${rightAddress}`)),
    isNew(left.name) === isNew(right.name) ? 0 : 1,
    left.brickId === right.brickId ? 0 : 1,
    left.tied + right.tied,
    /same address/.test(reason) ? 1 : 0,
    /no address/.test(reason) ? 1 : 0,
    /differ/.test(reason) ? 1 : 0,
    pair.google ? GOOGLE[pair.google] : -1,
  ];
}

/** One tree, a row to a node: [feature, limit, node when at or under it, node when over it], or [-1, value] at its end. */
type Tree = ReadonlyArray<readonly number[]>;
type Model = { start: number; trees: ReadonlyArray<Tree> };

export function readTrees({ start, trees }: Model, features: readonly number[]): number {
  let total = start;
  for (const tree of trees) {
    let node = tree[0];
    while (node[0] >= 0) node = tree[features[node[0]] <= node[1] ? node[2] : node[3]];
    total += node[1];
  }
  return 1 / (1 + Math.exp(-total));
}

/** The chance, 0 to 1, that reading this pair ends in "one pharmacy". */
export const checkPair = (pair: CheckerPair): number => readTrees(model as unknown as Model, pairFeatures(pair));

/**
 * From 0.97 the reading agreed 99.6% of the time (454 pairs) and to 0.10 95.0% (2,378), on bricks the trees had not seen
 * (26 Dec 2026).
 */
export type CheckerSays = "one" | "unclear" | "not_proven";
export const CHECKER_SAYS_ONE_FROM = 0.97;
export const CHECKER_SAYS_NOT_PROVEN_TO = 0.1;

export function checkerSays(mark: number): CheckerSays {
  if (mark >= CHECKER_SAYS_ONE_FROM) return "one";
  return mark <= CHECKER_SAYS_NOT_PROVEN_TO ? "not_proven" : "unclear";
}
