/**
 * The pharmacy register: six public lists of pharmacies, read so that a pair can be laid beside them (owner, 26 Dec 2026).
 *
 * A distributor's list may write no address, or half of one. A medical network or a syndicate writes the same pharmacy in
 * its own way, with its street and its town, so its row can say which of two readings is right.
 *
 * 🔴 A row is shown beside the pair and decides nothing: "صيدلية الشفاء" of a town may be a third shop.
 *
 * Pure: no read and no server, React or Next import.
 */

import { nameRelation, type NamedShop } from "@/lib/pharmacy-register/match-rules";
import { named } from "@/lib/pharmacy-register/sheet-shops";
import { addressPieces, readSheetName, sheetWords, soundOf } from "@/lib/pharmacy-register/sheet-text";

export type DirectorySource = "help_at_care" | "banque_misr" | "eds" | "commerce_syndicate" | "inaya" | "medmisr";
export type DirectoryEntry = { name: string; place: string; address: string };

/** `pages` are read again by the nightly run; a list without them is a PDF, read by `scripts/pharmacy-register/`. */
export const DIRECTORIES: Readonly<Record<DirectorySource, { title: string; pages: readonly string[] }>> = {
  help_at_care: { title: "Help at Care", pages: ["https://helpatcare.com/all-pharmacies?page=1&limit=3000", "https://helpatcare.com/all-pharmacies?page=2&limit=3000"] },
  banque_misr: { title: "Banque Misr Family Care", pages: ["https://www.banquemisr.com/ar-EG/Home/Pages/BM-Family-Care/pharmacies-regions"] },
  medmisr: { title: "MedMisr", pages: ["https://www.medmisr.com/Arabic-Website/Pharmacies_Ar.html"] },
  inaya: { title: "Inaya Egypt", pages: ["http://www.inayaegypt.com/dc.htm"] },
  eds: { title: "Applied arts designers' syndicate guide (EDS, 2017)", pages: [] },
  commerce_syndicate: { title: "Cairo commerce syndicate guide", pages: [] },
};
export const DIRECTORY_SOURCES = Object.keys(DIRECTORIES) as DirectorySource[];
/** A list is read again after this many days. */
export const DIRECTORY_DAYS = 30;
/** Below this share of the rows held, a page has changed its shape or was cut, and what is held stays. */
export const DIRECTORY_FEWEST_SHARE = 0.6;

// ── Reading the pages ──────────────────────────────────────────────────────────────────────────────────────────────

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** What a cell says, without its markup. */
export function cellText(markup: string): string {
  return markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (!code.startsWith("#")) return ENTITIES[code.toLowerCase()] ?? whole;
      const point = code[1].toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return point > 31 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}
const rowsOf = (markup: string): string[][] => [...markup.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)].map(([row]) => [...row.matchAll(/<td[\s>][\s\S]*?<\/td>/gi)].map(([cell]) => cellText(cell)));
/** A cell of phone numbers, whatever two letters stand among them. None is kept. */
const isPhone = (text: string) => (text.match(/\d/g) ?? []).length >= 5 && (text.match(/\p{L}/gu) ?? []).length <= 4;
const inOne = (parts: ReadonlyArray<string>) => [...new Set(parts.filter(Boolean))].join(" - ");

/** Help at Care: a name and an address to a row. Its first rows are the site's own trials. */
const readHelpAtCare = (page: string): DirectoryEntry[] =>
  rowsOf(page).flatMap(([name = "", address = ""]) => (/demo|validation|helpat/i.test(`${name} ${address}`) ? [] : [{ name, place: "", address }]));

/** Banque Misr: a table to a governorate, under its name. Greater Cairo's table names each row's governorate itself. */
function readBanqueMisr(page: string): DirectoryEntry[] {
  const out: DirectoryEntry[] = [];
  let governorate = "";
  for (const [part, heading] of page.matchAll(/<h\d[^>]*>([\s\S]*?)<\/h\d>|<table[\s\S]*?<\/table>/gi)) {
    if (heading !== undefined) {
      governorate = cellText(heading);
      continue;
    }
    for (const row of rowsOf(part)) {
      const [name = "", ...where] = row.filter((cell) => cell && !isPhone(cell) && !/^\d+$/.test(cell));
      if (/^أ?ا?سم الصيدلي/.test(name) || name === "مسلسل") continue;
      out.push({ name, place: inOne([...where.reverse(), governorate]), address: "" });
    }
  }
  return out;
}

/** MedMisr: phone, address, district, area, governorate, two columns of kind, name. */
const readMedMisr = (page: string): DirectoryEntry[] =>
  rowsOf(page).flatMap((row) => {
    const [, address = "", district = "", area = "", governorate = "", , , name = ""] = row.slice(row.length - 8);
    return row.length < 8 || /مقدم الخدمة/.test(name) ? [] : [{ name, place: inOne([district, area, governorate]), address }];
  });

/** Inaya: every kind of provider in one table to a kind, a name and an address to a row. */
const readInaya = (page: string): DirectoryEntry[] => rowsOf(page).flatMap(([name = "", address = ""]) => (/^صيدلي/.test(name) && address.length > 5 ? [{ name, place: "", address }] : []));

const READERS: Partial<Record<DirectorySource, (page: string) => DirectoryEntry[]>> = { help_at_care: readHelpAtCare, banque_misr: readBanqueMisr, medmisr: readMedMisr, inaya: readInaya };

/** A text without the phone numbers written in it. */
const noPhones = (text: string) => text.replace(/\+?[\d٠-٩]{7,}/g, " ").replace(/\s+/g, " ").trim();

/** Rows worth keeping, each once: a name that names a shop, and somewhere it stands. */
export function keepEntries(entries: ReadonlyArray<DirectoryEntry>): DirectoryEntry[] {
  const kept = new Map<string, DirectoryEntry>();
  for (const { name, place, address } of entries) {
    const entry = { name: noPhones(name).slice(0, 200), place: noPhones(place).slice(0, 200), address: noPhones(address).slice(0, 400) };
    if (readSheetName(entry.name).words.length > 0 && `${entry.place}${entry.address}`.length >= 3) kept.set(`${entry.name}|${entry.place}|${entry.address}`, entry);
  }
  return [...kept.values()];
}
export const readDirectory = (source: DirectorySource, pages: ReadonlyArray<string>): DirectoryEntry[] => keepEntries(pages.flatMap((page) => READERS[source]?.(page) ?? []));

// ── Laying a row beside a pair ───────────────────────────────────────────────────────────────────────────────────────

export type DirectoryWitness = DirectoryEntry & {
  source: DirectorySource;
  /** The sides whose address its own address is like. */
  like: Array<"left" | "right">;
};
export type WitnessSide = { shop: NamedShop; address: string };

/** The most rows shown for one pair. */
export const MOST_DIRECTORY_ROWS = 3;
const SAYS_NO_TOWN: ReadonlySet<string> = new Set("مدينه مركز جديده جديد محافظه منطقه شارع".split(" ").map(soundOf));
const ANSWERS: ReadonlySet<string> = new Set(["same", "misspelt", "inside", "reordered"]);

/** Whether two addresses are written of one place: most of the shorter one's text is in the other. */
function addressesAlike(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size === 0 || right.size === 0) return false;
  const shared = [...left].filter((piece) => right.has(piece)).length;
  return shared >= 6 && shared / Math.min(left.size, right.size) >= 0.5;
}

export type OpenDirectories = {
  /** `town` is the brick's name in words. */
  rowsFor: (left: WitnessSide, right: WitnessSide, town: readonly string[]) => DirectoryWitness[];
};

export function openDirectories(entries: ReadonlyArray<DirectoryEntry & { source: DirectorySource }>): OpenDirectories {
  const byWord = new Map<string, number[]>();
  const read = entries.map((entry, at) => {
    const written = readSheetName(entry.name);
    const shop = { ...named(written.words), numbers: written.numbers };
    for (const word of new Set(shop.words.map(soundOf))) byWord.set(word, [...(byWord.get(word) ?? []), at]);
    const where = new Set([...sheetWords(`${entry.place} ${entry.address}`), ...written.place].map(soundOf));
    return { entry, shop, where, address: addressPieces(entry.address, new Set()) };
  });

  return {
    rowsFor(left, right, town) {
      const places = town.map(soundOf).filter((word) => word.length >= 3 && !SAYS_NO_TOWN.has(word));
      const candidates = new Set([...left.shop.words, ...right.shop.words].flatMap((word) => byWord.get(soundOf(word)) ?? []));
      const out: DirectoryWitness[] = [];
      for (const at of candidates) {
        const { entry, shop, where, address } = read[at];
        const [toLeft, toRight] = [nameRelation(shop, left.shop), nameRelation(shop, right.shop)];
        if (!toLeft || !toRight || toLeft === "family_name" || toRight === "family_name" || !(ANSWERS.has(toLeft) || ANSWERS.has(toRight))) continue;
        const like: DirectoryWitness["like"] = [];
        if (addressesAlike(address, addressPieces(left.address, new Set()))) like.push("left");
        if (addressesAlike(address, addressPieces(right.address, new Set()))) like.push("right");
        if (like.length === 0 && !places.some((word) => where.has(word))) continue;
        out.push({ ...entry, like });
      }
      return out.sort((one, other) => other.like.length - one.like.length || DIRECTORY_SOURCES.indexOf(one.source) - DIRECTORY_SOURCES.indexOf(other.source)).slice(0, MOST_DIRECTORY_ROWS);
    },
  };
}
