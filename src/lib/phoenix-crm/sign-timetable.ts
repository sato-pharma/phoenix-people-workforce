/**
 * Phoenix CRM — the days and hours written on a clinic's own sign, read from the text already stored for
 * it. No I/O and no new reading of any photo.
 *
 * Owner, 25 Dec 2026: "if a doctor signboard is opposite what the rep added by his hand, so trust the
 * signboard … since we can catch it from the signboard, then it is fixed and he can't change it or remove
 * it." So what this file returns BEATS the rep's own days and is locked for him (sign-timings-rules.ts).
 *
 * 🔴 A WRONG LOCK IS WORSE THAN A MISS. A sign this file cannot read returns null and the rep keeps his own
 * days, exactly as before. Every refusal below is a real sign of 25 Dec 2026 that would otherwise have
 * locked a wrong week: two branches on one plate, two doctors on one board, Ramadan hours, a day cut off
 * by the frame, "daily 7 to 11 except Thursday, from 12 to 3" (a day with other hours, not a day off), a
 * leave notice, a booking line. A reader that guesses is how a doctor disappears from a plan for good.
 */

import type { PhoenixCrmSign, PhoenixCrmSignboardCheck } from "@/lib/phoenix-crm/signboard-rules";
import { signNamesCustomerOnSign } from "@/lib/phoenix-crm/signboard-rules";

/** One window on one day, as the sign gives it. Ramadan hours are never read from a sign. */
export type SignWindow = { weekday: number; startMinute: number; endMinute: number | null };

export type SignTimetable = {
  /** The days the sign says he receives, Saturday first. Never empty. */
  days: number[];
  /**
   * The sign says "daily" and names no day off. It then says nothing about Friday — most such clinics
   * close on it — so a Friday the rep saved himself does not contradict the sign and is kept.
   */
  fridayUnsaid: boolean;
  /** The hours, one entry or more for EVERY day above; null when the sign gives none that can be read. */
  windows: SignWindow[] | null;
};

const SATURDAY_FIRST = [6, 0, 1, 2, 3, 4, 5] as const;
const THURSDAY = 4;
const FRIDAY = 5;
const weekPosition = (weekday: number) => SATURDAY_FIRST.indexOf(weekday as (typeof SATURDAY_FIRST)[number]);
const inWeekOrder = (days: Iterable<number>) => [...new Set(days)].sort((a, b) => weekPosition(a) - weekPosition(b));

// ── Words ─────────────────────────────────────────────────────────────────────────────────────────

/** Written after `fold`: one alef, ه for ة, ي for ى, no tatweel, no vowel marks. */
const DAY_WORDS = new Map<string, number>(
  (
    [
      [6, "السبت saturday sat"],
      [0, "الاحد sunday sun"],
      [1, "الاثنين الاتنين الاثنبن الاثنان monday mon"],
      [2, "الثلاثاء الثلاثا الثلاث الثلاتاء الثلاتا tuesday tue tues"],
      [3, "الاربعاء الاربعا الاربع wednesday wed"],
      [4, "الخميس thursday thu thur thurs"],
      [5, "الجمعه friday fri"],
    ] as const
  ).flatMap(([day, words]) => words.split(" ").map((word) => [word, day] as const)),
);
/** Without "ال" a day is also a man's name (خميس، جمعه), so it counts only joined to another day. */
const BARE_DAY_WORDS = new Map<string, number>([
  ["سبت", 6], ["احد", 0], ["حد", 0], ["اثنين", 1], ["اتنين", 1], ["ثلاثاء", 2], ["ثلاث", 2], ["اربعاء", 3], ["اربع", 3], ["خميس", 4], ["جمعه", 5],
]);

const EXCEPT_WORDS = new Set(["عدا", "ماعدا", "معادا", "ماعدي", "معدا", "باستثناء", "except"]);
const OFF_WORDS = new Set(["الاجازه", "الراحه", "العطله", "اجازه", "راحه", "عطله", "مغلق", "off", "closed"]);
const DAILY_WORDS = new Set(["يوميا", "يومي", "يوميه", "daily"]);
const TO_WORDS = new Set(["الي", "حتي", "ل", "to", "till", "until", "وحتي", "والي", "احتي"]);
const FROM_WORDS = new Set(["من", "ومن", "from"]);
/** Words that may stand between a day, its separators and its off word without changing the reading. */
const QUIET_WORDS = new Set(["يوم", "ايام", "يومي", "يومين", "هي", "الاسبوعيه", "اسبوعيه", "كل", "اسبوع", "الاسبوع"]);

/** What follows "عيادة" when it is the clinic's own doctor or trade, not the name of a town. */
const NOT_A_PLACE = /^(ا|د|دكتور|دكتوره|الدكتور|الدكتوره|الاستاذ|استاذ|دكاتره|خاصه|متخصصه|تخصصيه|شامله|امراض|جراحه|جراحات|طب|علاج|انف|مخ|قلب|باطنه|باطني|اطفال|صدر|مسالك|نفسيه|كبد|سكر|عظام|السكر|الاطفال|الامراض|الباطنه|القلب|الصدر|الانف|المخ|النفسيه|الجهاز|الكبد|المسالك|الجراحه|بالدور|الدور)$/;

/** A sign that says any of these is not this clinic's ordinary week. */
const NOT_AN_ORDINARY_WEEK =
  /رمضان|الافطار|الفطار|السحور|الموافق|قافله|مجان|تتشرف|خصم|الفتره من|متواجد في|ramadan|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر|جدول|اجراء العمليات|24 ساعه|\d{1,2}[/-]\d{1,2}[/-]20\d\d/;
/** The words in front of a "daily" or an hour that is about the phone, the desk or the emergencies. */
const NOT_THE_CLINIC = /^(ال|لل|وال|و|بال)?(حجز|حجوزات|استعلام|استفسار|اتصال|طوارئ|طواري|طواريء|معمل|تليفون|تليفونيا|شركات|مناديب|مندوبين|مندوب)$/;
const MEDICAL_PLACE = /^(ب|ال|بال|وال|و|لل)?(مستشفي|مستشفيات|عمليات|جراحات|فرع|مستوصف)$/;

/** "أخصائي بمستشفى منوف العام": the hospital is his post, not where these days are. */
const POST_WORD = /^(و|ب)?(ال)?(اخصائي|اخصائيه|استشاري|مدرس|استاذ|مدير|رئيس|طبيب|زميل|نائب|زماله|ماجستير|دكتوراه|دكتوراة|قسم)$/;
/** The desk's hours, or the second visit's: the next hours are not the clinic's until it says so again. */
const OTHER_HOURS = /^(ال|لل|وال|و|بال)?(حجز|حجوزات|اتصال|استعلام|استشاره|استشارات|طوارئ|طواري|طواريء)$/;
const CLINIC_AGAIN = /^(ال|و|وال|بال)?(مواعيد|ميعاد|موعد|عمل|عياده|كشف)$/;
/** There are hours here and not ones a clock can hold: prayer times, one season's, "till the evening". */
const UNCLOCKED = /^(صلاه|بعد|المغرب|العشاء|العصر|شتاء|شتاءا|صيفا|الشتاء|الصيف|شتوي|صيفي|اخر|لاخر|المساء)$/;
const HOUR_WORD = /^(لل|ل)?(ال)?(ساعه|س)$/;
const SITTING_WORD = /^(فتره|الفتره|صباحيه|الصباحيه|مسائيه|المسائيه|ايضا)$/;

const NUMBER_WORDS = new Map<string, number>([
  ["الواحده", 1], ["الثانيه", 2], ["الثالثه", 3], ["الرابعه", 4], ["الخامسه", 5], ["السادسه", 6], ["السابعه", 7], ["الثامنه", 8], ["التاسعه", 9], ["العاشره", 10],
]);
/** Which half of the day a word means: "am", "pm", or "noon" (12 ظ is noon, 11 ظ is the morning, 1 ظ the afternoon). */
const HALF_WORDS = new Map<string, "am" | "pm" | "noon">([
  ["ص", "am"], ["صباحا", "am"], ["صباح", "am"], ["am", "am"],
  ["م", "pm"], ["مساء", "pm"], ["مساءا", "pm"], ["مسائا", "pm"], ["pm", "pm"], ["ليلا", "pm"], ["مسائ", "pm"], ["مساءاً", "pm"], ["عصرا", "pm"], ["عصر", "pm"], ["ع", "pm"],
  ["ظ", "noon"], ["ظهرا", "noon"], ["ظهر", "noon"], ["الظهر", "noon"],
]);

// ── Tokens ────────────────────────────────────────────────────────────────────────────────────────

type Token =
  | { kind: "day"; day: number; and: boolean }
  | { kind: "daily"; and: boolean }
  | { kind: "except" }
  | { kind: "off"; definite: boolean }
  | { kind: "from" }
  | { kind: "to" }
  | { kind: "sep"; text: string }
  | { kind: "gap" }
  | { kind: "clock"; hour: number; minute: number }
  | { kind: "half"; half: "am" | "pm" | "noon" }
  | { kind: "phone" }
  | { kind: "quiet" }
  | { kind: "word"; text: string; and?: boolean };

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\u064b-\u0652\u0670]/g, "")
    // A tatweel or an underscore between two hours is a dash ("٣ـ١٠"); inside a word it is nothing.
    .replace(/(\d)\s*[ـ_]+\s*(?=\d)/g, "$1 - ")
    .replace(/(^|\s)[ـ_]+(?=\s)/g, "$1-")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[–—−_]/g, "-")
    .replace(/،/g, ",")
    .replace(/٫/g, ".")
    // The reader's own word that a line was lost stands for the lost line.
    .replace(/غير (واضح|مكتمل|مقروء)|جزء واضح|unclear|illegible|unreadable|covered|faint/g, " ⋯ ")
    .replace(/…|\.{3,}|\[[^\]]*\]|\(\s*\.*\s*\)|\?|؟/g, " ⋯ ")
    .replace(/\.\./g, " - ")
    .replace(/ما\s+عدا/g, "ماعدا")
    .replace(/(جميع|كل|طوال|طول|علي مدار)\s+(ايام\s+)?الاسبوع|كل\s+يوم(?!\s+(السبت|الا|الث|الخ|الج))|(جميع|كل)\s+الايام|every\s+day/g, " يوميا ")
    // Phones: a number opening with 0 however it is spaced ("0100 64 65 3 69", "03/ 4801349"), or five
    // digits together. The hour written just before one stays an hour ("من 4 - 10 01206683222").
    .replace(/(?<!\d)\+?0\d{1,4}(?:[\s/.-]*\d+)+/g, (found) => (found.replace(/\D/g, "").length >= 7 ? " ☎ " : found))
    .replace(/\d{5,}/g, " ☎ ");
}

const TOKEN = /⋯|☎|\d{1,2}\s*[:.,]\s*(?:00|15|30|45)(?!\d)|\d{1,2}[.,]5(?!\d)|\d+|[a-z]+|[\u0621-\u064a]+|[-/,&+|:;.()•*]/g;

function tokens(text: string): Token[] {
  const folded = fold(text).replace(/(\d)(?=[\u0621-\u064a])/g, "$1 ");
  const out: Token[] = [];
  for (const match of folded.matchAll(TOKEN)) {
    const raw = match[0];
    if (raw === "⋯") out.push({ kind: "gap" });
    else if (raw === "☎") out.push({ kind: "phone" });
    else if (/^\d/.test(raw)) out.push(clockToken(raw));
    else if (/^[-/,&+|:;.()•*]$/.test(raw)) {
      if (!/[()•*]/.test(raw)) out.push({ kind: "sep", text: raw });
    } else out.push(wordToken(raw, out));
  }
  return out;
}

function clockToken(raw: string): Token {
  const [hours, minutes] = raw.split(/\s*[:.,]\s*/);
  const hour = Number(hours);
  if (raw.length > 2 && minutes === undefined) return hour >= 10000 ? { kind: "phone" } : { kind: "word", text: raw };
  // "2.5" on a sign is half past two.
  const minute = minutes === undefined ? 0 : minutes === "5" ? 30 : Number(minutes);
  return { kind: "clock", hour, minute };
}

function wordToken(raw: string, before: readonly Token[]): Token {
  const and = raw.length > 3 && raw.startsWith("و");
  const word = and ? raw.replace(/^و+/, "") : raw;
  const previous = before[before.length - 1];
  if (raw === "و") return { kind: "sep", text: "و" };
  if (FROM_WORDS.has(raw)) return { kind: "from" };
  if (TO_WORDS.has(raw)) return { kind: "to" };
  // "للاربعاء": to Wednesday — the reader keeps the ل on the day, so only the day is known here.
  const day = DAY_WORDS.get(word) ?? DAY_WORDS.get(raw);
  if (day !== undefined) return { kind: "day", day, and };
  const bare = BARE_DAY_WORDS.get(word) ?? BARE_DAY_WORDS.get(raw);
  if (bare !== undefined && (and || previous?.kind === "sep" || previous?.kind === "quiet" || previous?.kind === "day") && (raw.endsWith("ين") || bare === 6 || nearADay(before))) {
    return { kind: "day", day: bare, and };
  }
  if (bare === 6 && raw === "سبت") return { kind: "day", day: 6, and: false };
  if (EXCEPT_WORDS.has(word)) return { kind: "except" };
  if (OFF_WORDS.has(word)) return { kind: "off", definite: word.startsWith("ال") };
  if (raw === "يومي" ) return { kind: "quiet" };
  if (DAILY_WORDS.has(word)) return { kind: "daily", and };
  const half = HALF_WORDS.get(raw);
  if (half && (previous?.kind === "clock" || (previous?.kind === "word" && NUMBER_WORDS.has(previous.text)))) return { kind: "half", half };
  const named = NUMBER_WORDS.get(word);
  if (named !== undefined) return { kind: "clock", hour: named, minute: 0 };
  if (QUIET_WORDS.has(word)) return { kind: "quiet" };
  return { kind: "word", text: word, and };
}

function nearADay(before: readonly Token[]): boolean {
  return before.slice(-4).some((token) => token.kind === "day");
}

/** One letter away from a day's name and not a day: "البت", "السيت". The board has a day we lost. */
function almostADay(text: string): boolean {
  if (text.length < 4 || !text.startsWith("ال")) return false;
  for (const word of DAY_WORDS.keys()) {
    if (!word.startsWith("ال") || Math.abs(word.length - text.length) > 1) continue;
    if (oneLetterApart(word, text)) return true;
  }
  return false;
}

function oneLetterApart(a: string, b: string): boolean {
  let left = 0;
  while (left < a.length && left < b.length && a[left] === b[left]) left += 1;
  let right = 0;
  while (right < a.length - left && right < b.length - left && a[a.length - 1 - right] === b[b.length - 1 - right]) right += 1;
  return Math.max(a.length, b.length) - left - right <= 1;
}

// ── Hours ─────────────────────────────────────────────────────────────────────────────────────────

type Window = { start: number; end: number | null };
type HourReading = { windows: Window[]; broken: boolean };

/** No clinic opens before 7 in the morning; a reading that says so read the wrong half of the day. */
const EARLIEST_START = 7 * 60;
const LONGEST_WINDOW = 13 * 60;
/** The longest day taken when the sign does not say its first hour is in the morning. */
const LONGEST_GUESSED_WINDOW = 10 * 60;
const SHORTEST_WINDOW = 45;

function minuteOf(clock: { hour: number; minute: number }, half: "am" | "pm" | "noon" | null, isEnd: boolean): number | null {
  if (clock.hour < 1 || clock.hour > 12 || clock.minute > 59) return null;
  const twelve = clock.hour === 12;
  if (half === "am") return (twelve ? (isEnd ? 24 : 0) : clock.hour) * 60 + clock.minute;
  if (half === "pm") return (twelve ? (isEnd ? 24 : 12) : clock.hour + 12) * 60 + clock.minute;
  if (half === "noon") return (twelve || clock.hour >= 9 ? clock.hour : clock.hour + 12) * 60 + clock.minute;
  return null;
}

/** "من 6 - 11 م", "10-3 ظهرا", "من 2 ظ حتى 7 م", "5 : 9 مساء", "من الساعة 4 عصرا". */
function windowOf(start: { clock: { hour: number; minute: number }; half: "am" | "pm" | "noon" | null }, end: typeof start | null): Window | null {
  if (!end) {
    const from = minuteOf(start.clock, start.half, false) ?? (start.half === null && start.clock.hour >= 1 && start.clock.hour <= 6 ? (start.clock.hour + 12) * 60 + start.clock.minute : null);
    return from !== null && from >= EARLIEST_START ? { start: from, end: null } : null;
  }
  // "من 7 م حتى 10": the next 10 on the clock after 7 in the evening.
  if (start.half !== null && end.half === null) {
    const from = minuteOf(start.clock, start.half, false);
    if (from === null || end.clock.hour < 1 || end.clock.hour > 12) return null;
    let until = (end.clock.hour % 12) * 60 + end.clock.minute;
    while (until <= from) until += 12 * 60;
    return sound(from, until);
  }
  // Neither half written: 1 to 6 can only be the afternoon; 7 to 11 could be either, so it is not read.
  const endHalf = end.half ?? (start.half === null && (start.clock.hour <= 6 || start.clock.hour === 12) ? "pm" : null);
  if (endHalf === null) return null;
  const to = minuteOf(end.clock, endHalf, true);
  if (to === null) return null;
  let from: number | null;
  if (start.half !== null) from = minuteOf(start.clock, start.half, false);
  else {
    // The half written once at the end covers both, unless that would put the start after the end.
    const sameHalf = minuteOf(start.clock, endHalf === "noon" ? "pm" : endHalf, false);
    const morning = minuteOf(start.clock, "am", false);
    from = sameHalf !== null && sameHalf < to ? sameHalf : morning;
    // "من ٩ إلى ٨ مساء" is a ٦ read as a ٩, not eleven hours in the clinic.
    if (from === morning && from !== null && to - from > LONGEST_GUESSED_WINDOW) return null;
  }
  if (from === null) return null;
  // Past midnight: "6 م إلى 1 ص" ends the next day.
  return sound(from, to <= from && endHalf === "am" ? to + 24 * 60 : to);
}

function sound(from: number, until: number): Window | null {
  if (from < EARLIEST_START || until - from < SHORTEST_WINDOW || until - from > LONGEST_WINDOW || until > 30 * 60) return null;
  return { start: from, end: until };
}

/** Every window in a stretch of tokens. `broken` when any hour in it could not be read whole. */
function readHours(stretch: readonly Token[]): HourReading {
  const windows: Window[] = [];
  let broken = false;
  const isHourWord = (token: Token | undefined) => token?.kind === "word" && HOUR_WORD.test(token.text);
  const clockAt = (index: number) => {
    const token = stretch[index];
    if (token?.kind !== "clock") return null;
    const next = stretch[index + 1];
    return next?.kind === "half" ? { clock: token, half: next.half, next: index + 2 } : { clock: token, half: null, next: index + 1 };
  };
  for (let index = 0; index < stretch.length; index += 1) {
    const token = stretch[index];
    if (token.kind === "phone" && windows.length > 0) break;
    if (token.kind === "gap") broken = true;
    if (token.kind === "word") {
      if (UNCLOCKED.test(token.text)) broken = true;
      else if (OTHER_HOURS.test(token.text)) {
        while (index + 1 < stretch.length && !clinicAgain(stretch[index + 1])) index += 1;
      } else if (windows.length > 0 && !isHourWord(token) && !SITTING_WORD.test(token.text)) break;
      continue;
    }
    const first = clockAt(index);
    if (!first) continue;
    let cursor = first.next;
    const joiner = stretch[cursor];
    const joined = joiner?.kind === "to" || (joiner?.kind === "sep" && /[-:/]/.test(joiner.text)) || (isHourWord(joiner) && /^لل/.test((joiner as { text: string }).text));
    if (joined) {
      cursor += 1;
      while (stretch[cursor]?.kind === "to" || isHourWord(stretch[cursor]) || (joiner.kind === "to" && stretch[cursor]?.kind === "sep")) cursor += 1;
      const second = clockAt(cursor);
      if (second) {
        const window = windowOf(first, second);
        if (window) windows.push(window);
        else broken = true;
        index = second.next - 1;
        continue;
      }
      if (joiner.kind !== "sep") {
        broken = true;
        index = cursor - 1;
        continue;
      }
    }
    let lead = index - 1;
    while (isHourWord(stretch[lead])) lead -= 1;
    const introduced = stretch[lead]?.kind === "from" || lead < index - 1 || first.half !== null;
    // "يوميا حتى الساعة 3": the end of a window whose start is not written.
    // "من ا ظ : 7 م": seven is where a window ENDS, and the start before it was not read.
    const closes = stretch[lead]?.kind === "to" || (stretch[lead]?.kind === "sep" && lead > 0 && stretch[lead - 1].kind !== "half" && stretch[lead - 1].kind !== "clock");
    const window = introduced && !closes ? windowOf(first, null) : null;
    if (window) windows.push(window);
    else broken = true;
    index = first.next - 1;
  }
  windows.sort((a, b) => a.start - b.start);
  for (let index = 1; index < windows.length; index += 1) {
    const previous = windows[index - 1];
    if ((previous.end ?? previous.start + 60) > windows[index].start) broken = true;
  }
  if (windows.length > 1 && windows.some((window) => window.end === null)) broken = true;
  if (windows.length > 3) broken = true;
  return { windows, broken };
}

function clinicAgain(token: Token): boolean {
  return token.kind === "word" && CLINIC_AGAIN.test(token.text);
}

// ── The week ──────────────────────────────────────────────────────────────────────────────────────

type Group =
  /** `at`..`end` are token positions, the days and the separators between them. */
  | { kind: "days"; days: number[]; at: number; end: number; off: boolean; ranged: boolean }
  | { kind: "daily"; at: number; end: number };

/** Every run of days and every "daily", in order; null when the days themselves cannot be trusted. */
function weekGroups(list: readonly Token[]): Group[] | null {
  const groups: Group[] = [];
  let index = 0;
  while (index < list.length) {
    const token = list[index];
    if (token.kind === "daily") {
      const last = groups[groups.length - 1];
      // "طوال ايام الاسبوع يوميا" says it twice.
      if (last?.kind === "daily" && list.slice(last.end, index).every((between) => between.kind === "sep" || between.kind === "quiet")) last.end = index + 1;
      else groups.push({ kind: "daily", at: index, end: index + 1 });
      index += 1;
      continue;
    }
    if (token.kind !== "day") {
      index += 1;
      continue;
    }
    const start = index;
    const days: number[] = [];
    const joins: string[] = [];
    let cursor = index;
    let ranged = false;
    for (;;) {
      const day = list[cursor];
      if (day?.kind !== "day") break;
      days.push(day.day);
      cursor += 1;
      let look = cursor;
      let join = "";
      while (look < list.length) {
        const between = list[look];
        if (between.kind === "sep") join += between.text;
        else if (between.kind === "to") join += "→";
        else if (between.kind === "gap") return null;
        else if (between.kind !== "quiet") break;
        look += 1;
      }
      const next = list[look];
      if (next?.kind !== "day") {
        if (next?.kind === "word" && (join !== "" || next.and) && (almostADay(next.text) || list[look + 1]?.kind === "gap")) return null;
        break;
      }
      joins.push(join);
      if (join.includes("→")) ranged = true;
      cursor = look;
    }
    let before = start - 1;
    while (before >= 0 && (list[before].kind === "quiet" || list[before].kind === "sep")) before -= 1;
    const lead = list[before];
    if (lead?.kind === "gap") return null;
    if (lead?.kind === "word" && almostADay(lead.text)) return null;
    const fromBefore = lead?.kind === "from";
    if (ranged || (fromBefore && days.length === 2 && /^[-:]+$/.test(joins[0] ?? ""))) {
      if (days.length !== 2) return null;
      const from = weekPosition(days[0]);
      const to = weekPosition(days[1]);
      if (to <= from) return null;
      groups.push({ kind: "days", days: SATURDAY_FIRST.slice(from, to + 1), at: start, end: cursor, off: false, ranged: true });
    } else {
      if (fromBefore) return null;
      // "السبت - الخميس" with no "من" is a list of two or the whole week; near days are always a list.
      if (days.length === 2 && /[-:]/.test(joins[0]) && Math.abs(weekPosition(days[1]) - weekPosition(days[0])) >= 4) return null;
      groups.push({ kind: "days", days, at: start, end: cursor, off: false, ranged: false });
    }
    index = cursor;
  }
  return markDaysOff(list, groups) ? groups : null;
}

/** "عدا الجمعة", "الراحة الاسبوعية: الخميس", "الجمعة إجازة". False when an off word stands with no day of its own. */
function markDaysOff(list: readonly Token[], groups: Group[]): boolean {
  const skipQuiet = (from: number, step: 1 | -1) => {
    let index = from;
    while (list[index]?.kind === "quiet" || (list[index]?.kind === "sep" && (list[index] as { text: string }).text !== "و")) index += step;
    return index;
  };
  for (let index = 0; index < list.length; index += 1) {
    const token = list[index];
    if (token.kind !== "except" && token.kind !== "off") continue;
    const nextAt = skipQuiet(index + 1, 1);
    const next = groups.find((group) => group.kind === "days" && group.at === nextAt);
    const previous = groups.find((group) => group.kind === "days" && group.end === skipQuiet(index - 1, -1) + 1);
    if (token.kind === "except") {
      // "ماعدا الكبير والجمعة": a word stands where the first day off should be.
      if (!next || next.kind !== "days") return false;
      next.off = true;
      continue;
    }
    if (previous?.kind === "days" && (previous.off || !token.definite)) previous.off = true;
    else if (next?.kind === "days") next.off = true;
    else if (previous?.kind === "days") previous.off = true;
    else if (list[nextAt]?.kind === "word" && /^(الرسميه|رسميه)$/.test((list[nextAt] as { text: string }).text)) continue;
    else return false;
  }
  return true;
}

function sameDays(left: Iterable<number>, right: Iterable<number>): boolean {
  return inWeekOrder(left).join() === inWeekOrder(right).join();
}

/** The word a stretch opens on that says the hours or the "daily" after it are not the clinic's. */
function aboutSomethingElse(list: readonly Token[], group: Group): boolean {
  const at = group.at;
  const after = list.slice(group.end, group.end + 4).flatMap((token) => (token.kind === "word" ? [token.text] : []));
  if (after.slice(0, 2).some((text) => /مناديب|مندوب/.test(text)) || /عمليات$/.test(after[0] ?? "")) return true;
  let seen = 0;
  for (let index = at - 1; index >= 0 && seen < 3; index -= 1) {
    const token = list[index];
    if (token.kind === "word") {
      if (/^(ال|و|وال)?مواعيد$|^الكشف$|^العمل$/.test(token.text)) return false;
      if (NOT_THE_CLINIC.test(token.text)) return true;
      if (group.kind === "days" && MEDICAL_PLACE.test(token.text)) {
        const words = list.slice(Math.max(0, index - 12), index).flatMap((earlier) => (earlier.kind === "word" ? [earlier.text] : []));
        return !words.some((word) => POST_WORD.test(word));
      }
      seen += 1;
    } else if (token.kind === "phone" || token.kind === "day" || token.kind === "daily" || token.kind === "clock") return false;
  }
  return false;
}

/** "عيادة دمياط يوميا": the days of one NAMED branch, so the plate carries more than one. */
function namesABranch(list: readonly Token[], at: number): boolean {
  const before: string[] = [];
  for (let index = at - 1; index >= 0 && before.length < 4; index -= 1) {
    const token = list[index];
    if (token.kind === "word") before.push(token.text);
    else if (token.kind === "phone" || token.kind === "day" || token.kind === "clock" || token.kind === "daily") break;
  }
  const clinicAt = before.findIndex((word) => word === "عياده" || word === "فرع");
  if (clinicAt <= 0) return false;
  const named = before[clinicAt - 1];
  return !/^(ا|ا د|د|دكتور|دكتوره|الدكتور|الدكتوره|الاستاذ|استاذ|دكاتره)$/.test(named) && !/^(مواعيد|المواعيد|العمل)$/.test(named);
}

/**
 * Read in part, with something lost right beside the days off: "… العطلة الأسبوعية الجمعة" was "الخميس -
 * الجمعة" behind a pipe. An exception that names Friday closes the list itself ("ماعدا الجمعة"), so only the
 * weekly day off, and an exception that leaves Friday open, are doubted.
 */
function losesADayOff(list: readonly Token[], groups: readonly Group[]): boolean {
  return groups.some((group) => {
    if (group.kind !== "days" || !group.off) return false;
    if (offWordBefore(list, group.at) !== "off" && group.days.includes(FRIDAY)) return false;
    return list.slice(Math.max(0, group.at - 4), group.end + 2).some((token) => token.kind === "gap");
  });
}

/** "دكتور … عيادة المدينة … كل يوم ماعدا السبت", read in part: the other half of the plate is another clinic of his. */
function opensABranchPanel(list: readonly Token[], groups: readonly Group[]): boolean {
  const first = Math.min(...groups.map((group) => group.at));
  return list.slice(0, first).some((token, index) => {
    const next = list[index + 1];
    const before = list[index - 1];
    if (token.kind !== "word" || token.text !== "عياده" || next?.kind !== "word") return false;
    return !(before?.kind === "word" && /^(ال)?مواعيد$/.test(before.text)) && !NOT_A_PLACE.test(next.text);
  });
}

/** The first day of this list is the first one written: a word that opens a timetable stands before it, or hours do. */
function opensWhole(list: readonly Token[], all: readonly Group[], group: Group): boolean {
  let index = group.at - 1;
  while (list[index]?.kind === "sep") index -= 1;
  const token = list[index];
  if (!token) return false;
  if (token.kind === "half" || token.kind === "clock") return all.some((earlier) => earlier.at < group.at);
  return token.kind === "quiet" || (token.kind === "word" && (CLINIC_AGAIN.test(token.text) || /^(ال)?(تواجد|زياره)$/.test(token.text)));
}

/** "… السبت الاثنين … عيادة الشرفا : الأحد والأربعاء": another clinic opens between two sets of days. */
function changesBranch(list: readonly Token[], groups: readonly Group[]): boolean {
  const from = Math.min(...groups.map((group) => group.end));
  const to = Math.max(...groups.map((group) => group.at));
  return list.slice(from, to).some((token) => token.kind === "word" && (token.text === "عياده" || token.text === "فرع"));
}

/**
 * The timetable one sign's text gives, or null when it gives none that is certain.
 *
 * `partly`: the reader could not read the whole sign. It writes "…" where it lost something, and a list of
 * days touching one is refused above; what it cannot mark is a line whose first day fell outside the photo.
 * So on such a sign a LIST of days counts only when the word that opens it ("المواعيد", "أيام") was read too.
 */
export function readSignTimetable(text: string | null | undefined, options: { partly?: boolean } = {}): SignTimetable | null {
  if (!text) return null;
  const list = tokens(text);
  if (NOT_AN_ORDINARY_WEEK.test(fold(text))) return null;
  const all = weekGroups(list);
  if (!all || all.length === 0) return null;

  const groups = all.filter((group) => !(group.kind === "daily" && aboutSomethingElse(list, group)));
  if (groups.length === 0) return null;
  if (groups.some((group) => namesABranch(list, group.at)) || changesBranch(list, groups)) return null;
  if (options.partly && (opensABranchPanel(list, groups) || losesADayOff(list, groups))) return null;
  if (groups.some((group) => group.kind === "days" && !group.off && aboutSomethingElse(list, group))) return null;
  if (options.partly && groups.some((group) => group.kind === "days" && !group.off && !group.ranged && !opensWhole(list, all, group))) return null;
  const dailies = groups.filter((group) => group.kind === "daily");
  const open = groups.filter((group): group is Extract<Group, { kind: "days" }> => group.kind === "days" && !group.off);
  const off = groups.filter((group): group is Extract<Group, { kind: "days" }> => group.kind === "days" && group.off);
  if (dailies.length > 1) return null;
  if (list.filter((token) => token.kind === "word" && /^(ال|و|وال)?مواعيد$/.test(token.text)).length > 1 && groups.length > 1) return null;

  const offDays = new Set(off.flatMap((group) => group.days));
  const openDays = new Set(open.flatMap((group) => group.days));
  if ([...openDays].some((day) => offDays.has(day))) return null;
  const everyDay = SATURDAY_FIRST.filter((day) => !offDays.has(day));
  if (everyDay.length === 0) return null;
  // "عدا الخميس …" on a sign read in part: most such signs go on "والجمعة", and a wire or the frame hid it.
  if (options.partly && offDays.has(THURSDAY) && !offDays.has(FRIDAY) && !openDays.has(FRIDAY)) return null;

  const nextGroupAt = (after: number) => Math.min(list.length, ...all.filter((group) => group.at >= after).map((group) => group.at));
  const stretchAfter = (group: Group) => list.slice(group.end, nextGroupAt(group.end));
  const firstAt = Math.min(...all.map((group) => group.at));
  const leading = list.slice(lastPhoneBefore(list, firstAt), firstAt);

  // "يوميا من 7 إلى 11 - عدا الخميس من 12 إلى 3": Thursday has other hours; it is not a day off.
  const hoursBeforeAnOffDay = off.some((group) => {
    const own = readHours(stretchAfter(group));
    if (own.windows.length === 0 && !own.broken) return false;
    const earlier = readHours(list.slice(0, group.at));
    return earlier.windows.length > 0;
  });
  if (hoursBeforeAnOffDay && off.some((group) => /except/.test(offWordBefore(list, group.at)))) return null;

  let days: number[];
  let fridayUnsaid = false;
  let groupsWithHours: Array<{ days: number[]; hours: HourReading }>;

  if (dailies.length === 1) {
    const daily = dailies[0];
    const adjacent = open.length === 1 && list.slice(daily.end, open[0].at).every((token) => token.kind === "sep" || token.kind === "quiet" || token.kind === "from");
    const andFriday = open.length === 1 && sameDays(open[0].days, [FRIDAY]);
    if (open.length === 0) {
      fridayUnsaid = offDays.size === 0;
      days = fridayUnsaid ? everyDay.filter((day) => day !== FRIDAY) : [...everyDay];
      groupsWithHours = [{ days, hours: hoursAround(list, groups, leading) }];
    } else if (andFriday && !offDays.has(FRIDAY)) {
      const own = readHours(stretchAfter(open[0]));
      const between = list.slice(daily.end, open[0].at);
      const joined = between.length === 0 || between.every((token) => token.kind === "sep" || token.kind === "quiet");
      const immediately = list[open[0].end];
      if (joined) {
        days = [...everyDay];
        groupsWithHours = [{ days, hours: own.windows.length > 0 ? own : readHours(leading) }];
      } else if (immediately?.kind === "from" || immediately?.kind === "clock") {
        days = [...everyDay];
        const rest = readHours(between);
        groupsWithHours = [
          { days: days.filter((day) => day !== FRIDAY), hours: rest },
          { days: [FRIDAY], hours: own },
        ];
      } else return null;
    } else if (adjacent && open[0].days.length > 1) {
      days = inWeekOrder(open[0].days);
      groupsWithHours = [{ days, hours: hoursAround(list, open, leading) }];
    } else if (sameDays(openDays, everyDay)) {
      days = inWeekOrder(openDays);
      groupsWithHours = open.map((group) => ({ days: group.days, hours: readHours(stretchAfter(group)) }));
    } else return null;
  } else if (open.length > 0) {
    // "الخميس اجازة ويوم الجمعة من 2": the other days are not written at all.
    if (offDays.size > 0 && openDays.size < 2) return null;
    if (sameDays(openDays, [FRIDAY])) return null;
    const lead = readHours(leading);
    const own = open.map((group) => ({ days: group.days, hours: readHours(stretchAfter(group)) }));
    const ownHours = own.some((group) => group.hours.windows.length > 0);
    // Hours stand before the first day and that day has its own: a day in front of it was not read.
    if (lead.windows.length > 0 && own[0].hours.windows.length > 0) return null;
    days = inWeekOrder(openDays);
    groupsWithHours = ownHours || own.some((group) => group.hours.broken) ? own : [{ days, hours: lead }];
  } else {
    days = [...everyDay];
    groupsWithHours = [{ days, hours: hoursAround(list, groups, leading) }];
  }

  // On a sign read in part, a plain "daily" with something lost after it may have lost its day off; and one
  // with no hours beside it and no word that opens a timetable may be the end of another word (التليفزيونية).
  if (options.partly && fridayUnsaid) {
    const { at, end } = dailies[0];
    if (list.slice(end).some((token) => token.kind === "gap")) return null;
    const beside = [...list.slice(Math.max(0, at - 8), at), ...list.slice(end, end + 8)];
    if (!opensWhole(list, all, dailies[0]) && !beside.some((token) => token.kind === "clock" || token.kind === "from" || token.kind === "to")) return null;
  }
  return { days: inWeekOrder(days), fridayUnsaid, windows: windowsFor(inWeekOrder(days), groupsWithHours) };
}

function offWordBefore(list: readonly Token[], at: number): string {
  for (let index = at - 1; index >= 0; index -= 1) {
    const token = list[index];
    if (token.kind === "except" || token.kind === "off") return token.kind;
    if (token.kind !== "quiet" && token.kind !== "sep") return "";
  }
  return "";
}

function lastPhoneBefore(list: readonly Token[], at: number): number {
  for (let index = at - 1; index >= 0; index -= 1) if (list[index].kind === "phone") return index + 1;
  return 0;
}

/** The hours of a sign with ONE set of days: before them, between them and the days off, or after. */
function hoursAround(list: readonly Token[], groups: readonly Group[], leading: readonly Token[]): HourReading {
  const pieces: Token[][] = [[...leading]];
  const ordered = [...groups].sort((a, b) => a.at - b.at);
  ordered.forEach((group, index) => {
    const until = ordered[index + 1]?.at ?? list.length;
    const phone = list.findIndex((token, position) => position >= group.end && position < until && token.kind === "phone");
    pieces.push(list.slice(group.end, phone === -1 ? until : phone));
  });
  const readings = pieces.map((piece) => readHours(piece));
  const found = readings.filter((reading) => reading.windows.length > 0);
  if (readings.some((reading) => reading.broken) || found.length !== 1) return { windows: [], broken: true };
  return found[0];
}

/** One window or more for every day, or null: half a week's hours are not the sign's hours. */
function windowsFor(days: readonly number[], groups: ReadonlyArray<{ days: number[]; hours: HourReading }>): SignWindow[] | null {
  const out: SignWindow[] = [];
  for (const group of groups) {
    if (group.hours.broken || group.hours.windows.length === 0) return null;
    for (const weekday of group.days) {
      for (const window of group.hours.windows) out.push({ weekday, startMinute: window.start, endMinute: window.end });
    }
  }
  if (!days.every((day) => out.some((window) => window.weekday === day))) return null;
  out.sort((a, b) => weekPosition(a.weekday) - weekPosition(b.weekday) || a.startMinute - b.startMinute);
  for (let index = 1; index < out.length; index += 1) {
    const previous = out[index - 1];
    if (previous.weekday === out[index].weekday && (previous.endMinute ?? previous.startMinute + 60) > out[index].startMinute) return null;
  }
  return out;
}

// ── The photo ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The timetable on THIS doctor's own sign, from the reading kept with his clinic.
 *
 * Only a confirmed sign (`match`) of a doctor on the clinics' list; only a sign that names him and nobody
 * else; and when two of his signs in the photo give two different weeks, or one of them names days that
 * cannot be read, nothing is taken. A plate with
 * hours and no name on it is his only when no other person is named anywhere in the photo.
 */
export function timetableOnHisSign(input: {
  check: Pick<PhoenixCrmSignboardCheck, "verdict" | "signs"> | null;
  customerName: string;
}): (SignTimetable & { text: string }) | null {
  const { check, customerName } = input;
  if (!check || check.verdict !== "match" || !Array.isArray(check.signs)) return null;
  const naming = { customerName, listType: "PM" as const, photoBrick: null };
  const ownSigns = check.signs.filter((sign) => signNamesCustomerOnSign(sign, naming).matches === true);
  if (ownSigns.length === 0) return null;
  const isTheCustomer = (name: string) => signNamesCustomerOnSign({ ...ownSigns[0], personNames: [name], placeNames: [], text: null }, naming).matches === true;
  const aloneOn = (sign: PhoenixCrmSign) => sign.personNames.every(isTheCustomer);
  const strangers = check.signs.some((sign) => sign.personNames.some((name) => !isTheCustomer(name)));
  const mine = [...ownSigns.filter(aloneOn), ...(strangers ? [] : check.signs.filter((sign) => !ownSigns.includes(sign) && isBareTimetable(sign) && standsWhole(sign)))];

  const found = mine
    .filter((sign) => sign.legibility === "clear" || sign.legibility === "partial")
    .map((sign) => ({ text: sign.text, reading: readSignTimetable(sign.text, { partly: sign.legibility !== "clear" }) }))
    .filter((entry): entry is { text: string; reading: SignTimetable } => entry.reading !== null && entry.text !== null);
  if (found.length === 0) return null;
  // Days stand on another of his signs in the same photo and could not be read: they may say otherwise.
  if (mine.some((sign) => !found.some((entry) => entry.text === sign.text) && namesDays(sign.text))) return null;
  if (found.some((entry) => !sameDays(entry.reading.days, found[0].reading.days))) return null;
  // A label with days of its own stuck on his plate is the newer word, and nobody read it as his.
  if (check.signs.some((sign) => sign.personNames.length === 0 && !mine.includes(sign) && namesDays(sign.text) && ownSigns.some((own) => liesOn(sign, own)))) return null;
  const best = found.find((entry) => entry.reading.windows !== null) ?? found[0];
  return { ...best.reading, text: best.text };
}

/** A paper that says "مواعيد العيادة" and nothing about whose, or what kind of, clinic: a neighbour's plate says one of the two. */
function isBareTimetable(sign: PhoenixCrmSign): boolean {
  if (sign.personNames.length > 0 || sign.placeNames.length > 0 || sign.kind === "other" || !sign.text) return false;
  const text = fold(sign.text);
  return /مواعيد|ميعاد/.test(text) && !/استشار|اخصائ|دكتور|امراض|طب|جراح|عقم|نساء|اسنان|جلد|عظام|معمل|تحاليل|صيدلي|اشعه|شرك|مركز|مستشفي/.test(text);
}

/** The whole of it is in the photo. A plate the frame cuts through is as likely the neighbour's, or half a list. */
function standsWhole(sign: PhoenixCrmSign): boolean {
  const { box } = sign;
  return box !== null && box.left > 0.01 && box.top > 0.01 && box.left + box.width < 0.99;
}

/** The middle of one sign falls inside another: a label stuck on the plate. */
function liesOn(label: PhoenixCrmSign, plate: PhoenixCrmSign): boolean {
  if (!label.box || !plate.box) return false;
  const across = label.box.left + label.box.width / 2 - plate.box.left;
  const down = label.box.top + label.box.height / 2 - plate.box.top;
  return across >= 0 && across <= plate.box.width && down >= 0 && down <= plate.box.height;
}

/** Does this text name a day of the week, a "daily" or a day off, whether or not it can be read? */
export function namesDays(text: string | null | undefined): boolean {
  return Boolean(text) && tokens(text ?? "").some((token) => token.kind === "day" || token.kind === "daily" || token.kind === "except" || token.kind === "off");
}
