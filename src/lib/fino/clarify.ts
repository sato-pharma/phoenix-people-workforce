/**
 * Fino asks back (owner, 28 Dec 2026: "make fino reply with a question to understand more, example which month do u
 * mean ?"). Pure, shared by the browser, which asks, and the server, which checks what comes back.
 *
 * A question about a month or a day is asked back only when the person's own words leave it open. The chosen period
 * travels with the question: `ded~2026-11`, `plan~2026-12-28`.
 */
import { LITTLE, normal } from "./match.ts";
import type { FinoText } from "./types.ts";
import { dayText, monthText, shiftDay } from "./words.ts";

type Period = {
  /** Months or days from now, as he offers them: the likeliest first. */
  offer: number[];
  /** How far he can go from now, both ends included. */
  from: number;
  to: number;
  kind: "day" | "month";
  /** Nothing before it is on the page. */
  first?: string;
  /** "Q4" is a period of this question too: `smon~2026-Q4`. */
  quarters?: true;
  /** The question already answers for the days people mean, so he does not ask first; another day is one press away. */
  quiet?: true;
  /** The question about one period. */
  about: (when: FinoText) => FinoText;
};

const MONTHS = { from: -3, kind: "month", offer: [0, -1, -2], to: 0 } as const;
/** Sales begin on the page with the July 2026 closing, and a month not published yet is said to be so. */
const CLOSINGS = { first: "2026-07", from: -11, kind: "month", quarters: true, quiet: true, to: 0 } as const;
const about = (en: string, ar: string) => (when: FinoText): FinoText => ({ ar: `${ar} ${when.ar}`, en: `${en} ${when.en}` });

export const FINO_PERIODS: Readonly<Record<string, Period>> = {
  // The page itself begins with the September 2026 salary (PORTAL_DEDUCTIONS_FIRST_MONTH).
  ded: { ...MONTHS, about: about("My deductions in", "خصوماتي في"), first: "2026-09", offer: [...MONTHS.offer] },
  freq: { ...MONTHS, about: about("My frequency in", "الفريكونسي بتاعتي في"), offer: [...MONTHS.offer] },
  kpi: { ...MONTHS, about: about("My call rate, coverage and frequency in", "الكول ريت والكافريدج والفريكونسي في"), offer: [...MONTHS.offer] },
  plan: { about: about("My plan for", "خطتي"), from: 0, kind: "day", offer: [0, 1, 2], to: 7 },
  join: { ...MONTHS, about: about("Who joined and who left in", "مين انضم ومين ساب في"), offer: [...MONTHS.offer], quiet: true },
  newh: { ...MONTHS, about: about("Who started work in", "مين بدأ الشغل في"), from: -11, offer: [...MONTHS.offer], quiet: true },
  rplan: { about: about("The plan for", "الخطة"), from: -7, kind: "day", offer: [0, 1, -1], quiet: true, to: 7 },
  rank: { ...MONTHS, about: about("My place in Phoenix Ranks in", "ترتيبي في Phoenix Ranks في"), offer: [...MONTHS.offer] },
  rec: { about: about("What I recorded on", "سجلت إيه"), from: -14, kind: "day", offer: [0, -1, -2], quiet: true, to: 0 },
  smon: { ...CLOSINGS, about: about("Sales in", "المبيعات في"), offer: [-1, -2, -3] },
  sprod: { ...CLOSINGS, about: about("Each product against target in", "كل منتج قصاد التارجت في"), offer: [-1, -2, -3] },
  tar: { ...CLOSINGS, about: about("My achievement in", "تحقيق التارجت بتاعي في"), offer: [-1, -2, -3] },
  tcov: { ...MONTHS, about: about("Each rep's customers not covered in", "اللي مش متغطيين عند كل مندوب في"), offer: [...MONTHS.offer] },
  tfreq: { ...MONTHS, about: about("Each rep's customers short of visits in", "اللي ناقصهم فريكونسي عند كل مندوب في"), offer: [...MONTHS.offer] },
};

/** «ded~2026-11» is the question «ded» about «2026-11». */
export function splitAsked(id: string): { base: string; when: string | null } {
  const at = id.lastIndexOf("~");
  return at < 0 ? { base: id, when: null } : { base: id.slice(0, at), when: id.slice(at + 1) };
}

const shiftMonth = (month: string, by: number): string => {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
};
const periodAt = ({ kind }: Period, today: string, by: number) => (kind === "day" ? shiftDay(today, by) : shiftMonth(today.slice(0, 7), by));

const QUARTER = /^(\d{4})-Q([1-4])$/;
/** The three months of "2026-Q4", or nothing when it is no quarter. */
export function monthsOfQuarter(when: string): string[] {
  const found = QUARTER.exec(when);
  return found ? [1, 2, 3].map((at) => `${found[1]}-${String((Number(found[2]) - 1) * 3 + at).padStart(2, "0")}`) : [];
}

/** Whether he can answer this question about this period. The server asks it again of every period it is sent. */
export function mayBeAskedAbout(base: string, when: string, today: string): boolean {
  const period = FINO_PERIODS[base];
  if (!period) return false;
  if (QUARTER.test(when)) return Boolean(period.quarters) && monthsOfQuarter(when).some((month) => mayBeAskedAbout(base, month, today));
  if (period.first && when < period.first) return false;
  for (let by = period.from; by <= period.to; by += 1) if (periodAt(period, today, by) === when) return true;
  return false;
}

/** "today", "tomorrow", or the day itself: how a period is said inside a sentence. */
export function whenText(when: string, today: string): FinoText {
  const quarter = QUARTER.exec(when);
  if (quarter) return { ar: `الربع ${["الأول", "التاني", "التالت", "الرابع"][Number(quarter[2]) - 1]}`, en: `Q${quarter[2]}` };
  if (when.length === 7) return monthText(when, today);
  const near = { [shiftDay(today, -1)]: { ar: "امبارح", en: "yesterday" }, [shiftDay(today, 1)]: { ar: "بكرة", en: "tomorrow" }, [today]: { ar: "النهارده", en: "today" } }[when];
  const day = dayText(when, today);
  return near ?? { ar: `يوم ${day.ar}`, en: day.en };
}

/** The question about one period, in words: what stands in the box, and on the page of kept questions. */
export function periodQuestion(id: string, today: string): FinoText | null {
  const { base, when } = splitAsked(id);
  return when && FINO_PERIODS[base] ? FINO_PERIODS[base].about(whenText(when, today)) : null;
}

export type FinoChoice = FinoText & { id: string; note: FinoText | null };

/** The periods he offers for a question, the likeliest first. */
export function choicesOf(base: string, today: string): FinoChoice[] {
  const period = FINO_PERIODS[base];
  if (!period) return [];
  return period.offer
    .map((by) => periodAt(period, today, by))
    .filter((when) => mayBeAskedAbout(base, when, today))
    .map((when) => {
      const said = whenText(when, today);
      const day = when.length === 10 && (when === today || Math.abs(Date.parse(when) - Date.parse(today)) === 86_400_000);
      return {
        ar: said.ar.replace(/^يوم /, ""),
        en: said.en[0].toUpperCase() + said.en.slice(1),
        id: `${base}~${when}`,
        note: day ? dayText(when, today) : when === today.slice(0, 7) ? { ar: "الشهر ده", en: "This month" } : when === shiftMonth(today.slice(0, 7), -1) ? { ar: "الشهر اللي فات", en: "Last month" } : null,
      };
    });
}

// ── what the person's own words say ─────────────────────────────────────────────────────────────

/** Each already in the shape `normal` leaves it. */
const MONTH_WORDS = [
  "يناير january jan",
  "فبراير february feb",
  "مارس march",
  "ابريل april apr",
  "مايو",
  "يونيو يونيه june jun",
  "يوليو يوليه july jul",
  "اغسطس august aug",
  "سبتمبر ستمبر september sep sept",
  "اكتوبر october oct",
  "نوفمبر نوفمر november nov",
  "ديسمبر ديسمر december dec",
].map((words) => words.split(" "));
const WEEKDAY_WORDS = [
  "الاحد sunday",
  "الاثنين الاتنين monday",
  "الثلاثاء التلات الثلاث التلاتاء tuesday",
  "الاربعاء الاربع wednesday",
  "الخميس thursday",
  "الجمعه friday",
  "السبت saturday",
].map((words) => words.split(" "));
const YESTERDAY = /(^| )[بلو]?(امبارح|البارح|yesterday|embareh)( |$)/;
const BEFORE_YESTERDAY = /(^| )(اول امبارح|اول امس|day before yesterday)( |$)/;
const TOMORROW = /(^| )[بلو]?(بكره|بكرا|غدا|tomorrow|bokra|bukra)( |$)/;
const AFTER_TOMORROW = /(^| )(بعد بكره|بعد بكرا|بعد غد|day after tomorrow|after tomorrow)( |$)/;
const TODAY = /(^| )[بلو]?(النهارده|انهارده|النهاردا|انهاردا|نهارده|اليوم|انهرده|النهرده|دلوقتي|today|now|enharda|elnaharda|naharda)( |$)/;
const THIS_MONTH = /(الشهر (ده|دا|الحالي|دلوقتي)|هذا الشهر|شهر ده|this month|current month)( |$)/;
const LAST_MONTH = /(الشهر (اللي )?(فات|الفات|الماضي|السابق)|شهر فات|(last|previous|past) month)( |$)/;

/** Spelled with ى or ي, ة or ه, أ or ا, and with the digits of either alphabet: one way for all. */
const plain = (typed: string) => normal(typed.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)));
/** «لنوفمبر», «بنوفمبر» and «ونوفمبر» are the month too. */
const has = (words: string[], one: string) => words.some((word) => word === one || (/^[ء-ي]/.test(one) && /^[بلوف]/.test(word) && word.slice(1) === one));

/** Every period the words name, whether or not he can go there. */
export function periodsNamed(typed: string, kind: Period["kind"], today: string): string[] {
  const text = plain(typed);
  const words = text.split(" ");
  const found = new Set<string>();
  const month = today.slice(0, 7);
  const near = BEFORE_YESTERDAY.test(text) ? -2 : YESTERDAY.test(text) ? -1 : AFTER_TOMORROW.test(text) ? 2 : TOMORROW.test(text) ? 1 : TODAY.test(text) ? 0 : null;
  if (kind === "day") {
    if (near !== null) found.add(shiftDay(today, near));
    return [...found];
  }
  if (THIS_MONTH.test(text)) found.add(month);
  if (LAST_MONTH.test(text)) found.add(shiftMonth(month, -1));
  const numbered = /(?:^| )(?:شهر|month) (1[0-2]|[1-9])(?: |$)/.exec(text);
  MONTH_WORDS.forEach((names, index) => {
    const may = index === 4 && /(^| )(in|for|of) may( |$)/.test(text);
    if (!may && !names.some((name) => has(words, name)) && Number(numbered?.[1]) !== index + 1) return;
    // "November" is the last November there was.
    const at = `${month.slice(0, 4)}-${String(index + 1).padStart(2, "0")}`;
    found.add(at > month ? shiftMonth(at, -12) : at);
  });
  if (!found.size && near !== null) found.add(shiftDay(today, near).slice(0, 7));
  return [...found];
}

/** "Q4", «الربع الرابع», «كوارتر 4»: the last quarter of that number there was. */
function quarterNamed(typed: string, today: string): string | null {
  const text = plain(typed);
  const digit = /(?:^| )(?:q|quarter|كوارتر|الكوارتر|ربع|الربع) ?([1-4])(?: |$)/.exec(text)?.[1];
  const word = /(?:^| )(?:ال)?(?:ربع|كوارتر) (?:ال)?(اول|تاني|ثاني|تالت|ثالث|رابع|اخير)(?: |$)/.exec(text)?.[1];
  const number = digit ? Number(digit) : word ? { اخير: 4, اول: 1, تالت: 3, تاني: 2, ثالث: 3, ثاني: 2, رابع: 4 }[word] : undefined;
  if (!number) return null;
  const year = Number(today.slice(0, 4));
  return `${(number - 1) * 3 + 1 > Number(today.slice(5, 7)) ? year - 1 : year}-Q${number}`;
}

/** A weekday is the nearest one on the side the question looks to. */
function weekdaysNamed(typed: string, period: Period, today: string): string[] {
  const words = plain(typed).split(" ");
  const step = period.to > 0 ? 1 : -1;
  return WEEKDAY_WORDS.flatMap((names, weekday) => {
    if (!names.some((name) => has(words, name))) return [];
    for (let by = 0; by < 7; by += 1) {
      const day = shiftDay(today, by * step);
      if (new Date(`${day}T00:00:00Z`).getUTCDay() === weekday) return [day];
    }
    return [];
  });
}

export type FinoAsksBack = { choices: FinoChoice[]; head: FinoText; line: FinoText | null };

/**
 * What to do with a question the person typed: answer `id`, or ask back. `typed` is empty when a ready question was
 * pressed, which says its own period.
 */
export function clarify(base: string, typed: string, today: string): { ask: FinoAsksBack } | { id: string } {
  const period = FINO_PERIODS[base];
  if (!period || !typed.trim()) return { id: base };
  const quarter = period.quarters ? quarterNamed(typed, today) : null;
  if (quarter && mayBeAskedAbout(base, quarter, today)) return { id: `${base}~${quarter}` };
  const named = new Set(periodsNamed(typed, period.kind, today));
  if (period.kind === "day" && !named.size) for (const day of weekdaysNamed(typed, period, today)) named.add(day);
  const [only] = named;
  if (named.size === 1 && mayBeAskedAbout(base, only, today)) return { id: `${base}~${only}` };
  if (!named.size && period.quiet) return { id: base };
  const day = period.kind === "day";
  const far = named.size === 1 ? whenText(only, today) : null;
  return {
    ask: {
      choices: choicesOf(base, today),
      head: day ? { ar: "{تقصد|تقصدي} أنهي يوم يا {n}؟", en: "Which day do you mean, {n}?" } : { ar: "{تقصد|تقصدي} أنهي شهر يا {n}؟", en: "Which month do you mean, {n}?" },
      line: far ? { ar: `مش عندي إجابة عن ${far.ar} هنا.`, en: `I have no answer here for ${far.en}.` } : null,
    },
  };
}

/** Nothing in the words says what they are about: «مين», «ايه», one letter. He asks instead of saying he has no answer. */
export function saysNothingYet(typed: string): boolean {
  const words = plain(typed).split(" ").filter(Boolean);
  return words.length > 0 && words.every((word) => word.length < 2 || LITTLE.has(word));
}

/** Two of his questions fit the words almost equally: he asks which one, and does not take the first. */
export function fitsMoreThanOne(ranked: ReadonlyArray<readonly [string, number, number]>): boolean {
  const weight = ([, all, core]: readonly [string, number, number]) => core * 2 + all;
  return ranked.length > 1 && weight(ranked[1]) >= weight(ranked[0]) * 0.85;
}
