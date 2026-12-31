/**
 * The pharmacy register: the distributors' customers put together, one group to a pharmacy (owner, 24 Dec 2026).
 *
 * Two passes. First every brick by itself. Then one region at a time, for the same shop filed under two bricks: Pharma
 * Overseas writes "مصطفى سامح الشايب هورين" under بركة السبع and Ibn Sina writes it under قويسنا. That pass asks for the
 * same name AND the same address, because a region holds many shops of any name.
 *
 * 🔴 What no evidence may do:
 *   - put two codes together that carry two location codes of the Drug Authority;
 *   - put two codes of one distributor together, unless that distributor itself wrote one name at one address twice;
 *   - put two direct-order pharmacies together. Two venues are merged by a person on their own screen;
 *   - put two pharmacies that already have a Sato code together. That pair is asked about.
 *
 * Pure: no read and no server, React or Next import.
 */

import { openAddressBook, type AddressBook } from "@/lib/pharmacy-register/address-match";
import { ASK_FROM, isASlip, isOnRecord, judgePair, nameRelation, ONE_PLACE_METRES, writesTheArticle, type NameRelation, type PairEvidence } from "@/lib/pharmacy-register/match-rules";
import { namesAnotherPlace, shopKey, type MapPoint, type Pause, type SheetShop, type SheetWorld } from "@/lib/pharmacy-register/sheet-shops";
import { soundOf } from "@/lib/pharmacy-register/sheet-text";

/** Two shops tied, and why. */
export type Tie = { left: SheetShop; right: SheetShop; likelihood: number; reason: string };
export type PharmacyGroup = { shops: SheetShop[]; ties: Tie[] };

/** What Phoenix already holds about the codes, before any name is read. */
export type RecordedTies = {
  /** Tied as a fact: a stored pharmacy's codes, a pair he said is one, a distributor's own old and new code. */
  facts: ReadonlyArray<{ left: SheetShop; right: SheetShop; reason: string }>;
  /** Pairs he said are two pharmacies. */
  apart: ReadonlyArray<readonly [SheetShop, SheetShop]>;
  /** Codes one record holds together, and who made it. */
  recorded: (left: SheetShop, right: SheetShop) => PairEvidence["recorded"];
  /** The direct-order pharmacy a code is validated to. */
  venueOf: (shop: SheetShop) => string | null;
  /** The stored pharmacy a code belongs to. */
  storedOf: (shop: SheetShop) => string | null;
  /** The Drug Authority's own number for the shop. Two numbers are two shops. */
  locationCodeOf: (shop: SheetShop) => string | null;
};

export const NOTHING_RECORDED: RecordedTies = { facts: [], apart: [], recorded: () => null, venueOf: () => null, storedOf: () => null, locationCodeOf: () => null };

export function metresBetween(left: Pick<MapPoint, "latitude" | "longitude">, right: Pick<MapPoint, "latitude" | "longitude">): number {
  const radians = Math.PI / 180;
  return Math.round(6371000 * Math.hypot((right.latitude - left.latitude) * radians, (right.longitude - left.longitude) * radians * Math.cos(left.latitude * radians)));
}

/** A name held by more shops than this is compared only with those it shares a second word with. */
const COMMON_WORD = 80;
const PAIR_BASE = 10_000_000;
const pairNumber = (left: SheetShop, right: SheetShop) => (left.index < right.index ? left.index * PAIR_BASE + right.index : right.index * PAIR_BASE + left.index);

type NamedPair = { left: SheetShop; right: SheetShop; relation: NameRelation };

/** Every pair of a brick whose names could be one, found through the words and the spellings they share. */
function namedPairs(shops: ReadonlyArray<SheetShop>, uses: SheetWorld["wordUses"]): NamedPair[] {
  const bySpelling = new Map<string, SheetShop[]>();
  const byWord = new Map<string, SheetShop[]>();
  const file = (map: Map<string, SheetShop[]>, key: string, shop: SheetShop) => {
    const list = map.get(key);
    if (list) list.push(shop);
    else map.set(key, [shop]);
  };
  for (const shop of shops) {
    for (const word of new Set(shop.words.map(soundOf))) if (word.length >= 3) file(byWord, word, shop);
    file(bySpelling, shop.sound, shop);
    if (shop.sound.length >= 6) for (let at = 0; at < shop.sound.length; at += 1) file(bySpelling, shop.sound.slice(0, at) + shop.sound.slice(at + 1), shop);
  }
  const out: NamedPair[] = [];
  const seen = new Set<number>();
  const take = (list: ReadonlyArray<SheetShop>) => {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const [left, right] = [list[i], list[j]];
        if (left === right || seen.has(pairNumber(left, right))) continue;
        seen.add(pairNumber(left, right));
        const relation = nameRelation(left, right);
        if (relation && (relation !== "misspelt" || isASlip(left, right, uses))) out.push({ left, right, relation });
      }
    }
  };
  for (const list of bySpelling.values()) take(list);
  for (const list of byWord.values()) {
    if (list.length <= COMMON_WORD) {
      take(list);
      continue;
    }
    const bySecondWord = new Map<string, SheetShop[]>();
    for (const shop of list) for (const word of new Set(shop.words.map(soundOf))) if (word.length >= 3) file(bySecondWord, word, shop);
    for (const some of bySecondWord.values()) if (some.length <= COMMON_WORD) take(some);
  }
  return out;
}

const answersToTheName = (relation: NameRelation, oneWord: boolean) =>
  relation === "same" || relation === "misspelt" || relation === "reordered" || (oneWord && (relation === "inside" || relation === "one_word"));

class Pharmacies {
  private readonly parent = new Map<number, number>();
  private readonly members = new Map<number, SheetShop[]>();
  private readonly tied = new Map<number, Tie[]>();
  private readonly twiceAtOne = new Set<number>();
  private readonly keptApart = new Set<number>();

  private readonly known: RecordedTies;

  constructor(shops: ReadonlyArray<SheetShop>, known: RecordedTies) {
    this.known = known;
    for (const shop of shops) {
      this.parent.set(shop.index, shop.index);
      this.members.set(shop.index, [shop]);
    }
    for (const [left, right] of known.apart) this.keepApart(left, right);
  }

  rootOf(shop: SheetShop): number {
    let at = shop.index;
    while (this.parent.get(at) !== at) at = this.parent.get(at) as number;
    this.parent.set(shop.index, at);
    return at;
  }
  groupOf(shop: SheetShop): SheetShop[] {
    return this.members.get(this.rootOf(shop)) ?? [];
  }
  areOne(left: SheetShop, right: SheetShop): boolean {
    return this.rootOf(left) === this.rootOf(right);
  }
  keepApart(left: SheetShop, right: SheetShop) {
    this.keptApart.add(pairNumber(left, right));
  }
  /** Before a brick is compared, only his own answers are kept apart. */
  saidToBeTwo(left: SheetShop, right: SheetShop): boolean {
    return this.groupOf(left).some((own) => this.groupOf(right).some((other) => this.keptApart.has(pairNumber(own, other))));
  }
  allowTwice(left: SheetShop, right: SheetShop) {
    this.twiceAtOne.add(pairNumber(left, right));
  }

  /** Why two groups may not be one, whatever the evidence; null when they may. */
  refusal(left: SheetShop, right: SheetShop): "two_shops" | "two_venues" | "two_records" | null {
    let records = false;
    for (const own of this.groupOf(left)) {
      for (const other of this.groupOf(right)) {
        const pair = pairNumber(own, other);
        if (own.company === other.company && own.company !== "DIRECTREQ" && !this.twiceAtOne.has(pair)) return "two_shops";
        if (this.keptApart.has(pair)) return "two_shops";
        if (own.numbers.length > 0 && other.numbers.length > 0 && own.numbers.join() !== other.numbers.join()) return "two_shops";
        const [place, otherPlace] = [this.known.locationCodeOf(own), this.known.locationCodeOf(other)];
        if (place && otherPlace && place !== otherPlace) return "two_shops";
        const [venue, otherVenue] = [this.venueOf(own), this.venueOf(other)];
        if (venue && otherVenue && venue !== otherVenue) return "two_venues";
        const [record, otherRecord] = [this.known.storedOf(own), this.known.storedOf(other)];
        if (record && otherRecord && record !== otherRecord) records = true;
      }
    }
    return records ? "two_records" : null;
  }
  private venueOf(shop: SheetShop): string | null {
    return shop.company === "DIRECTREQ" ? shop.codeKey : this.known.venueOf(shop);
  }

  join(tie: Tie, { asFact = false }: { asFact?: boolean } = {}): boolean {
    const [left, right] = [this.rootOf(tie.left), this.rootOf(tie.right)];
    if (left === right) {
      this.tied.get(left)?.push(tie);
      return true;
    }
    if (!asFact && this.refusal(tie.left, tie.right)) return false;
    const [mine, theirs] = [this.members.get(left) ?? [], this.members.get(right) ?? []];
    // A chain of near names ends at two people: every row of the new group must answer to every other. A row that does not
    // carry the name of its own pharmacy is there by a person's word or a record, never by its name, so it is not asked.
    const named = (rows: ReadonlyArray<SheetShop>, end: SheetShop) => rows.filter((row) => row === end || nameRelation(row, end) !== null);
    if (!asFact && named(mine, tie.left).some((own) => named(theirs, tie.right).some((other) => nameRelation(own, other) === null))) return false;
    this.parent.set(right, left);
    this.members.set(left, [...mine, ...theirs]);
    this.tied.set(left, [...(this.tied.get(left) ?? []), ...(this.tied.get(right) ?? []), tie]);
    this.members.delete(right);
    this.tied.delete(right);
    return true;
  }

  groups(): PharmacyGroup[] {
    return [...this.members].map(([root, shops]) => ({ shops, ties: this.tied.get(root) ?? [] }));
  }
}

const byStrength = (left: Tie, right: Tie) => right.likelihood - left.likelihood || left.left.index - right.left.index || left.right.index - right.right.index;

/** One brick: its shops tied where it is certain, and the pairs worth asking about. */
function settleBrick(shops: ReadonlyArray<SheetShop>, book: AddressBook, town: ReadonlySet<string>, world: SheetWorld, known: RecordedTies, pharmacies: Pharmacies): Tie[] {
  const pairs = namedPairs(shops, world.wordUses);
  const namesakes = new Map<number, Array<{ shop: SheetShop; relation: NameRelation }>>();
  for (const { left, right, relation } of pairs) {
    namesakes.set(left.index, [...(namesakes.get(left.index) ?? []), { shop: right, relation }]);
    namesakes.set(right.index, [...(namesakes.get(right.index) ?? []), { shop: left, relation }]);
  }
  const evidence = pairs.map(({ left, right, relation }) => {
    const shorter = left.words.length <= right.words.length ? left : right;
    const eitherMayBeRare = relation === "same" || relation === "inside" || relation === "one_word";
    const [leftArticle, rightArticle] = relation === "one_word" ? [writesTheArticle(left.name ?? "", left.words[0]), writesTheArticle(right.name ?? "", right.words[0])] : [null, null];
    return {
      left,
      right,
      relation,
      oneWord: Math.min(left.words.length, right.words.length) === 1,
      fullName: Math.min(left.words.length, right.words.length) >= 3,
      bricksElsewhere: eitherMayBeRare ? world.bricksElsewhere(shorter) : Math.max(world.bricksElsewhere(left), world.bricksElsewhere(right)),
      ...book.compare(left, right),
      sameVillage: book.sameVillage(left, right),
      namesAnotherPlace: namesAnotherPlace(left, right, town),
      articleDiffers: leftArticle !== null && rightArticle !== null && leftArticle !== rightArticle,
      recorded: known.recorded(left, right),
      metresApart: left.point && right.point ? metresBetween(left.point, right.point) : null,
      bothSeen: Boolean(left.point?.seen && right.point?.seen),
    };
  });

  for (const pair of evidence) {
    if (pair.metresApart !== null && pair.metresApart > ONE_PLACE_METRES && !isOnRecord(pair.recorded)) pharmacies.keepApart(pair.left, pair.right);
  }
  for (const pair of evidence) {
    if (pair.left.company !== pair.right.company || pair.left.company === "DIRECTREQ" || pair.relation !== "same" || pair.address !== "same" || pair.houseNumbers < 0 || pair.namesAnotherPlace) continue;
    if (pair.metresApart !== null && pair.metresApart > ONE_PLACE_METRES) continue;
    pharmacies.allowTwice(pair.left, pair.right);
    pharmacies.join({ left: pair.left, right: pair.right, likelihood: 0.995, reason: "registered twice at one distributor" });
  }

  const onlyOneOfTheName = ({ left, right, oneWord }: (typeof evidence)[number]) =>
    [left, right].every((own) =>
      (namesakes.get(own.index) ?? []).every(
        ({ shop, relation }) =>
          shop === left || shop === right || (shop.company !== left.company && shop.company !== right.company) || !answersToTheName(relation, oneWord) || pharmacies.areOne(shop, left) || pharmacies.areOne(shop, right),
      ),
    );
  const open = () =>
    evidence
      .filter((pair) => pair.left.company !== pair.right.company && !pharmacies.areOne(pair.left, pair.right))
      .map((pair) => ({ left: pair.left, right: pair.right, ...judgePair({ ...pair, onlyOneOfTheName: onlyOneOfTheName(pair) }) }));

  // A tie made leaves fewer shops of a name, which can make the next one certain.
  for (let round = 0; round < 3; round += 1) {
    let made = 0;
    for (const tie of open().filter((pair) => pair.certain).sort(byStrength)) {
      if (!pharmacies.areOne(tie.left, tie.right) && pharmacies.join(tie)) made += 1;
    }
    if (made === 0) break;
  }
  return open().filter((pair) => pair.likelihood >= ASK_FROM);
}

/** The same shop under two bricks of one region: the same name and the same address, and no nearer shop of that name. */
function settleRegion(shops: ReadonlyArray<SheetShop>, brickNames: ReadonlySet<string>, world: SheetWorld, known: RecordedTies, pharmacies: Pharmacies): Tie[] {
  const strict = openAddressBook(shops, brickNames);
  const wide = openAddressBook(shops, new Set());
  const byName = new Map<string, SheetShop[]>();
  for (const shop of shops) byName.set(shop.sound, [...(byName.get(shop.sound) ?? []), shop]);
  const nearerNamesake = (own: SheetShop, other: SheetShop) =>
    (byName.get(own.sound) ?? []).some((shop) => shop.brickId === own.brickId && shop.company === other.company && !pharmacies.areOne(shop, own) && !pharmacies.areOne(shop, other));

  const ties: Tie[] = [];
  const asked: Tie[] = [];
  for (const namesakes of byName.values()) {
    for (let i = 0; i < namesakes.length; i += 1) {
      for (let j = i + 1; j < namesakes.length; j += 1) {
        const [left, right] = [namesakes[i], namesakes[j]];
        if (left.brickId === right.brickId || left.company === right.company || nameRelation(left, right) !== "same") continue;
        const metres = left.point && right.point ? metresBetween(left.point, right.point) : null;
        const recorded = known.recorded(left, right);
        if (metres !== null && metres > ONE_PLACE_METRES && !isOnRecord(recorded)) {
          pharmacies.keepApart(left, right);
          continue;
        }
        if (isOnRecord(recorded)) {
          ties.push({ left, right, likelihood: 0.999, reason: `same name, ${recorded === "person" ? "recorded by a person" : "one Drug Authority location code"}, two bricks` });
          continue;
        }
        if (nearerNamesake(left, right) || nearerNamesake(right, left)) continue;
        const oneArea = left.areaCode === right.areaCode;
        const elsewhere = Math.max(0, world.bricksElsewhere(left) - (oneArea ? 0 : 1));
        const fullName = left.words.length >= 2;
        const told = strict.compare(left, right);
        const verdict = told.address === "same" ? told : elsewhere <= 1 && fullName ? wide.compare(left, right) : told;
        const oneAddress = verdict.address === "same" && verdict.houseNumbers >= 0;
        const oneHouse = oneAddress && verdict.houseNumbers === 1;
        const certain = fullName ? (oneArea ? oneHouse || (oneAddress && elsewhere <= 15) : (oneAddress && elsewhere <= 3) || (oneHouse && elsewhere <= 15)) : oneArea && oneHouse;
        if (certain) ties.push({ left, right, likelihood: oneHouse ? 0.998 : 0.995, reason: "same name, same address, two bricks" });
        else if (fullName && elsewhere <= 1 && oneArea && verdict.houseNumbers >= 0) asked.push({ left, right, likelihood: verdict.address === "different" ? 0.75 : 0.9, reason: `same name, ${verdict.address === "none" ? "no address to compare" : verdict.address === "partly" ? "address partly agrees" : "addresses differ"}, two bricks` });
      }
    }
  }
  for (const tie of ties.sort(byStrength)) if (!pharmacies.join(tie)) asked.push(tie);
  return asked;
}

/** A question's two sides in the order its row keeps them, so what is said of the left is said of the left one. */
function inKeyOrder(tie: Tie): Tie {
  const [left, right] = [tie.left, tie.right].sort((one, other) => shopKey(one.company, one.codeKey).localeCompare(shopKey(other.company, other.codeKey)));
  return { ...tie, left, right };
}

/** The whole country: a group for every shop, tied or alone, and the pairs only a person can settle. */
export async function groupPharmacies(
  world: SheetWorld,
  brickWords: ReadonlyMap<string, readonly string[]>,
  known: RecordedTies = NOTHING_RECORDED,
  pause: Pause = async () => {},
): Promise<{ groups: PharmacyGroup[]; questions: Tie[] }> {
  const pharmacies = new Pharmacies(world.shops, known);
  const asked: Tie[] = [];
  for (const { left, right, reason } of known.facts) {
    // What he said are two pharmacies stay two, whatever a list or an older tie says.
    if (pharmacies.saidToBeTwo(left, right)) continue;
    pharmacies.allowTwice(left, right);
    const [record, otherRecord] = [known.storedOf(left), known.storedOf(right)];
    if (record && otherRecord && record !== otherRecord) asked.push({ left, right, likelihood: 0.99, reason });
    else pharmacies.join({ left, right, likelihood: 1, reason }, { asFact: true });
  }

  for (const [brickId, shops] of world.byBrick) {
    await pause();
    const town = world.townWords.get(brickId) ?? new Set<string>();
    asked.push(...settleBrick(shops, openAddressBook(shops, town), town, world, known, pharmacies));
  }
  const byRegion = new Map<string, SheetShop[]>();
  for (const shop of world.shops) byRegion.set(shop.regionCode, [...(byRegion.get(shop.regionCode) ?? []), shop]);
  for (const shops of byRegion.values()) {
    await pause();
    const names = new Set([...new Set(shops.map((shop) => shop.brickId))].flatMap((brickId) => brickWords.get(brickId) ?? []));
    asked.push(...settleRegion(shops, names, world, known, pharmacies));
  }

  // One question to a pair of pharmacies: the likeliest of their rows, and none the rules have already answered.
  const best = new Map<string, Tie>();
  for (const tie of asked) {
    const refusal = pharmacies.areOne(tie.left, tie.right) ? "two_shops" : pharmacies.refusal(tie.left, tie.right);
    if (refusal === "two_shops" || refusal === "two_venues") continue;
    const roots = [pharmacies.rootOf(tie.left), pharmacies.rootOf(tie.right)].sort((left, right) => left - right).join("|");
    const held = best.get(roots);
    if (!held || held.likelihood < tie.likelihood) best.set(roots, tie);
  }
  return { groups: pharmacies.groups(), questions: [...best.values()].sort(byStrength).map(inKeyOrder) };
}
