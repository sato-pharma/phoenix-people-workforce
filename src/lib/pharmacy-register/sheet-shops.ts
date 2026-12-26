/**
 * The pharmacy register: the distributors' customers made ready to be compared (owner, 24 Dec 2026).
 *
 * Each company's list is read once: Ibn Sina's three channels, and a distributor's tender or branch copy, file one shop
 * under one code. A warehouse, a hospital and El Qema are never a pharmacy here.
 *
 * Pure: no read and no server, React or Next import.
 */

import { readSheetAddress, readSheetName, soundOf, wordsMatch, type SheetAddress } from "@/lib/pharmacy-register/sheet-text";
import type { NamedShop } from "@/lib/pharmacy-register/match-rules";
import { classifyCustomerChannel } from "@/lib/sales/customer-channel";

/** The company whose list each distributor code is. One missing here (El Qema, the Office, a tender) is never read. */
export const REGISTER_COMPANIES = {
  DIRECTREQ: "Direct orders",
  IS: "Ibn Sina",
  PS: "Pharma Overseas",
  RM: "Ramco",
  SF: "Sofico",
  EG: "EGD",
  EP: "EPDA",
  EPPHS: "EPDA (pharmacies file)",
  MC: "MEC",
  EZB: "El Ezaby",
} as const;
export type RegisterCompany = keyof typeof REGISTER_COMPANIES;

const COMPANY_OF_CODE: Readonly<Record<string, RegisterCompany>> = {
  DIRECTREQ: "DIRECTREQ",
  PS: "PS",
  IS: "IS", "IS-S": "IS", "IS-L": "IS",
  RM: "RM",
  SF: "SF",
  EG: "EG", "EG-HOS": "EG", "EG-BR": "EG",
  EP: "EP", "EP-BK": "EP",
  "EP-PHS": "EPPHS",
  MC: "MC",
  EZB: "EZB",
};

export function registerCompanyOf(distributorCode: string | null | undefined): RegisterCompany | null {
  return COMPANY_OF_CODE[String(distributorCode ?? "").trim().toUpperCase()] ?? null;
}

/** A code without its spaces, case and leading zeros, as `pharmacyCodeKey` files it. A code of only zeros is none. */
export function registerCodeKey(customerCode: string | null | undefined): string {
  const key = String(customerCode ?? "").replace(/\s+/g, "").toLowerCase().replace(/^0+(?=.)/, "");
  return /[1-9a-z\u0600-\u06ff]/.test(key) ? key : "";
}

/** One row of a distributor's customer list, or one verified direct-order pharmacy. */
export type SheetRow = {
  distributorCode: string;
  customerCode: string;
  name: string | null;
  address: string | null;
  brickId: string;
  areaCode: string;
  regionCode: string;
};

/**
 * Where a shop stands. `seen` when a person stood there. Any other point was found by searching the map for the shop's
 * name, so two namesakes share it: it can show that two shops are far apart, never that they are one.
 */
export type MapPoint = { latitude: number; longitude: number; seen: boolean };

export type SheetShop = SheetRow &
  NamedShop & {
    /** Its place in the list, and the order ties are settled in when nothing else decides. */
    index: number;
    company: RegisterCompany;
    codeKey: string;
    /** Place words its name states, beyond the brick's own. */
    place: string[];
    addressRead: SheetAddress;
    point: MapPoint | null;
  };

export const shopKey = (company: RegisterCompany, codeKey: string) => `${company}|${codeKey}`;

/** What the comparison knows about the whole country before it looks at one brick. */
export type SheetWorld = {
  shops: SheetShop[];
  byKey: ReadonlyMap<string, SheetShop>;
  byBrick: ReadonlyMap<string, SheetShop[]>;
  /** Each brick's own place words: its name, and what its sheets write after a name. They place nothing inside it. */
  townWords: ReadonlyMap<string, ReadonlySet<string>>;
  /** Bricks outside the shop's own area that hold its name. */
  bricksElsewhere: (shop: SheetShop) => number;
  /** How many shops carry a word, by sound. */
  wordUses: (sound: string) => number;
};

/** Words as the name rules compare them. A branch's own number is set by whoever read one. */
export function named(words: readonly string[]): NamedShop {
  const sounds = words.map(soundOf);
  return { words, key: words.join(""), sound: soundOf(sounds.join("")), sortedSound: [...sounds].sort().join("|"), numbers: [] };
}

const NOT_A_TOWN: ReadonlySet<string> = new Set(["مدينه", "مركز"]);
const add = <Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};
const countUp = <Key>(map: Map<Key, number>, key: Key) => map.set(key, (map.get(key) ?? 0) + 1);

/** Called between parts of a long comparison, so a server that runs one still answers everything else. */
export type Pause = () => Promise<void>;
const noPause: Pause = async () => {};
/** Shops read between two pauses. */
const SHOPS_A_PART = 2_000;

/**
 * Every distributor row as a shop, one per company and code. A row's name and address are kept from whichever channel
 * wrote more. `brickWords` is each brick's name in words.
 */
export async function buildSheetWorld(
  rows: ReadonlyArray<SheetRow>,
  brickWords: ReadonlyMap<string, readonly string[]>,
  { pointOf = () => null, pause = noPause }: { pointOf?: (key: string) => MapPoint | null; pause?: Pause } = {},
): Promise<SheetWorld> {
  const kept = new Map<string, SheetRow & { company: RegisterCompany; codeKey: string }>();
  for (const row of rows) {
    const company = registerCompanyOf(row.distributorCode);
    const codeKey = registerCodeKey(row.customerCode);
    if (!company || !codeKey || !row.brickId) continue;
    const key = shopKey(company, codeKey);
    const held = kept.get(key);
    if (!held) kept.set(key, { ...row, company, codeKey });
    else {
      if (!held.name && row.name) held.name = row.name;
      if ((held.address ?? "").length < (row.address ?? "").length) held.address = row.address;
    }
  }

  const all: SheetShop[] = [];
  let read = 0;
  for (const [key, row] of kept) {
    if ((read += 1) % SHOPS_A_PART === 0) await pause();
    if (row.company !== "DIRECTREQ" && classifyCustomerChannel(row.name ?? "", row.codeKey, row.distributorCode) !== "pharmacy") continue;
    const written = readSheetName(row.name);
    all.push({ ...row, ...named(written.words), numbers: written.numbers, index: all.length, place: written.place, addressRead: readSheetAddress(row.address), point: pointOf(key) });
  }

  const townWords = townWordsOf(all, brickWords);
  for (const shop of all) {
    if (shop.index % SHOPS_A_PART === 0) await pause();
    takeTownOffName(shop, townWords.get(shop.brickId) ?? new Set());
  }

  const shops = all.filter((shop) => shop.key.length > 0);
  const byBrick = new Map<string, SheetShop[]>();
  const areaOfBrickByName = new Map<string, Map<string, string>>();
  const uses = new Map<string, number>();
  for (const shop of shops) {
    add(byBrick, shop.brickId, shop);
    const bricks = areaOfBrickByName.get(shop.sound) ?? new Map<string, string>();
    areaOfBrickByName.set(shop.sound, bricks.set(shop.brickId, shop.areaCode));
    for (const sound of new Set(shop.words.map(soundOf))) countUp(uses, sound);
  }
  return {
    shops,
    byKey: new Map(shops.map((shop) => [shopKey(shop.company, shop.codeKey), shop])),
    byBrick,
    townWords,
    bricksElsewhere: (shop) => [...(areaOfBrickByName.get(shop.sound) ?? [])].filter(([, area]) => area !== shop.areaCode).length,
    wordUses: (sound) => uses.get(sound) ?? 0,
  };
}

function townWordsOf(shops: ReadonlyArray<SheetShop>, brickWords: ReadonlyMap<string, readonly string[]>): Map<string, Set<string>> {
  const written = new Map<string, Map<string, number>>();
  const firstWords = new Map<string, number>();
  for (const shop of shops) {
    if (shop.words[0]) countUp(firstWords, shop.words[0]);
    const words = written.get(shop.brickId) ?? new Map<string, number>();
    for (const word of new Set(shop.place)) countUp(words, word);
    written.set(shop.brickId, words);
  }
  // Written three times after a name in one brick is a place there, unless it is a first name people carry.
  return new Map(
    [...written].map(([brickId, words]) => [
      brickId,
      new Set([
        ...(brickWords.get(brickId) ?? []).filter((word) => word.length >= 3 && !NOT_A_TOWN.has(word)),
        ...[...words].filter(([word, times]) => times >= 3 && (firstWords.get(word) ?? 0) < 40).map(([word]) => word),
      ]),
    ]),
  );
}

/** "محمد وجدي طناح" in طناح is محمد وجدي: a sheet that writes no dash leaves the place as the name's last word. */
function takeTownOffName(shop: SheetShop, town: ReadonlySet<string>) {
  const words = [...shop.words];
  const taken: string[] = [];
  const isTown = (word: string) => town.has(word) || [...town].some((other) => other.length >= 5 && soundOf(other) === soundOf(word));
  while (words.length > 1 && isTown(words[words.length - 1])) taken.unshift(words.pop() as string);
  if (taken.length === 0 || words.join("").length < 3) return;
  shop.place = [...shop.place, ...taken];
  Object.assign(shop, { ...named(words), numbers: shop.numbers });
}

/** Whether a row's name states a place that the other row, and the brick's own words, do not have. */
export function namesAnotherPlace(left: SheetShop, right: SheetShop, town: ReadonlySet<string>): boolean {
  const astray = (own: SheetShop, other: SheetShop) => {
    const stated = own.place.filter((word) => !town.has(word));
    const known = [...other.addressRead.words, ...other.place, ...other.words];
    return stated.length > 0 && !stated.some((word) => known.some((said) => wordsMatch(word, said)));
  };
  return astray(left, right) || astray(right, left);
}
