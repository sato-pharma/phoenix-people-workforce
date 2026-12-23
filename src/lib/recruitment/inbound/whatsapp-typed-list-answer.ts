// Recruitment / ATS — a list question answered in words instead of a tap. Pure.
//
// Applicants type "Mansoura", "3 years", "23" or "Cairo" under a list, and got silence: only the role list
// understood words. This reads the words against the rows exactly as they were sent and returns the row they
// name, which is then handled as the tap it stands for.
//
// 🔴 ONE PLAIN READING OR NONE. An answer taken wrongly is kept on their record and can turn them away; an
// answer not taken costs one more look at the list. So every word has to be accounted for ("not Cairo" is not
// Cairo), two rows named is no answer, and a number on the edge of two bands is no answer.

import { containsArabic, normalizeArabic, placeAliases } from "@/lib/geo/egypt-locations";
import {
  candidateRegionForGovernorate,
  foreignCountryForGovernorate,
} from "@/lib/recruitment/candidate-region";
import {
  classifyRowId,
  TYPED_ROLE_ANSWER_MAX_CHARS,
  TYPED_ROLE_ANSWER_MAX_WORDS,
  type CandidateBackgroundCode,
  type ClassifyMenu,
  type ClassifyRow,
} from "@/lib/recruitment/inbound/whatsapp-classify-menus";

const wordSet = (words: string): ReadonlySet<string> => new Set(words.split(" "));

/** Lower case, one spelling, digits as digits, a space between a word and its number ("Sohag1", "9years"). */
export function foldTyped(raw: string): string {
  // Arabic digits first: the Arabic spelling rules drop them.
  return normalizeArabic(raw.toLowerCase().replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15)))
    .normalize("NFKD")
    .replace(/[̀-ͯ'’`]/g, "")
    .replace(/(\d)[.,٫](\d{1,2})(?!\d)/g, "$1.$2")
    // "1,200" and "1.200" are the same thousand.
    .replace(/(?<=\d)[.,٬](?=\d{3}(?!\d))/g, "")
    .replace(/[^\p{L}\p{N}.]+|\.(?!\d)|(?<!\d)\./gu, " ")
    .replace(/(\p{L})(\d)|(\d)(\p{L})/gu, "$1$3 $2$4")
    .replace(/\bcentre\b/g, "center")
    .replace(/\s+/g, " ")
    // 6th of October, the city: a number that counts nothing.
    .replace(/(^| )(?:6|sixth)(?: th)?(?: of)? (?=october\b)/g, "$1")
    .trim();
}

// ── Words that say nothing about which row ───────────────────────────────────────────────────────

const PLACE_FILLERS = wordSet(
  "in at or and i am im from live living to work would like want prefer please region area governorate city the el al sir dr "
    + "في من او و محافظه منطقه مدينه انا ساكن عايز عاوز اشتغل يا فندم دكتور",
);
const REGION_FILLERS = wordSet("east west north south center all whole egypt شرق غرب شمال جنوب وسط كل مصر");
const DEGREE_FILLERS = wordSet(
  "i graduated in from the of at am a faculty college school bachelor bachelors degree graduate university "
    + "cairo ain shams alexandria alex helwan mansoura tanta zagazig assiut minia minya beni suef sohag fayoum benha azhar al el kafr sheikh "
    + "october 6 misr msa mti modern future british german egyptian russian new giza delta sinai badr nahda "
    + "انا خريج خريجه كليه جامعه بكالوريوس القاهره عين شمس الاسكندريه حلوان المنصوره طنطا الزقازيق اسيوط المنيا الازهر",
);
/** "I am", "Dr": what comes next is a name, unless one of the words below leads to a place. */
const INTRODUCES = wordSet("i am im dr انا دكتور");
const LEADS_TO_A_PLACE = wordSet(
  "in at from live living to work would want like prefer region area governorate city في من ساكن عايز عاوز اشتغل محافظه منطقه مدينه",
);
const NUMBER_FILLERS = wordSet("i have of experience about around old age am im my is خبره عندي حوالي عمري");
const YEAR = wordSet("year years yr yrs سنه سنين سنوات عام اعوام");
const MONTH = wordSet("month months شهر شهور اشهر");

const DEGREES: ReadonlyArray<readonly [CandidateBackgroundCode, readonly string[]]> = [
  ["pharmacy", ["pharmacy", "pharmacist", "pharm d", "pharma d", "pharmaceutical sciences", "صيدله", "صيدلي", "صيدلانيه", "الصيدله"]],
  ["science", ["science", "sciences", "علوم", "العلوم"]],
  ["vet", ["veterinary medicine", "veterinary", "veterinarian", "vet", "طب بيطري", "الطب البيطري", "بيطري"]],
  ["medicine", ["human medicine", "medicine", "طب بشري", "الطب البشري", "الطب", "طب"]],
  ["dentistry", ["oral and dental medicine", "dental medicine", "dentistry", "dentist", "dental", "طب اسنان", "طب الاسنان", "اسنان"]],
];

const YES = wordSet("yes yeah yep نعم ايوه ايوا اه");
const NO = wordSet("no nope لا لاء");
const NUMBER_WORDS = new Map(
  ("one 1 two 2 three 3 four 4 five 5 six 6 seven 7 eight 8 nine 9 ten 10 "
    + "واحد 1 اتنين 2 تلات 3 ثلاث 3 اربع 4 خمس 5 ست 6 سبع 7 تمان 8 ثمان 8 تسع 9 عشر 10")
    .split(" ")
    .flatMap((word, index, all) => (index % 2 === 0 ? [[word, Number(all[index + 1])] as const] : [])),
);

// ── Reading a phrase book: every word is a known name or says nothing ─────────────────────────────

type PhraseBook = Map<string, Set<string>>;
const LONGEST_NAME = 6;

const inBoth = (before: ReadonlySet<string> | null, named: ReadonlySet<string>): ReadonlySet<string> =>
  before ? new Set([...named].filter((row) => before.has(row))) : named;

/** The one row every name in the text belongs to. Null with a word left over, no name, or two rows. */
function theOneNamed(typed: string, book: PhraseBook, fillers: ReadonlySet<string>[]): string | null {
  const words = typed.split(" ");
  let rows: ReadonlySet<string> | null = null;
  for (let at = 0; at < words.length; ) {
    let taken = 0;
    for (let length = Math.min(LONGEST_NAME, words.length - at); length > 0 && !taken; length -= 1) {
      const named = book.get(words.slice(at, at + length).join(" "));
      if (!named) continue;
      rows = inBoth(rows, named);
      taken = length;
    }
    if (!taken && !fillers.some((set) => set.has(words[at]))) return null;
    at += taken || 1;
  }
  return rows?.size === 1 ? [...rows][0] : null;
}

const withoutArticle = (name: string) => name.replace(/^(el|al) /, "").replace(/^ال(?=\p{L}{3})/u, "");

/**
 * The names a row carries: its title, the parts of it, and the places its description lists. Any other description is a
 * sentence, and half of one ("Yes, I hired" of "I trained, I hired") names nothing.
 */
function namesOf(row: ClassifyRow, ofPlaces: boolean): string[] {
  const description = row.description ?? "";
  const pieces = [row.title, ...row.title.split(/ - |[/()-]/), description, ...(ofPlaces ? description.split(/ - |[·,()]/) : [])];
  return pieces.flatMap((piece) => {
    const name = foldTyped(piece).replace(/^or /, "");
    const short = name.replace(/ city$/, "");
    return [name, withoutArticle(name), short, withoutArticle(short)];
  }).filter((name) => /\p{L}/u.test(name));
}

/** "Salam", "سلام": hello, though a part of Cairo is called that. "Salam City" is the place. */
const GREETINGS = wordSet("salam salaam سلام");

function add(book: PhraseBook, name: string, row: string): void {
  if (GREETINGS.has(name)) return;
  const rows = book.get(name);
  if (rows) rows.add(row);
  else book.set(name, new Set([row]));
}

const holds = (text: string, name: string) => ` ${text} `.includes(` ${name} `);

/** The rows by name. A name another row's title also holds belongs to both, and so names neither. */
function bookOfRows(rows: readonly ClassifyRow[], ofPlaces: boolean): PhraseBook {
  const book: PhraseBook = new Map();
  for (const row of rows) for (const name of namesOf(row, ofPlaces)) add(book, name, row.id);
  for (const [name, named] of book) {
    for (const row of rows) if (holds(foldTyped(row.title), name)) named.add(row.id);
  }
  return book;
}

const spellings = (name: string) => [...new Set([foldTyped(name), withoutArticle(foldTyped(name))])];

/** One town's names stand together in the list, the Arabic ones and then the English ones. */
function townsOf(aliases: readonly string[]): string[][] {
  const towns: string[][] = [];
  let before = "";
  for (const alias of aliases) {
    if (!before || (containsArabic(alias) && !containsArabic(before))) towns.push([]);
    towns[towns.length - 1].push(...spellings(alias));
    before = alias;
  }
  return towns;
}

/** The town and governorate names of Egypt, each with the governorate it is in. */
const PLACES = placeAliases.map((place) => {
  const towns = townsOf(place.aliases);
  return { label: spellings(place.label), names: [...new Set([...spellings(place.label), ...towns.flat()])], region: candidateRegionForGovernorate(place.label), towns };
});
const PLACE_NAMES = new Set(PLACES.flatMap((place) => place.names));
/** On the map in one governorate, and to most people a part of Cairo: as a region it is asked. */
const ALSO_IN_CAIRO = ["دار السلام", "Dar El Salam", "Dar Al Salam", "Dar Es Salam", "Darelsalam"].flatMap(spellings);

/** "I am Faisal", "انا ناصر", "Dr Rashid": a person, though each is a place too. Under a list of places it is no answer. */
function introducesSomebody(typed: string): boolean {
  const words = typed.split(" ");
  const next = words.findIndex((word) => !INTRODUCES.has(word));
  return next > 0 && !LEADS_TO_A_PLACE.has(words[next]);
}

/** A governorate's own name belongs to every row with a place in it: "Giza" is not one of Giza's areas. */
function addGovernorates(book: PhraseBook, rows: readonly ClassifyRow[]): void {
  for (const place of PLACES) {
    const inIt = rows.filter((row) => {
      const text = foldTyped(`${row.title} ${row.description ?? ""}`);
      return place.names.some((name) => holds(text, name));
    });
    for (const name of place.label) for (const row of inIt) add(book, name, row.id);
  }
}

/**
 * Every region a place is in. The company's areas and the map of Egypt disagree here and there (Maadi is on Giza's
 * list), and then it is asked: under any of the town's names, because the company writes only the English one.
 */
function addPlacesToRegions(book: PhraseBook, rows: readonly ClassifyRow[], areaRows: ReadonlyMap<string, readonly ClassifyRow[]>): void {
  const offered = new Set(rows.map((row) => row.id));
  const put = (name: string, region: string) => {
    const row = classifyRowId("region", region);
    if (offered.has(row)) add(book, name, row);
  };
  for (const [region, areas] of areaRows) {
    for (const area of areas) for (const name of namesOf(area, true)) put(name.replace(/ \d$/, ""), region);
  }
  for (const name of ALSO_IN_CAIRO) put(name, "CA");
  const byTheCompany = new Map([...book].map(([name, named]) => [name, [...named]] as const));
  const companyRowsOf = (names: readonly string[]) => names.flatMap((name) => byTheCompany.get(name) ?? []);
  for (const place of PLACES) {
    if (!place.region) continue;
    const ofTheGovernorate = companyRowsOf(place.label);
    for (const town of [place.label, ...place.towns]) {
      const named = [...ofTheGovernorate, ...companyRowsOf(town)];
      for (const name of town) {
        if (foreignCountryForGovernorate(name)) continue;
        put(name, place.region);
        for (const row of named) add(book, name, row);
      }
    }
  }
}

// ── Numbers ───────────────────────────────────────────────────────────────────────────────────────

type Band = { from: number; to: number; open?: "from" | "to" };

/** "2 - 5 years", "Under 25", "More than 5 years", "40 or older" as numbers. Null for a row that is not a band. */
function bandOf(title: string): Band | null {
  const text = foldTyped(title);
  const [first, second, ...more] = (text.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  if (first === undefined || more.length > 0) return null;
  if (second !== undefined) return { from: first, to: second };
  if (/^(under|less than)\b/.test(text)) return { from: 0, open: "to", to: first };
  if (/^more than\b/.test(text)) return { from: first, open: "from", to: Number.POSITIVE_INFINITY };
  if (/\bor (older|more)$/.test(text)) return { from: first, to: Number.POSITIVE_INFINITY };
  return null;
}

const inBand = (value: number, band: Band) =>
  (band.open === "from" ? value > band.from : value >= band.from) && (band.open === "to" ? value < band.to : value <= band.to);

/** From here up, under a question about years of work, it may as well be their age: "عندي ٢٥ سنة" is how one says it. */
const MAY_BE_AN_AGE = 18;
const SAYS_EXPERIENCE = /\bexperience\b|خبره/;
/** Outside these it is a birth year, a phone number or a price. */
const AN_AGE = { from: 15, to: 80 };
const MOST_YEARS_OF_WORK = 50;
const MOST_OF_ANYTHING = 999_999;

/** Whether an amount can be what the question asks for at all. */
function canBeTheAnswer(amount: number, typed: string, question: { asksAge: boolean; inYears: boolean }): boolean {
  if (question.asksAge) return inBand(amount, AN_AGE) && !SAYS_EXPERIENCE.test(typed);
  if (question.inYears) return amount < MAY_BE_AN_AGE || (amount <= MOST_YEARS_OF_WORK && SAYS_EXPERIENCE.test(typed));
  return amount <= MOST_OF_ANYTHING;
}

/** The one amount the text gives, in years where the bands are years. Null when it gives none, two, or anything else. */
function theOneAmount(typed: string, question: { asksAge: boolean; inYears: boolean }): number | null {
  const words = typed.replace(/\band (a )?half\b|(?<![^ ])و ?نص(?![^ ])/g, "+half").split(" ");
  let total: number | null = null;
  let unit: "year" | "month" | null = null;
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at];
    if (word === "سنتين" && total === null) [total, unit] = [2, "year"];
    else if (word === "+half" && total !== null && unit !== "month") total += 0.5;
    else if (YEAR.has(word) || MONTH.has(word)) {
      // Counted with its number below; "سنه" and "شهر" alone are one of each.
      if (unit === null && total === null && /^(سنه|شهر)$/.test(word)) [total, unit] = word === "سنه" ? [1, "year"] : [1 / 12, "month"];
    } else if (/^\d/.test(word) || NUMBER_WORDS.has(word)) {
      // "01012345678" is a phone number.
      if (/^0\d/.test(word)) return null;
      const value = NUMBER_WORDS.get(word) ?? Number(word);
      const next = words[at + 1] === "+half" ? words[at + 2] : words[at + 1];
      const isMonths = MONTH.has(next ?? "");
      // A second number is only ever the months after the years.
      if (total !== null && !(unit === "year" && isMonths)) return null;
      total = (total ?? 0) + (isMonths ? value / 12 : value);
      unit = isMonths ? "month" : YEAR.has(next ?? "") ? "year" : unit;
    } else if (word === "and" || word === "و") {
      if (total === null) return null;
    } else if (!NUMBER_FILLERS.has(word)) return null;
  }
  if (total === null || !Number.isFinite(total) || total <= 0) return null;
  if (/\b(old|age)\b|عمري/.test(typed) && !question.asksAge) return null;
  if (unit !== null && !question.inYears) return null;
  return canBeTheAnswer(total, typed, question) ? total : null;
}

/** Fewer bands than this and the question is not about an amount: "2 months or more" beside "Immediately". */
const BANDS_AT_LEAST = 3;

type BandRow = { band: Band; row: ClassifyRow };

function bandsOf(rows: readonly ClassifyRow[]): BandRow[] | null {
  const bands = rows.flatMap((row) => {
    const band = bandOf(row.title);
    return band ? [{ band, row }] : [];
  });
  return bands.length < BANDS_AT_LEAST ? null : bands;
}

function theBand(raw: string, typed: string, bands: readonly BandRow[], menu: Pick<ClassifyMenu, "body" | "rows">): string | null {
  // "5+", "≥5", "<3" and "15%" say more than the number in them.
  if (/[+<>≤≥%~]/.test(raw)) return null;
  // "3-5" and "3 to 5" are the band itself.
  const bare = (text: string) => text.split(" ").filter((word) => word !== "to" && !YEAR.has(word)).join(" ");
  const itself = bands.filter(({ row }) => bare(foldTyped(row.title)) === bare(typed));
  if (itself.length === 1) return itself[0].row.id;
  const asksAge = /\bold\b|\bage\b/i.test(menu.body);
  const amount = theOneAmount(typed, { asksAge, inYears: asksAge || menu.rows.some((row) => /\byears?\b/i.test(row.title)) });
  const fits = amount === null ? [] : bands.filter(({ band }) => inBand(amount, band));
  return fits.length === 1 ? fits[0].row.id : null;
}

// ── Yes and no ────────────────────────────────────────────────────────────────────────────────────

/** A bare yes or no: the row that says only that, or the one that starts with it when every other row says the opposite. */
function theYesOrNo(typed: string, rows: readonly ClassifyRow[]): string | null {
  const said = YES.has(typed) ? "yes" : NO.has(typed) ? "no" : null;
  if (!said) return null;
  const titles = rows.map((row) => ({ id: row.id, title: foldTyped(row.title) }));
  const only = titles.filter(({ title }) => title === said);
  if (only.length > 0) return only.length === 1 ? only[0].id : null;
  const same = titles.filter(({ title }) => title.startsWith(`${said} `));
  const opposite = titles.filter(({ title }) => title.split(" ")[0] === (said === "yes" ? "no" : "yes"));
  return same.length === 1 && opposite.length === titles.length - 1 ? same[0].id : null;
}

// ── The answer ────────────────────────────────────────────────────────────────────────────────────

/**
 * The id of the row a typed message plainly names, or null. `menu` is the question as it was sent, the owner's
 * wording and hidden rows applied; `areaRows` are the areas of every region, for a town typed as a region. The
 * role list has its own reader (`typedRoleAnswerFamily`), and here only a row's exact words count on it.
 */
export function typedListAnswer(
  text: string | null | undefined,
  menu: Pick<ClassifyMenu, "body" | "rows" | "step">,
  areaRows: ReadonlyMap<string, readonly ClassifyRow[]> = new Map(),
): string | null {
  const raw = String(text ?? "").trim();
  if (!raw || raw.length > TYPED_ROLE_ANSWER_MAX_CHARS || /[?؟]/.test(raw)) return null;
  const typed = foldTyped(raw);
  if (!typed || typed.split(" ").length > TYPED_ROLE_ANSWER_MAX_WORDS) return null;

  // The row's own words always count, "Other" and "not listed" too. "Others" is a region's name here and a
  // refusal of the list to whoever types it, so it is asked.
  const exact = menu.rows.filter((row) => foldTyped(row.title) === typed);
  if (exact.length > 0) return exact.length === 1 && !(menu.step === "region" && typed === "others") ? exact[0].id : null;

  if (menu.step === "job_title") return null;

  const rows = menu.rows;
  if (menu.step === "background") {
    const book: PhraseBook = new Map();
    for (const [degree, names] of DEGREES) {
      const id = classifyRowId("background", degree);
      if (rows.some((row) => row.id === id)) for (const name of names) add(book, foldTyped(name), id);
    }
    // On its own "طب" is "well then", not medicine.
    return typed === "طب" ? null : theOneNamed(typed, book, [DEGREE_FILLERS]);
  }
  const ofPlaces = menu.step === "region" || menu.step === "area" || rows.some((row) => namesOf(row, true).some((name) => PLACE_NAMES.has(name)));
  if (ofPlaces && introducesSomebody(typed)) return null;
  if (menu.step === "region") {
    // "Others please" refuses the list as "Others" does.
    if (holds(typed, "others")) return null;
    const book = bookOfRows(rows, true);
    addPlacesToRegions(book, rows, areaRows);
    return theOneNamed(typed, book, [PLACE_FILLERS, REGION_FILLERS]);
  }
  if (menu.step === "area") {
    const book = bookOfRows(rows, true);
    addGovernorates(book, rows);
    return theOneNamed(typed, book, [PLACE_FILLERS]);
  }
  if (YES.has(typed) || NO.has(typed)) return theYesOrNo(typed, rows);
  const bands = bandsOf(rows);
  const band = bands && theBand(raw, typed, bands, { body: menu.body, rows });
  // A number is read as an amount or not at all: "3 years" also stands inside "1 - 3 years", and fits the next band too.
  if (band || (bands && /\d/.test(typed))) return band;
  return theOneNamed(typed, bookOfRows(rows, ofPlaces), [PLACE_FILLERS]);
}
