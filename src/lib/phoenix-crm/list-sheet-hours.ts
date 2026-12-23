/**
 * Phoenix CRM — reading the days and hours a customer receives out of ONE spreadsheet cell.
 *
 * Owner's instruction, 2026-10-05, after the first field audit: *"put the clinic days and hours in the
 * SFE's list-template sheet."*
 *
 * ## Why this exists — the measured reason
 *
 * The audit of the module's first three live days (`docs/phoenix-crm-field-audit-2026-10-05.md`) counted
 * what the reps' fingers actually did. Against **554** presses that recorded a call there were **3,728**
 * presses of registration, and **1,238 of those were the weekday buttons** of the timings editor: a rep
 * types about 3 day-and-hour rows per customer, by hand, at the door, for every customer on a list that
 * runs to about 670 names. Validating the carried-over lists at that rate takes roughly fifteen more
 * weeks. Whoever knows the clinic's hours can write them once in the sheet instead, and the rep then
 * CONFIRMS them in two taps rather than building them from nothing.
 *
 * ## 🔴 THIS IS NOT A TYPED PLACE, AND IT DOES NOT TOUCH THE FROZEN-PLACE RULE
 *
 * A place's LOCATION is captured at the door, once, from a live signboard photo and a GPS read, and its
 * address, brick, area and region are resolved server-side from that point. That rule (owner,
 * 2026-09-23/29) is about the POSITION, and a latitude in a spreadsheet is what it forbids. Days and
 * hours are not a position: they are already typed by hand, by the rep, into a plain form, and nothing
 * in the system measures them against anything. So the sheet may carry them — and the next person to
 * read this file must not "fix" that back by removing the column, because the two rules are about
 * different things. What the sheet carries is a DRAFT: it lands on the customer, it is shown to the rep
 * pre-filled when he validates, and what is STORED on the place is whatever he confirms. The sheet can
 * never write a place.
 *
 * ## 🔴 A CELL THIS CANNOT READ NEVER REFUSES THE ROW
 *
 * Exactly the owner's ruling about the grade and the potential on this same sheet (2026-10-03: *"make the
 * grade and the potential optional, not required"*, and on a grade typed where it does not belong,
 * *"ignore it, let them load"*). An unreadable cell is dropped to null and the customer still loads; the
 * rep then types his hours at the door as he does today. The failure direction matters: a sheet that
 * refuses 170 rows over a free-text time column would cost more than the column saves.
 *
 * ## What a cell may say
 *
 * The cell is free text, because a rep fills this sheet and he writes the way he speaks. All of these
 * read:
 *
 *     Sat 5:00 PM - 8:00 PM, Mon 6:00 PM
 *     Saturday 17:00-20:00; Monday 18:00
 *     Sat, Mon, Tue 17:00-20:00          ← days sharing one window, which is how his own editor works
 *     السبت والاثنين 5-8 م
 *     Sat 2-4
 *     Sat to Thu 5-8                     ← every day of the run, "السبت لغاية الخميس" too
 *     Daily except Fri 5-8               ← "يوميا ما عدا الجمعة 5-8 م"
 *     Daily 5-8, Fri off · Daily 5-8, Fri 10-12
 *     one day to a line, or one after another with no comma
 *
 * Days may be English (full or short) or Arabic. Windows may be 24-hour, 12-hour with AM/PM, or Arabic
 * ص / م. A segment naming days with NO time inherits the window of the next segment that has one, which
 * is what "Sat, Mon, Tue 17:00-20:00" means to the person who wrote it.
 *
 * 🔴 **A BARE HOUR FROM 1 TO 7 IS READ AS THE AFTERNOON**, so the owner's own example — *"Saturday 2 to
 * 4"* — reads 2:00 PM to 4:00 PM and not the middle of the night. 8 to 12 are left as written, because a
 * hospital round at 8:00 AM is real. The sheet's own hint asks for 24-hour or an explicit AM/PM; this
 * rule is the forgiving fallback under it, and it is stated on the sheet so nobody is surprised by it.
 *
 * ## One authority on what a valid set of timings is
 *
 * Whatever this reads is handed to `parseTimings` — the very function the rep's phone and the server
 * both use — and kept only if that accepts it. There is deliberately no second opinion here about
 * overlaps, window length, windows per day or the past-midnight clinic: a second validator is how the
 * sheet and the door come to disagree about the same clinic.
 */

import { parseTimings, PHOENIX_CRM_WEEKDAY_NAMES, PHOENIX_CRM_WEEKDAY_SHORT } from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";

/**
 * The Arabic weekday names, indexed 0 = Sunday … 6 = Saturday like everything else in the module.
 *
 * Written with and without the definite article, because a rep writes both. The forms are matched after
 * Arabic normalisation (below), so "الاثنين" and "الإثنين" are one token.
 */
const ARABIC_WEEKDAYS: readonly (readonly string[])[] = [
  ["الاحد", "احد"],
  ["الاثنين", "اثنين", "الاتنين", "اتنين"],
  ["الثلاثاء", "ثلاثاء", "التلات", "تلات", "الثلاث"],
  ["الاربعاء", "اربعاء", "الاربع", "اربع"],
  ["الخميس", "خميس"],
  ["الجمعة", "جمعة", "الجمعه", "جمعه"],
  ["السبت", "سبت"],
];

/** The other short forms of an English day, beside the module's three letters. */
const ENGLISH_SHORT_FORMS: Readonly<Record<string, number>> = { thur: 4, thurs: 4, tues: 2, weds: 3 };

/** "كل يوم" and "كل الايام", folded, but never "كل يوم سبت", which is every Saturday. */
const EVERY_DAY_IN_ARABIC = new RegExp(`كل (?:يوم|الايام)(?!\\p{L})(?! (?:${ARABIC_WEEKDAYS.flat().join("|")})(?!\\p{L}))`, "gu");

/** Arabic AM / PM: صباحا and مساء, in the short forms a rep actually writes. */
const ARABIC_AM = ["ص", "صباحا", "صباحاً", "صباح"];
const ARABIC_PM = ["م", "مساء", "مساءً", "مساءا", "ظهرا", "عصرا"];

const MINUTES_PER_HOUR = 60;

/**
 * One cell, folded for matching: Arabic digits turned into ASCII, Arabic letter variants unified, every
 * dash made a plain hyphen, whitespace collapsed (a line break too), "every day" made one word, lower-cased.
 *
 * 🔴 A LINE BREAK IS A SPACE, NEVER A SEPARATOR. The day may stand on one line and its hours on the next, either way
 * round; a day to a line is told apart by `dayByDay`, which reads the days and hours themselves.
 *
 * The Arabic-Indic digits matter because a phone keyboard produces them and ExcelJS hands them straight
 * through — "٥:٠٠" would otherwise read as no time at all.
 */
export function foldHoursCell(value: unknown): string {
  return String(value ?? "")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[آأإا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْٰ]/g, "")
    .replace(/[‐-―−⁃﹘﹣－]/g, "-")
    .replace(/[،]/g, ",")
    .replace(/؛/g, ";")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\bevery day\b/g, "daily")
    .replace(EVERY_DAY_IN_ARABIC, "يوميا");
}

/**
 * Which weekday a token names, or null. English full, English short, or Arabic.
 *
 * 🔴 THE ARABIC "AND" IS GLUED TO THE WORD AND MUST BE STRIPPED HERE. "السبت والاثنين" is two days, but
 * the second word is written `والاثنين` — Arabic joins the conjunction to the noun, and no word-boundary
 * split can separate them, so splitting on `\bو` found one day and dropped the other silently. The
 * leading و is removed and the rest matched again, which is the only place that can be done because it
 * is the only place that knows whether what is left is a day at all. "للخميس" is "to" and Thursday in one word, and
 * is read back to its day here for the same reason; `daysIn` takes the "to".
 */
export function weekdayOfToken(token: string): number | null {
  const folded = foldHoursCell(token).replace(/\.$/, "");
  if (!folded) return null;
  const full = PHOENIX_CRM_WEEKDAY_NAMES.findIndex((name) => name.toLowerCase() === folded);
  if (full >= 0) return full;
  const short = PHOENIX_CRM_WEEKDAY_SHORT.findIndex((name) => name.toLowerCase() === folded);
  if (short >= 0) return short;
  if (Object.hasOwn(ENGLISH_SHORT_FORMS, folded)) return ENGLISH_SHORT_FORMS[folded]!;
  const arabic = ARABIC_WEEKDAYS.findIndex((forms) => forms.includes(folded));
  if (arabic >= 0) return arabic;
  if (folded.startsWith("و") && folded.length > 1) {
    const withoutAnd = ARABIC_WEEKDAYS.findIndex((forms) => forms.includes(folded.slice(1)));
    if (withoutAnd >= 0) return withoutAnd;
  }
  if (folded.startsWith("لل")) {
    const withoutTo = ARABIC_WEEKDAYS.findIndex((forms) => forms.includes(`ال${folded.slice(2)}`));
    if (withoutTo >= 0) return withoutTo;
  }
  return null;
}

/**
 * One clock reading out of a token such as "17:00", "5pm", "5", "5:30م" — minutes after midnight, or
 * null.
 *
 * `marker` carries an AM/PM found elsewhere in the same window ("5-8 PM" marks both ends), and a bare
 * hour of 1–7 with no marker anywhere is the afternoon — see the header. `"keep-as-written"` asks for
 * the reading with that afternoon rule switched OFF, which only `endAfterStart` needs.
 */
export function parseHourToken(token: string, marker: "am" | "pm" | null | "keep-as-written"): number | null {
  const folded = foldHoursCell(token);
  const match = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|مساء)?$/.exec(folded);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] === undefined ? 0 : Number(match[2]);
  if (!Number.isInteger(hours) || hours > 24 || minutes > 59) return null;
  const own = match[3] ?? null;
  const suffix: "am" | "pm" | null = own
    ? ARABIC_PM.includes(own) || own.startsWith("p")
      ? "pm"
      : ARABIC_AM.includes(own) || own.startsWith("a")
        ? "am"
        : null
    : null;
  const applied = suffix ?? (marker === "keep-as-written" ? null : marker);
  const afternoonRule = marker !== "keep-as-written";

  if (applied === "pm") {
    if (hours > 12) return null;
    hours = hours === 12 ? 12 : hours + 12;
  } else if (applied === "am") {
    if (hours > 12) return null;
    if (hours === 12) hours = 0;
  } else if (afternoonRule && hours >= 1 && hours <= 7) {
    // 🔴 The owner's own "Saturday 2 to 4" is the afternoon. 8–12 and 13–23 are left as written.
    hours += 12;
  }
  if (hours > 23) {
    // "24:00" is midnight at the end of the day; the timings parser folds the window itself.
    if (hours === 24 && minutes === 0) return 0;
    return null;
  }
  return hours * MINUTES_PER_HOUR + minutes;
}

/** The AM/PM written anywhere in a window, which marks both of its ends. */
function markerIn(text: string): "am" | "pm" | null {
  const folded = foldHoursCell(text);
  if (/(^|[\s\d])(pm|p\.m\.|م|مساء|ظهرا|عصرا)(\s|$)/.test(folded)) return "pm";
  if (/(^|[\s\d])(am|a\.m\.|ص|صباحا|صباح)(\s|$)/.test(folded)) return "am";
  return null;
}

type Window = { start: string; end: string };

/** The am/pm a token carries ITSELF, as against one found elsewhere in the same window. */
function ownMarkerOf(token: string): "am" | "pm" | null {
  const folded = foldHoursCell(token);
  const match = /^\d{1,2}(?:[:.]\d{2})?\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|مساء)$/.exec(folded);
  if (!match) return null;
  const own = match[1]!;
  if (ARABIC_PM.includes(own) || own.startsWith("p")) return "pm";
  if (ARABIC_AM.includes(own) || own.startsWith("a")) return "am";
  return null;
}

/**
 * The end of a range, placed after its start.
 *
 * 🔴 AN END THAT SAYS ITS OWN AM OR PM IS TAKEN AT ITS WORD, whatever that does to the order. "10 PM -
 * 1 AM" is a real clinic and the 1:00 AM belongs to the next morning, which `resolveEndMinute` is
 * what handles. Only an end with NO marker of its own is placed, below.
 *
 * 🔴 AND THE HALF OF THE DAY IS THEN DECIDED FOR THE RANGE, NOT FOR EACH END ALONE. Read
 * independently, "5-8" came out 5:00 PM to 8:00 AM — the 5 bumped into the afternoon by the 1–7 rule
 * and the 8 left in the morning — and `parseTimings` then refused the whole cell as longer than a
 * clinic day, so one of the commonest ways to write a clinic's evening silently became no hours at all.
 * Three readings are tried in order and the first that lands AFTER the start wins:
 *
 *   (a) the plain reading — the window's own marker where there is one, else the afternoon rule, so
 *       "11-2" is 11:00 AM to 2:00 PM and "5-8 PM" is 5:00 PM to 8:00 PM;
 *   (b) that reading twelve hours later — "5-8" is 5:00 PM to 8:00 PM, and "9 ص - 12" is 9:00 AM to
 *       NOON rather than to midnight, which is what marking both ends alike used to make of it;
 *   (c) the hour exactly as written.
 *
 * 🔴 When none of them comes after the start, the AS-WRITTEN reading is returned on purpose, so
 * `resolveEndMinute` rolls it into the next morning: that is how the clinic closing at 1:00 AM is
 * entered ("22:00 - 1:00"), and forcing an order here would have thrown that case away.
 */
function endAfterStart(rawToken: string, startMinute: number, marker: "am" | "pm" | null): number | null {
  if (ownMarkerOf(rawToken) !== null) return parseHourToken(rawToken, null);
  const plain = marker === null ? parseHourToken(rawToken, null) : parseHourToken(rawToken, marker);
  const asWritten = parseHourToken(rawToken, "keep-as-written");
  const halfDayLater = plain === null || plain + 720 >= 1440 ? null : plain + 720;
  for (const candidate of [plain, halfDayLater, asWritten]) {
    if (candidate !== null && candidate > startMinute) return candidate;
  }
  return asWritten ?? plain;
}

/**
 * The words that join two days, or two hours, into one stretch, folded: "Sat to Thu", "5 till 8", "السبت لغاية
 * الخميس". One list for both, so a word learned for the days is never two lone openings in the hours.
 */
const JOINING_WORDS = ["to", "until", "till", "til", "through", "thru", "الي", "حتي", "لغايه", "لحد", "لـ", "ل"] as const;

const HOUR = String.raw`\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|ص|م|صباحا|مساء)?`;
const HOUR_RANGE = `(${HOUR})\\s*(?:-|${JOINING_WORDS.join("|")})\\s*(${HOUR})`;

/** One sitting as it is written: its two ends (a lone time has no second), and the AM/PM it carries ITSELF. */
type Sitting = { at: number; start: string; end: string | null; own: "am" | "pm" | null };

/**
 * "9-12 AM" and "8-12 PM": one mark, written on the 12, for a start that carries none. It says which half of the day
 * the RANGE is in, never which 12: a morning ends at noon and an evening at midnight. A start from 1 to 7 is the
 * afternoon as everywhere here, and so is any start that would otherwise come before the evening written ahead of it
 * ("5-8 PM and 10-12 AM").
 */
function readToTwelve(sitting: Sitting, earlier: number | null): { start: number; end: number } | null {
  if (sitting.end === null || ownMarkerOf(sitting.start) !== null || !/^12(?:[:.]00)?(?![:.\d])/.test(foldHoursCell(sitting.end))) return null;
  const mark = ownMarkerOf(sitting.end);
  const start = parseHourToken(sitting.start, "keep-as-written");
  if (mark === null || start === null || start < 60 || start >= 720) return null;
  const afterAnEvening = earlier !== null && earlier >= 720 && earlier < start + 720;
  return mark === "am" && start >= 480 && !afterAnEvening ? { end: 720, start } : { end: 0, start: start + 720 };
}

function readSitting(sitting: Sitting, marker: "am" | "pm" | null, earlier: number | null = null): { start: number; end: number | null } | null {
  const toTwelve = readToTwelve(sitting, earlier);
  if (toTwelve) return toTwelve;
  const start = parseHourToken(sitting.start, marker);
  if (start === null || sitting.end === null) return start === null ? null : { end: null, start };
  const end = endAfterStart(sitting.end, start, marker);
  return end === null ? null : { end, start };
}

/**
 * The windows named in one segment: "5:00 pm - 8:00 pm" is one, "5-8 and 9-10" is two.
 *
 * A range is read before a lone time, so the "8" of "5-8" is never also read as its own window.
 *
 * 🔴 A MARK WRITTEN ON ANOTHER SITTING IS BORROWED ONLY WHILE THE SITTINGS STAY IN THE ORDER THEY WERE WRITTEN.
 * "8-9 and 10-11 PM" is one evening, and both take the PM. "9-11 and 5-8 PM" is a morning and an evening: with
 * the PM on both, the first would come after the second, so the sitting that carries no mark is read as written.
 * The same for "9-11 AM and 5-8", for a lone time, and for a range the mark would turn back to front. An end up to
 * 6:00 AM is not back to front: "8-10 PM and 11-1" closes the next morning.
 */
function windowsIn(segment: string): Window[] {
  const folded = foldHoursCell(segment);
  const marker = markerIn(folded);
  const sittings: Sitting[] = [];
  const consumed: Array<[number, number]> = [];

  const rangePattern = new RegExp(HOUR_RANGE, "g");
  for (let found = rangePattern.exec(folded); found; found = rangePattern.exec(folded)) {
    const sitting: Sitting = { at: found.index, end: found[2]!, own: markerIn(found[0]!), start: found[1]! };
    if (readSitting(sitting, sitting.own ?? marker) === null) continue;
    sittings.push(sitting);
    consumed.push([found.index, found.index + found[0]!.length]);
  }

  const lonePattern = new RegExp(`(${HOUR})`, "g");
  for (let found = lonePattern.exec(folded); found; found = lonePattern.exec(folded)) {
    const at = found.index;
    if (consumed.some(([from, to]) => at >= from && at < to)) continue;
    const sitting: Sitting = { at, end: null, own: markerIn(found[1]!), start: found[1]! };
    if (readSitting(sitting, sitting.own ?? marker) !== null) sittings.push(sitting);
  }
  sittings.sort((left, right) => left.at - right.at);

  const marked: Array<{ start: number; end: number | null }> = [];
  for (const sitting of sittings) marked.push(readSitting(sitting, sitting.own ?? marker, marked[marked.length - 1]?.start ?? null)!);
  const inOrder = marked.every(
    (window, index) =>
      (index === 0 || window.start > marked[index - 1]!.start) &&
      (sittings[index]!.own !== null || window.end === null || window.end > window.start || window.end <= 360),
  );
  const borrows = sittings.length < 2 || inOrder;
  return sittings.map((sitting, index) => {
    const window = borrows || sitting.own !== null ? marked[index]! : readSitting(sitting, null) ?? marked[index]!;
    return { end: window.end === null ? "" : clock(window.end), start: clock(window.start) };
  });
}

function clock(minute: number): string {
  const hours = Math.floor(minute / MINUTES_PER_HOUR);
  const minutes = minute % MINUTES_PER_HOUR;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

const DAY_RUN_WORDS: ReadonlySet<string> = new Set(JOINING_WORDS);

/** Every day of the week in one word, folded. */
const EVERY_DAY_WORDS: ReadonlySet<string> = new Set(["daily", "everyday", "يوميا"]);

/** The words that take the days after them OUT, folded: "except Fri", "ما عدا الجمعة", "إلا الجمعة". */
const EXCEPT_WORDS: ReadonlySet<string> = new Set(["except", "excluding", "but", "without", "عدا", "ماعدا", "معدا", "الا", "باستثناء", "غير", "بدون"]);

/** The words that close the days they stand beside, before or after, folded: "Fri off", "الجمعة اجازة". */
const CLOSED_WORDS: ReadonlySet<string> = new Set(["off", "closed", "holiday", "اجازه", "عطله", "مغلق"]);

/**
 * Whether two joined days are every day between them, or just the two.
 *
 * 🔴 A WORD IS ALWAYS A RUN; A BARE DASH ONLY WHEN IT CROSSES FIVE DAYS OF THE WEEK OR MORE, SATURDAY FIRST.
 * "Sat - Thu" is a six-day clinic, and "Sat - Tue" is how a clinic open on two days is written. Measured on
 * production, 23 Dec 2026: 909 places open on exactly two days (Sat and Tue 81, Sun and Wed 102, Sun and Tue
 * 160), and the runs of five days or more are Sat to Thu 2,684, Sat to Wed 2,402 and Sun to Thu 123.
 */
function isDayRun(first: number, last: number, joinedBy: string): boolean {
  const fromSaturday = (weekday: number) => (weekday + 1) % 7;
  return joinedBy !== "-" || fromSaturday(last) - fromSaturday(first) >= 4;
}

/** What one segment says about days. */
type NamedDays = {
  /** The days named one by one, and the days a run fills. A later part with its own hours replaces only the second. */
  singles: number[];
  run: number[];
  /** "Daily": which days that is depends on what the rest of the cell names (`settleDays`). */
  daily: boolean;
  /** The days after an "except", null when the segment has none at all; and the days said to be closed. */
  excepted: number[] | null;
  closed: number[];
};

/**
 * The weekdays named in one segment, each once.
 *
 * Two days with a joiner between them may be a run (`isDayRun`), read forward through the week from the first
 * to the last. Three or more days joined ("Sat - Mon - Wed") are a list written with dashes, each day as named.
 * A joiner beside an hour ("Sat 5 - 8", "Sat 10 to 12") joins no days, because the hour ends the days.
 */
function daysIn(segment: string): NamedDays {
  const said: NamedDays = { closed: [], daily: false, excepted: null, run: [], singles: [] };
  // Whether the days that come next are taken out, and the days standing together just before this word.
  let takingOut = false;
  let beside: number[] = [];
  let besideIsRun = false;
  // The days written one after another with a joiner between each pair.
  let chain: number[] = [];
  let joiner: string | null = null;
  let joinedBy = "";
  const close = (): void => {
    if (chain.length === 0) return;
    const isRun = chain.length === 2 && isDayRun(chain[0]!, chain[1]!, joinedBy);
    const days = [...chain];
    if (isRun) {
      days.length = 0;
      for (let day = chain[0]!; ; day = (day + 1) % 7) {
        days.push(day);
        if (day === chain[1]) break;
      }
    }
    const into = takingOut ? (said.excepted ??= []) : isRun ? said.run : said.singles;
    for (const day of days) if (!into.includes(day)) into.push(day);
    beside = isRun || besideIsRun ? days : [...beside, ...days];
    besideIsRun = isRun;
    chain = [];
    joiner = null;
  };
  // "sat-thu" with no spaces is the same run: a hyphen between two words stands alone as a token.
  const spaced = foldHoursCell(segment).replace(/(\p{L})\s*-\s*(?=\p{L})/gu, "$1 - ");
  for (const token of spaced.split(/[\s/&]+|\band\b|\bو/)) {
    // "يوم السبت لغاية يوم الخميس": the word for "day" stands before the day's name and says nothing itself.
    if (!token || token === "يوم") continue;
    if (token === "-" || DAY_RUN_WORDS.has(token)) {
      joiner = chain.length > 0 ? token : null;
      continue;
    }
    const cleaned = token.replace(/[^\p{L}.]/gu, "");
    const weekday = cleaned ? weekdayOfToken(cleaned) : null;
    if (weekday === null) {
      close();
      const word = cleaned.replace(/^و/, "");
      if (CLOSED_WORDS.has(word) && beside.length > 0) {
        said.closed.push(...beside);
        said.singles = said.singles.filter((day) => !beside.includes(day));
        said.run = said.run.filter((day) => !beside.includes(day));
      } else if (CLOSED_WORDS.has(word) || EXCEPT_WORDS.has(word)) {
        takingOut = true;
        said.excepted ??= [];
      } else if (EVERY_DAY_WORDS.has(word)) said.daily = true;
      beside = [];
      besideIsRun = false;
      continue;
    }
    // "للخميس" carries its own "to".
    if (chain.length > 0 && cleaned.startsWith("لل")) joiner = "ل";
    if (joiner === null) close();
    else joinedBy = joiner;
    chain.push(weekday);
    joiner = null;
  }
  close();
  return said;
}

/**
 * One segment cut where a second day-and-hours begins, so "Sat 10-12 Mon 5-8" is two days with an hour each and
 * never two days sharing both. The cut falls where the kind the segment opened with (a day, or an hour) comes
 * round again with the other kind after it; a last day or hour with nothing after it stays with what it follows.
 */
function dayByDay(segment: string): string[] {
  const marks: Array<{ at: number; kind: "day" | "hour" }> = [];
  for (const found of segment.matchAll(/\p{L}[\p{L}.]*|\d{1,2}(?:[:.]\d{2})?/gu)) {
    const word = found[0];
    const kind = /^\d/.test(word) ? "hour" : weekdayOfToken(word) !== null || EVERY_DAY_WORDS.has(word) ? "day" : null;
    if (kind !== null && marks[marks.length - 1]?.kind !== kind) marks.push({ at: found.index ?? 0, kind });
  }
  const cuts = [0, ...marks.filter((_, index) => index > 0 && index % 2 === 0 && index + 1 < marks.length).map((mark) => mark.at)];
  return cuts.map((from, index) => segment.slice(from, cuts[index + 1]));
}

type HoursPart = NamedDays & { windows: Window[] };

const namesDays = (part: HoursPart): boolean => part.singles.length > 0 || part.run.length > 0;

/**
 * Which days each part of the cell is about, once the whole cell is known. False when that cannot be told, and then
 * the cell is no hours at all: a guess would load the very day the clinic is closed.
 *
 *   - "Daily 5-8, except Fri" takes the day out of what stands before it, and "except Mon, Wed" takes both, unless
 *     hours still follow: "Daily except Fri, Sat 5-8" does not say whether Saturday is closed too.
 *   - "Fri off" closes Friday wherever the cell opened it.
 *   - "Daily" beside a run is the run ("يوميا من السبت الى الخميس"). Beside days with hours of their own it is the
 *     other days. Beside one day that has none ("Daily minus Fri 5-8") nobody can say.
 *   - A day a run filled gives way to a later part that names it with its own hours.
 */
function settleDays(parts: HoursPart[]): boolean {
  const takeOut = (part: HoursPart, days: readonly number[]): boolean => {
    const named = namesDays(part);
    part.singles = part.singles.filter((day) => !days.includes(day));
    part.run = part.run.filter((day) => !days.includes(day));
    return !named || namesDays(part) || part.windows.length === 0;
  };
  const out: number[] = [];
  for (const [index, part] of parts.entries()) {
    const { excepted } = part;
    if (excepted === null) continue;
    const later = parts.slice(index + 1);
    if (!later.some((other) => other.windows.length > 0)) {
      for (const next of later) {
        if (!namesDays(next) || next.daily || next.excepted !== null) break;
        excepted.push(...next.singles, ...next.run);
        next.singles = [];
        next.run = [];
      }
    }
    if (excepted.length === 0) return false;
    if (part.windows.length === 0 && later[0] !== undefined && namesDays(later[0])) return false;
    if (!namesDays(part) && !part.daily && (part.windows.length > 0 || !parts.slice(0, index).some((other) => namesDays(other) || other.daily))) return false;
    if (!parts.slice(0, index + 1).every((other) => takeOut(other, excepted))) return false;
    out.push(...excepted);
  }
  const closed = parts.flatMap((part) => part.closed);
  if (!parts.every((part) => takeOut(part, closed))) return false;
  out.push(...closed);

  // "Sat, Mon, Tue 17:00-20:00": a segment naming days and no time takes the window of the next segment that has
  // one. Read forward only — that is the order the sentence was written in.
  const hadHours = parts.map((part) => part.windows.length > 0);
  for (const [index, part] of parts.entries()) {
    if (part.windows.length > 0 || !(namesDays(part) || part.daily)) continue;
    part.windows = parts.slice(index + 1).find((other) => other.windows.length > 0)?.windows ?? [];
  }

  const singles = parts.flatMap((part) => part.singles);
  const runs = parts.flatMap((part) => part.run);
  const everyNamedDayHasHours = parts.every((part) => part.windows.length > 0 || !namesDays(part));
  for (const [index, part] of parts.entries()) {
    if (!part.daily) continue;
    if (runs.length > 0) part.run = [...new Set(runs)];
    else if (singles.length === 0 || (hadHours[index] && !namesDays(part) && everyNamedDayHasHours)) {
      part.run = [0, 1, 2, 3, 4, 5, 6].filter((day) => !out.includes(day) && !singles.includes(day));
    } else if (new Set(singles).size < 2 || !everyNamedDayHasHours) return false;
  }
  for (const [index, part] of parts.entries()) {
    const renamed = parts.slice(index + 1).flatMap((other) => (other.windows.length > 0 ? other.singles : []));
    part.run = part.run.filter((day) => !renamed.includes(day));
  }
  return true;
}

/**
 * The cell, as timings — or null when there is nothing readable in it.
 *
 * 🔴 NULL IS THE ORDINARY ANSWER FOR A CELL NOBODY FILLED, and it is also the answer for a cell nobody
 * can read. The caller never distinguishes them, because the customer loads either way.
 */
export function parseListSheetHours(value: unknown): PhoenixCrmTiming[] | null {
  const folded = foldHoursCell(value);
  if (!folded) return null;

  const segments = folded
    .split(/[,;·|]+/)
    .flatMap(dayByDay)
    // "Sat 5-8 but Mon 6-9": the word stood before a day that has its own hours, so it takes nothing out.
    .map((part) => part.replace(/\bbut\s*$/, "").trim())
    .filter(Boolean);
  if (segments.length === 0) return null;

  const parsed: HoursPart[] = segments.map((segment) => ({ ...daysIn(segment), windows: windowsIn(segment) }));
  if (!settleDays(parsed)) return null;

  // A segment with hours and no day of its own belongs to the days last named, so "Sat 10-12, 5-8"
  // gives Saturday two sittings.
  let lastDays: number[] = [];
  const drafts: Array<{ weekday: number; start: string; end: string; season: "normal" }> = [];
  for (const entry of parsed) {
    const own = [...new Set([...entry.singles, ...entry.run])];
    const days = own.length > 0 ? own : lastDays;
    if (own.length > 0) lastDays = own;
    if (days.length === 0 || entry.windows.length === 0) continue;
    for (const weekday of days) {
      for (const window of entry.windows) {
        drafts.push({ end: window.end, season: "normal", start: window.start, weekday });
      }
    }
  }
  if (drafts.length === 0) return null;

  // Two identical day-and-window pairs are one: "Sat 5-8, Saturday 5-8" is a slip, not an overlap the
  // SFE should be told about, and `parseTimings` would refuse the whole cell for "the same time twice".
  const unique = drafts.filter(
    (draft, index) =>
      drafts.findIndex((other) => other.weekday === draft.weekday && other.start === draft.start && other.end === draft.end) === index,
  );

  const checked = parseTimings(unique);
  return checked.ok ? checked.timings : null;
}
