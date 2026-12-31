/**
 * How Fino says a day, a count, an amount and a job in English and in Egyptian Arabic. Pure.
 *
 * In the texts, `{n}` is the person's own name and `{اضغط|اضغطي}` is how Arabic speaks to a man or to a woman; the
 * browser side puts both in (src/components/fino/fino-engine.js).
 */
import type { FinoText } from "./types.ts";

const DAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** "Monday 28 December", with the year only when it is not the year we are in. An unreadable day is a dash. */
export function dayText(iso: string | null | undefined, today: string): FinoText {
  const found = ISO_DAY.exec(String(iso ?? ""));
  if (!found) return { ar: "—", en: "—" };
  const [, year, month, day] = found;
  const weekday = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();
  const tail = year === today.slice(0, 4) ? "" : ` ${year}`;
  return {
    ar: `${DAY_AR[weekday]} ${Number(day)} ${MONTH_AR[Number(month) - 1]}${tail}`,
    en: `${DAY_EN[weekday]} ${Number(day)} ${MONTH_EN[Number(month) - 1]}${tail}`,
  };
}

/** "December" for `YYYY-MM`, with the year only when it is not the year we are in. */
export function monthText(month: string, today: string): FinoText {
  const index = Number(month.slice(5, 7)) - 1;
  const tail = month.slice(0, 4) === today.slice(0, 4) ? "" : ` ${month.slice(0, 4)}`;
  return { ar: `${MONTH_AR[index]}${tail}`, en: `${MONTH_EN[index]}${tail}` };
}

/** One day, or a first and a last day. */
export function spanText(start: string, end: string | null | undefined, today: string): FinoText {
  const from = dayText(start, today);
  if (!end || end.slice(0, 10) === start.slice(0, 10)) return from;
  const to = dayText(end, today);
  return { ar: `${from.ar} إلى ${to.ar}`, en: `${from.en} to ${to.en}` };
}

/** Whole calendar days from one day to another; negative when it has passed. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

export function shiftDay(iso: string, days: number): string {
  return new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** A number as a person reads it: 2,318 and 1.5, never 1.50. */
export function figure(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
}

/** The Arabic word after a count of people: one person came, two or more came. */
export const agreeAr = (count: number, one: string, more: string): string => (count === 1 ? one : more);

/**
 * Arabic counts in four shapes: one, two, three to ten, and the rest. `one` and `two` are whole phrases ("طلب واحد",
 * "طلبين"); `few` and `many` follow the number ("3 طلبات", "11 طلب").
 */
export function countAr(count: number, one: string, two: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count === 2) return two;
  return `${figure(count)} ${Number.isInteger(count) && count >= 3 && count <= 10 ? few : many}`;
}

export function countEn(count: number, one: string, many = `${one}s`): string {
  return `${figure(count)} ${count === 1 ? one : many}`;
}

export function daysText(count: number): FinoText {
  if (count === 0.5) return { ar: "نص يوم", en: "half a day" };
  return { ar: countAr(count, "يوم واحد", "يومين", "أيام", "يوم"), en: countEn(count, "day") };
}

export function moneyText(value: number): FinoText {
  return { ar: `${figure(value)} جنيه`, en: `EGP ${figure(value)}` };
}

/** A weekday by its number, Sunday 0. */
export const weekdayText = (weekday: number): FinoText => ({ ar: DAY_AR[weekday] ?? "", en: DAY_EN[weekday] ?? "" });

/** A minute of the day on the clock: "6:00 PM", «6:00 مساءً». Past midnight it starts again. */
export function clockText(minute: number): FinoText {
  const day = ((minute % 1440) + 1440) % 1440;
  const hour = Math.floor(day / 60);
  const digits = `${hour % 12 || 12}:${String(day % 60).padStart(2, "0")}`;
  return { ar: `${digits} ${hour < 12 ? "صباحاً" : "مساءً"}`, en: `${digits} ${hour < 12 ? "AM" : "PM"}` };
}

/** A share as a person reads it: 0.876 is "87.6%". */
export function percentText(share: number): string {
  return `${figure(Math.round(share * 1000) / 10)}%`;
}

/** An amount in a column whose head already says EGP: no piastres. */
export const wholeText = (value: number) => figure(Math.round(value));

export const isWoman = (gender: string | null | undefined) => String(gender ?? "").trim().toLowerCase() === "female";

/** The job titles on the employee records, in Arabic. A title not here keeps its own words. */
const JOB_AR: Record<string, readonly [string, string]> = {
  "Admin Assistant": ["مساعد إداري", "مساعدة إدارية"],
  Buffet: ["بوفيه", "بوفيه"],
  CEO: ["الرئيس التنفيذي", "الرئيسة التنفيذية"],
  "District Sales Manager": ["مدير منطقة", "مديرة منطقة"],
  "Finance and Admin Manager": ["مدير المالية والإدارة", "مديرة المالية والإدارة"],
  "Financial Advisor": ["مستشار مالي", "مستشارة مالية"],
  "Group Product Manager": ["مدير مجموعة منتجات", "مديرة مجموعة منتجات"],
  "HR Manager": ["مدير الموارد البشرية", "مديرة الموارد البشرية"],
  "HR Operations Specialist": ["أخصائي عمليات موارد بشرية", "أخصائية عمليات موارد بشرية"],
  "Marketing Manager": ["مدير التسويق", "مديرة التسويق"],
  "Medical Representative": ["مندوب طبي", "مندوبة طبية"],
  "National Sales Manager": ["مدير مبيعات قومي", "مديرة مبيعات قومية"],
  "Product Manager": ["مدير منتج", "مديرة منتج"],
  "Quality Consultant": ["استشاري جودة", "استشارية جودة"],
  "Regional Sales Manager": ["مدير مبيعات إقليمي", "مديرة مبيعات إقليمية"],
  "Regulatory Affairs Supervisor": ["مشرف شؤون تنظيمية", "مشرفة شؤون تنظيمية"],
  "SFE Manager": ["مدير SFE", "مديرة SFE"],
  "Senior District Manager": ["مدير منطقة أول", "مديرة منطقة أولى"],
  "Senior Medical Representative": ["مندوب طبي أول", "مندوبة طبية أولى"],
  "Senior Product Manager": ["مدير منتج أول", "مديرة منتج أولى"],
  "Talent Acquisition": ["مسؤول توظيف", "مسؤولة توظيف"],
  "Toll Manufacturing Manager (TMM)": ["مدير التصنيع لدى الغير", "مديرة التصنيع لدى الغير"],
  "Training Manager": ["مدير التدريب", "مديرة التدريب"],
};

export function jobText(title: string | null | undefined, gender?: string | null): FinoText {
  const en = String(title ?? "").trim();
  if (!en) return { ar: "—", en: "—" };
  return { ar: JOB_AR[en]?.[isWoman(gender) ? 1 : 0] ?? en, en };
}

/** The leave types by the word Phoenix prints ("Annual Vacation"). */
const LEAVE_AR: Record<string, FinoText> = {
  "Annual Vacation": { ar: "سنوية", en: "Annual" },
  "Compensatory Day": { ar: "يوم بدل", en: "Compensatory day" },
  "Emergency Vacation": { ar: "عارضة", en: "Emergency" },
  Other: { ar: "نوع آخر", en: "Other" },
  "Sick Vacation": { ar: "مرضية", en: "Sick" },
};

export function leaveText(label: string): FinoText {
  return LEAVE_AR[label] ?? { ar: label, en: label };
}

/** The first name a person is called by: "Dr Karim", «دكتور كريم», «دكتورة منى». */
export function callText(person: { displayName: string; gender: string | null; nameAr: string | null }): FinoText {
  const en = firstName(person.displayName);
  const ar = firstName(person.nameAr ?? "");
  return { ar: `${isWoman(person.gender) ? "دكتورة" : "دكتور"} ${ar || en}`, en: `Dr ${en}` };
}

/** "Abd El Rahman" and «عبد الرحمن» are one name, not "Abd". */
function firstName(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => !/^dr\.?$/i.test(part));
  if (/^(abd|abdel|abdul|عبد)$/i.test(parts[0] ?? "") && parts[1]) {
    const second = /^(el|al)$/i.test(parts[1]) && parts[2] ? `${parts[1]} ${parts[2]}` : parts[1];
    return `${parts[0]} ${second}`;
  }
  // «نور الدين», «منة الله», «أبو بكر»: the second half belongs to the first.
  if (/^(الدين|الله)$/.test(parts[1] ?? "")) return `${parts[0]} ${parts[1]}`;
  if (/^(abo|abou|abu|أبو|ابو)$/i.test(parts[0] ?? "") && parts[1]) return `${parts[0]} ${parts[1]}`;
  return parts[0] ?? "";
}
