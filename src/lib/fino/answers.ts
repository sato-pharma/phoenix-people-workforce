/**
 * What Fino says, built from figures a page has already worked out. Pure: no read, no rule, no access here
 * (src/lib/fino/service.ts reads, each page's own function decides). Every answer is written in both languages at
 * once, so switching language never asks the server again.
 *
 * A figure that could not be read is said in words. It is never written as a zero.
 */
import type { DeductionCause, DeductionCauseLine } from "@/lib/deductions/causes";
import type { PublishedDeduction, PublishedDeductions } from "@/lib/deductions/published";
import type { SalaryPart } from "@/lib/deductions/published";
import { deductionCategoryName } from "@/lib/deductions/types";

import type { FinoAnswer, FinoCell, FinoFeeling, FinoText } from "./types.ts";
import { readHref, type FinoNotice } from "./notices.ts";
import { countAr, countEn, dayText, daysBetween, daysText, figure, leaveText, moneyText, monthText, spanText } from "./words.ts";

/** A person as Fino names them: the name opens their own page when the viewer may open it. */
export type FinoWho = { href: string | null; job: FinoText; name: FinoText };

export type Cell = FinoText | string | { href: string | null; text: FinoText };

export type Draft = {
  actions?: Array<FinoText & { href: string }>;
  advice?: { body: FinoText; title: FinoText };
  after?: { ar: [string, string]; en: [string, string]; feel: FinoFeeling };
  cols?: FinoText[];
  head: FinoText;
  line: FinoText;
  next: string[];
  num?: number[];
  rows?: Cell[][];
  show?: string;
  source: FinoText;
};

export const t = (en: string, ar: string): FinoText => ({ ar, en });

export const EMPLOYEE = t("Employee", "الموظف");
export const JOB = t("Job", "الوظيفة");
export const LINE = t("Line", "اللاين");
export const AREA = t("Area", "المنطقة");
export const MANAGER = t("Manager", "المدير");
export const REP_NAME = t("Rep", "المندوب");
export const DASH = t("—", "—");

/** "Open Leave Approvals", «افتح Leave Approvals» or «افتحي». */
export const openPage = (page: string, href: string) => ({ ar: `{افتح|افتحي} ${page}`, en: `Open ${page}`, href });

const cellIn = (language: "ar" | "en") => (cell: Cell): FinoCell => {
  if (typeof cell === "string") return cell;
  if ("text" in cell) return cell.href ? [cell.text[language], cell.href] : cell.text[language];
  return cell[language];
};

export const person = (who: FinoWho): Cell => ({ href: who.href, text: who.name });

export function buildAnswer(draft: Draft): FinoAnswer {
  const sheet = (language: "ar" | "en") => ({
    cols: (draft.cols ?? []).map((col) => col[language]),
    h: draft.head[language],
    rows: (draft.rows ?? []).map((row) => row.map(cellIn(language))),
    s: draft.line[language],
    ...(draft.advice ? { d: [draft.advice.title[language], draft.advice.body[language]] as [string, string] } : {}),
  });
  return {
    actions: draft.actions ?? [],
    ar: sheet("ar"),
    en: sheet("en"),
    next: draft.next,
    num: draft.num ?? [],
    source: draft.source,
    ...(draft.after ? { after: draft.after } : {}),
    ...(draft.show ? { show: draft.show } : {}),
  };
}

export const from = (page: string): FinoText => t(`From ${page}, just now.`, `من ${page}، دلوقتي.`);

// ── the HR Manager's questions ──────────────────────────────────────────────────────────────────

export function onLeaveAnswer(input: {
  href: string;
  people: Array<{ lastDay: string; part: string; type: string; who: FinoWho }>;
  today: string;
}): FinoAnswer {
  const count = input.people.length;
  const part = (word: string): FinoText =>
    word === "AM only" ? t(", morning only", "، الصبح بس") : word === "PM only" ? t(", evening only", "، المسا بس") : t("", "");
  return buildAnswer({
    actions: [openPage("Company Vacations", input.href)],
    after: count
      ? count === 1
        ? { ar: ["دي الإجازة المعتمدة الوحيدة يا {n}.", ""], en: ["That is the only approved one, {n}.", ""], feel: "smile" }
        : { ar: ["دول اللي إجازتهم معتمدة يا {n}.", ""], en: ["These are the approved ones, {n}.", ""], feel: "smile" }
      : { ar: ["الكل في شغله النهارده يا {n}.", ""], en: ["Everybody is at work, {n}.", ""], feel: "proud" },
    cols: [EMPLOYEE, JOB, t("Leave", "الإجازة"), t("Last day of leave", "آخر يوم إجازة")],
    head: count
      ? t(
          `${countEn(count, "person is", "people are")} on leave today.`,
          `${countAr(count, "موظف واحد", "موظفين اتنين", "موظفين", "موظف")} إجازة النهارده.`,
        )
      : t("Nobody is on leave today.", "مفيش حد إجازة النهارده."),
    line: t("Approved leave only. A request still waiting is not counted.", "الإجازات المعتمدة بس. الطلب اللي لسه مستني مش محسوب."),
    next: ["norec", "inb", "prob"],
    rows: input.people.map(({ lastDay, part: dayPart, type, who }) => {
      const leave = leaveText(type);
      const half = part(dayPart);
      return [person(who), who.job, t(leave.en + half.en, leave.ar + half.ar), dayText(lastDay, input.today)];
    }),
    show: "hol",
    source: from("Company Vacations"),
  });
}

export type FinoQueue = { count: number | null; href: string; name: FinoText; page: string };

/** Two queues can wait on one page, and one button opens it. */
const pagesOf = (queues: FinoQueue[]) => queues.filter((queue, index) => queues.findIndex((other) => other.href === queue.href) === index).map((queue) => openPage(queue.page, queue.href));

export function waitingAnswer(input: {
  href: string;
  /** `type` is null for a manager: the type of a leave is between the employee and HR. */
  leave: Array<{ days: number; end: string; start: string; type: string | null; waitingDays: number; who: FinoWho }>;
  /** Every other queue that waits for this person. `count: null` = it could not be read. */
  others: FinoQueue[];
  today: string;
}): FinoAnswer {
  const waiting = input.others.filter((queue) => (queue.count ?? 0) > 0);
  const unread = input.others.filter((queue) => queue.count === null);
  const leave = input.leave.length;
  const oldest = Math.max(0, ...input.leave.map((row) => row.waitingDays));
  const list = (language: "ar" | "en") =>
    waiting.map((queue) => `${queue.name[language]} ${figure(queue.count ?? 0)}`).join(language === "ar" ? "، " : ", ");
  const missing = unread.length
    ? t(` I could not read ${unread.map((queue) => queue.page).join(", ")}.`, ` مقدرتش أقرا ${unread.map((queue) => queue.page).join("، ")}.`)
    : t("", "");
  const also = waiting.length ? t(`Also waiting: ${list("en")}.`, `ومستني كمان: ${list("ar")}.`) : null;
  const age = leave
    ? oldest > 0
      ? t(
          `The oldest has waited ${countEn(oldest, "working day")}.`,
          `أقدمهم مستني من ${countAr(oldest, "يوم عمل واحد", "يومين عمل", "أيام عمل", "يوم عمل")}.`,
        )
      : t("They all came in today.", "كلهم وصلوا النهارده.")
    : t("", "");
  const line = t(
    `${[age.en, also?.en].filter(Boolean).join(" ")}${missing.en}`.trim() || "Every queue I read for you is empty.",
    `${[age.ar, also?.ar].filter(Boolean).join(" ")}${missing.ar}`.trim() || "كل الصفحات اللي بتستنى موافقتك فاضية.",
  );

  if (leave) {
    return buildAnswer({
      actions: [openPage("Leave Approvals", input.href), ...pagesOf(waiting).slice(0, 2)],
      after: { ar: ["دول مستنيين ردك إنت يا {n}.", ""], en: ["These wait for your answer, {n}.", ""], feel: "care" },
      cols: [EMPLOYEE, t("Leave", "الإجازة"), t("Dates", "الأيام"), t("Waiting, working days", "مستني، أيام عمل")],
      head: t(
        `${countEn(leave, "leave request is", "leave requests are")} waiting for you.`,
        `${countAr(leave, "طلب إجازة واحد مستني", "طلبين إجازة مستنيين", "طلبات إجازة مستنية", "طلب إجازة مستني")} موافقتك.`,
      ),
      line,
      next: ["disputes", "off", "norec"],
      num: [3],
      rows: input.leave.map((row) => {
        const type = row.type === null ? null : leaveText(row.type);
        const days = daysText(row.days);
        return [person(row.who), type ? t(`${type.en}, ${days.en}`, `${type.ar}، ${days.ar}`) : days, spanText(row.start, row.end, input.today), figure(row.waitingDays)];
      }),
      show: "st",
      source: from("Leave Approvals"),
    });
  }

  const total = waiting.reduce((sum, queue) => sum + (queue.count ?? 0), 0);
  return buildAnswer({
    actions: waiting.length ? pagesOf(waiting).slice(0, 3) : [openPage("Leave Approvals", input.href)],
    after: total
      ? { ar: ["مفيش إجازات، بس فيه دول يا {n}.", ""], en: ["No leave requests, but there are these, {n}.", ""], feel: "care" }
      : unread.length
        ? { ar: ["مش هقول لك خلصت قبل ما أقرا الباقي.", ""], en: ["I will not say all clear before I read the rest.", ""], feel: "care" }
        : { ar: ["مكتبك نضيف يا {n}!", ""], en: ["Your desk is clear, {n}!", ""], feel: "proud" },
    cols: waiting.length ? [t("What", "إيه"), t("How many", "العدد")] : [],
    head: total
      ? t(`${countEn(total, "thing is", "things are")} waiting for you.`, `${countAr(total, "حاجة واحدة مستنياك", "حاجتين مستنيينك", "حاجات مستنياك", "حاجة مستنياك")}.`)
      : unread.length
        ? t("Nothing is waiting in the pages I could read.", "مفيش حاجة مستنياك في الصفحات اللي قدرت أقراها.")
        : t("Nothing is waiting for your approval.", "مفيش حاجة مستنية موافقتك."),
    line: total ? t(`No leave request is waiting.${missing.en}`, `مفيش طلب إجازة مستني.${missing.ar}`) : line,
    next: ["disputes", "off", "norec"],
    num: [1],
    rows: waiting.map((queue) => [{ href: queue.href, text: queue.name }, figure(queue.count ?? 0)]),
    show: total ? "st" : undefined,
    source: from("Approvals Hub"),
  });
}

export function noRecordAnswer(input: {
  expected: number;
  href: string;
  kind: "future" | "holiday" | "weekly-off" | "working";
  people: Array<{ area: string | null; line: string | null; manager: FinoText | null; who: FinoWho }>;
  /** The sources that could not be read. Then nobody is named. */
  unread: string[];
}): FinoAnswer {
  const base = { actions: [openPage("Field Absence Calendar", input.href)], next: ["off", "inb"], source: from("Field Absence Calendar") };
  if (input.unread.length) {
    return buildAnswer({
      ...base,
      after: { ar: ["مش هتهم حد وأنا مش شايف كويس.", ""], en: ["I name nobody when I cannot see well.", ""], feel: "care" },
      head: t("I cannot say who has no record just now.", "مش قادر أقول مين ملوش تسجيل دلوقتي."),
      line: t(
        `One of the sources did not answer (${input.unread.join(", ")}), so I name nobody.`,
        `فيه مصدر مردّش (${input.unread.join("، ")})، فمش هسمّي حد.`,
      ),
    });
  }
  if (input.kind !== "working") {
    return buildAnswer({
      ...base,
      after: { ar: ["الفيلد مرتاح النهارده يا {n}.", ""], en: ["The field rests today, {n}.", ""], feel: "yum" },
      head: t("Today is a day off for the field.", "النهارده يوم راحة للفيلد."),
      line: t("Nobody is expected to record anything.", "مفيش حد مطلوب منه يسجل حاجة."),
    });
  }
  const count = input.people.length;
  return buildAnswer({
    ...base,
    after: count
      ? { ar: ["اليوم لسه ماخلصش يا {n}.", ""], en: ["The day is not over yet, {n}.", ""], feel: "curious" }
      : { ar: ["كله سجّل يا {n}!", ""], en: ["All of them, {n}!", ""], feel: "proud" },
    cols: [EMPLOYEE, LINE, AREA, MANAGER],
    head: count
      ? t(
          `${countEn(count, "person", "people")} in the field ${count === 1 ? "has" : "have"} no record today, so far.`,
          `${countAr(count, "واحد من الفيلد لسه ملوش", "اتنين من الفيلد لسه ملهمش", "من الفيلد لسه ملهمش", "من الفيلد لسه ملهمش")} أي تسجيل النهارده.`,
        )
      : t("Everybody in the field has a record today.", "كل الفيلد ليه تسجيل النهارده."),
    line: count
      ? t(
          `Out of ${figure(input.expected)}. No visit, leave, business trip or fingerprint yet. Names leave the list as the day goes on.`,
          `من ${figure(input.expected)}. لا زيارة ولا إجازة ولا مأمورية ولا بصمة لحد دلوقتي. الأسامي بتقل طول اليوم.`,
        )
      : t(
          `All ${figure(input.expected)}: a visit, a leave, a business trip or a fingerprint.`,
          `الـ ${figure(input.expected)} كلهم: زيارة أو إجازة أو مأمورية أو بصمة.`,
        ),
    rows: input.people.map((row) => [person(row.who), row.line ?? DASH, row.area ?? DASH, row.manager ?? DASH]),
    show: count ? "mg" : undefined,
  });
}

export function probationAnswer(input: {
  href: string;
  /** The page's name in this person's menu. */
  page?: string;
  people: Array<{ daysLeft: number; end: string; who: FinoWho }>;
  today: string;
  until: string;
}): FinoAnswer {
  const people = [...input.people].sort((a, b) => a.daysLeft - b.daysLeft);
  const count = people.length;
  const until = dayText(input.until, input.today);
  const first = people[0];
  const ended = people.filter((row) => row.daysLeft < 0).length;
  return buildAnswer({
    actions: [openPage(input.page ?? "Probation Cases", input.href)],
    after: count
      ? { ar: ["الأقرب مكتوب الأول يا {n}.", ""], en: ["The closest one is first, {n}.", ""], feel: "curious" }
      : { ar: ["مفيش قرار مستنيك هنا يا {n}.", ""], en: ["No decision waits here, {n}.", ""], feel: "smile" },
    cols: [EMPLOYEE, JOB, t("Probation ends", "آخر يوم في الاختبار"), t("Days left", "الأيام الباقية")],
    head: count
      ? t(
          `${countEn(count, "probation decision is", "probation decisions are")} due by ${until.en}.`,
          `${countAr(count, "قرار اختبار واحد مطلوب", "قرارين اختبار مطلوبين", "قرارات اختبار مطلوبة", "قرار اختبار مطلوب")} لحد ${until.ar}.`,
        )
      : t("No probation decision is due in the next 30 days.", "مفيش قرار اختبار مطلوب خلال 30 يوم."),
    line: first
      ? first.daysLeft < 0
        ? t(`${countEn(ended, "probation has", "probations have")} already ended with no decision written.`, `${countAr(ended, "فترة اختبار واحدة خلصت", "فترتين اختبار خلصوا", "فترات اختبار خلصت", "فترة اختبار خلصت")} من غير قرار مكتوب.`)
        : first.daysLeft === 0
          ? t("The first one ends today.", "أول واحد بيخلص النهارده.")
          : t(`The first one ends in ${daysText(first.daysLeft).en}.`, `أول واحد فاضل له ${daysText(first.daysLeft).ar}.`)
      : t("People whose decision is already written are not counted.", "اللي قراره اتكتب خلاص مش محسوب."),
    next: ["contract", "join"],
    num: [3],
    rows: people.map((row) => [person(row.who), row.who.job, dayText(row.end, input.today), row.daysLeft < 0 ? t(`${daysText(-row.daysLeft).en} late`, `متأخر ${daysText(-row.daysLeft).ar}`) : figure(row.daysLeft)]),
    show: "cal",
    source: from(input.page ?? "Probation Cases"),
  });
}

export function contractsAnswer(input: {
  href: string;
  /** `null` = the manager has not answered; `undefined` = the answers could not be read. */
  people: Array<{ date: string; opinion: "do_not_renew" | "renew" | null | undefined; who: FinoWho }>;
  today: string;
  until: string;
}): FinoAnswer {
  const people = [...input.people].sort((a, b) => a.date.localeCompare(b.date));
  const count = people.length;
  const unread = people.some((row) => row.opinion === undefined);
  const silent = people.filter((row) => row.opinion === null).length;
  const until = dayText(input.until, input.today);
  return buildAnswer({
    actions: [openPage("Contract Renewal", input.href)],
    after: { ar: ["رأي المدير جنب كل اسم يا {n}.", ""], en: ["The manager's opinion is beside each name, {n}.", ""], feel: "curious" },
    cols: [EMPLOYEE, JOB, t("Renewal due", "ميعاد التجديد"), t("Manager's opinion", "رأي المدير")],
    head: count
      ? t(
          `${countEn(count, "contract is", "contracts are")} due for renewal by ${until.en}.`,
          `${countAr(count, "عقد واحد ميعاد تجديده", "عقدين ميعاد تجديدهم", "عقود ميعاد تجديدهم", "عقد ميعاد تجديدهم")} لحد ${until.ar}.`,
        )
      : t("No contract is due for renewal in the next 30 days.", "مفيش عقد ميعاد تجديده خلال 30 يوم."),
    line: !count
      ? t("I looked 30 days ahead.", "بصيت 30 يوم قدام.")
      : unread
        ? t("The managers' opinions could not be read just now.", "مقدرتش أقرا آراء المديرين دلوقتي.")
        : silent
          ? t(
              `${countEn(silent, "manager's opinion is", "opinions are")} still missing.`,
              `لسه ناقص ${countAr(silent, "رأي واحد", "رأيين", "آراء", "رأي")}.`,
            )
          : t("Every manager has given an opinion.", "كل المديرين قالوا رأيهم."),
    next: ["prob", "holds"],
    rows: people.map((row) => [
      person(row.who),
      row.who.job,
      dayText(row.date, input.today),
      row.opinion === "renew"
        ? t("Renew", "تجديد")
        : row.opinion === "do_not_renew"
          ? t("Do not renew", "من غير تجديد")
          : row.opinion === null
            ? t("Not given yet", "لسه مقالش")
            : t("Could not be read", "متقراش"),
    ]),
    show: "cal",
    source: from("Contract Renewal"),
  });
}

export function joinedLeftAnswer(input: {
  href: string;
  joined: Array<{ day: string; who: FinoWho }>;
  left: Array<{ day: string; who: FinoWho }>;
  month: string;
  today: string;
  withoutLastDay: number;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const joined = input.joined.length;
  const left = input.left.length;
  const JOINED = t("Joined", "انضم");
  const LEFT = t("Left", "ساب");
  const rows = [...input.joined.map((row) => ({ ...row, what: JOINED })), ...input.left.map((row) => ({ ...row, what: LEFT }))].sort((a, b) =>
    b.day.localeCompare(a.day),
  );
  return buildAnswer({
    actions: [openPage("When People Leave", input.href), openPage("Employees", "/employees")],
    after:
      joined > left
        ? { ar: ["العيلة بتكبر يا {n}!", ""], en: ["The family is growing, {n}!", ""], feel: "cheer" }
        : { ar: ["دي أسامي الشهر كله يا {n}.", ""], en: ["That is the whole month, {n}.", ""], feel: "smile" },
    cols: [EMPLOYEE, JOB, t("What", "إيه"), t("Day", "اليوم")],
    head: t(
      `${joined === 0 ? "Nobody" : countEn(joined, "person", "people")} joined in ${month.en} and ${left === 0 ? "nobody" : figure(left)} left.`,
      `${joined === 0 ? "محدش انضم" : countAr(joined, "واحد انضم", "اتنين انضموا", "انضموا", "انضموا")} في ${month.ar} و${left === 0 ? "محدش ساب" : countAr(left, "واحد ساب", "اتنين سابوا", "سابوا", "سابوا")}.`,
    ),
    line: input.withoutLastDay
      ? t(
          `${countEn(input.withoutLastDay, "person is", "people are")} marked as gone with no last working day, so not counted.`,
          `${countAr(input.withoutLastDay, "فيه واحد متسجل", "فيه اتنين متسجلين", "متسجلين", "متسجلين")} إنهم مشيوا من غير آخر يوم شغل، فمش محسوبين.`,
        )
      : t("Counted by the first and the last working day.", "محسوبين بأول يوم وآخر يوم شغل."),
    next: ["prob", "holds", "contract"],
    rows: rows.map((row) => [person(row.who), row.who.job, row.what, dayText(row.day, input.today)]),
    show: "wr",
    source: from("When People Leave"),
  });
}

const RECORD_WORD_AR: Record<string, string> = {
  "Marked no, no number": "مكتوب لأ، من غير رقم",
  "Marked no, number on file": "مكتوب لأ، والرقم موجود",
  "Marked yes, no account number": "مكتوب أيوه، من غير رقم حساب",
  "Marked yes, no number": "مكتوب أيوه، من غير رقم",
  No: "ناقص",
  "Not recorded": "مش متسجل",
  "Number on file, status not set": "الرقم موجود، والحالة ناقصة",
  "Pending, no number": "لسه، من غير رقم",
  "Pending, number on file": "لسه، والرقم موجود",
  Yes: "موجود",
};
const recordWord = (word: string): FinoText => t(word === "Yes" ? "There" : word === "No" ? "Missing" : word, RECORD_WORD_AR[word] ?? word);

export function recordGapsAnswer(input: {
  counts: { all: number; bank: number; medical: number; social: number };
  href: string;
  /** Standings in Record Gaps' own words. Never a number. */
  people: Array<{ bank: string; medical: string; social: string; who: FinoWho }>;
}): FinoAnswer {
  const { all, bank, medical, social } = input.counts;
  return buildAnswer({
    actions: [openPage("Record Gaps", input.href)],
    after: all
      ? { ar: ["بقول الناقص بس، عمري ما أكتب الرقم.", ""], en: ["I say what is missing, never the number.", ""], feel: "curious" }
      : { ar: ["كل الورق كامل يا {n}!", ""], en: ["Every record is complete, {n}!", ""], feel: "proud" },
    cols: [EMPLOYEE, t("Bank account", "حساب البنك"), t("Social insurance", "التأمينات"), t("Medical insurance", "التأمين الطبي")],
    head: all
      ? t(
          `${countEn(all, "person has", "people have")} a bank or insurance detail missing.`,
          `${countAr(all, "موظف واحد ناقصه", "موظفين اتنين ناقصهم", "موظفين ناقصهم", "موظف ناقصهم")} بيانات بنك أو تأمينات.`,
        )
      : t("Nobody has a bank or insurance detail missing.", "مفيش حد ناقصه بيانات بنك أو تأمينات."),
    line: t(
      `Bank ${figure(bank)}, social insurance ${figure(social)}, medical insurance ${figure(medical)}.`,
      `البنك ${figure(bank)}، التأمينات ${figure(social)}، التأمين الطبي ${figure(medical)}.`,
    ),
    next: ["join", "holds"],
    rows: input.people.map((row) => [person(row.who), recordWord(row.bank), recordWord(row.social), recordWord(row.medical)]),
    show: all ? "mg" : undefined,
    source: from("Record Gaps"),
  });
}

export function disputesAnswer(input: {
  count: number;
  href: string;
  people: Array<{ deduction: FinoText; since: string; who: FinoWho }>;
  today: string;
}): FinoAnswer {
  const count = input.count;
  const oldest = [...input.people].sort((a, b) => a.since.localeCompare(b.since))[0];
  return buildAnswer({
    actions: [openPage("Deduction Disputes", input.href)],
    after: count
      ? { ar: ["كل واحد فيهم مستني كلمة منك يا {n}.", ""], en: ["Each of them waits for a word from you, {n}.", ""], feel: "care" }
      : { ar: ["كله اترد عليه يا {n}.", ""], en: ["All answered, {n}.", ""], feel: "proud" },
    cols: [EMPLOYEE, t("Deduction", "الخصم"), t("Waiting since", "مستني من")],
    head: count
      ? t(
          `${countEn(count, "deduction dispute is", "deduction disputes are")} waiting for an answer.`,
          `${countAr(count, "اعتراض واحد مستني", "اعتراضين مستنيين", "اعتراضات مستنية", "اعتراض مستني")} رد.`,
        )
      : t("No deduction dispute is waiting for an answer.", "مفيش اعتراض على خصم مستني رد."),
    line: oldest
      ? t(`The oldest is from ${dayText(oldest.since, input.today).en}.`, `أقدمهم من ${dayText(oldest.since, input.today).ar}.`)
      : t("The amounts are on the page, never here.", "المبالغ في الصفحة نفسها، مش هنا."),
    next: ["inb", "norec"],
    rows: input.people.map((row) => [person(row.who), row.deduction, dayText(row.since, input.today)]),
    show: count ? "wr" : undefined,
    source: from("Deduction Disputes"),
  });
}

const DEVICE: Record<string, FinoText> = {
  laptop: t("Laptop", "لابتوب"),
  other: t("Other device", "جهاز تاني"),
  phone: t("Phone", "موبايل"),
  tablet: t("Tablet", "تابلت"),
};

export function leaversHoldingAnswer(input: {
  devices: number;
  href: string;
  people: Array<{ devices: string[]; lastDay: string | null; who: FinoWho }>;
  today: string;
}): FinoAnswer {
  const count = input.people.length;
  const held = (categories: string[], language: "ar" | "en") =>
    [...new Set(categories)]
      .map((category) => {
        const many = categories.filter((other) => other === category).length;
        const name = (DEVICE[category] ?? DEVICE.other)[language];
        return many > 1 ? `${figure(many)} × ${name}` : name;
      })
      .join(language === "ar" ? "، " : ", ");
  return buildAnswer({
    actions: [openPage("Device Custody", input.href)],
    after: count
      ? { ar: ["قبل ما آخر مرتب يتصرف يا {n}.", ""], en: ["Best before the last salary, {n}.", ""], feel: "curious" }
      : { ar: ["كل العهد رجعت يا {n}.", ""], en: ["Everything came back, {n}.", ""], feel: "proud" },
    cols: [EMPLOYEE, JOB, t("Last working day", "آخر يوم شغل"), t("Still holds", "لسه معاه")],
    head: count
      ? t(
          `${countEn(count, "person who left still holds", "people who left still hold")} ${countEn(input.devices, "company device")}.`,
          `${countAr(count, "واحد ساب الشركة ولسه معاه", "اتنين سابوا الشركة ولسه معاهم", "سابوا الشركة ولسه معاهم", "سابوا الشركة ولسه معاهم")} ${countAr(input.devices, "جهاز واحد", "جهازين", "أجهزة", "جهاز")}.`,
        )
      : t("Nobody who left holds a company device.", "مفيش حد ساب الشركة ولسه معاه جهاز."),
    line: t("From the signed custody receipts.", "من إيصالات العهدة الموقّعة."),
    next: ["join", "contract"],
    rows: input.people.map((row) => [
      person(row.who),
      row.who.job,
      row.lastDay ? dayText(row.lastDay, input.today) : t("Not written", "مش مكتوب"),
      t(held(row.devices, "en"), held(row.devices, "ar")),
    ]),
    show: count ? "rp" : undefined,
    source: from("Device Custody"),
  });
}

// ── about the person asking ─────────────────────────────────────────────────────────────────────

export function leaveLeftAnswer(input: {
  balance: { left: number; taken: number; yearly: number } | null;
  firstSixMonths: boolean;
  /** The key of the guide that says how leave is asked for, where this person is offered it. */
  how: string | null;
  reportHref: string;
  requestHref: string;
  /** Days in the person's own requests that nobody has answered yet; already taken off `left`. */
  waiting: number;
}): FinoAnswer {
  const base = {
    actions: [openPage("Vacation Request", input.requestHref), openPage("Vacation Report", input.reportHref), ...(input.how ? [{ ar: "أطلب إجازة إزاي؟", en: "How do I ask for leave?", href: `ask:@${input.how}` }] : [])],
    next: ["reqw", "carry", "hol"],
    source: from("Vacation Request"),
  };
  if (!input.balance) {
    return buildAnswer({
      ...base,
      after: { ar: ["مش هخمّن رصيدك يا {n}.", ""], en: ["I will not guess your balance, {n}.", ""], feel: "care" },
      head: t("Your leave balance could not be read just now.", "مقدرتش أقرا رصيد إجازاتك دلوقتي."),
      line: t("Try again in a moment, or open the page itself.", "{جرّب|جرّبي} تاني بعد شوية، أو {افتح|افتحي} الصفحة نفسها."),
    });
  }
  const { left, taken, yearly } = input.balance;
  const days = daysText(left);
  return buildAnswer({
    ...base,
    after:
      left > 0
        ? { ar: ["{خد|خدي} لك يوم يا {n}، الشغل مش هيطير.", ""], en: ["Take a day, {n}. The work will wait.", ""], feel: "yum" }
        : { ar: ["الرصيد خلص يا {n}.", ""], en: ["It is all used, {n}.", ""], feel: "care" },
    cols: [t("Yearly", "في السنة"), t("Taken", "اتاخد"), t("Waiting for approval", "مستني موافقة"), t("Left", "الباقي")],
    head: input.firstSixMonths
      ? t("Annual leave opens after your first six months.", "الإجازة السنوية بتبدأ بعد أول 6 شهور.")
      : left > 0
        ? t(`You have ${days.en} of annual leave left.`, `باقي لك ${days.ar} إجازة سنوية.`)
        : t("You have no annual leave left.", "مفيش رصيد إجازة سنوية باقي."),
    line: input.waiting
      ? t(
          `${daysText(input.waiting).en} still waiting for approval, already taken off.`,
          `${daysText(input.waiting).ar} لسه مستنية موافقة، ومخصومة من الباقي.`,
        )
      : t("Annual leave only.", "الإجازة السنوية بس."),
    num: [0, 1, 2, 3],
    rows: [[figure(yearly), figure(taken), figure(input.waiting), figure(left)]],
    show: left > 0 ? "hol" : undefined,
  });
}

/**
 * "Do my leave days carry over?" The leave year of Phoenix runs from the hire date, and a new one opens with its own
 * days: what was not taken is not added to it. What becomes of those days is HR's to say, so nothing here says "lost".
 */
export function leaveYearAnswer(input: { firstSixMonths: boolean; left: number; next: string; requestHref: string; today: string }): FinoAnswer {
  const day = dayText(input.next, input.today);
  const away = daysBetween(input.today, input.next);
  const days = daysText(input.left);
  return buildAnswer({
    actions: [openPage("Vacation Request", input.requestHref)],
    after: { ar: ["{اسأل|اسألي} الـ HR قبل ما {تعتمد|تعتمدي} عليهم يا {n}.", ""], en: ["Ask HR before you count on them, {n}.", ""], feel: "care" },
    cols: [t("", ""), t("", "")],
    head: input.next.endsWith("-01-01")
      ? t(`Your new leave year starts on ${day.en}.`, `سنة إجازاتك الجديدة بتبدأ ${day.ar}.`)
      : t(`Your new leave year starts on ${day.en}, not on 1 January.`, `سنة إجازاتك الجديدة بتبدأ ${day.ar}، مش 1 يناير.`),
    line: t(
      "It opens with its own days, and Phoenix does not add days left from the year before. For what happens to days you did not take, ask HR.",
      "بتفتح بأيامها، وفينيكس مش بيضيف عليها الباقي من السنة اللي قبلها. واللي متاخدش بيحصل فيه إيه، {اسأل|اسألي} الـ HR.",
    ),
    next: ["left", "hol", "reqw"],
    rows: [
      [t("Annual leave left now", "الباقي من السنوي دلوقتي"), input.firstSixMonths ? t("Opens after your first six months", "بتفتح بعد أول 6 شهور") : days],
      // Nothing can be taken in the first six months, so there is no time left to take it in.
      ...(input.firstSixMonths ? [] : [[t("Time left to take it", "فاضل عليها"), daysText(Math.max(0, away))]]),
    ],
    show: "hol",
    source: from("Vacation Request"),
  });
}

const STEP_WORD: Record<string, FinoText> = {
  approved: t("Approved", "وافق"),
  pending: t("Waiting", "مستني"),
  rejected: t("Rejected", "رفض"),
  returned: t("Returned", "رجّعه"),
  skipped: t("Not needed", "مش مطلوب"),
};

export type FinoStep = { decidedOn: string | null; hr: boolean; order: number; status: string; who: FinoText | null };

export function myRequestAnswer(input: {
  href: string;
  request: { days: number; end: string; sentOn: string; start: string; status: string; type: string } | null;
  /** `null` = the steps could not be read. */
  steps: FinoStep[] | null;
  today: string;
}): FinoAnswer {
  const base = { actions: [openPage("Vacation Report", input.href)], next: ["left", "hol"], source: from("Vacation Report") };
  const request = input.request;
  if (!request) {
    return buildAnswer({
      ...base,
      after: { ar: ["مفيش طلبات خالص يا {n}.", ""], en: ["No request at all, {n}.", ""], feel: "smile" },
      head: t("You have not asked for any leave.", "{إنت مطلبتش|إنتي مطلبتيش} أي إجازة."),
      line: t("Nothing of yours is waiting.", "مفيش حاجة ليك مستنية."),
    });
  }
  const type = leaveText(request.type);
  const span = spanText(request.start, request.end, input.today);
  const what = t(`${type.en} leave, ${span.en}`, `إجازة ${type.ar}، ${span.ar}`);
  const sent = dayText(request.sentOn, input.today);
  const waits = ["needs_assignment", "pending_hr", "pending_manager"].includes(request.status);
  const nameOf = (step: FinoStep): FinoText => step.who ?? (step.hr ? t("HR", "الـ HR") : t("Not named", "مش مكتوب"));
  const pending = (input.steps ?? []).filter((step) => step.status === "pending").sort((a, b) => a.order - b.order);
  const holder = pending[0] ? nameOf(pending[0]) : null;
  const decided: Record<string, FinoText> = {
    approved: t("Your last request is approved.", "آخر طلب ليك اتوافق عليه."),
    cancelled: t("Your last request was cancelled.", "آخر طلب ليك اتلغى."),
    rejected: t("Your last request was rejected.", "آخر طلب ليك اترفض."),
    returned: t("Your last request came back to you to correct.", "آخر طلب ليك رجع لك تعدّله."),
  };
  const head = waits
    ? holder
      ? t(`Your request is waiting for ${holder.en}.`, `طلبك مستني ${holder.ar}.`)
      : t("Your request is still waiting.", "طلبك لسه مستني.")
    : decided[request.status] ?? t("Your last request is closed.", "آخر طلب ليك اتقفل.");
  return buildAnswer({
    ...base,
    after: waits
      ? { ar: ["أول ما يترد عليه هيوصل لك إشعار.", ""], en: ["You get a notice the moment it is answered.", ""], feel: "smile" }
      : request.status === "approved"
        ? { ar: ["إجازة سعيدة يا {n}!", ""], en: ["Enjoy it, {n}!", ""], feel: "cheer" }
        : { ar: ["التفاصيل في الصفحة يا {n}.", ""], en: ["The details are on the page, {n}.", ""], feel: "smile" },
    cols: input.steps?.length ? [t("Step", "الخطوة"), t("Who", "مين"), t("Answer", "الرد")] : [],
    head,
    line: t(
      `${what.en}. You sent it on ${sent.en}.${input.steps === null ? " Who has it could not be read just now." : ""}`,
      `${what.ar}. اتبعت يوم ${sent.ar}.${input.steps === null ? " مقدرتش أقرا هو عند مين دلوقتي." : ""}`,
    ),
    num: [],
    rows: (input.steps ?? []).map((step, index) => {
      const word = STEP_WORD[step.status] ?? t(step.status, step.status);
      const day = step.decidedOn ? dayText(step.decidedOn, input.today) : null;
      return [figure(index + 1), nameOf(step), day ? t(`${word.en}, ${day.en}`, `${word.ar}، ${day.ar}`) : word];
    }),
    show: waits ? "st" : undefined,
  });
}

/** The official holidays, in Arabic. A name not here keeps its own words. */
const HOLIDAY_AR: Array<[RegExp, string]> = [
  [/coptic christmas/i, "عيد الميلاد المجيد"],
  [/new year/i, "رأس السنة الميلادية"],
  [/revolution day.*january|january 25|25 january|police/i, "عيد الثورة والشرطة"],
  [/eid.*fitr|ramadan bairam/i, "عيد الفطر"],
  [/arafat|arafa/i, "وقفة عرفات"],
  [/eid.*adha|kurban bairam/i, "عيد الأضحى"],
  [/sinai/i, "عيد تحرير سيناء"],
  [/labou?r day/i, "عيد العمال"],
  [/spring|sham/i, "شم النسيم"],
  [/coptic easter|orthodox easter/i, "عيد القيامة المجيد"],
  [/june 30|30 june/i, "ثورة 30 يونيو"],
  [/revolution day|july 23|23 july/i, "عيد ثورة 23 يوليو"],
  [/muharram|islamic new year|hijri/i, "رأس السنة الهجرية"],
  [/prophet|mouloud|mawlid|moulid/i, "المولد النبوي الشريف"],
  [/armed forces/i, "عيد القوات المسلحة"],
];
/** Google marks a date that waits for the moon "(tentative)". */
const TENTATIVE = /\s*\(tentative\)\s*/i;
export function holidayText(name: string): FinoText {
  const open = TENTATIVE.test(name);
  const plain = name.replace(TENTATIVE, " ").trim();
  const ar = HOLIDAY_AR.find(([word]) => word.test(plain))?.[1] ?? plain;
  return open ? t(`${plain}, not confirmed yet`, `${ar}، لسه متأكدش`) : t(plain, ar);
}

/** Owner, 28 Dec 2026: on any national holiday, "you must wait for HR's announcement". */
const WAIT_FOR_HR = t("We must wait for HR's official announcement before taking it.", "لازم نستنى إعلان الـ HR الرسمي قبل ما ناخد الإجازة.");

export function holidayAnswer(input: {
  /** From today on, soonest first. */
  holidays: Array<{ end: string | null; name: string; onGoogle: boolean; start: string }>;
  href: string;
  reachable: boolean;
  today: string;
}): FinoAnswer {
  const base = { actions: [openPage("Vacation Request", input.href)], next: ["left", "reqw"], source: from("the official holidays") };
  const first = input.holidays[0];
  if (!first) {
    return buildAnswer({
      ...base,
      after: { ar: ["مش هديك أمل على الفاضي يا {n}.", ""], en: ["I will not promise you one, {n}.", ""], feel: "care" },
      head: input.reachable
        ? t("There is no official holiday in the next four months.", "مفيش إجازة رسمية في الأربع شهور الجايين.")
        : t("The holiday calendar could not be read just now.", "مقدرتش أقرا تقويم الإجازات الرسمية دلوقتي."),
      line: t("Every holiday waits for HR's official announcement.", "أي إجازة رسمية بتستنى إعلان الـ HR الرسمي."),
      source: t("From the official holidays.", "من الإجازات الرسمية."),
    });
  }
  const away = daysBetween(input.today, first.start);
  const name = holidayText(first.name);
  const span = spanText(first.start, first.end, input.today);
  // Whose date it is: the calendar's, until HR announces it.
  const says = first.onGoogle ? t("On Google Calendar, ", "على Google Calendar، ") : t("", "");
  const when = away <= 0 ? t("today", "النهارده") : span;
  const soon = away <= 0 ? (span.en === dayText(first.start, input.today).en ? t("", "") : t(` ${span.en}.`, ` ${span.ar}.`)) : away === 1 ? t(" It is tomorrow.", " هي بكرة.") : t(` It is in ${daysText(away).en}.`, ` بعد ${daysText(away).ar}.`);
  return buildAnswer({
    ...base,
    after: { ar: ["{استنى|استني} إعلان الـ HR يا {n}.", ""], en: ["Wait for HR's announcement, {n}.", ""], feel: "smile" },
    cols: [t("Holiday", "الإجازة"), t("Day", "اليوم"), t("Days from now", "بعد كام يوم")],
    head: t(`${says.en}${says.en ? when.en : when.en.replace("today", "Today")} is ${name.en}.`, `${says.ar}${when.ar} ${name.ar}.`),
    line: t(`${WAIT_FOR_HR.en}${soon.en}`, `${WAIT_FOR_HR.ar}${soon.ar}`),
    num: [2],
    rows: input.holidays.slice(0, 4).map((holiday) => [
      holidayText(holiday.name),
      spanText(holiday.start, holiday.end, input.today),
      figure(Math.max(0, daysBetween(input.today, holiday.start))),
    ]),
    show: "cal",
    source: t(
      input.reachable ? "From the official holidays, just now." : "Only the dates HR has confirmed: the holiday calendar did not answer.",
      input.reachable ? "من الإجازات الرسمية، دلوقتي." : "المواعيد اللي الـ HR أكدها بس: تقويم الإجازات مردّش.",
    ),
  });
}

const DEDUCTION: Array<[RegExp, FinoText]> = [
  [/half day/i, t("Phoenix CRM, half a day", "Phoenix CRM، نص يوم")],
  [/^phoenix crm/i, t("No field work recorded", "مفيش شغل فيلد متسجل")],
  [/^field day/i, t("Field day reviewed by HR", "يوم فيلد راجعه الـ HR")],
  [/^fingerprint/i, t("Late, or hours short", "تأخير أو ساعات ناقصة")],
  [/insufficient/i, t("Leave with no balance left", "إجازة من غير رصيد")],
  [/^loan/i, t("Loan instalment", "قسط سلفة")],
  [/^no records/i, t("No records that day", "مفيش أي تسجيل اليوم ده")],
  [/^no weekly plan/i, t("No weekly plan that week", "مفيش خطة للأسبوع ده")],
  [/^unpaid/i, t("Unpaid leave", "إجازة من غير مرتب")],
];
export function deductionText(name: string): FinoText {
  return DEDUCTION.find(([word]) => word.test(name))?.[1] ?? (/^other/i.test(name) ? t("Other deduction", "خصم آخر") : t(name, name));
}

/** "the first part of December", or the month itself for a whole one. */
function partText({ monthKey, part }: Pick<SalaryPart, "monthKey" | "part">, today: string): FinoText {
  const month = monthText(monthKey, today);
  if (part === "whole") return month;
  return part === "first" ? t(`the first part of ${month.en}`, `الجزء الأول من ${month.ar}`) : t(`the second part of ${month.en}`, `الجزء التاني من ${month.ar}`);
}

/**
 * Only what HR has published (owner, 28 Dec 2026: "always answer what is already published"). A part that is not out yet is
 * named as not out, never as "no deduction". A day the module lists and HR has not decided is named as exactly that (owner, the
 * same day: "list them for her but tell her the hr hasn't decide yet").
 */
export function myDeductionsAnswer(input: PublishedDeductions & { href: string; month?: string; today: string }): FinoAnswer {
  const { approved, checkedThrough, parts, released, today, undecided } = input;
  const out = parts.filter((part) => part.published);
  const waiting = parts.filter((part) => !part.published);
  const last = out[out.length - 1];
  const days = ({ dates, half }: PublishedDeduction) => {
    const each = dates.map((day) => (half?.includes(day) ? t(`${dayText(day, today).en} (half a day)`, `${dayText(day, today).ar} (نص يوم)`) : dayText(day, today)));
    return each.length ? t(each.map((text) => text.en).join(", "), each.map((text) => text.ar).join("، ")) : DASH;
  };
  const reason = ({ category }: PublishedDeduction) => (category === "medical_insurance" ? t("Medical insurance", "التأمين الطبي") : deductionText(deductionCategoryName(category)));
  const count = (many: number) => t(countEn(many, "deduction"), countAr(many, "خصم واحد", "خصمين", "خصومات", "خصم"));
  const daysIn = (rows: PublishedDeduction[]) => rows.reduce((sum, { dates }) => sum + Math.max(1, dates.length), 0);
  const releasedDays = daysIn(released);
  const open = daysIn(undecided);

  const lastText = last && partText(last, today);
  const inLast = last?.deductions.length ?? 0;
  const published = lastText && (inLast ? t(`${count(inLast).en} in ${lastText.en}`, `${count(inLast).ar} في ${lastText.ar}`) : t(`no deduction in ${lastText.en}`, `مفيش خصم في ${lastText.ar}`));
  const said = releasedDays
    ? t(`HR has released ${count(releasedDays).en} to you.`, `الـ HR نزّل لك ${count(releasedDays).ar}.`)
    : published
      ? t(`You have ${published.en}.`, inLast ? `عندك ${published.ar}.` : `${published.ar}.`)
      : input.month && input.month < today.slice(0, 7)
        ? t(`The deductions of ${monthText(input.month, today).en} are not published yet.`, `خصومات ${monthText(input.month, today).ar} لسه ماتنشرتش.`)
        : t("This month's deductions are not published yet.", "خصومات الشهر ده لسه ماتنشرتش.");
  const head = open
    ? t(
        `${said.en.replace(/\.$/, "")}, and ${releasedDays ? `has not decided on ${countEn(open, "more day")}` : `HR has not decided on ${countEn(open, "day")}`}.`,
        `${said.ar.replace(/\.$/, "")}، وفيه ${countAr(open, "يوم", "يومين", "أيام", "يوم")} الـ HR لسه ماقررش ${open === 1 ? "فيه" : "فيهم"}.`,
      )
    : said;
  const wait = waiting.map((part) => partText(part, today));
  const notOut = wait.length
    ? t(
        `${wait.map((text) => text.en).join(" and ").replace(/^t/, "T")} ${wait.length === 1 ? "is" : "are"} not published yet, so a deduction can still appear there.`,
        `${wait.map((text) => text.ar).join(" و")} لسه ${wait.length === 1 ? "ماتنشرش" : "ماتنشروش"}، يعني ممكن يظهر فيه خصم.`,
      )
    : last?.until
      ? t(`Days after ${dayText(last.until, today).en} are not published yet, so a deduction can still appear.`, `الأيام بعد ${dayText(last.until, today).ar} لسه ماتنشرتش، يعني ممكن يظهر خصم.`)
      : t("I say only what HR has published.", "أنا بقول اللي الـ HR نشره بس.");
  const also = releasedDays && published ? t(`On the salary: ${published.en}. `, `على المرتب: ${published.ar}. `) : t("", "");
  const undecidedText = open
    ? t(` An undecided day is not a deduction yet: HR may clear it. The list covers days up to ${dayText(checkedThrough, today).en}.`, ` اليوم اللي لسه ماتقررش مش خصم: ممكن الـ HR يشيله. القايمة لحد ${dayText(checkedThrough, today).ar}.`)
    : t("", "");
  const unread = checkedThrough ? t("", "") : t(" I could not read the days HR has not decided on.", " مقدرتش أقرا الأيام اللي الـ HR لسه ماقررش فيها.");
  const any = releasedDays + approved.length + open + inLast > 0;
  return buildAnswer({
    actions: [openPage("Deductions", input.href)],
    advice: any
      ? {
          body: t(
            open
              ? "If you worked on a day with nothing recorded, open it in your Private Calendar and press Explain this day. A day already released: dispute it on your Deductions page."
              : "Open the row on your Deductions page and dispute it there. HR's answer reaches you in the Dispute Center.",
            open
              ? "لو {كنت|كنتي} في الشغل في يوم مفيش فيه تسجيل، {افتحه|افتحيه} في Private Calendar و{اضغط|اضغطي} Explain this day. ولو اليوم نزل خلاص، {اعترض|اعترضي} عليه من صفحة Deductions."
              : "{افتح|افتحي} السطر في صفحة Deductions و{اعترض|اعترضي} عليه من هناك. رد الـ HR هيوصل لك في Dispute Center.",
          ),
          title: t("If a day is wrong", "لو فيه يوم غلط"),
        }
      : undefined,
    after: any
      ? { ar: ["{راجع|راجعي} الأيام يا {n}، ولو فيه غلط {قول|قولي}.", ""], en: ["Check the days, {n}, and tell HR if one is wrong.", ""], feel: "care" }
      : { ar: ["بقول لك اللي اتنشر بس يا {n}.", ""], en: ["I tell you only what is published, {n}.", ""], feel: "smile" },
    cols: [t("Salary", "المرتب"), t("Deduction", "الخصم"), t("Days", "الأيام")],
    head,
    line: t(`${also.en}${notOut.en}${undecidedText.en}${unread.en}`, `${also.ar}${notOut.ar}${undecidedText.ar}${unread.ar}`),
    next: ["cause", "disp", "pay"],
    rows: [
      ...released.map((item) => [t("Released by HR", "نزّله الـ HR"), reason(item), days(item)]),
      ...approved.map((item) => [t("Approved by HR", "وافق عليه الـ HR"), reason(item), days(item)]),
      ...undecided.map((item) => [t("HR has not decided", "الـ HR لسه ماقررش"), reason(item), days(item)]),
      ...[...parts].reverse().flatMap((part) => {
        const name = partText(part, today);
        const label = t(name.en.replace(/^t/, "T"), name.ar);
        if (!part.published) return [[label, t("Not published yet", "لسه ماتنشرش"), DASH]];
        return part.deductions.length ? part.deductions.map((item) => [label, reason(item), days(item)]) : [[label, t("None", "مفيش"), DASH]];
      }),
    ],
    source: from("Deductions"),
  });
}

/** A day's price as the attendance page writes it, "1/8 day". */
const PART_OF_DAY: Record<string, FinoText> = {
  "1/16 day": t("1/16 day", "1/16 يوم"),
  "1/2 day": t("half a day", "نص يوم"),
  "1/4 day": t("a quarter of a day", "ربع يوم"),
  "1/8 day": t("an eighth of a day", "تُمن يوم"),
  "Full day": t("a full day", "يوم كامل"),
};
type HoursRule = { model: "flexible" | "grace"; lateBrackets: Array<{ deduction: string; range: string }>; lateFrom: string; presence: string; shortBrackets: Array<{ deduction: string; range: string }> };

const scaleText = (brackets: HoursRule["lateBrackets"]): FinoText => {
  const each = brackets.map(({ deduction, range }) => {
    const [from, to] = range.match(/\d+/g) ?? [];
    const cost = PART_OF_DAY[deduction] ?? t(deduction, deduction.replace("day", "يوم"));
    return t(`${range}: ${cost.en}`, `${to ? `من ${from} لـ ${to} دقيقة` : /more/.test(range) ? `${from} دقيقة أو أكتر` : `${from} دقيقة`}: ${cost.ar}`);
  });
  return t(each.map((text) => text.en).join(", "), each.map((text) => text.ar).join("، "));
};

const CAUSE: Record<Exclude<DeductionCause, "hours">, FinoText> = {
  by_hand: t("A loan instalment, or a deduction HR writes itself", "قسط سلفة، أو خصم الـ HR بيكتبه بنفسه"),
  field_half: t("Only the morning or only the evening recorded, Saturday to Wednesday", "الصبح بس أو المسا بس متسجل، من السبت للأربعاء"),
  field_none: t("A working day with nothing recorded in Phoenix CRM", "يوم شغل مفيش حاجة متسجلة فيه في Phoenix CRM"),
  field_review: t("A field day HR reviewed", "يوم فيلد الـ HR راجعه"),
  holiday_bridge: t("The working day right before or after an official holiday: on leave, or with nothing recorded", "يوم الشغل اللي قبل أو بعد إجازة رسمية على طول: إجازة، أو مفيش حاجة متسجلة"),
  no_balance: t("Leave taken with no balance left", "إجازة من غير رصيد"),
  no_plan: t("The week's plan not sent by the end of Monday", "خطة الأسبوع ماتبعتتش لحد آخر يوم الاثنين"),
  no_records: t("A working day with nothing recorded at all", "يوم شغل مفيش فيه أي تسجيل"),
  unpaid_leave: t("Unpaid leave, like annual leave in the first six months", "إجازة من غير مرتب، زي السنوي في أول ست شهور"),
};

/** What can cost this person a deduction (src/lib/deductions/causes.ts), with their own hours when they punch a device. */
export function deductionCausesAnswer(input: { causes: DeductionCauseLine[]; hours: HoursRule | null; href: string }): FinoAnswer {
  const { causes, hours, href } = input;
  const field = causes.some(({ cause }) => cause === "field_none");
  const flexible = hours?.model === "flexible" && causes.some(({ cause }) => cause === "hours");
  const cost = ({ days, thursday }: DeductionCauseLine): FinoText => {
    if (days === null) return t("HR sets it", "الـ HR بيحدده");
    const each = daysText(days);
    return thursday === undefined ? each : t(`${each.en}; Thursday ${daysText(thursday).en}`, `${each.ar}، والخميس ${daysText(thursday).ar}`);
  };
  return buildAnswer({
    actions: [openPage("Deductions", href)],
    advice: {
      body: field
        ? t(
            "Record each visit on its own day, from the place itself. A plan alone does not count. If you worked on a day with nothing recorded, open it in your Private Calendar and press Explain this day.",
            "{سجّل|سجّلي} كل زيارة في يومها ومن المكان نفسه. الخطة لوحدها مش بتتحسب. ولو {كنت|كنتي} في الشغل في يوم مفيش فيه تسجيل، {افتحه|افتحيه} في Private Calendar و{اضغط|اضغطي} Explain this day.",
          )
        : t(
            "Send your leave or excuse request for any day you cannot come. If you worked on a day with nothing recorded, open it in your Private Calendar and press Explain this day.",
            "{ابعت|ابعتي} طلب إجازة أو إذن لأي يوم مش {هتقدر|هتقدري} {تيجي|تيجي} فيه. ولو {كنت|كنتي} في الشغل في يوم مفيش فيه تسجيل، {افتحه|افتحيه} في Private Calendar و{اضغط|اضغطي} Explain this day.",
          ),
      title: t("How to keep a day safe", "إزاي {تحافظ|تحافظي} على يومك"),
    },
    after: { ar: ["دي القواعد يا {n}، والقرار للـ HR.", ""], en: ["These are the rules, {n}. HR decides.", ""], feel: "smile" },
    cols: [t("What happened", "اللي حصل"), t("What it can cost", "ممكن يتخصم كام")],
    head: t("These are the things that can cause a deduction for you.", "دي الحاجات اللي ممكن يتخصم منك عليها."),
    line: t(
      `HR decides on every one before anything is deducted.${flexible ? " Late but the hours are complete: half of it. Late and short on the same day: only the larger one counts." : ""}`,
      `الـ HR بيقرر في كل واحدة قبل ما أي حاجة تتخصم.${flexible ? " تأخير والساعات كاملة: نصه بس. تأخير وساعات ناقصة في نفس اليوم: الأكبر فيهم بس اللي بيتحسب." : ""}`,
    ),
    next: ["ded", "disp", "left"],
    rows: causes.flatMap((line): FinoText[][] => {
      if (line.cause !== "hours") return [[CAUSE[line.cause], cost(line)]];
      if (!hours) return [[t("Late, or hours short", "تأخير أو ساعات ناقصة"), t("Could not be read just now", "متقراش دلوقتي")]];
      const [, h, m] = /^(\d+)h(\d+)m$/.exec(hours.presence) ?? [];
      return [
        [t(`Late after ${hours.lateFrom}`, `تأخير بعد ${hours.lateFrom}`), scaleText(hours.lateBrackets)],
        [t(`Less than ${Number(h)} hours${Number(m) ? ` ${m} minutes` : ""} between your first and last punch`, `أقل من ${Number(h)} ساعات${Number(m) ? ` و${m} دقيقة` : ""} بين أول وآخر بصمة`), scaleText(hours.shortBrackets)],
      ].filter((_, index) => (index ? hours.shortBrackets : hours.lateBrackets).length);
    }),
    source: t("From the Deductions module's own rules.", "من قواعد موديول الخصومات نفسه."),
  });
}

const DISPUTE_STATE: Record<string, FinoText> = {
  decided: t("Decided", "اتقرر"),
  needs_attention: t("HR is looking at it", "الـ HR بيراجعه"),
  reopen_requested: t("You asked to reopen it", "طلبت يتفتح تاني"),
  waiting_employee: t("HR asked you something", "الـ HR سألك سؤال"),
  waiting_reviewer: t("Waiting for HR", "مستني الـ HR"),
};

export function myDisputeAnswer(input: {
  /** The person's own disputes, newest first. */
  cases: Array<{ day: string; favours: boolean | null; state: string; title: string }>;
  href: string;
  today: string;
  /** Kinds of dispute that could not be read. */
  unread: number;
}): FinoAnswer {
  const last = input.cases[0];
  const open = input.cases.filter((row) => row.state !== "decided").length;
  const missing = input.unread ? t(" One kind of dispute could not be read just now.", " فيه نوع من الاعتراضات متقراش دلوقتي.") : t("", "");
  const base = { actions: [openPage("Dispute Center", input.href)], next: ["ded", "left"], source: from("Dispute Center") };
  if (!last) {
    return buildAnswer({
      ...base,
      after: { ar: ["مفيش خناقات يا {n}.", ""], en: ["No arguments, {n}.", ""], feel: "smile" },
      head: input.unread ? t("I found no dispute in what I could read.", "ملقتش اعتراض في اللي قدرت أقراه.") : t("You have no dispute.", "مفيش أي اعتراض ليك."),
      line: t(`A dispute starts from the row it is about, on your Deductions page.${missing.en}`, `الاعتراض بيبدأ من السطر نفسه، في صفحة Deductions.${missing.ar}`),
    });
  }
  const answer = (row: (typeof input.cases)[number]): FinoText =>
    row.state === "decided"
      ? row.favours === true
        ? t("Accepted", "اتقبل")
        : row.favours === false
          ? t("Not accepted", "متقبلش")
          : t("Decided", "اتقرر")
      : DISPUTE_STATE[row.state] ?? t(row.state, row.state);
  return buildAnswer({
    ...base,
    after:
      last.state === "decided" && last.favours
        ? { ar: ["كان عندك حق يا {n}!", ""], en: ["You were right, {n}!", ""], feel: "cheer" }
        : { ar: ["الكلام كله في الصفحة يا {n}.", ""], en: ["Every word of it is on the page, {n}.", ""], feel: "smile" },
    cols: [t("Dispute", "الاعتراض"), t("Last news", "آخر جديد"), t("Answer", "الرد")],
    head:
      last.state === "decided"
        ? last.favours === true
          ? t("HR accepted your last dispute.", "الـ HR وافق على آخر اعتراض ليك.")
          : last.favours === false
            ? t("HR did not accept your last dispute.", "الـ HR موافقش على آخر اعتراض ليك.")
            : t("HR answered your last dispute.", "الـ HR رد على آخر اعتراض ليك.")
        : last.state === "waiting_employee"
          ? t("HR asked you something on your last dispute.", "الـ HR سألك سؤال على آخر اعتراض ليك.")
          : t("HR has not answered your last dispute yet.", "الـ HR لسه مردّش على آخر اعتراض ليك."),
    line: t(
      `${open ? `${countEn(open, "dispute is", "disputes are")} still open.` : "None of them is still open."}${missing.en}`,
      `${open ? `${countAr(open, "اعتراض واحد لسه مفتوح", "اعتراضين لسه مفتوحين", "اعتراضات لسه مفتوحة", "اعتراض لسه مفتوح")}.` : "مفيش حاجة فيهم لسه مفتوحة."}${missing.ar}`,
    ),
    rows: input.cases.slice(0, 12).map((row) => [row.title, dayText(row.day, input.today), answer(row)]),
    show: "wr",
  });
}

export function myExpenseAnswer(input: {
  claims: Array<{ amount: number; day: string; destination: string; standing: "held" | "paid" | "passed" | "photo" | "rejected" | "review" }>;
  href: string;
  today: string;
}): FinoAnswer {
  const last = input.claims[0];
  const base = { actions: [openPage("Submit Expense", input.href)], next: ["pay", "left"], source: from("Submit Expense") };
  if (!last) {
    return buildAnswer({
      ...base,
      after: { ar: ["مفيش مأموريات لسه يا {n}.", ""], en: ["No trip yet, {n}.", ""], feel: "smile" },
      head: t("You have not sent any expense.", "{إنت مبعتش|إنتي مبعتيش} أي مصاريف."),
      line: t("Nothing of yours is waiting.", "مفيش حاجة ليك مستنية."),
    });
  }
  const WORD: Record<(typeof input.claims)[number]["standing"], FinoText> = {
    held: t("Held, open the page", "واقف، {افتح|افتحي} الصفحة"),
    paid: t("Paid", "اتصرف"),
    passed: t("Approved", "اتوافق عليه"),
    photo: t("Departure photo needed", "ناقص صورة الرجوع"),
    rejected: t("Rejected", "اترفض"),
    review: t("In review", "بيتراجع"),
  };
  const HEAD: Record<(typeof input.claims)[number]["standing"], FinoText> = {
    held: t("Your last expense is held.", "آخر مصاريف ليك واقفة."),
    paid: t("Your last expense is paid.", "آخر مصاريف ليك اتصرفت."),
    passed: t("Your last expense is approved.", "آخر مصاريف ليك اتوافق عليها."),
    photo: t("Your last expense needs its departure photo.", "آخر مصاريف ليك ناقصها صورة الرجوع."),
    rejected: t("Your last expense was rejected.", "آخر مصاريف ليك اترفضت."),
    review: t("Your last expense is still in review.", "آخر مصاريف ليك لسه بتتراجع."),
  };
  const open = input.claims.filter((claim) => !["paid", "passed", "rejected"].includes(claim.standing)).length;
  return buildAnswer({
    ...base,
    after: ["paid", "passed"].includes(last.standing)
      ? { ar: ["فلوسك في السكة يا {n}.", ""], en: ["It is on its way to you, {n}.", ""], feel: "smile" }
      : { ar: ["كل خطوة مكتوبة في الصفحة.", ""], en: ["Every step is on the page.", ""], feel: "curious" },
    cols: [t("Trip", "المأمورية"), t("Day", "اليوم"), t("Amount", "المبلغ"), t("Status", "الحالة")],
    head: HEAD[last.standing],
    line: open
      ? t(`${countEn(open, "claim is", "claims are")} still open.`, `${countAr(open, "طلب واحد لسه مفتوح", "طلبين لسه مفتوحين", "طلبات لسه مفتوحة", "طلب لسه مفتوح")}.`)
      : t("None of your claims is still open.", "مفيش طلب ليك لسه مفتوح."),
    num: [2],
    rows: input.claims.slice(0, 12).map((claim) => [claim.destination, dayText(claim.day, input.today), moneyText(claim.amount), WORD[claim.standing]]),
    show: "coin",
  });
}

export function payslipAnswer(href: string): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Payslips", href)],
    after: { ar: ["مرتبك سرك يا {n}.", ""], en: ["Your salary is your secret, {n}.", ""], feel: "proud" },
    head: t("Your payslips are on their own page.", "قسايم المرتب في صفحة لوحدها."),
    line: t("I never write the amount here, so nobody beside you can read it.", "عمري ما أكتب المبلغ هنا، عشان محدش جنبك يشوفه."),
    next: ["ded", "left"],
    source: t("Every published payslip is there, to read or to save.", "كل القسايم المنشورة هناك، تقراها أو تحفظها."),
  });
}

// ── one person ──────────────────────────────────────────────────────────────────────────────────

export function personAnswer(input: {
  /** `null` = it could not be read; `undefined` = this viewer may not see the person's leave, so the card is silent on it. */
  annualLeaveLeft: number | null | undefined;
  joined: string | null;
  lastDay: string | null;
  line: string | null;
  /** What more he can say about this person, one press each. */
  lists: NonNullable<Draft["actions"]>;
  manager: FinoText | null;
  today: string;
  /** Today's approved leave, when there is one. */
  onLeaveUntil: string | null;
  who: FinoWho;
}): FinoAnswer {
  const { job, name } = input.who;
  const place = [input.line].filter(Boolean).join(" ");
  const left = input.annualLeaveLeft;
  const gone = Boolean(input.lastDay && input.lastDay < input.today);
  return buildAnswer({
    actions: [...(input.who.href ? [openPage("Employee 360", input.who.href)] : []), ...input.lists],
    cols: [t("Joined", "انضم يوم"), ...(left === undefined ? [] : [t("Annual leave left", "إجازات سنوية باقية")]), ...(left === undefined && !gone ? [] : [t("Today", "النهارده")])],
    head: t(`${name.en}: ${job.en}.`, `${name.ar}: ${job.ar}.`),
    line: t(
      [place, input.manager ? `Reports to ${input.manager.en}` : ""].filter(Boolean).join(". ") + (place || input.manager ? "." : ""),
      [place, input.manager ? `المدير: ${input.manager.ar}` : ""].filter(Boolean).join(". ") + (place || input.manager ? "." : ""),
    ),
    next: ["off", "prob"],
    rows: [
      [
        dayText(input.joined, input.today),
        ...(left === undefined ? [] : [left === null ? t("Could not be read", "متقراش") : daysText(left)]),
        ...(gone
          ? [t(`Left on ${dayText(input.lastDay, input.today).en}`, `ساب يوم ${dayText(input.lastDay, input.today).ar}`)]
          : left === undefined
            ? []
            : [
                input.onLeaveUntil
                  ? t(`On leave until ${dayText(input.onLeaveUntil, input.today).en}`, `إجازة لحد ${dayText(input.onLeaveUntil, input.today).ar}`)
                  : t("Not on leave", "مش إجازة"),
              ]),
      ],
    ],
    source: from("Employee 360"),
  });
}

/** What the bell holds and was not opened, and what was opened and still waits for the person: that first. */
export function bellAnswer({ notices, read, today }: { notices: FinoNotice[]; read: number; today: string }): FinoAnswer {
  const waits = notices.filter((notice) => notice.needs).length;
  const fresh = notices.length - waits;
  const waiting = t(`${countEn(waits, "thing")} ${waits === 1 ? "waits" : "wait"} for you`, `${countAr(waits, "حاجة واحدة", "حاجتين", "حاجات", "حاجة")} {مستنياك|مستنياكي}`);
  const unopened = t(`${countEn(fresh, waits ? "more notice" : "notice", waits ? "more notices" : "notices")} ${fresh === 1 ? "is" : "are"} not opened yet`, `${countAr(fresh, "إشعار واحد", "إشعارين", "إشعارات", "إشعار")} لسه ${fresh === 1 ? "ماتفتحش" : "ماتفتحوش"}`);
  const parts = [...(waits ? [waiting] : []), ...(fresh ? [unopened] : [])];
  return buildAnswer({
    after: notices.length
      ? { ar: ["{اضغط|اضغطي} على أي سطر يا {n}.", "وهيفتح لك صفحته."], en: ["Press any line, {n}.", "It opens its page."], feel: waits ? "care" : "smile" }
      : { ar: ["كله اتفتح يا {n}!", ""], en: ["All of it is opened, {n}!", ""], feel: "cheer" },
    cols: notices.length ? [t("What", "إيه"), t("Waits for you", "مستني منك"), t("When", "إمتى")] : [],
    head: notices.length ? t(`${parts.map((part) => part.en).join(", and ")}.`, `فيه ${parts.map((part) => part.ar).join("، و")}.`) : t("There is no new notice.", "مفيش إشعارات جديدة."),
    line: t(`From your newest ${read} notices.`, `من آخر ${read} إشعار عندك.`),
    next: ["plan", "ded", "disp"],
    rows: notices.map((notice) => [{ href: readHref(notice), text: notice.text }, notice.needs ? t("Yes", "أيوه") : DASH, notice.day === today ? t("Today", "النهارده") : dayText(notice.day, today)]),
    source: from("Notifications"),
  });
}
