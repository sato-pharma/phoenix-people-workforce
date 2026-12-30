/**
 * What Fino says to the HR seats about attendance, leave, the calendars, plans and the approvals desk. Pure.
 *
 * What is late, short or missing is said; what it costs is never said. A day with no punch is not called an absence:
 * it can be the field, leave or a trip.
 */
import { buildAnswer, type Cell, DASH, EMPLOYEE, type FinoWho, from, holidayText, JOB, LINE, openPage, person, t } from "../answers.ts";
import { pressMore } from "../marketing/press.ts";
import type { FinoAnswer, FinoFeeling, FinoText } from "../types.ts";
import { agreeAr, clockText, countAr, countEn, daysBetween, daysText, dayText, figure, monthText, spanText, weekdayText } from "../words.ts";

const NOTHING = t("", "");
const DAY = t("Day", "اليوم");
const WHAT = t("What", "إيه");
const STANDS = t("Where it stands", "واقف فين");
const HAPPENED = t("What happened", "إيه اللي حصل");
const CAP = 40;

const tell = (en: string, ar: string, feel: FinoFeeling) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel });
const join = (parts: FinoText[]): FinoText => t(parts.map((part) => part.en).filter(Boolean).join(" "), parts.map((part) => part.ar).filter(Boolean).join(" "));
const listed = (names: FinoText[]): FinoText => t(names.map((name) => name.en).join(", "), names.map((name) => name.ar).join("، "));
/** "33 minutes late, short day": one phrase out of several. */
const phrase = (parts: FinoText[]): FinoText => listed(parts.map((part, at) => (at && /^[A-Z][a-z ]/.test(part.en) ? t(part.en[0].toLowerCase() + part.en.slice(1), part.ar) : part)));
/** The first few by name, and how many more there are. */
const few = (names: FinoText[], most = 6): FinoText => {
  const shown = listed(names.slice(0, most));
  const rest = names.length - most;
  return rest > 0 ? t(`${shown.en} and ${figure(rest)} more`, `${shown.ar} و${figure(rest)} كمان`) : shown;
};
const cut = (total: number): FinoText => (total > CAP ? t(`These are the first ${CAP} of ${figure(total)}.`, `دول أول ${CAP} من ${figure(total)}.`) : NOTHING);
const words = (text: string | null | undefined): Cell => text?.trim() || DASH;
const peopleEn = (count: number) => countEn(count, "person", "people");
const peopleAr = (count: number) => countAr(count, "موظف واحد", "موظفين اتنين", "موظفين", "موظف");
const daysAr = (count: number) => (count === 0 ? "ولا يوم" : daysText(count).ar);
const minutesText = (count: number): FinoText =>
  count < 60 ? t(countEn(count, "minute"), countAr(count, "دقيقة واحدة", "دقيقتين", "دقايق", "دقيقة")) : t(`${Math.floor(count / 60)}h ${count % 60}m`, `${Math.floor(count / 60)} س ${count % 60} د`);
const agoText = (days: number): FinoText => (days <= 0 ? t("today", "النهارده") : days === 1 ? t("yesterday", "امبارح") : t(`${countEn(days, "day")} ago`, `من ${daysText(days).ar}`));

// ── the fingerprint ─────────────────────────────────────────────────────────────────────────────

/** A time as the report prints it, "8:48 AM". */
const punch = (text: string): FinoText => (text ? t(text, text.replace(/AM$/i, "صباحاً").replace(/PM$/i, "مساءً")) : DASH);
const punches = (first: FinoText, last: FinoText | null): FinoText => (last && last.en !== DASH.en ? t(`${first.en} to ${last.en}`, `${first.ar} لـ ${last.ar}`) : first);

export type PunchRow = { code: string; day: string; early: number; first: string; last: string; late: number; status: string; who: FinoWho };
const isOdd = (row: PunchRow) => row.late > 0 || row.early > 0 || !/^(complete|exception)$/i.test(row.status);
function punchWords(row: PunchRow): FinoText {
  const parts = [
    row.late ? t(`${minutesText(row.late).en} late`, `متأخر ${minutesText(row.late).ar}`) : null,
    row.early ? t(`left ${minutesText(row.early).en} early`, `خرج بدري ${minutesText(row.early).ar}`) : null,
    /single/i.test(row.status) ? t("One punch only", "بصمة واحدة بس") : null,
    /short/i.test(row.status) ? t("Short day", "يوم ناقص") : null,
  ].filter((part) => part !== null);
  if (parts.length) return phrase(parts);
  if (/exception/i.test(row.status)) return t("An approved exception", "استثناء معتمد");
  if (/late/i.test(row.status)) return t("Late", "متأخر");
  if (/early/i.test(row.status)) return t("Left early", "خرج بدري");
  return t("Full day", "يوم كامل");
}

export function punchedAnswer(input: { finished: PunchRow[]; href: string; now: PunchRow[]; today: string }): FinoAnswer {
  const last = input.finished[0]?.day ?? null;
  const odd = input.finished.filter(isOdd);
  const day = last ? dayText(last, input.today) : null;
  return buildAnswer({
    actions: [openPage("Fingerprint Report", input.href)],
    cols: input.now.length + odd.length ? [EMPLOYEE, DAY, t("In and out", "دخول وخروج"), HAPPENED] : [],
    head: input.now.length ? t(`${peopleEn(input.now.length)} punched in today.`, `${peopleAr(input.now.length)} ${agreeAr(input.now.length, "بصم", "بصموا")} النهارده.`) : t("Nobody has punched in today yet.", "لسه محدش بصم النهارده."),
    line: join([
      day
        ? odd.length
          ? t(`On ${day.en}, ${figure(odd.length)} of ${peopleEn(input.finished.length)} came late, left early or had a short day. They come first.`, `${day.ar}: ${figure(odd.length)} من ${figure(input.finished.length)} اتأخروا أو خرجوا بدري أو يومهم ناقص، ومكتوبين الأول.`)
          : t(`On ${day.en} all ${peopleEn(input.finished.length)} had a full day.`, `${day.ar}: كل الـ ${figure(input.finished.length)} يومهم كامل.`)
        : t("No other day is recorded in the last week.", "مفيش يوم تاني متسجل في آخر أسبوع."),
      input.now.length ? t("Press a name for the month.", "{دوس|دوسي} على الاسم تطلع أيام الشهر.") : NOTHING,
    ]),
    next: ["yana", "ysum", "ydbd"],
    rows: [
      ...odd.map((row): Cell[] => [pressMore(row.who.name, "yfin", row.code), dayText(row.day, input.today), punches(punch(row.first), punch(row.last)), punchWords(row)]),
      ...input.now.map((row): Cell[] => [pressMore(row.who.name, "yfin", row.code), t("Today", "النهارده"), punches(punch(row.first), punch(row.last)), row.last ? t("In and out so far", "دخل وخرج لحد دلوقتي") : t("In, not out yet", "دخل، ولسه مخرجش")]),
    ],
    show: "cal",
    source: from("Fingerprint Report"),
  });
}

export type FlexDay = { day: string; first: number | null; last: number | null; late: number; outcome: string; short: number };
const OUTCOME: Record<string, FinoText> = {
  approved_excuse: t("With an approved excuse", "بإذن معتمد"),
  approved_leave: t("On leave", "إجازة"),
  complete: t("Full day", "يوم كامل"),
  crm_field_visit: t("In the field, visits recorded", "في الفيلد، والزيارات متسجلة"),
  crm_leave: t("Leave written in the CRM", "إجازة مكتوبة في الـ CRM"),
  device_outage: t("The device was down", "الجهاز كان واقف"),
  field_punch_anomaly_flag: t("A field day with an odd punch", "يوم فيلد وفيه بصمة غريبة"),
  holiday: t("Official holiday", "إجازة رسمية"),
  late: t("Late", "متأخر"),
  missing_punch: t("One punch only", "بصمة واحدة بس"),
  no_plan_field_day: t("A field day by the plan", "يوم فيلد في الخطة"),
  office_no_show_flag: t("No punch on an office day", "مفيش بصمة في يوم مكتب"),
  short_hours: t("Short day", "يوم ناقص"),
};
const outcomeText = (row: FlexDay): FinoText => {
  const parts = [
    row.late ? t(`${minutesText(row.late).en} late`, `متأخر ${minutesText(row.late).ar}`) : null,
    row.short ? t(`${minutesText(row.short).en} short`, `ناقص ${minutesText(row.short).ar}`) : null,
  ].filter((part) => part !== null);
  if ((row.outcome === "late" || row.outcome === "short_hours") && parts.length) return phrase(parts);
  if (row.outcome === "missing_punch" && row.first === null) return t("No punch", "مفيش بصمة");
  return OUTCOME[row.outcome] ?? t("Not judged", "مش محسوب");
};

export function flexAnswer(input: { end: string; gone: number; href: string; people: Array<{ code: string; late: number; none: number; short: number; single: number; who: FinoWho }>; start: string; today: string }): FinoAnswer {
  const of = (row: (typeof input.people)[number]) => row.late + row.short + row.single + row.none;
  const some = input.people.filter((row) => of(row) > 0).length;
  const span = spanText(input.start, input.end, input.today);
  return buildAnswer({
    actions: [openPage("Day-by-Day Report", input.href)],
    cols: input.people.length ? [EMPLOYEE, t("Late", "متأخر"), t("Short day", "يوم ناقص"), t("One punch or none", "بصمة واحدة أو مفيش")] : [],
    head: input.people.length
      ? t(`${figure(some)} of ${peopleEn(input.people.length)} ${some === 1 ? "has" : "have"} a day to look at, ${span.en}.`, `${figure(some)} من ${peopleAr(input.people.length)} ${agreeAr(input.people.length, "عنده", "عندهم")} يوم محتاج نظرة، ${span.ar}.`)
      : t("Nobody is on this report.", "مفيش حد في التقرير ده."),
    line: input.people.length
      ? join([
          t("Numbers are days. Press a name for this month, day by day.", "الأرقام أيام. {دوس|دوسي} على الاسم تطلع أيام الشهر ده يوم بيوم."),
          input.gone ? t(`${peopleEn(input.gone)} who left ${input.gone === 1 ? "is" : "are"} still on the page and not counted here.`, `وفيه ${peopleAr(input.gone)} ${agreeAr(input.gone, "مشي", "مشيوا")} ولسه في الصفحة، ومش محسوبين هنا.`) : NOTHING,
        ])
      : t("It lists the people on flexible hours only.", "بيعرض اللي مواعيدهم مرنة بس."),
    next: ["yfin", "ysum", "ypol"],
    num: [1, 2, 3],
    rows: [...input.people].sort((a, b) => of(b) - of(a)).map((row) => [pressMore(row.who.name, "ydbd", row.code), figure(row.late), figure(row.short), figure(row.single + row.none)]),
    source: from("Day-by-Day Report"),
  });
}

export function flexPersonAnswer(input: { days: FlexDay[]; holidaysRead: boolean; href: string; month: string; today: string; who: FinoWho }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const odd = input.days.filter((row) => ["late", "short_hours", "missing_punch", "field_punch_anomaly_flag", "office_no_show_flag"].includes(row.outcome)).length;
  const at = (minute: number | null) => (minute === null ? null : clockText(minute));
  return buildAnswer({
    actions: [openPage("Day-by-Day Report", input.href)],
    cols: input.days.length ? [DAY, t("In and out", "دخول وخروج"), HAPPENED] : [],
    head: input.days.length
      ? t(`${input.who.name.en} in ${month.en}: ${odd ? `${countEn(odd, "day")} to look at` : "every day is clean"}.`, `${input.who.name.ar} في ${month.ar}: ${odd ? `${daysAr(odd)} محتاجة نظرة` : "كل الأيام مظبوطة"}.`)
      : t(`${input.who.name.en} has no working day on the report in ${month.en} yet.`, `${input.who.name.ar} لسه مفيش له أيام شغل في التقرير في ${month.ar}.`),
    line: input.holidaysRead ? t("Weekly days off are not listed.", "أيام الراحة الأسبوعية مش مكتوبة.") : t("The official holidays could not be read, so a holiday can look like a working day here.", "مقدرتش أقرا الإجازات الرسمية، فممكن يوم إجازة يبان يوم شغل هنا."),
    next: ["ydbd", "yfin"],
    rows: input.days.map((row) => {
      const first = at(row.first);
      return [dayText(row.day, input.today), first ? punches(first, row.last === row.first ? null : at(row.last)) : DASH, outcomeText(row)];
    }),
    source: from("Day-by-Day Report"),
  });
}

export function monthSummaryAnswer(input: {
  holidaysRead: boolean;
  href: string;
  missing: string[];
  month: string;
  people: Array<{ code: string; expected: number; late: number; none: number; present: number; who: FinoWho }>;
  today: string;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const sum = (of: (row: (typeof input.people)[number]) => number) => input.people.reduce((total, row) => total + of(row), 0);
  const none = sum((row) => row.none);
  return buildAnswer({
    actions: [openPage("Monthly Summary", input.href)],
    cols: input.people.length ? [EMPLOYEE, t("Days in", "أيام الحضور"), t("No punch", "من غير بصمة"), t("Late", "متأخر")] : [],
    head: input.people.length
      ? t(`${month.en} so far: ${peopleEn(input.people.length)} punched on ${figure(sum((row) => row.present))} of ${figure(sum((row) => row.expected))} working days.`, `${month.ar} لحد دلوقتي: ${peopleAr(input.people.length)} ${agreeAr(input.people.length, "بصم", "بصموا")} ${figure(sum((row) => row.present))} يوم من ${figure(sum((row) => row.expected))} يوم شغل.`)
      : t(`Nobody is on the ${month.en} summary.`, `مفيش حد في ملخص ${month.ar}.`),
    line: join([
      none ? t(`${countEn(none, "day has", "days have")} no punch and no leave; it can be the field or a trip, not only absence.`, `${daysAr(none)} من غير بصمة ولا إجازة، وممكن يكون فيلد أو مأمورية مش غياب بس.`) : NOTHING,
      input.missing.length ? t(`The device sent nothing on ${listed(input.missing.map((day) => dayText(day, input.today))).en}, so the month is not complete.`, `الجهاز مبعتش حاجة ${listed(input.missing.map((day) => dayText(day, input.today))).ar}، فالشهر مش كامل.`) : NOTHING,
      input.holidaysRead ? NOTHING : t("The official holidays could not be read, so days with no punch may be too many.", "مقدرتش أقرا الإجازات الرسمية، فالأيام اللي من غير بصمة ممكن تكون أكتر من الحقيقي."),
      cut(input.people.length),
    ]),
    next: ["yana", "yfin", "yrev"],
    num: [1, 2, 3],
    rows: [...input.people].sort((a, b) => b.none - a.none || b.late - a.late).slice(0, CAP).map((row) => [pressMore(row.who.name, "yfin", row.code), figure(row.present), figure(row.none), figure(row.late)]),
    source: from("Monthly Summary"),
  });
}

export function analyticsAnswer(input: {
  absent: Array<{ code: string; department: string; who: FinoWho }>;
  expected: number;
  holiday: string | null;
  href: string;
  late: Array<{ code: string; days: number; department: string; minutes: number; present: number; who: FinoWho }>;
  onLeave: number;
  present: number;
  since: string;
  today: string;
  workingDay: boolean;
}): FinoAnswer {
  const count = input.absent.length;
  const holiday = input.holiday ? holidayText(input.holiday) : null;
  return buildAnswer({
    actions: [openPage("Attendance Analytics", input.href)],
    cols: count + input.late.length ? [EMPLOYEE, t("Department", "القسم"), HAPPENED] : [],
    head: !input.workingDay
      ? holiday
        ? t(`Today is ${holiday.en}, so nobody is expected.`, `النهارده ${holiday.ar}، فمفيش حد منتظر.`)
        : t("Today is not a working day.", "النهارده مش يوم شغل.")
      : count
        ? t(`${figure(count)} of ${peopleEn(input.expected)} ${count === 1 ? "has" : "have"} no punch today.`, `${figure(count)} من ${peopleAr(input.expected)} مبصموش النهارده.`)
        : t("Everybody expected today has punched.", "كل المنتظرين النهارده بصموا."),
    line: join([
      input.workingDay ? t(`${figure(input.present)} punched in, and ${figure(input.onLeave)} ${input.onLeave === 1 ? "is" : "are"} on leave.`, `بصم ${figure(input.present)}، وإجازة ${figure(input.onLeave)}.`) : NOTHING,
      input.late.length ? t(`Late often since ${dayText(input.since, input.today).en}: ${peopleEn(input.late.length)}.`, `بيتأخروا كتير من ${dayText(input.since, input.today).ar}: ${peopleAr(input.late.length)}.`) : t("Nobody is late often.", "مفيش حد بيتأخر كتير."),
      count && input.workingDay ? t("No punch can still be the field or a trip.", "مفيش بصمة ممكن تكون فيلد أو مأمورية.") : NOTHING,
    ]),
    next: ["yfin", "off", "ysum"],
    rows: [
      ...(input.workingDay ? input.absent : []).map((row): Cell[] => [pressMore(row.who.name, "yfin", row.code), words(row.department), t("No punch today", "مبصمش النهارده")]),
      ...input.late.map((row): Cell[] => [pressMore(row.who.name, "yfin", row.code), words(row.department), t(`Late on ${figure(row.days)} of ${countEn(row.present, "day")}, ${minutesText(row.minutes).en} in all`, `اتأخر ${figure(row.days)} من ${daysAr(row.present)}، مجموعهم ${minutesText(row.minutes).ar}`)]),
    ],
    source: from("Attendance Analytics"),
  });
}

const DECISION: Record<string, FinoText> = { approved: t("Approved", "اتوافق عليه"), pending: t("Waits for you", "مستني ردك"), rejected: t("Refused", "اترفض") };

export function exceptionsAnswer(input: { href: string; rows: Array<{ by: FinoText; day: string; state: string; who: FinoWho }>; today: string }): FinoAnswer {
  const waiting = input.rows.filter((row) => row.state === "pending").length;
  const total = input.rows.length;
  return buildAnswer({
    actions: [openPage("Attendance Exceptions", input.href)],
    cols: total ? [EMPLOYEE, DAY, t("Asked by", "طلبه"), STANDS] : [],
    head: waiting
      ? t(`${countEn(waiting, "attendance exception waits", "attendance exceptions wait")} for your answer.`, `${countAr(waiting, "استثناء حضور واحد مستني", "استثناءين حضور مستنيين", "استثناءات حضور مستنية", "استثناء حضور مستنيين")} ردك.`)
      : t("No attendance exception waits.", "مفيش استثناء حضور مستني."),
    line: join([total ? t(`${figure(total)} on the page, newest first. The reason is written there.`, `في الصفحة ${figure(total)}، الأحدث الأول. والسبب مكتوب هناك.`) : t("The page has none.", "الصفحة فاضية."), cut(total)]),
    next: ["ydis", "yrev", "yday"],
    rows: [...input.rows].sort((a, b) => Number(b.state === "pending") - Number(a.state === "pending") || b.day.localeCompare(a.day)).slice(0, CAP).map((row) => [person(row.who), dayText(row.day, input.today), row.by, DECISION[row.state] ?? DASH]),
    source: from("Attendance Exceptions"),
  });
}

const STAGE: Record<string, FinoText> = {
  awaiting_release: t("Waits for your review", "مستني مراجعتك"),
  closed: t("Closed", "مقفول"),
  not_built: t("Not built yet", "لسه متعملش"),
  released: t("Out to the employees", "نزل للموظفين"),
  trial: t("A trial only", "تجربة بس"),
};

export function reviewWeeksAnswer(input: { href: string; newest: FinoText[]; today: string; weeks: Array<{ code: string; end: string; people: number; running: boolean; stage: string; start: string }> }): FinoAnswer {
  const waiting = input.weeks.filter((week) => week.stage === "awaiting_release");
  const oldest = waiting.map((week) => week.start).sort()[0];
  return buildAnswer({
    actions: [openPage("Attendance Review", input.href)],
    cols: input.weeks.length ? [t("Week", "الأسبوع"), t("People flagged", "عليهم علامة"), STANDS] : [],
    head: waiting.length
      ? t(`${countEn(waiting.length, "attendance week waits", "attendance weeks wait")} for your review.`, `${countAr(waiting.length, "أسبوع حضور واحد مستني", "أسبوعين حضور مستنيين", "أسابيع حضور مستنية", "أسبوع حضور مستنيين")} مراجعتك.`)
      : t("No attendance week waits for your review.", "مفيش أسبوع حضور مستني مراجعتك."),
    line: join([
      oldest ? t(`The oldest began on ${dayText(oldest, input.today).en}.`, `أقدمهم بدأ ${dayText(oldest, input.today).ar}.`) : NOTHING,
      input.newest.length ? t(`In the newest one: ${few(input.newest, 8).en}.`, `في أحدث واحد: ${few(input.newest, 8).ar}.`) : NOTHING,
      input.weeks.length ? t("Press a week for its days.", "{دوس|دوسي} على الأسبوع تطلع أيامه.") : NOTHING,
      cut(input.weeks.length),
    ]),
    next: ["ydis", "yfin", "disputes"],
    num: [1],
    rows: [...input.weeks]
      .sort((a, b) => Number(b.stage === "awaiting_release") - Number(a.stage === "awaiting_release") || b.start.localeCompare(a.start))
      .slice(0, CAP)
      .map((week) => {
        const stage = STAGE[week.stage] ?? DASH;
        return [pressMore(spanText(week.start, week.end, input.today), "yrev", week.code), figure(week.people), week.running ? t(`${stage.en}, still running`, `${stage.ar}، ولسه مخلصش`) : stage];
      }),
    source: from("Attendance Review"),
  });
}

const FLAG: Record<string, FinoText> = { early_leave: t("Left early", "خرج بدري"), late: t("Late", "متأخر"), missing_punch: t("One punch only", "بصمة واحدة بس"), short_hours: t("Short day", "يوم ناقص") };
export type ReviewDay = { action: string; day: string; late: number; short: number; status: string; ticked: boolean; who: FinoWho };
const reviewWords = (row: ReviewDay): FinoText => {
  const parts = [
    row.late ? t(`${minutesText(row.late).en} late`, `متأخر ${minutesText(row.late).ar}`) : null,
    row.short ? t(`${minutesText(row.short).en} short`, `ناقص ${minutesText(row.short).ar}`) : null,
    row.status === "short_hours" && !row.short ? FLAG.short_hours : null,
    row.status === "missing_punch" || row.status === "early_leave" ? FLAG[row.status] : null,
  ].filter((part) => part !== null);
  return parts.length ? phrase(parts) : FLAG[row.status] ?? t("Flagged", "عليه علامة");
};
const reviewState = (row: ReviewDay): FinoText => {
  if (row.action === "disputed") return t("The employee disputes it", "الموظف معترض عليه");
  if (row.action === "removed" || row.action === "dispute_upheld") return t("Taken off", "اتشال");
  if (row.action !== "pending") return t("Settled", "اتحسم");
  return row.ticked ? t("You ticked it", "{علّمت|علّمتي} عليه") : t("Not ticked", "لسه من غير علامة");
};

export function reviewWeekAnswer(input: { days: ReviewDay[]; end: string; href: string; people: number; start: string; today: string; waits: boolean }): FinoAnswer {
  const span = spanText(input.start, input.end, input.today);
  const total = input.days.length;
  const ticked = input.days.filter((row) => row.ticked && row.action === "pending").length;
  return buildAnswer({
    actions: [openPage("Attendance Review", input.href)],
    cols: total ? [EMPLOYEE, DAY, HAPPENED, STANDS] : [],
    head: total
      ? t(`${span.en}: ${countEn(total, "flagged day")} for ${peopleEn(input.people)}.`, `${span.ar}: ${countAr(total, "يوم واحد عليه علامة", "يومين عليهم علامة", "أيام عليها علامة", "يوم عليهم علامة")} عند ${peopleAr(input.people)}.`)
      : t(`${span.en}: no flagged day.`, `${span.ar}: مفيش يوم عليه علامة.`),
    line: join([
      input.waits && total ? t(`You ticked ${figure(ticked)}. A day you leave without a tick is cleared when the week goes out.`, `{علّمت|علّمتي} على ${figure(ticked)}. واليوم اللي من غير علامة بيتشال لما الأسبوع ينزل.`) : NOTHING,
      cut(total),
    ]),
    next: ["yrev", "ydis", "yfin"],
    rows: [...input.days].sort((a, b) => a.who.name.en.localeCompare(b.who.name.en) || a.day.localeCompare(b.day)).slice(0, CAP).map((row) => [person(row.who), dayText(row.day, input.today), reviewWords(row), reviewState(row)]),
    source: from("Attendance Review"),
  });
}

/** The device's own reason, which Phoenix writes, never the employee's words. */
const REASONS: ReadonlyArray<readonly [RegExp, FinoText]> = [
  [/late and short/i, t("Late and short", "متأخر ويومه ناقص")],
  [/short/i, t("Short day", "يوم ناقص")],
  [/late/i, t("Late", "متأخر")],
  [/early/i, t("Left early", "خرج بدري")],
  [/punch/i, t("A punch is missing", "بصمة ناقصة")],
];

export function attendanceDisputesAnswer(input: { href: string; rows: Array<{ day: string; reason: string; who: FinoWho }>; today: string }): FinoAnswer {
  const total = input.rows.length;
  return buildAnswer({
    actions: [openPage("Attendance Disputes", input.href)],
    after: total ? tell("They wait for you, {n}.", "مستنيينك يا {n}.", "care") : tell("Nothing here, {n}.", "مفيش حاجة هنا يا {n}.", "cheer"),
    cols: total ? [EMPLOYEE, DAY, t("What the device says", "الجهاز بيقول إيه")] : [],
    head: total
      ? t(`${countEn(total, "attendance day is", "attendance days are")} disputed and wait for your answer.`, `${countAr(total, "يوم حضور واحد عليه اعتراض ومستني", "يومين حضور عليهم اعتراض ومستنيين", "أيام حضور عليها اعتراض ومستنية", "يوم حضور عليهم اعتراض ومستنيين")} ردك.`)
      : t("Nobody disputes an attendance day now.", "مفيش حد معترض على يوم حضور دلوقتي."),
    line: join([total ? t("The oldest day comes first. What they wrote is on the page.", "الأقدم مكتوب الأول. وكلامهم مكتوب في الصفحة.") : t("Disputes on deductions and on the calendar are on their own pages.", "الاعتراضات على الخصم وعلى الكالندر في صفحاتها."), cut(total)]),
    next: ["yrev", "ycdi", "disputes"],
    rows: [...input.rows].sort((a, b) => a.day.localeCompare(b.day)).slice(0, CAP).map((row) => [person(row.who), dayText(row.day, input.today), REASONS.find(([match]) => match.test(row.reason))?.[1] ?? DASH]),
    source: from("Attendance Disputes"),
  });
}

// ── HR's daily and weekly reports ───────────────────────────────────────────────────────────────

export type HrReport = { code: string; end: string; kind: "daily" | "weekly"; status: "decided" | "in_review" | "submitted"; toDecide: number; toReview: number };
const reportName = (report: Pick<HrReport, "end" | "kind">, today: string): FinoText => {
  const day = dayText(report.end, today);
  return report.kind === "daily" ? t(`Daily, ${day.en}`, `يومي، ${day.ar}`) : t(`Weekly, up to ${day.en}`, `أسبوعي، لحد ${day.ar}`);
};

/** `more`: the page read its newest reports only, and every one of them is open. */
export function hrReportsAnswer(input: { href: string; more: boolean; reports: HrReport[]; today: string }): FinoAnswer {
  const submitted = input.reports.filter((report) => report.status === "submitted");
  const review = input.reports.filter((report) => report.status === "in_review");
  const newest = (list: HrReport[]) => [...list].sort((a, b) => b.end.localeCompare(a.end));
  const open = [...newest(submitted), ...newest(review)].filter((report) => report.toDecide > 0 || report.toReview > 0);
  const reports = countAr(review.length, "تقرير واحد", "تقريرين", "تقارير", "تقرير");
  const clean = submitted.length + review.length - open.length;
  return buildAnswer({
    actions: [openPage("Daily & Weekly Reports", input.href)],
    cols: open.length ? [t("Report", "التقرير"), t("Rows to decide", "محتاج قرار"), STANDS] : [],
    head: submitted.length
      ? t(`${countEn(submitted.length, "report waits", "reports wait")} for your decision.`, `${countAr(submitted.length, "تقرير واحد مستني", "تقريرين مستنيين", "تقارير مستنية", "تقرير مستنيين")} قرارك.`)
      : review.length
        ? t(`${input.more ? `The newest ${figure(review.length)} reports are all` : countEn(review.length, "report is", "reports are")} still in review, and none has been sent to you.`, `${input.more ? `أحدث ${reports} كلهم` : reports} لسه في المراجعة، ومفيش واحد اتبعت لك.`)
        : t("No daily or weekly report is open.", "مفيش تقرير يومي أو أسبوعي مفتوح."),
    line: join([
      open.length ? t(`Together they hold ${countEn(open.reduce((sum, report) => sum + report.toDecide, 0), "flagged row")} with no decision; one day can be in its daily report and in its weekly one. Press a report for the names.`, `فيهم ${figure(open.reduce((sum, report) => sum + report.toDecide, 0))} سطر عليه علامة من غير قرار، واليوم الواحد ممكن يكون في اليومي وفي الأسبوعي. {دوس|دوسي} على التقرير تطلع الأسماء.`) : NOTHING,
      clean ? t(`${countEn(clean, "open report has", "open reports have")} nothing flagged.`, `و${countAr(clean, "تقرير مفتوح مفيهوش", "تقريرين مفتوحين مفيهمش", "تقارير مفتوحة مفيهاش", "تقرير مفتوح مفيهمش")} علامات.`) : NOTHING,
      cut(open.length),
    ]),
    next: ["yrev", "yact", "norec"],
    num: [1],
    rows: open.slice(0, CAP).map((report) => [
      pressMore(reportName(report, input.today), "yrep", report.code),
      figure(report.toDecide),
      report.status === "submitted" ? t("Waits for you", "مستني قرارك") : report.toReview ? t(`In review, ${figure(report.toReview)} not answered`, `في المراجعة، ${figure(report.toReview)} من غير رد`) : t("In review, all answered", "في المراجعة، وكله اترد عليه"),
    ]),
    source: from("Daily & Weekly Reports"),
  });
}

const REPORT_FLAG: Record<string, FinoText> = {
  early_leave: t("Left early", "خرج بدري"),
  late: t("Late", "متأخر"),
  no_field_activity: t("Nothing in the field", "مفيش حاجة في الفيلد"),
  no_punch: t("No punch", "مفيش بصمة"),
  single_punch: t("One punch only", "بصمة واحدة بس"),
};
export type ReportLine = { day: string; flags: string[]; state: "approved" | "elsewhere" | "rejected" | "reviewed" | "waiting"; who: FinoWho };
const LINE_STATE: Record<ReportLine["state"], FinoText> = {
  approved: t("Approved", "اتوافق عليه"),
  elsewhere: t("Decided in another report", "اتقرر في تقرير تاني"),
  rejected: t("Refused", "اترفض"),
  reviewed: t("Reviewed, no decision", "اتراجع، من غير قرار"),
  waiting: t("Not reviewed", "لسه متراجعش"),
};

export function hrReportAnswer(input: { href: string; lines: ReportLine[]; people: number; report: Pick<HrReport, "end" | "kind">; today: string }): FinoAnswer {
  const total = input.lines.length;
  const name = reportName(input.report, input.today);
  const open = input.lines.filter((line) => line.state === "waiting" || line.state === "reviewed").length;
  return buildAnswer({
    actions: [openPage("Daily & Weekly Reports", input.href)],
    cols: total ? [EMPLOYEE, DAY, HAPPENED, STANDS] : [],
    head: total
      ? t(`${name.en}: ${countEn(total, "flagged day")}, ${figure(open)} with no decision.`, `${name.ar}: ${countAr(total, "يوم واحد عليه علامة", "يومين عليهم علامة", "أيام عليها علامة", "يوم عليهم علامة")}، منهم ${figure(open)} من غير قرار.`)
      : t(`${name.en}: nothing is flagged.`, `${name.ar}: مفيش علامات.`),
    line: join([t(`The report covers ${peopleEn(input.people)}, as their days stood when it was written.`, `التقرير فيه ${peopleAr(input.people)}، بأيامهم زي ما كانت وقت ما اتكتب.`), cut(total)]),
    next: ["yrep", "yact"],
    rows: [...input.lines]
      .sort((a, b) => Number(b.state === "waiting") - Number(a.state === "waiting") || a.day.localeCompare(b.day) || a.who.name.en.localeCompare(b.who.name.en))
      .slice(0, CAP)
      .map((line) => [person(line.who), dayText(line.day, input.today), phrase(line.flags.map((flag) => REPORT_FLAG[flag] ?? t("Flagged", "عليه علامة"))), LINE_STATE[line.state]]),
    source: from("Daily & Weekly Reports"),
  });
}

// ── the setup of attendance ─────────────────────────────────────────────────────────────────────

export type DeviceLink = { lastPunch: string | null; left: boolean; number: string; state: "active" | "unlinked"; who: FinoWho | null };
/** A person who has not punched for this many days is said by name. */
export const QUIET_DAYS = 7;

export function deviceLinksAnswer(input: { closed: number; href: string; links: DeviceLink[]; notEmployees: number; today: string }): FinoAnswer {
  const quietFor = (link: DeviceLink) => (link.lastPunch ? daysBetween(link.lastPunch, input.today) : Infinity);
  const rank = (link: DeviceLink) => (link.state === "unlinked" ? 0 : link.left ? 1 : quietFor(link) >= QUIET_DAYS ? 2 : 3);
  const links = [...input.links].sort((a, b) => rank(a) - rank(b) || (b.lastPunch ?? "").localeCompare(a.lastPunch ?? ""));
  const of = (wanted: number) => links.filter((link) => rank(link) === wanted).length;
  const [unlinked, left, quiet] = [of(0), of(1), of(2)];
  return buildAnswer({
    actions: [openPage("Device User Mapping", input.href)],
    cols: links.length ? [EMPLOYEE, t("Last punch", "آخر بصمة"), STANDS] : [],
    head: left
      ? t(`${peopleEn(left)} left and ${left === 1 ? "is" : "are"} still linked to the fingerprint device.`, `${peopleAr(left)} ${left === 1 ? "مشي ولسه مربوط" : "مشيوا ولسه مربوطين"} على جهاز البصمة.`)
      : unlinked
        ? t(`${countEn(unlinked, "number on the device belongs", "numbers on the device belong")} to nobody.`, `${countAr(unlinked, "رقم واحد على الجهاز", "رقمين على الجهاز", "أرقام على الجهاز", "رقم على الجهاز")} مش مربوط بحد.`)
        : t("Every link on the fingerprint device is right.", "كل الربط على جهاز البصمة مظبوط."),
    line: join([
      left && unlinked ? t(`${countEn(unlinked, "number belongs", "numbers belong")} to nobody.`, `و${countAr(unlinked, "رقم واحد", "رقمين", "أرقام", "رقم")} مش مربوط بحد.`) : NOTHING,
      t(`${peopleEn(of(2) + of(3))} working here ${of(2) + of(3) === 1 ? "is" : "are"} linked${quiet ? `, and ${figure(quiet)} did not punch for ${QUIET_DAYS} days or more` : ""}.`, `المربوطين من اللي بيشتغلوا هنا ${figure(of(2) + of(3))}${quiet ? `، ومنهم ${figure(quiet)} مبصموش من ${QUIET_DAYS} أيام أو أكتر` : ""}.`),
      input.notEmployees ? t(`${figure(input.notEmployees)} more are not employees, and ${figure(input.closed)} are closed.`, `وفيه ${figure(input.notEmployees)} مش موظفين، و${figure(input.closed)} مقفولين.`) : NOTHING,
    ]),
    next: ["yfin", "ypol", "join"],
    rows: links.slice(0, CAP).map((link) => {
      const days = quietFor(link);
      return [
        link.who ? person(link.who) : t(`Number ${link.number} on the device`, `رقم ${link.number} على الجهاز`),
        link.lastPunch ? dayText(link.lastPunch, input.today) : t("Never", "ولا مرة"),
        link.state === "unlinked" ? t("Linked to nobody", "مش مربوط بحد") : link.left ? t("Left, link still open", "مشي، والربط لسه مفتوح") : days === Infinity ? t("No punch at all", "مفيش ولا بصمة") : days >= QUIET_DAYS ? t(`Quiet for ${countEn(days, "day")}`, `مبصمش من ${daysText(days).ar}`) : t("Working", "شغال"),
      ];
    }),
    source: from("Device User Mapping"),
  });
}

export type Policy = { days: number[]; end: number | null; flex: number | null; grace: number; needed: number | null; start: number | null; who: FinoWho | null };

export function policiesAnswer(input: { href: string; policies: Policy[] }): FinoAnswer {
  const named = input.policies.filter((policy) => policy.who).length;
  return buildAnswer({
    actions: [openPage("Attendance Policies", input.href)],
    cols: input.policies.length ? [t("For whom", "لمين"), t("Hours", "المواعيد"), t("Room at the start", "سماح في البداية"), t("Working days", "أيام الشغل")] : [],
    head: input.policies.length
      ? t(`${named ? `${peopleEn(named)} ${named === 1 ? "has" : "have"} hours of their own` : "Nobody has hours of their own"}, and the rest follow the common ones.`, `${named ? `${peopleAr(named)} ${agreeAr(named, "ليه", "ليهم")} مواعيد خاصة` : "مفيش حد له مواعيد خاصة"}، والباقي على المواعيد العامة.`)
      : t("No attendance policy is active.", "مفيش سياسة حضور شغالة."),
    line: t("The hours below are the ones in force today.", "المواعيد دي هي اللي شغالة النهارده."),
    next: ["ydbd", "yfin", "yoff"],
    rows: input.policies.map((policy) => {
      const [start, end] = [policy.start, policy.end].map((minute) => (minute === null ? null : clockText(minute)));
      const needed = policy.needed === null ? null : minutesText(policy.needed);
      return [
        policy.who ? person(policy.who) : t("Everybody else", "كل الباقي"),
        start && end ? t(`${start.en} to ${end.en}${needed ? `, ${needed.en} a day` : ""}`, `${start.ar} لـ ${end.ar}${needed ? `، ${needed.ar} في اليوم` : ""}`) : DASH,
        policy.flex ? minutesText(policy.flex) : policy.grace ? minutesText(policy.grace) : t("None", "مفيش"),
        policy.days.length ? listed(policy.days.map(weekdayText)) : t("The usual week", "الأسبوع العادي"),
      ];
    }),
    source: from("Attendance Policies"),
  });
}

// ── the calendars ───────────────────────────────────────────────────────────────────────────────

export function holidaysAnswer(input: { connected: boolean; href: string; rows: Array<{ confirmed: boolean; end: string; name: string; official: string; start: string }>; today: string }): FinoAnswer {
  const open = input.rows.filter((row) => !row.confirmed).length;
  const first = input.rows[0];
  const day = first ? spanText(first.start, first.end, input.today) : null;
  const holidays = (n: number) => countAr(n, "إجازة واحدة", "إجازتين", "إجازات", "إجازة");
  return buildAnswer({
    actions: [openPage("Holiday Calendar", input.href)],
    cols: input.rows.length ? [t("Holiday", "الإجازة"), t("Official day", "اليوم الرسمي"), t("Day off", "يوم الراحة"), STANDS] : [],
    head: first && day ? t(`Next is ${holidayText(first.name).en}, ${day.en}.`, `الجاية ${holidayText(first.name).ar}، ${day.ar}.`) : t("No official holiday is left on the calendar.", "مفيش إجازة رسمية باقية على الكالندر."),
    line: join([
      open ? t(`${countEn(open, "holiday", "holidays")} ahead ${open === 1 ? "has" : "have"} only the calendar's date; you did not confirm ${open === 1 ? "it" : "them"} yet.`, `${holidays(open)} جاية لسه بتاريخ الكالندر بس، ولسه مأكدتش يومها.`) : input.rows.length ? t("You confirmed all of them.", "أكدت على كل المواعيد.") : NOTHING,
      input.connected ? NOTHING : t("Google Calendar did not answer for some months, so a holiday may be missing here.", "Google Calendar مردّش في شهور، فممكن إجازة تكون ناقصة هنا."),
    ]),
    next: ["yeve", "off", "ycal"],
    rows: input.rows.slice(0, CAP).map((row) => [holidayText(row.name), dayText(row.official, input.today), spanText(row.start, row.end, input.today), row.confirmed ? t("Confirmed by HR", "الـ HR أكدها") : t("Not confirmed", "لسه متأكدتش")]),
    show: "cal",
    source: from("Holiday Calendar"),
  });
}

export type HrDay = { day: string; kind: "anniversary" | "birthday" | "first_month" | "new_hire" | "quality"; what?: string; who: FinoWho | null; years: number };
const hrDayText = (row: HrDay): FinoText => {
  if (row.kind === "birthday") return t("Birthday", "عيد ميلاد");
  if (row.kind === "first_month") return t("First month with us", "أول شهر معانا");
  if (row.kind === "new_hire") return t("First day", "أول يوم");
  if (row.kind === "quality") return t(row.what ?? "Quality day", row.what ?? "يوم جودة");
  return t(countEn(row.years, "year with us", "years with us"), countAr(row.years, "سنة معانا", "سنتين معانا", "سنين معانا", "سنة معانا"));
};

export function hrCalendarAnswer(input: { days: HrDay[]; href: string; page: string; today: string; until: string; unread: boolean }): FinoAnswer {
  const of = (...kinds: string[]) => input.days.filter((row) => kinds.includes(row.kind)).length;
  const [birthdays, years, firsts] = [of("birthday"), of("anniversary"), of("first_month", "new_hire")];
  const next = input.days[0];
  const people = next ? input.days.filter((row) => row.day === next.day && row.who) : [];
  const said = few(people.map((row) => t(`${row.who!.name.en}, ${hrDayText(row).en.toLowerCase()}`, `${row.who!.name.ar}، ${hrDayText(row).ar}`)), 3);
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: input.days.length ? tell("Do not forget them, {n}.", "{متنساهمش|متنسيهمش} يا {n}.", "smile") : tell("A quiet month, {n}.", "شهر هادي يا {n}.", "smile"),
    cols: input.days.length ? [EMPLOYEE, WHAT, DAY] : [],
    head: next
      ? t(`${next.day === input.today ? "Today" : `Next is ${dayText(next.day, input.today).en}`}: ${said.en || hrDayText(next).en}.`, `${next.day === input.today ? "النهارده" : `أقرب يوم ${dayText(next.day, input.today).ar}`}: ${said.ar || hrDayText(next).ar}.`)
      : t(`Nothing is on the calendar up to ${dayText(input.until, input.today).en}.`, `مفيش حاجة على الكالندر لحد ${dayText(input.until, input.today).ar}.`),
    line: join([
      input.days.length
        ? t(`Up to ${dayText(input.until, input.today).en}: ${countEn(birthdays, "birthday")}, ${countEn(years, "work anniversary", "work anniversaries")} and ${countEn(firsts, "first day or first month", "first days or first months")}.`, `لحد ${dayText(input.until, input.today).ar}: أعياد ميلاد ${figure(birthdays)}، وسنين شغل ${figure(years)}، وأول يوم أو أول شهر ${figure(firsts)}.`)
        : NOTHING,
      input.unread ? t("The quality days could not be read.", "مقدرتش أقرا أيام الجودة.") : NOTHING,
      cut(input.days.length),
    ]),
    next: ["yeve", "yrem", "ypri"],
    rows: input.days.slice(0, CAP).map((row) => [row.who ? person(row.who) : t("Quality", "الجودة"), hrDayText(row), dayText(row.day, input.today)]),
    show: "cal",
    source: from(input.page),
  });
}

export type Reminder = { day: string | null; mine: boolean; owner: FinoText; time: FinoText | null; title: string };

/** A reminder is somebody's own words: one with a number in it, money, an illness or a private matter stays on the page. */
export const privateReminder = (title: string): boolean =>
  /(?:[0-9٠-٩][\s.,-]*){4,}|egp|جنيه|salar|\bpay\b|loan|advance|bonus|warning|penalt|investigat|complain|harass|terminat|dismiss|resign|sick|ill\b|medical|hospital|surger|pregnan|مرتب|راتب|سلف|مكاف|إنذار|انذار|جزاء|تحقيق|شكو|تحرش|فصل|استقال|مرض|مريض|علاج|مستشف|عملي[ةه]|حامل|وضع/i.test(title);

export function remindersAnswer(input: { done: number; href: string; open: Reminder[]; today: string }): FinoAnswer {
  const late = input.open.filter((row) => row.day && row.day < input.today).length;
  const now = input.open.filter((row) => row.day === input.today).length;
  const total = input.open.length;
  const when = (row: Reminder): FinoText => {
    if (!row.day) return t("No day", "من غير يوم");
    const day = dayText(row.day, input.today);
    const time = row.time ? t(`, ${row.time.en}`, `، ${row.time.ar}`) : NOTHING;
    return row.day < input.today ? t(`${day.en}, passed`, `${day.ar}، فات`) : row.day === input.today ? t(`Today${time.en}`, `النهارده${time.ar}`) : t(`${day.en}${time.en}`, `${day.ar}${time.ar}`);
  };
  return buildAnswer({
    actions: [openPage("HR Reminders", input.href)],
    cols: total ? [t("Reminder", "التذكير"), DAY, t("Written by", "كاتبه")] : [],
    head: total
      ? late
        ? t(`${countEn(late, "reminder is", "reminders are")} past ${late === 1 ? "its" : "their"} day and still open.`, `${countAr(late, "تذكير واحد فات يومه ولسه مفتوح", "تذكيرين فات يومهم ولسه مفتوحين", "تذكيرات فات يومها ولسه مفتوحة", "تذكير فات يومهم ولسه مفتوحين")}.`)
        : t(`${countEn(total, "reminder is", "reminders are")} open, and none is late.`, `${countAr(total, "تذكير واحد مفتوح", "تذكيرين مفتوحين", "تذكيرات مفتوحة", "تذكير مفتوحين")}، ومفيش حاجة فات يومها.`)
      : t("No reminder is open.", "مفيش تذكيرات مفتوحة."),
    line: join([
      total ? t(`${figure(total)} open in all, ${now ? `${figure(now)} for today` : "none for today"}.`, `المفتوح كله ${figure(total)}، ${now ? `ومنهم ${figure(now)} النهارده` : "ومفيش حاجة النهارده"}.`) : NOTHING,
      input.done ? t(`${figure(input.done)} ${input.done === 1 ? "is" : "are"} done.`, `واللي خلص ${figure(input.done)}.`) : NOTHING,
      cut(total),
    ]),
    next: ["ycal", "yeve", "yplc"],
    rows: [...input.open].sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999")).slice(0, CAP).map((row) => [privateReminder(row.title) ? t("Written on the page", "مكتوب في الصفحة") : words(row.title), when(row), row.mine ? t("You", "{إنت|إنتي}") : row.owner]),
    source: from("HR Reminders"),
  });
}

export type CompanyEvent = { end: string; holiday: boolean; line: string | null; place: string | null; start: string; title: string };

export function companyEventsAnswer(input: { events: CompanyEvent[]; href: string; page: string; today: string; until: string }): FinoAnswer {
  const own = input.events.filter((event) => !event.holiday);
  const holidays = input.events.length - own.length;
  const until = dayText(input.until, input.today);
  const next = own[0];
  const name = (event: CompanyEvent): FinoText => (event.holiday ? holidayText(event.title) : t(event.title, event.title));
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    cols: input.events.length ? [WHAT, DAY, t("Where", "فين"), t("For whom", "لمين")] : [],
    head: next
      ? t(`Next is ${next.title}, ${spanText(next.start, next.end, input.today).en}.`, `الجاي ${next.title}، ${spanText(next.start, next.end, input.today).ar}.`)
      : t(`No company event is written up to ${until.en}.`, `مفيش حدث للشركة مكتوب لحد ${until.ar}.`),
    line: join([
      next ? t(`${countEn(own.length, "event")} up to ${until.en}.`, `${countAr(own.length, "حدث واحد", "حدثين", "أحداث", "حدث")} لحد ${until.ar}.`) : NOTHING,
      holidays ? t(`${countEn(holidays, "official holiday is", "official holidays are")} on it too; the day off waits for HR's announcement.`, `وعليه كمان ${countAr(holidays, "إجازة رسمية واحدة", "إجازتين رسميتين", "إجازات رسمية", "إجازة رسمية")}، ويوم الراحة بيستنى إعلان الـ HR.`) : t("No official holiday is on it for these days.", "ومفيش عليه إجازة رسمية في الأيام دي."),
    ]),
    next: ["ycal", "yrem", "yplc"],
    rows: input.events.slice(0, CAP).map((event) => [name(event), spanText(event.start, event.end, input.today), words(event.place), event.line ? t(event.line, event.line) : t("Everybody", "الكل")]),
    show: "cal",
    source: from(input.page),
  });
}

export function calendarLinesAnswer(input: { href: string; lines: Array<{ code: string; line: string; names: FinoText[] }> }): FinoAnswer {
  const total = input.lines.reduce((sum, row) => sum + row.names.length, 0);
  return buildAnswer({
    actions: [openPage("Private Calendars", input.href)],
    cols: input.lines.length ? [LINE, t("People", "الناس"), t("Who", "مين")] : [],
    head: total ? t(`You can open the private calendar of ${peopleEn(total)}.`, `{تقدر تفتح|تقدري تفتحي} كالندر ${peopleAr(total)}.`) : t("No private calendar is open to you.", "مفيش كالندر مفتوح ليك."),
    line: total ? t("Press a line, then a person, and I show what is recorded on each day of this month.", "{دوس|دوسي} على اللاين وبعدين على الاسم، وأوريك المتسجل في كل يوم من الشهر ده.") : NOTHING,
    next: ["ycal", "yplc", "yrem"],
    num: [1],
    rows: input.lines.map((row) => [pressMore(t(row.line, row.line), "ypri", row.code), figure(row.names.length), few(row.names, 3)]),
    source: from("Private Calendars"),
  });
}

export function calendarPeopleAnswer(input: { href: string; line: string; people: Array<{ area: string | null; code: string; who: FinoWho }> }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Private Calendars", input.href)],
    cols: [EMPLOYEE, JOB, t("Area", "المنطقة")],
    head: t(`${input.line}: ${peopleEn(input.people.length)}.`, `${input.line}: ${peopleAr(input.people.length)}.`),
    line: t("Press a name for this month, day by day.", "{دوس|دوسي} على الاسم تطلع أيام الشهر ده."),
    next: ["ypri", "yplc"],
    rows: input.people.map((row) => [pressMore(row.who.name, "ypri", row.code), row.who.job, words(row.area)]),
    source: from("Private Calendars"),
  });
}

/** One day of a private calendar. The three kinds of visit stay three counts. */
export type CalendarDay = { day: string; marks: string[]; recorded: Array<{ kind: string; visits?: { am: number; pharmacies: number; pm: number } }> };
const RECORDED: Record<string, FinoText> = {
  attendance: t("Fingerprint", "بصمة"),
  correction: t("Corrected by the administrator", "الأدمن صححه"),
  day_record: t("Recorded by hand", "متسجل بالإيد"),
  double_visit: t("Double visit", "زيارة مزدوجة"),
  excuse: t("Excuse", "إذن"),
  field_visit: t("Field visits", "زيارات فيلد"),
  holiday: t("Official holiday", "إجازة رسمية"),
  interview: t("Interview", "مقابلة"),
  outstation: t("Trip", "مأمورية"),
  vacation: t("Leave", "إجازة"),
};
export const CALENDAR_SOURCE: Record<string, FinoText> = { ...RECORDED, plan: t("Plan", "الخطة") };
const MARK_AR: Record<string, string> = {
  "Absence risk": "احتمال غياب",
  "Attendance during vacation": "بصمة في يوم إجازة",
  "Late arrival": "وصول متأخر",
  "No Activity Recorded": "مفيش حاجة متسجلة",
  "Planned, but nothing recorded": "كان فيه خطة ومفيش حاجة اتسجلت",
  "Short day": "يوم أقصر من المطلوب",
  "Single punch": "بصمة واحدة بس",
};
const markText = (title: string): FinoText => t(title, MARK_AR[title] ?? title);
const recordedText = (row: CalendarDay["recorded"][number]): FinoText => {
  const { visits } = row;
  if (!visits || visits.am + visits.pm + visits.pharmacies === 0) return RECORDED[row.kind] ?? t("Recorded", "متسجل");
  const parts = [
    visits.am ? t(`AM ${figure(visits.am)}`, `AM ${figure(visits.am)}`) : null,
    visits.pm ? t(`PM ${figure(visits.pm)}`, `PM ${figure(visits.pm)}`) : null,
    visits.pharmacies ? t(`pharmacies ${figure(visits.pharmacies)}`, `صيدليات ${figure(visits.pharmacies)}`) : null,
  ].filter((part) => part !== null);
  return t(`Visits: ${listed(parts).en}`, `زيارات: ${listed(parts).ar}`);
};
const EMPTY_DAY = new Set(["No Activity Recorded", "Planned, but nothing recorded"]);

export function calendarMonthAnswer(input: { days: CalendarDay[]; href: string; month: string; today: string; unread: FinoText[]; who: FinoWho }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const empty = input.days.filter((row) => row.marks.some((mark) => EMPTY_DAY.has(mark))).length;
  const marked = input.days.filter((row) => row.marks.length > 0).length - empty;
  return buildAnswer({
    actions: [openPage("Private Calendars", input.href)],
    cols: input.days.length ? [DAY, t("Recorded", "المتسجل"), t("The page marks", "الصفحة كاتبة")] : [],
    head: input.days.length
      ? t(`${input.who.name.en} in ${month.en}: ${empty ? `${countEn(empty, "day")} with nothing recorded` : "no empty day"}.`, `${input.who.name.ar} في ${month.ar}: ${empty ? `${daysAr(empty)} من غير أي تسجيل` : "مفيش يوم فاضي"}.`)
      : t(`Nothing is on ${input.who.name.en}'s calendar in ${month.en} yet.`, `لسه مفيش حاجة على كالندر ${input.who.name.ar} في ${month.ar}.`),
    line: join([
      input.days.length ? (marked ? t(`${countEn(marked, "other day has", "other days have")} a mark.`, `و${countAr(marked, "يوم تاني عليه علامة", "يومين تانيين عليهم علامة", "أيام تانية عليها علامة", "يوم تاني عليهم علامة")}.`) : t("No other day has a mark.", "ومفيش علامات على يوم تاني.")) : NOTHING,
      input.unread.length ? t(`I could not read: ${listed(input.unread).en}. A day may look emptier than it was.`, `مقدرتش أقرا: ${listed(input.unread).ar}. فممكن يوم يبان فاضي وهو مش فاضي.`) : NOTHING,
    ]),
    next: ["ypri", "yplc"],
    rows: [...input.days].sort((a, b) => b.day.localeCompare(a.day)).map((row) => [dayText(row.day, input.today), row.recorded.length ? listed(row.recorded.map(recordedText)) : DASH, row.marks.length ? listed([...new Set(row.marks)].map(markText)) : DASH]),
    source: from("Private Calendars"),
  });
}

export type Planner = { code: string; next: number; now: number; who: FinoWho };
export type Clash = { day: string; managers: FinoText[]; rep: FinoText };

export function planningAnswer(input: { clashes: Clash[]; end: string; href: string; more: boolean; planners: Planner[]; today: string }): FinoAnswer {
  const first = input.clashes[0];
  const with_ = (clash: Clash): FinoText => t(`${listed(clash.managers).en} with ${clash.rep.en} on ${dayText(clash.day, input.today).en}`, `${listed(clash.managers).ar} مع ${clash.rep.ar} ${dayText(clash.day, input.today).ar}`);
  const count = input.clashes.length;
  return buildAnswer({
    actions: [openPage("Planning Calendar", input.href)],
    cols: input.planners.length + count ? [t("Who", "مين"), t("This week", "الأسبوع ده"), t("Next week", "الأسبوع الجاي"), t("Same rep, same day", "نفس المندوب نفس اليوم")] : [],
    head: first
      ? t(`${countEn(count, "clash", "clashes")} ahead: ${with_(first).en}.`, `${countAr(count, "تعارض واحد", "تعارضين", "تعارضات", "تعارض")} جاي: ${with_(first).ar}.`)
      : input.planners.length
        ? t(`${peopleEn(input.planners.length)} have a plan on the calendar, and no two go with the same rep on one day.`, `${peopleAr(input.planners.length)} ${agreeAr(input.planners.length, "ليه", "ليهم")} خطة على الكالندر، ومفيش اتنين مع نفس المندوب في يوم واحد.`)
        : t("Nobody has a plan for this week or the next.", "مفيش حد له خطة الأسبوع ده ولا الجاي."),
    line: join([
      input.planners.length ? t(`Numbers are planned days, up to ${dayText(input.end, input.today).en}. Press a name for the plan.`, `الأرقام أيام في الخطة، لحد ${dayText(input.end, input.today).ar}. {دوس|دوسي} على الاسم تطلع خطته.`) : NOTHING,
      input.more ? t("The page cut its list short, so somebody may be missing.", "الصفحة قصّرت القايمة، فممكن حد يكون ناقص.") : NOTHING,
    ]),
    next: ["ypri", "yeve", "yrem"],
    num: [1, 2],
    rows: input.planners
      .map((row) => ({ row, clashes: input.clashes.filter((clash) => clash.managers.some((name) => name.en === row.who.name.en)) }))
      .sort((a, b) => b.clashes.length - a.clashes.length || b.row.now + b.row.next - a.row.now - a.row.next)
      .map(({ clashes, row }) => [pressMore(row.who.name, "yplc", row.code), figure(row.now), figure(row.next), clashes.length ? listed(clashes.map((clash) => t(`${clash.rep.en}, ${dayText(clash.day, input.today).en}`, `${clash.rep.ar}، ${dayText(clash.day, input.today).ar}`))) : DASH]),
    show: "hol",
    source: from("Planning Calendar"),
  });
}

// ── leave ───────────────────────────────────────────────────────────────────────────────────────

const LEAVE_KIND: Record<string, FinoText> = {
  annual: t("Annual", "سنوية"),
  both: t("Annual and emergency, one balance", "سنوية وعارضة، رصيد واحد"),
  emergency: t("Emergency", "عارضة"),
  sick: t("Sick", "مرضية"),
};
/** `first`: still in the first six months, when annual leave is not open. */
export type LeaveBalance = { first: boolean; kind: string; left: number; taken: number; unread: boolean; waiting: number; yearly: number };

const FIRST_MONTHS = t("You are in your first six months, so annual leave is not open yet.", "لسه في أول ست شهور، فالإجازة السنوية لسه مفتحتش.");

export function askLeaveAnswer(input: { approvers: FinoText[]; balances: LeaveBalance[]; href: string }): FinoAnswer {
  const first = input.balances[0];
  return buildAnswer({
    actions: [openPage("Vacation Request", input.href)],
    cols: input.balances.length ? [t("Leave", "الإجازة"), t("Left", "الباقي"), t("Taken", "المستخدم"), t("Waiting", "مستني موافقة")] : [],
    head: first?.first ? FIRST_MONTHS : first ? t(`You have ${countEn(first.left, "day")} of annual leave left.`, `باقي لك ${daysAr(first.left)} من السنوي.`) : t("Your leave balance is not on the page.", "رصيد إجازاتك مش مكتوب في الصفحة."),
    line: join([
      input.approvers.length ? t(`A request goes to ${input.approvers.map((name) => name.en).join(", then ")}.`, `الطلب بيروح لـ ${input.approvers.map((name) => name.ar).join(" وبعده ")}.`) : t("The page names no approver for you.", "الصفحة مش كاتبة مين بيوافق لك."),
      input.balances.some((row) => row.unread) ? t("Days still waiting could not be read, so part of the balance may already be asked for.", "مقدرتش أقرا الأيام اللي لسه مستنية، فممكن جزء من الرصيد مطلوب فعلاً.") : NOTHING,
    ]),
    next: ["left", "reqw", "yvac"],
    num: [1, 2, 3],
    rows: input.balances.map((row) => [LEAVE_KIND[row.kind] ?? DASH, t(`${figure(row.left)} of ${figure(row.yearly)}`, `${figure(row.left)} من ${figure(row.yearly)}`), figure(row.taken), row.unread ? DASH : figure(row.waiting)]),
    source: from("Vacation Request"),
  });
}

export type WaitingLeave = { days: number; end: string; late: boolean; sent: string; start: string; waitsFor: FinoText; who: FinoWho };

export function waitingLeaveAnswer(input: { href: string; returned: FinoText[]; rows: WaitingLeave[]; today: string }): FinoAnswer {
  const total = input.rows.length;
  const late = input.rows.filter((row) => row.late).length;
  return buildAnswer({
    actions: [openPage("Vacation Report", input.href)],
    cols: total ? [EMPLOYEE, t("Leave", "الإجازة"), t("Waits for", "مستني مين"), t("Sent", "اتبعت")] : [],
    head: total
      ? t(`${countEn(total, "leave request waits", "leave requests wait")} in the company.`, `${countAr(total, "طلب إجازة واحد مستني", "طلبين إجازة مستنيين", "طلبات إجازة مستنية", "طلب إجازة مستنيين")} في الشركة.`)
      : t("No leave request waits in the company.", "مفيش طلب إجازة مستني في الشركة."),
    line: join([
      late ? t(`${figure(late)} ${late === 1 ? "is" : "are"} past the time to answer.`, `المتأخر في الرد ${figure(late)}.`) : total ? t("None is past the time to answer.", "ومفيش واحد فات وقت الرد عليه.") : NOTHING,
      input.returned.length ? t(`${peopleEn(input.returned.length)} got a request back and did not send it again: ${few(input.returned).en}.`, `${peopleAr(input.returned.length)} رجع لهم طلب ومبعتوهوش تاني: ${few(input.returned).ar}.`) : NOTHING,
      cut(total),
    ]),
    next: ["inb", "ybal", "off"],
    rows: [...input.rows].sort((a, b) => Number(b.late) - Number(a.late) || a.sent.localeCompare(b.sent)).slice(0, CAP).map((row) => {
      const [span, days, ago] = [spanText(row.start, row.end, input.today), daysText(row.days), agoText(daysBetween(row.sent, input.today))];
      return [person(row.who), t(`${span.en}, ${days.en}`, `${span.ar}، ${days.ar}`), row.waitsFor, row.late ? t(`${ago.en}, late`, `${ago.ar}، متأخر`) : ago];
    }),
    source: from("Vacation Report"),
  });
}

export type Balance = { code: string; days: number; first: boolean; line: string | null; taken: number; who: FinoWho };

export function balancesAnswer(input: { href: string; people: Balance[] }): FinoAnswer {
  const open = input.people.filter((row) => !row.first);
  const done = open.filter((row) => row.days <= 0);
  const firsts = input.people.length - open.length;
  return buildAnswer({
    actions: [openPage("Vacation Report", input.href)],
    cols: open.length ? [EMPLOYEE, LINE, t("Days left", "الباقي"), t("Days taken", "المستخدم")] : [],
    head: done.length
      ? t(`${few(done.map((row) => row.who.name)).en} ${done.length === 1 ? "has" : "have"} no annual leave left.`, `${few(done.map((row) => row.who.name)).ar}: مفيش رصيد سنوي باقي.`)
      : t("Nobody's annual leave is finished.", "مفيش حد رصيده السنوي خلص."),
    line: join([
      t(`${peopleEn(open.length)} can take annual leave, the smallest balance first.`, `${peopleAr(open.length)} ${agreeAr(open.length, "ليه", "ليهم")} إجازة سنوية، والأقل رصيد مكتوب الأول.`),
      firsts ? t(`${figure(firsts)} more are in their first six months.`, `و${figure(firsts)} كمان لسه في أول ست شهور.`) : NOTHING,
      cut(open.length),
      open.length ? t("Press a name for their leave.", "{دوس|دوسي} على الاسم تطلع إجازاته.") : NOTHING,
    ]),
    next: ["yvac", "off", "yoff"],
    num: [2, 3],
    rows: [...open].sort((a, b) => a.days - b.days || b.taken - a.taken).slice(0, CAP).map((row) => [pressMore(row.who.name, "ybal", row.code), words(row.line), figure(row.days), figure(row.taken)]),
    source: from("Vacation Report"),
  });
}

const MODE: Record<string, FinoText> = { am_only: t("Morning off", "الصبح راحة"), full_day: t("Off", "راحة"), pm_only: t("Evening off", "المسا راحة"), working: t("Works", "شغل") };

export function weeklyOffAnswer(input: { href: string; jobs: Array<{ friday: string; job: FinoText; saturday: string; thursday: string }> }): FinoAnswer {
  const works = input.jobs.filter((row) => row.saturday !== "full_day").length;
  return buildAnswer({
    actions: [openPage("Vacation Control", input.href)],
    cols: input.jobs.length ? [JOB, t("Thursday", "الخميس"), t("Friday", "الجمعة"), t("Saturday", "السبت")] : [],
    head: input.jobs.length
      ? t(`${countEn(input.jobs.length - works, "job has", "jobs have")} Saturday off, and ${countEn(works, "job works", "jobs work")} on it.`, `السبت راحة لـ ${countAr(input.jobs.length - works, "وظيفة واحدة", "وظيفتين", "وظايف", "وظيفة")}، وشغل لـ ${countAr(works, "وظيفة واحدة", "وظيفتين", "وظايف", "وظيفة")}.`)
      : t("No weekly days off are set.", "مفيش أيام راحة أسبوعية متسجلة."),
    line: t("A leave request does not count a day off of the job.", "طلب الإجازة مش بيحسب يوم الراحة بتاع الوظيفة."),
    next: ["ypol", "ybal", "yhol"],
    rows: input.jobs.map((row) => [row.job, MODE[row.thursday] ?? DASH, MODE[row.friday] ?? DASH, MODE[row.saturday] ?? DASH]),
    source: from("Vacation Control"),
  });
}

// ── the company's days, and the old plans ───────────────────────────────────────────────────────

export function activityAnswer(input: {
  end: string;
  holidaysRead: boolean;
  href: string;
  interviewsRead: boolean;
  people: Array<{ code: string; empty: string[]; line: string | null; who: FinoWho; working: number }>;
  start: string;
  today: string;
  total: number;
  unseen: FinoText[];
  unmapped: number | null;
}): FinoAnswer {
  const span = spanText(input.start, input.end, input.today);
  const count = input.people.length;
  return buildAnswer({
    actions: [openPage("Company Activity Report", input.href)],
    cols: count ? [EMPLOYEE, LINE, t("Days with nothing", "أيام فاضية"), t("Working days", "أيام الشغل")] : [],
    head: count
      ? t(`${peopleEn(count)} ${count === 1 ? "has" : "have"} a working day with nothing recorded, ${span.en}.`, `${peopleAr(count)} ${agreeAr(count, "عنده", "عندهم")} يوم شغل من غير أي تسجيل، ${span.ar}.`)
      : t(`Every working day has something recorded, ${span.en}.`, `كل أيام الشغل فيها حاجة متسجلة، ${span.ar}.`),
    line: join([
      t(`Out of ${peopleEn(input.total)}.`, `من ${peopleAr(input.total)}.`),
      input.unseen.length ? t(`${few(input.unseen, 4).en}: no fingerprint and no visits account, so their days cannot be seen.`, `${few(input.unseen, 4).ar}: مفيش بصمة ولا حساب زيارات، فأيامهم مش باينة.`) : NOTHING,
      input.holidaysRead ? NOTHING : t("The official holidays could not be read, so a holiday may be counted.", "مقدرتش أقرا الإجازات الرسمية، فممكن يوم إجازة يكون محسوب."),
      input.interviewsRead ? NOTHING : t("The interviews could not be read.", "مقدرتش أقرا المقابلات."),
      input.unmapped ? t(`${countEn(input.unmapped, "visit belongs", "visits belong")} to no employee and ${input.unmapped === 1 ? "is" : "are"} not here.`, `وفيه ${countAr(input.unmapped, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")} مش مربوطة بموظف ومش محسوبة.`) : NOTHING,
      cut(count),
    ]),
    next: ["norec", "ycmp", "yday"],
    num: [3],
    rows: [...input.people].sort((a, b) => b.empty.length - a.empty.length || a.who.name.en.localeCompare(b.who.name.en)).slice(0, CAP).map((row) => [pressMore(row.who.name, "yact", row.code), words(row.line), listed(row.empty.map((day) => dayText(day, input.today))), figure(row.working)]),
    source: from("Company Activity Report"),
  });
}

export type ActivityDay = { conflict: boolean; day: string; first: number | null; last: number | null; outcome: string };
const ACTIVITY: Record<string, FinoText> = {
  crm_field_visit: t("In the field", "في الفيلد"),
  crm_leave: t("Leave written in the CRM", "إجازة مكتوبة في الـ CRM"),
  device_outage: t("The device was down", "الجهاز كان واقف"),
  holiday: t("Official holiday", "إجازة رسمية"),
  interview: t("Interviews", "مقابلات"),
  leave_approved: t("On leave", "إجازة"),
  leave_pending: t("Leave asked for, not decided", "إجازة مطلوبة ولسه متردش عليها"),
  no_entry: t("Nothing recorded", "مفيش حاجة متسجلة"),
  no_signal: t("Cannot be seen", "مش باين"),
  office_present: t("In the office", "في المكتب"),
};

export function activityPersonAnswer(input: { days: ActivityDay[]; href: string; month: string; today: string; who: FinoWho }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const empty = input.days.filter((row) => row.outcome === "no_entry").length;
  return buildAnswer({
    actions: [openPage("Company Activity Report", input.href)],
    cols: input.days.length ? [DAY, HAPPENED, t("In and out", "دخول وخروج")] : [],
    head: input.days.length
      ? t(`${input.who.name.en} in ${month.en}: ${empty ? `${countEn(empty, "working day")} with nothing recorded` : "every working day has something recorded"}.`, `${input.who.name.ar} في ${month.ar}: ${empty ? `${countAr(empty, "يوم شغل واحد", "يومين شغل", "أيام شغل", "يوم شغل")} من غير أي تسجيل` : "كل أيام الشغل فيها تسجيل"}.`)
      : t(`${input.who.name.en} has no finished working day in ${month.en} yet.`, `${input.who.name.ar} لسه مفيش له يوم شغل خلص في ${month.ar}.`),
    line: input.days.some((row) => row.conflict) ? t("On a marked day two records disagree; the page shows both.", "في الأيام اللي عليها علامة فيه تسجيلين مختلفين، والصفحة بتوريهم.") : t("Weekly days off are not listed.", "أيام الراحة الأسبوعية مش مكتوبة."),
    next: ["yact", "ycmp"],
    rows: input.days.map((row) => {
      const what = ACTIVITY[row.outcome] ?? t("Recorded", "متسجل");
      return [dayText(row.day, input.today), row.conflict ? t(`${what.en} (records disagree)`, `${what.ar} (التسجيلات مختلفة)`) : what, row.first === null ? DASH : punches(clockText(row.first), row.last === null || row.last === row.first ? null : clockText(row.last))];
    }),
    source: from("Company Activity Report"),
  });
}

export function complianceAnswer(input: { href: string; month: string; office: number; people: Array<{ code: string; days: string[]; line: string | null; who: FinoWho; worked: number }>; today: string; total: number; unlinked: FinoText[]; holidaysRead: boolean }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const count = input.people.length;
  const numbers = (days: string[]): FinoText => {
    const each = days.map((day) => String(Number(day.slice(8, 10))));
    return t(each.join(", "), each.join("، "));
  };
  return buildAnswer({
    actions: [openPage("Field Compliance", input.href)],
    cols: count ? [EMPLOYEE, LINE, t(`Empty days in ${month.en}`, `أيام فاضية في ${month.ar}`), t("Days worked", "أيام شغل")] : [],
    head: count
      ? t(`${peopleEn(count)} in the field ${count === 1 ? "has" : "have"} a day with no visits in ${month.en}.`, `${peopleAr(count)} في الفيلد عندهم يوم من غير زيارات في ${month.ar}.`)
      : t(`Nobody in the field has an empty day in ${month.en}.`, `مفيش حد في الفيلد عنده يوم فاضي في ${month.ar}.`),
    line: join([
      t(`Out of ${peopleEn(input.total)}.`, `من ${peopleAr(input.total)}.`),
      input.unlinked.length ? t(`${few(input.unlinked, 4).en}: no visits account is linked, so their days cannot be checked.`, `${few(input.unlinked, 4).ar}: مفيش حساب زيارات مربوط، فأيامهم مش بتتراجع.`) : NOTHING,
      input.holidaysRead ? NOTHING : t("The official holidays could not be read.", "مقدرتش أقرا الإجازات الرسمية."),
      input.office ? t("Head Office is not counted here; it has the fingerprint.", "المكتب الرئيسي مش محسوب هنا، عنده البصمة.") : NOTHING,
      cut(count),
    ]),
    next: ["norec", "yact", "yrep"],
    num: [3],
    rows: [...input.people].sort((a, b) => b.days.length - a.days.length || a.who.name.en.localeCompare(b.who.name.en)).slice(0, CAP).map((row) => [pressMore(row.who.name, "yact", row.code), words(row.line), numbers(row.days), figure(row.worked)]),
    source: from("Field Compliance"),
  });
}

const PLAN_STATE: Record<string, FinoText> = {
  cancelled: t("Cancelled", "اتلغت"),
  ceo_approved: t("Approved by the CEO", "الـ CEO وافق"),
  ceo_rejected: t("Refused by the CEO", "الـ CEO رفض"),
  ceo_returned: t("Sent back by the CEO", "الـ CEO رجّعها"),
  details_requested: t("Details were asked for", "مطلوب تفاصيل"),
  draft: t("Draft, never sent", "مسودة، متبعتتش"),
  edit_requested: t("A change was asked for", "مطلوب تعديل"),
  final_approved: t("Approved", "متوافق عليها"),
  hr_acknowledged: t("Approved and closed", "متوافق عليها ومقفولة"),
  manager_approved: t("Approved by the manager", "المدير وافق"),
  manager_rejected: t("Refused by the manager", "المدير رفض"),
  manager_returned: t("Sent back by the manager", "المدير رجّعها"),
  submitted: t("Waiting", "مستنية"),
};
export type OldPlanRow = { code: string; days: number; end: string; kind: "monthly" | "weekly"; start: string; status: string; who: FinoWho };
const WAITS = new Set(["details_requested", "edit_requested", "manager_approved", "submitted"]);
const CLOSED = new Set(["ceo_approved", "final_approved", "hr_acknowledged"]);
const planSpan = (row: Pick<OldPlanRow, "end" | "kind" | "start">, today: string): FinoText => (row.kind === "monthly" ? monthText(row.start.slice(0, 7), today) : spanText(row.start, row.end, today));

export function oldCompanyPlansAnswer(input: { href: string; more: boolean; plans: OldPlanRow[]; today: string }): FinoAnswer {
  const total = input.plans.length;
  const waiting = input.plans.filter((row) => WAITS.has(row.status)).length;
  const closed = input.plans.filter((row) => CLOSED.has(row.status)).length;
  const newest = input.plans.map((row) => row.start).sort().at(-1);
  const rank = (row: OldPlanRow) => (WAITS.has(row.status) ? 0 : CLOSED.has(row.status) ? 2 : 1);
  return buildAnswer({
    actions: [openPage("Weekly / Monthly Plans", input.href)],
    cols: total ? [EMPLOYEE, t("Plan", "الخطة"), t("Days planned", "أيام في الخطة"), STANDS] : [],
    head: !total
      ? t("No old plan is on the page.", "مفيش خطط قديمة في الصفحة.")
      : waiting
        ? t(`${countEn(waiting, "old plan still waits", "old plans still wait")} for an answer.`, `${countAr(waiting, "خطة قديمة لسه مستنية", "خطتين قديمتين لسه مستنيين", "خطط قديمة لسه مستنية", "خطة قديمة لسه مستنية")} رد.`)
        : t("No old plan waits for an answer.", "مفيش خطة قديمة مستنية رد."),
    line: join([
      newest ? t(`Weeks are planned in Phoenix CRM now; the last plan here begins on ${dayText(newest, input.today).en}.`, `الأسابيع بتتخطط في Phoenix CRM دلوقتي، وآخر خطة هنا بتبدأ ${dayText(newest, input.today).ar}.`) : NOTHING,
      total ? t(`${input.more ? `Of the newest ${figure(total)}` : `Of ${figure(total)}`}, ${figure(closed)} are approved and closed. The others come first.`, `${input.more ? `من أحدث ${figure(total)}` : `من ${figure(total)}`}، ${figure(closed)} متوافق عليهم ومقفولين. والباقي مكتوب الأول.`) : NOTHING,
      cut(total),
    ]),
    next: ["ypla", "yplc"],
    num: [2],
    rows: [...input.plans].sort((a, b) => rank(a) - rank(b) || b.start.localeCompare(a.start)).slice(0, CAP).map((row) => [pressMore(row.who.name, "yold", row.code), planSpan(row, input.today), figure(row.days), PLAN_STATE[row.status] ?? DASH]),
    source: from("Weekly / Monthly Plans"),
  });
}

export function oldCompanyPlanAnswer(input: { href: string; items: Array<{ area: string | null; day: string; rep: FinoText | null; what: FinoText }>; plan: OldPlanRow; today: string }): FinoAnswer {
  const span = planSpan(input.plan, input.today);
  const state = PLAN_STATE[input.plan.status] ?? DASH;
  return buildAnswer({
    actions: [openPage("Weekly / Monthly Plans", input.href)],
    cols: input.items.length ? [DAY, WHAT, t("With", "مع مين"), t("Area", "المنطقة")] : [],
    head: t(`${input.plan.who.name.en}, ${span.en}: ${countEn(input.plan.days, "day")} planned.`, `${input.plan.who.name.ar}، ${span.ar}: ${daysAr(input.plan.days)} في الخطة.`),
    line: join([t(`${state.en}.`, `${state.ar}.`), cut(input.items.length)]),
    next: ["yold", "ypla"],
    rows: [...input.items].sort((a, b) => a.day.localeCompare(b.day)).slice(0, CAP).map((item) => [dayText(item.day, input.today), item.what, item.rep ?? DASH, words(item.area)]),
    source: from("Weekly / Monthly Plans"),
  });
}

// ── the approvals desk ──────────────────────────────────────────────────────────────────────────

export type FeedTone = "approved" | "neutral" | "pending" | "rejected" | "returned";
export type FeedRow = { mine: boolean; sent: string | null; tone: FeedTone; waitsFor?: FinoText; what: FinoText; who: FinoWho };
const TONE: Record<FeedTone, FinoText> = {
  approved: t("Approved", "اتوافق عليه"),
  neutral: t("Ended with no answer", "خلص من غير رد"),
  pending: t("Waiting", "مستني"),
  rejected: t("Refused", "اترفض"),
  returned: t("Sent back", "رجع لصاحبه"),
};
const FEED = {
  excuse: {
    column: t("Excuse", "الإذن"),
    few: "أذونات مستنية",
    many: "إذن مستنيين",
    next: ["ypla", "yvac", "inb"],
    one: ["excuse waits", "excuses wait"],
    page: "Excuse Approvals",
    single: "إذن واحد مستني",
    two: "إذنين مستنيين",
    word: t("excuse", "إذن"),
  },
  plan: {
    column: t("Plan", "الخطة"),
    few: "خطط مستنية",
    many: "خطة مستنية",
    next: ["yexs", "yplc", "yoth"],
    one: ["manager's plan waits", "managers' plans wait"],
    page: "Plan Approvals",
    single: "خطة واحدة مستنية",
    two: "خطتين مستنيين",
    word: t("plan", "خطة"),
  },
} as const;
/** How many answered ones stand under the waiting ones. */
export const FEED_HISTORY = 15;

/** Every request that waits in the company, then the newest answered ones. */
export function feedAnswer(input: { href: string; kind: keyof typeof FEED; rows: FeedRow[]; today: string }): FinoAnswer {
  const say = FEED[input.kind];
  const newest = [...input.rows].sort((a, b) => (b.sent ?? "").localeCompare(a.sent ?? ""));
  const waiting = newest.filter((row) => row.tone === "pending").reverse();
  const done = newest.filter((row) => row.tone !== "pending");
  const mine = waiting.filter((row) => row.mine).length;
  return buildAnswer({
    actions: [openPage(say.page, input.href)],
    after: waiting.length ? tell(mine ? "Some wait for you, {n}." : "None waits for you, {n}.", mine ? "فيه حاجة مستنياك يا {n}." : "مفيش حاجة مستنياك إنت يا {n}.", mine ? "care" : "smile") : tell("All answered, {n}.", "كله اترد عليه يا {n}.", "cheer"),
    cols: input.rows.length ? [EMPLOYEE, say.column, t("Sent", "اتبعت"), STANDS] : [],
    head: waiting.length
      ? t(`${countEn(waiting.length, say.one[0], say.one[1])} for an answer${mine ? `, ${figure(mine)} for yours` : ""}.`, `${countAr(waiting.length, say.single, say.two, say.few, say.many)} رد${mine ? `، ومنهم ${figure(mine)} مستني ردك إنت` : ""}.`)
      : t(`No ${say.word.en} waits for an answer.`, `مفيش ${say.word.ar} مستني رد.`),
    line: done.length ? t(`Under them are the newest ${figure(Math.min(FEED_HISTORY, done.length))} of ${figure(done.length)} already answered.`, `وبعدهم أحدث ${figure(Math.min(FEED_HISTORY, done.length))} من ${figure(done.length)} اترد عليهم.`) : t("None was answered before.", "ومفيش حاجة اترد عليها قبل كده."),
    next: [...say.next],
    rows: [...waiting.slice(0, CAP), ...done.slice(0, FEED_HISTORY)].map((row) => [person(row.who), row.what, row.sent ? dayText(row.sent, input.today) : DASH, row.tone === "pending" ? (row.mine ? t("Waits for you", "مستني ردك") : row.waitsFor ?? TONE.pending) : TONE[row.tone]]),
    source: from(say.page),
  });
}

export function holdsAnswer(input: { href: string; rows: Array<{ asked: string; customer: string | null; kind: "direct_order" | "marketing"; since: string }> }): FinoAnswer {
  const total = input.rows.length;
  return buildAnswer({
    actions: [openPage("On Hold", input.href)],
    after: total ? tell("Only you decide these, {n}.", "القرار فيهم ليك إنت بس يا {n}.", "care") : tell("Nothing is stopped, {n}.", "مفيش حاجة واقفة يا {n}.", "smile"),
    cols: total ? [t("Asked by", "طلبه"), t("Request", "الطلب"), t("Customer", "العميل"), t("On hold since", "موقوف من")] : [],
    head: total ? t(`${countEn(total, "request is", "requests are")} on hold for a fake location.`, `${countAr(total, "طلب واحد موقوف", "طلبين موقوفين", "طلبات موقوفة", "طلب موقوفين")} بسبب موقع مزيف.`) : t("No request is on hold.", "مفيش طلب موقوف."),
    line: join([total ? t("The oldest comes first. Why each one stopped is on the page.", "الأقدم مكتوب الأول. وسبب كل واحد مكتوب في الصفحة.") : t("A request stops here only when its rep used a fake location with that customer.", "الطلب بيقف هنا لما المندوب يستخدم موقع مزيف مع نفس العميل بس."), cut(total)]),
    next: ["yoth", "ypla", "inb"],
    rows: input.rows.slice(0, CAP).map((row) => [words(row.asked), row.kind === "marketing" ? t("Marketing request", "طلب تسويق") : t("Direct order", "طلب مباشر"), words(row.customer), words(row.since)]),
    source: from("On Hold"),
  });
}

const EXPLAINED: Record<string, FinoText> = {
  double_visit: t("Double visit", "زيارة مزدوجة"),
  meeting: t("Meeting", "اجتماع"),
  other: t("Something else", "سبب تاني"),
  training: t("Training", "تدريب"),
  unlogged_visits: t("Visits not logged", "زيارات متسجلتش"),
};
export type Explained = { confirmed: "awaiting" | "confirmed" | "declined" | "not_needed" | null; confirmer: FinoText | null; day: string; reason: string | null; sent: string; who: FinoWho };

export function calendarDisputesAnswer(input: { href: string; rows: Explained[]; today: string }): FinoAnswer {
  const total = input.rows.length;
  const confirmed = (row: Explained): FinoText => {
    const name = row.confirmer;
    if (row.confirmed === "confirmed") return name ? t(`${name.en} confirmed it`, `${name.ar} أكده`) : t("Confirmed", "متأكد");
    if (row.confirmed === "declined") return name ? t(`${name.en} did not confirm it`, `${name.ar} مأكدوش`) : t("Not confirmed", "متأكدش");
    if (row.confirmed === "awaiting") return name ? t(`Waits for ${name.en}`, `مستني ${name.ar} يأكد`) : t("Waits to be confirmed", "مستني تأكيد");
    return t("Nobody has to confirm it", "مش محتاج حد يأكده");
  };
  return buildAnswer({
    actions: [openPage("Calendar Disputes", input.href)],
    after: total ? tell("They wait for you, {n}.", "مستنيينك يا {n}.", "care") : tell("Nothing here, {n}.", "مفيش حاجة هنا يا {n}.", "cheer"),
    cols: total ? [EMPLOYEE, DAY, t("Reason", "السبب"), t("Confirmed?", "حد أكده؟")] : [],
    head: total
      ? t(`${countEn(total, "explained day waits", "explained days wait")} for your decision.`, `${countAr(total, "يوم واحد مشروح مستني", "يومين مشروحين مستنيين", "أيام مشروحة مستنية", "يوم مشروحين مستنيين")} قرارك.`)
      : t("No calendar day waits for your decision.", "مفيش يوم في الكالندر مستني قرارك."),
    line: join([total ? t(`The oldest was sent on ${dayText([...input.rows].map((row) => row.sent).sort()[0], input.today).en}. What they wrote is on the page.`, `أقدمهم اتبعت ${dayText([...input.rows].map((row) => row.sent).sort()[0], input.today).ar}. وكلامهم مكتوب في الصفحة.`) : NOTHING, cut(total)]),
    next: ["ydis", "disputes", "yday"],
    rows: [...input.rows].sort((a, b) => a.sent.localeCompare(b.sent)).slice(0, CAP).map((row) => [person(row.who), dayText(row.day, input.today), (row.reason && EXPLAINED[row.reason]) || t("Not said", "مش مكتوب"), confirmed(row)]),
    source: from("Calendar Disputes"),
  });
}

const BY_HAND: Record<string, FinoText> = {
  "Admin work": t("Admin work", "شغل إداري"),
  Conference: t("Conference", "مؤتمر"),
  "Group meeting": t("Group meeting", "اجتماع جماعي"),
  Meeting: t("Meeting", "اجتماع"),
  Other: t("Other", "سبب تاني"),
  Training: t("Training", "تدريب"),
  Travel: t("Travel", "سفر"),
};
const ORIGIN: Record<string, FinoText> = {
  line_training: t("The line's training", "تدريب اللاين"),
  rep_named: t("A colleague named them", "زميل كتب اسمه"),
  super_admin: t("The administrator", "الأدمن"),
};

export function dayRecordsAnswer(input: { end: string; href: string; rows: Array<{ day: string; kind: string; origin: string; who: FinoWho }>; start: string; today: string }): FinoAnswer {
  const total = input.rows.length;
  const people = new Set(input.rows.map((row) => row.who.name.en)).size;
  const span = spanText(input.start, input.end, input.today);
  return buildAnswer({
    actions: [openPage("Day Records", input.href)],
    cols: total ? [EMPLOYEE, DAY, WHAT, t("Recorded by", "سجله")] : [],
    head: total
      ? t(`${countEn(total, "day was", "days were")} recorded by hand for ${peopleEn(people)}.`, `${countAr(total, "يوم واحد اتسجل", "يومين اتسجلوا", "أيام اتسجلت", "يوم اتسجلوا")} بالإيد لـ ${peopleAr(people)}.`)
      : t("No day was recorded by hand.", "مفيش يوم اتسجل بالإيد."),
    line: join([t(`${span.en}. The note on each day is on the page.`, `${span.ar}. والملاحظة على كل يوم في الصفحة.`), cut(total)]),
    next: ["ycdi", "yact", "yexc"],
    rows: [...input.rows].sort((a, b) => b.day.localeCompare(a.day) || a.who.name.en.localeCompare(b.who.name.en)).slice(0, CAP).map((row) => [person(row.who), dayText(row.day, input.today), BY_HAND[row.kind] ?? t(row.kind, row.kind), ORIGIN[row.origin] ?? DASH]),
    source: from("Day Records"),
  });
}

// ── their own days ──────────────────────────────────────────────────────────────────────────────

/** Each part is null when it could not be read, and is said so. */
export function myOwnAnswer(input: {
  days: { late: number; none: number; recorded: number; single: number } | null;
  excuses: { allowance: number; left: number; waiting: number } | null;
  href: string;
  leave: { first: boolean; left: number; taken: number; waiting: number; yearly: number } | null;
  month: string;
  today: string;
}): FinoAnswer {
  const { days, excuses, leave } = input;
  const month = monthText(input.month, input.today);
  const unread = t("Could not be read now", "مقدرتش أقراها دلوقتي");
  return buildAnswer({
    actions: [openPage("My Workspace", input.href)],
    cols: [WHAT, STANDS],
    head: leave?.first ? FIRST_MONTHS : leave ? t(`You have ${countEn(leave.left, "day")} of annual leave left.`, `باقي لك ${daysAr(leave.left)} من السنوي.`) : t("Your leave balance could not be read now.", "مقدرتش أقرا رصيد إجازاتك دلوقتي."),
    line: excuses ? t(`Excuses left in ${month.en}: ${figure(excuses.left)}.`, `الأذونات الباقية لك: ${excuses.left ? countAr(excuses.left, "إذن واحد", "إذنين", "أذونات", "إذن") : "ولا إذن"} في ${month.ar}.`) : t("Your excuses could not be read now.", "ومقدرتش أقرا أذوناتك دلوقتي."),
    next: ["left", "ymyx", "reqw"],
    rows: [
      [t("Annual leave", "الإجازة السنوية"), leave?.first ? t("Opens after six months", "بتفتح بعد ست شهور") : leave ? t(`${figure(leave.left)} left of ${figure(leave.yearly)}, ${figure(leave.taken)} taken${leave.waiting ? `, ${figure(leave.waiting)} waiting` : ""}`, `باقي ${figure(leave.left)} من ${figure(leave.yearly)}، والمستخدم ${figure(leave.taken)}${leave.waiting ? `، ومستني موافقة ${figure(leave.waiting)}` : ""}`) : unread],
      [t(`Excuses in ${month.en}`, `أذونات ${month.ar}`), excuses ? t(`${figure(excuses.left)} left of ${figure(excuses.allowance)}${excuses.waiting ? `, ${figure(excuses.waiting)} waiting` : ""}`, `باقي ${figure(excuses.left)} من ${figure(excuses.allowance)}${excuses.waiting ? `، ومستني ${figure(excuses.waiting)}` : ""}`) : unread],
      [t(`Fingerprint days in ${month.en}`, `أيام البصمة في ${month.ar}`), days ? t(`${countEn(days.recorded, "day")} recorded`, `المتسجل ${daysAr(days.recorded)}`) : unread],
      ...(days
        ? [
            [t("Late or left early", "تأخير أو خروج بدري"), t(countEn(days.late, "day"), daysAr(days.late))] as Cell[],
            [t("One punch only", "بصمة واحدة بس"), t(countEn(days.single, "day"), daysAr(days.single))] as Cell[],
            [t("Working days with no punch", "أيام شغل من غير بصمة"), t(countEn(days.none, "day"), daysAr(days.none))] as Cell[],
          ]
        : []),
    ],
    source: from("My Workspace"),
  });
}

/** Everybody whose first working day fell in one month. */
export function newHiresAnswer(input: { href: string; month: string; page: string; people: Array<{ day: string; line: string | null; who: FinoWho }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const people = [...input.people].sort((a, b) => b.day.localeCompare(a.day) || a.who.name.en.localeCompare(b.who.name.en));
  const count = people.length;
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: count ? { ar: ["أهلاً بيهم يا {n}!", ""], en: ["A welcome to them, {n}!", ""], feel: "cheer" } : { ar: ["محدش الشهر ده يا {n}.", ""], en: ["Nobody that month, {n}.", ""], feel: "smile" },
    cols: count ? [EMPLOYEE, JOB, t("Line", "اللاين"), t("First day", "أول يوم")] : [],
    head: count ? t(`${countEn(count, "person", "people")} started work in ${month.en}.`, `${countAr(count, "واحد بدأ", "اتنين بدأوا", "بدأوا", "بدأوا")} الشغل في ${month.ar}.`) : t(`Nobody started work in ${month.en}.`, `محدش بدأ الشغل في ${month.ar}.`),
    line: t("By the first working day on the record, whoever is still with us.", "بأول يوم شغل في الملف، لكل اللي لسه معانا."),
    next: ["ycal", "papers", "offers"],
    rows: people.map((row) => [person(row.who), row.who.job, row.line?.trim() ? t(row.line, row.line) : DASH, dayText(row.day, input.today)]),
    show: "wr",
    source: from(input.page),
  });
}

/** An answer another seat already has, standing on this seat's own page with this seat's own questions under it. */
export const onPage = (answer: FinoAnswer, page: string, href: string, next: string[]): FinoAnswer => ({ ...answer, actions: [openPage(page, href)], next, source: from(page) });

