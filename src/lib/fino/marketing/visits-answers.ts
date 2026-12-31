/**
 * What Fino tells the marketing seats about visits, double visits and plans. Pure, like ../answers.ts: no read, no rule,
 * no access here (visits-sources.ts reads, each page's own function decides).
 *
 * AM, PM and pharmacies are three counts, side by side and never one sum. Nothing here says where a visit was made from:
 * a page that holds a distance keeps it to itself.
 */
import { AREA, buildAnswer, DASH, from, JOB, LINE, openPage, t, type Cell, type Draft } from "../answers.ts";
import type { FinoAnswer, FinoFeeling, FinoText } from "../types.ts";
import { clockText, countAr, countEn, dayText, daysBetween, figure, monthText, spanText } from "../words.ts";
import { pressMore } from "./press.ts";

export type FinoVisits = { am: number; pharmacies: number; pm: number };
export type VisitList = "AM" | "PM" | "Pharmacies";

const REP = t("Rep", "المندوب");
const CUSTOMER = t("Customer", "العميل");
const DAY = t("Day", "اليوم");
const HALF = t("Half of the day", "نص اليوم");
const LIST = t("List", "اللستة");
const WITH = t("With", "مع مين");
const SAID = t("What was written", "اللي اتكتب");
const WHAT = t("What", "إيه");
const AM = t("AM", "AM");
const PM = t("PM", "PM");
const PHARMACIES = t("Pharmacies", "الصيدليات");
const REGION = t("Region", "الريجون");
const EMPTY = t("", "");

const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const tell = (en: string, ar: string, feel: FinoFeeling): NonNullable<Draft["after"]> => ({ ar: [ar, ""], en: [en, ""], feel });
const repsAr = (count: number) => countAr(count, "مندوب واحد", "مندوبين", "مندوبين", "مندوب");
const daysAr = (count: number) => countAr(count, "يوم واحد", "يومين", "أيام", "يوم");
const customersAr = (count: number) => countAr(count, "عميل واحد", "عميلين", "عملاء", "عميل");
/** Where there is nothing to praise and nothing to press. */
const LATER = tell("I look again whenever you ask, {n}.", "أبص تاني وقت ما {تحب|تحبي} يا {n}.", "smile");
const pressRep = t(" Press a name for the details.", " {اضغط|اضغطي} على الاسم وأنا أقول لك التفاصيل.");
const joined = (en: string[], ar: string[] = en): FinoText => (en.length ? t(en.join(", "), ar.join("، ")) : DASH);
export const namesText = (names: ReadonlyArray<FinoText>): FinoText => joined(names.map((name) => name.en), names.map((name) => name.ar));

/** "3 AM, 8 PM and 4 pharmacy visits": the three apart, and a list with none is still named. */
export const visitsText = (visits: FinoVisits): FinoText =>
  t(`${figure(visits.am)} AM, ${figure(visits.pm)} PM and ${figure(visits.pharmacies)} pharmacy visits`, `${figure(visits.am)} زيارة AM و${figure(visits.pm)} PM و${figure(visits.pharmacies)} صيدليات`);
/** The same three in a cell. */
const visitsCell = (visits: FinoVisits): FinoText => t(`AM ${figure(visits.am)} · PM ${figure(visits.pm)} · Pharmacies ${figure(visits.pharmacies)}`, `AM ${figure(visits.am)} · PM ${figure(visits.pm)} · صيدليات ${figure(visits.pharmacies)}`);
const listText = (list: VisitList | null): FinoText => (list === "Pharmacies" ? t("Pharmacy", "صيدلية") : list ? same(list) : DASH);
const anyVisit = (visits: FinoVisits) => visits.am > 0 || visits.pm > 0 || visits.pharmacies > 0;
const busiest = (a: FinoVisits, b: FinoVisits) => b.pm - a.pm || b.am - a.am || b.pharmacies - a.pharmacies;

// ── My Visits ───────────────────────────────────────────────────────────────────────────────────

export type VisitLine = { customer: string | null; day: string; list: VisitList | null; said: string | null; with: FinoText | null };

const countLists = (visits: ReadonlyArray<{ list: VisitList | null }>): FinoVisits => ({
  am: visits.filter((visit) => visit.list === "AM").length,
  pharmacies: visits.filter((visit) => visit.list === "Pharmacies").length,
  pm: visits.filter((visit) => visit.list === "PM").length,
});

export function myVisitsAnswer(input: {
  /** Visits the person logged alone in Phoenix CRM this month: they are on its Visits page, not on My Visits. */
  alone: number;
  href: string;
  month: string;
  today: string;
  /** The page's last 90 days, newest first. */
  visits: VisitLine[];
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const mine = input.visits.filter((visit) => visit.day.startsWith(input.month));
  const rows = mine.length ? mine : input.visits.slice(0, 10);
  const last = input.visits[0];
  const people = new Set(mine.flatMap((visit) => (visit.with ? [visit.with.en] : []))).size;
  const counts = visitsText(countLists(mine));
  const alone = input.alone
    ? t(` ${countEn(input.alone, "more visit", "more visits")} you logged alone ${input.alone === 1 ? "is" : "are"} on the Visits page of Phoenix CRM.`, ` وفيه ${countAr(input.alone, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")} كمان {سجلتها|سجلتيها} لوحدك، في صفحة Visits في Phoenix CRM.`)
    : EMPTY;
  return buildAnswer({
    actions: [openPage("My Visits", input.href)],
    after: mine.length ? tell("The newest is first, {n}.", "الأحدث مكتوب الأول يا {n}.", "smile") : tell("The month is still open, {n}.", "الشهر لسه مفتوح يا {n}.", "smile"),
    cols: rows.length ? [DAY, CUSTOMER, WITH, LIST, SAID] : [],
    head: mine.length
      ? t(`In ${month.en} you were on ${counts.en}${people ? `, with ${countEn(people, "person", "people")}` : ""}.`, `في ${month.ar} {كنت|كنتي} في ${counts.ar}${people ? `، مع ${countAr(people, "واحد", "اتنين", "أشخاص", "شخص")}` : ""}.`)
      : last
        ? t(`You have no visit in ${month.en} yet. The last one was on ${dayText(last.day, input.today).en}.`, `لسه مفيش زيارة ليك في ${month.ar}. آخر واحدة كانت ${dayText(last.day, input.today).ar}.`)
        : t("You have no visit recorded in the last 90 days.", "مفيش زيارة متسجلة ليك في آخر 90 يوم."),
    line: mine.length
      ? t(`AM, PM and pharmacies are counted apart.${alone.en}`, `الـ AM والـ PM والصيدليات كل واحد لوحده.${alone.ar}`)
      : last
        ? t(`These are your latest visits.${alone.en}`, `دي آخر زيارات ليك.${alone.ar}`)
        : t(`A visit is here once the rep saves it with your name on it.${alone.en}`, `الزيارة بتظهر هنا لما المندوب يسجلها واسمك عليها.${alone.ar}`),
    next: ["vride", "vplan", "said"],
    rows: rows.map((visit) => [dayText(visit.day, input.today), orDash(visit.customer), visit.with ?? DASH, listText(visit.list), orDash(visit.said)]),
    show: "wr",
    source: from("My Visits"),
  });
}

// ── the visits a marketer rode, by rep (Phoenix CRM, Reports) ────────────────────────────────────

export type RideRep = { am: number; area: string | null; days: string[]; hrId: string | null; name: FinoText; pm: number };

export function rideAlongAnswer(input: { from: string; href: string; reps: RideRep[]; to: string; today: string }): FinoAnswer {
  const span = spanText(input.from, input.to, input.today);
  const lastOf = (rep: RideRep) => [...rep.days].sort().at(-1) ?? "";
  const reps = [...input.reps].sort((a, b) => lastOf(b).localeCompare(lastOf(a)) || a.name.en.localeCompare(b.name.en));
  const days = new Set(reps.flatMap((rep) => rep.days)).size;
  const am = reps.reduce((sum, rep) => sum + rep.am, 0);
  const pm = reps.reduce((sum, rep) => sum + rep.pm, 0);
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: reps.length ? tell("Press a rep, {n}.", "{اضغط|اضغطي} على أي مندوب يا {n}.", "smile") : tell("The next one is yours to plan, {n}.", "الجاية {تخططها إنت|تخططيها إنتي} يا {n}.", "smile"),
    cols: reps.length ? [REP, AREA, t("Days", "أيام"), t("Last day", "آخر يوم"), AM, PM] : [],
    head: reps.length
      ? t(`You went out with ${countEn(reps.length, "rep")} on ${countEn(days, "day")}.`, `{نزلت|نزلتي} مع ${repsAr(reps.length)} في ${daysAr(days)}.`)
      : t("You were on no visit with a rep in the last month.", "{مكنتش|مكنتيش} في زيارة مع مندوب في آخر شهر."),
    line: reps.length
      ? t(`${span.en}: ${figure(am)} AM and ${figure(pm)} PM visits. Press a rep for the customers and what was written.`, `${span.ar}: ${figure(am)} زيارة AM و${figure(pm)} PM. {اضغط|اضغطي} على اسم المندوب وأنا أقول لك العملاء واللي اتكتب.`)
      : t(`From ${span.en}. A visit counts for you when the rep saves it with your name on it.`, `من ${span.ar}. الزيارة بتتحسب لك لما المندوب يسجلها واسمك عليها.`),
    next: ["vmine", "vgap", "said", "tvis", "tcov"],
    num: [2, 4, 5],
    rows: reps.map((rep) => [pressMore(rep.name, "vride", rep.hrId), orDash(rep.area), figure(new Set(rep.days).size), dayText(lastOf(rep), input.today), figure(rep.am), figure(rep.pm)]),
    show: "med",
    source: from("Phoenix CRM"),
  });
}

/** One rep's customers with the marketer beside them. The figures are the report's; My Visits, which holds the names, can list visits the report leaves out. */
export function rideAlongRepAnswer(input: { am: number; days: string[]; href: string; pm: number; rep: FinoText; today: string; visits: VisitLine[] }): FinoAnswer {
  const days = [...new Set(input.days)].sort().reverse();
  const listed = countLists(input.visits);
  const over = Math.max(0, listed.am - input.am) + Math.max(0, listed.pm - input.pm);
  const counts = visitsText({ am: input.am, pharmacies: listed.pharmacies, pm: input.pm });
  const more = over ? t(` ${countEn(over, "more visit", "more visits")} on My Visits ${over === 1 ? "is" : "are"} in this list, and the report does not count ${over === 1 ? "it" : "them"}.`, ` وفي القايمة ${countAr(over, "زيارة", "زيارتين", "زيارات", "زيارة")} كمان من My Visits، والتقرير مش حاسبهم.`) : EMPTY;
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: tell("The newest is first, {n}.", "الأحدث مكتوب الأول يا {n}.", "smile"),
    cols: input.visits.length ? [DAY, CUSTOMER, LIST, SAID] : [DAY, WHAT],
    head: t(`With ${input.rep.en}: ${countEn(days.length, "day")} in the last month.`, `مع ${input.rep.ar}: ${daysAr(days.length)} في آخر شهر.`),
    line: input.visits.length ? t(`${counts.en}.${more.en}`, `${counts.ar}.${more.ar}`) : t("I have the days, and not the customers of each one. They are on the page.", "معايا الأيام، مش عملاء كل يوم. هتلاقيهم في الصفحة."),
    next: ["vride", "vmine", "vgap"],
    rows: input.visits.length
      ? input.visits.map((visit) => [dayText(visit.day, input.today), orDash(visit.customer), listText(visit.list), orDash(visit.said)])
      : days.map((day) => [dayText(day, input.today), t("Out together", "نزلتوا مع بعض")]),
    show: "med",
    source: from("Phoenix CRM"),
  });
}

// ── Phoenix CRM's first page ────────────────────────────────────────────────────────────────────

const MODULE_HERE: Record<string, FinoText> = {
  plan: t("Your week, half a day at a time, and sending it for approval", "أسبوعك، نص يوم بنص يوم، وإرساله للموافقة"),
  reports: t("What doctors said about your products, your double visits, and the reps' asks for a visit", "الدكاترة قالوا إيه عن منتجاتك، وزياراتك المزدوجة، وطلبات المندوبين لزيارة"),
  team: t("The weekly plans of the people under you", "الخطط الأسبوعية للي تحتك"),
  visits: t("The visits you make alone: add one, and read back today's", "زياراتك لوحدك: تسجيلها والرجوع لها"),
};

export type CrmModule = { blurb: string; fresh: number | null; href: string; key: string; label: string };

export function crmModulesAnswer(input: { asks: number; href: string; modules: CrmModule[] }): FinoAnswer {
  const count = input.modules.length;
  const unread = input.modules.some((module) => module.fresh === null);
  const fresh = input.modules.reduce((sum, module) => sum + (module.fresh ?? 0), 0);
  const asks = input.asks
    ? t(` ${countEn(input.asks, "ask")} for a visit ${input.asks === 1 ? "waits" : "wait"} for your answer in Reports.`, ` ${countAr(input.asks, "طلب زيارة مستني", "طلبين زيارة مستنيين", "طلبات زيارة مستنية", "طلب زيارة مستني")} ردك في Reports.`)
    : t(" No ask for a visit waits for you.", " مفيش طلب زيارة مستني ردك.");
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: fresh ? tell("Opening a page clears its new ones, {n}.", "فتح الصفحة بيشيل علامة الجديد يا {n}.", "curious") : tell("I open them all for you, {n}.", "أفتح لك أي واحدة يا {n}.", "smile"),
    cols: count ? [t("Page", "الصفحة"), t("What is in it", "فيها إيه"), t("New for you", "الجديد ليك")] : [],
    head: count ? t(`${countEn(count, "page")} of Phoenix CRM ${count === 1 ? "is" : "are"} open for you.`, `${countAr(count, "صفحة واحدة مفتوحة", "صفحتين مفتوحين", "صفحات مفتوحة", "صفحة مفتوحة")} ليك في Phoenix CRM.`) : t("No page of Phoenix CRM is open for you yet.", "لسه مفيش صفحة مفتوحة ليك في Phoenix CRM."),
    line: t(
      `${unread ? "I could not read what is new." : fresh ? `${countEn(fresh, "new notice", "new notices")} in the last 14 days.` : "Nothing new in the last 14 days."}${asks.en}`,
      `${unread ? "مقدرتش أقرا الجديد." : fresh ? `${countAr(fresh, "إشعار جديد", "إشعارين جداد", "إشعارات جديدة", "إشعار جديد")} في آخر 14 يوم.` : "مفيش جديد في آخر 14 يوم."}${asks.ar}`,
    ),
    next: ["vplan", "vride", "vreq"],
    num: [2],
    rows: input.modules.map((module) => [{ href: module.href, text: same(module.label) }, MODULE_HERE[module.key] ?? same(module.blurb), module.fresh === null ? DASH : pressMore(same(figure(module.fresh)), "vcrm", module.fresh ? module.key : null)]),
    show: "med",
    source: from("Phoenix CRM"),
  });
}

export function moduleNoticesAnswer(input: { count: number; href: string; label: string; notices: Array<{ day: string; title: string }>; today: string }): FinoAnswer {
  const more = input.count - input.notices.length;
  return buildAnswer({
    actions: [openPage(input.label, input.href)],
    cols: [DAY, t("Notice", "الإشعار")],
    head: t(`${input.label}: ${countEn(input.count, "new notice", "new notices")}.`, `${input.label}: ${countAr(input.count, "إشعار جديد", "إشعارين جداد", "إشعارات جديدة", "إشعار جديد")}.`),
    line: more > 0 ? t(`The newest ${figure(input.notices.length)} are here. Opening the page clears the mark.`, `أحدث ${figure(input.notices.length)} هنا. فتح الصفحة بيشيل العلامة.`) : t("Opening the page clears the mark.", "فتح الصفحة بيشيل العلامة."),
    next: ["vcrm", "vplan", "vreq"],
    rows: input.notices.map((notice) => [dayText(notice.day, input.today), same(notice.title)]),
    show: "ap",
    source: from("Phoenix CRM"),
  });
}

// ── a manager's week ────────────────────────────────────────────────────────────────────────────

export type WeekStatus = "approved" | "draft" | "first_approved" | "returned" | "submitted" | null;
const WEEK_STATUS: Record<NonNullable<WeekStatus>, FinoText> = {
  approved: t("Approved", "متوافق عليها"),
  draft: t("Draft, not sent yet", "مسودة، لسه مااتبعتتش"),
  first_approved: t("Waiting for the second approval", "مستنية الموافقة التانية"),
  returned: t("Returned for changes", "رجعت للتعديل"),
  submitted: t("Sent, waiting for approval", "اتبعتت، مستنية الموافقة"),
};
const weekStatus = (status: WeekStatus): FinoText => (status ? WEEK_STATUS[status] : t("Not started", "لسه مابدأتش"));
export const weekIsSent = (status: WeekStatus) => status === "approved" || status === "first_approved" || status === "submitted";

const ACTIVITY_AR: Record<string, string> = {
  Admin: "شغل إداري", "Admin work": "شغل إداري", Conference: "مؤتمر", "Double Visit": "زيارة مزدوجة", Event: "إيفنت", Excuse: "إذن", Field: "فيلد", "Group meeting": "اجتماع مجموعة", "Health day": "يوم صحي", Interviews: "مقابلات",
  Meeting: "اجتماع", "Meeting with Team": "اجتماع مع الفريق", "National Vacation": "إجازة رسمية", Office: "المكتب", Remote: "شغل من البيت", "Sales day": "يوم مبيعات", "Single Visit": "زيارة لوحدك", Training: "تدريب", Travel: "سفر", Travelling: "سفر",
};
/** A half-day as the plan pages word it ("With Mona Adel", "Single visit · Maadi", "Training"), in both languages. */
export function planText(title: string): FinoText {
  const en = title.trim();
  const [head, ...rest] = en.split(" · ");
  const tail = rest.length ? ` · ${rest.join(" · ")}` : "";
  if (/^with a district manager$/i.test(head)) return t(en, `مع مدير منطقة${tail}`);
  if (/^with a rep$/i.test(head)) return t(en, `مع مندوب${tail}`);
  if (/^with /i.test(head)) return t(en, `مع ${head.slice(5).replace(/ and /g, " و")}${tail}`);
  if (/^single visit$/i.test(head)) return t(en, `زيارة من غير مندوب${tail}`);
  if (/^an area$/i.test(head)) return t(en, `منطقة${tail}`);
  return t(en, `${ACTIVITY_AR[head] ?? head}${tail}`);
}
const halfText = (half: string | null): FinoText => (half === "AM" || half === "PM" ? same(half) : t("Full day", "اليوم كله"));

export type PlanHalf = { customers: number; day: string; half: string | null; key?: string | null; what: FinoText };
export type PlanWeek = { halves: PlanHalf[]; start: string; status: WeekStatus };

const weekName = (start: string, today: string): FinoText => {
  const day = dayText(start, today);
  return daysBetween(today, start) > 0 ? t(`The week of ${day.en}`, `أسبوع ${day.ar}`) : t("This week", "الأسبوع ده");
};
const byDay = (a: PlanHalf, b: PlanHalf) => a.day.localeCompare(b.day) || (a.half ?? "").localeCompare(b.half ?? "");

export function myWeekAnswer(input: { href: string; today: string; weeks: PlanWeek[] }): FinoAnswer {
  const weeks = input.weeks.map((week) => ({ ...week, halves: [...week.halves].sort(byDay), name: weekName(week.start, input.today) }));
  const [now, ...later] = weeks;
  const rows = weeks.flatMap((week) => week.halves);
  const unsent = weeks.filter((week) => !weekIsSent(week.status));
  const filled = (week: PlanWeek) => t(week.halves.length ? `${countEn(week.halves.length, "half-day")} filled in` : "nothing filled in", week.halves.length ? `${countAr(week.halves.length, "نص يوم مكتوب", "نصين مكتوبين", "أنصاف أيام مكتوبة", "نص يوم مكتوب")}` : "مفيش حاجة مكتوبة");
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: unsent.length ? tell("The next week is sent by Thursday night, {n}.", "خطة الأسبوع الجاي بتتبعت لحد الخميس بالليل يا {n}.", "curious") : !now ? LATER : tell("All sent, {n}!", "كله اتبعت يا {n}!", "cheer"),
    cols: rows.length ? [DAY, HALF, WHAT, t("Customers", "العملاء")] : [],
    head: now ? t(`${now.name.en}: ${weekStatus(now.status).en}.`, `${now.name.ar}: ${weekStatus(now.status).ar}.`) : t("No week is open to plan now.", "مفيش أسبوع مفتوح للتخطيط دلوقتي."),
    line: now
      ? t(
          `${filled(now).en.replace(/^./, (letter) => letter.toUpperCase())}.${later.map((week) => ` ${week.name.en}: ${weekStatus(week.status).en.toLowerCase()}, ${filled(week).en}.`).join("")}${rows.some((row) => row.customers) ? " Press the customers for their names." : ""}`,
          `${filled(now).ar}.${later.map((week) => ` ${week.name.ar}: ${weekStatus(week.status).ar}، ${filled(week).ar}.`).join("")}${rows.some((row) => row.customers) ? " {اضغط|اضغطي} على عدد العملاء وأنا أقول أساميهم." : ""}`,
        )
      : t("It opens again on Saturday.", "بيفتح تاني يوم السبت."),
    next: ["vcal", "vgap", "vride"],
    num: [3],
    rows: rows.map((row) => [dayText(row.day, input.today), halfText(row.half), row.what, row.customers ? pressMore(same(figure(row.customers)), "vplan", row.key) : DASH]),
    show: "hol",
    source: from("Phoenix CRM"),
  });
}

export function planCustomersAnswer(input: { customers: Array<{ grade: string | null; name: string; speciality: string | null }>; day: string; half: string; href: string; today: string; what: FinoText }): FinoAnswer {
  const day = dayText(input.day, input.today);
  const count = input.customers.length;
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    cols: count ? [CUSTOMER, t("Speciality", "التخصص"), t("Class", "الكلاس")] : [],
    head: t(`${day.en}, ${input.half}: ${countEn(count, "customer")}.`, `${day.ar}، ${input.half}: ${customersAr(count)}.`),
    line: t(`${input.what.en}.`, `${input.what.ar}.`),
    next: ["vplan", "vcal", "vride"],
    rows: input.customers.map((row) => [same(row.name), orDash(row.speciality), orDash(row.grade)]),
    show: "med",
    source: from("Phoenix CRM"),
  });
}

export type TeamWeeks = { hrId: string; job: FinoText; name: FinoText; weeks: Array<{ start: string; status: WeekStatus }> };

/** Every person whose week this marketer reads, and where each week stands. Whoever has not sent comes first. */
export function teamWeeksAnswer(input: { href: string; people: TeamWeeks[]; starts: string[]; today: string }): FinoAnswer {
  const names = input.starts.map((start) => weekName(start, input.today));
  const statusOn = (row: TeamWeeks, start: string) => row.weeks.find((week) => week.start === start)?.status ?? null;
  const unsent = input.starts.map((start) => input.people.filter((row) => !weekIsSent(statusOn(row, start))));
  const waiting = (row: TeamWeeks) => input.starts.filter((start) => !weekIsSent(statusOn(row, start))).length;
  const people = [...input.people].sort((a, b) => waiting(b) - waiting(a) || a.name.en.localeCompare(b.name.en));
  const all = people.length;
  const said = input.starts.map((_, index) => {
    const late = namesText(unsent[index].map((row) => row.name));
    return unsent[index].length
      ? t(`${names[index].en}: not sent by ${late.en}.`, `${names[index].ar}: لسه مابعتش ${late.ar}.`)
      : t(`${names[index].en}: everybody sent.`, `${names[index].ar}: الكل بعت.`);
  });
  const anyLate = unsent.some((rows) => rows.length);
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: anyLate ? tell("A draft is not sent, {n}.", "المسودة لسه مااتبعتتش يا {n}.", "curious") : !all ? LATER : tell("Everybody sent, {n}!", "الكل بعت يا {n}!", "cheer"),
    cols: all ? [t("Person", "الاسم"), JOB, ...names] : [],
    head: !all
      ? t("Nobody under you plans a week in Phoenix CRM.", "مفيش حد تحتك بيخطط أسبوعه في Phoenix CRM.")
      : anyLate
        ? t(`${countEn(people.filter((row) => waiting(row) > 0).length, "person has", "people have")} a plan not sent yet.`, `${countAr(people.filter((row) => waiting(row) > 0).length, "واحد لسه مبعتش خطته", "اتنين لسه مبعتوش خططهم", "أشخاص لسه مبعتوش خططهم", "شخص لسه مبعتوش خططهم")}.`)
        : t("Everybody under you sent their plan.", "كل اللي تحتك بعتوا خططهم."),
    line: all ? t(`${said.map((text) => text.en).join(" ")}${pressRep.en}`, `${said.map((text) => text.ar).join(" ")}${pressRep.ar}`) : t("The plans of the product managers come here once they are under you.", "خطط مديري المنتجات بتظهر هنا لما يبقوا تحتك."),
    next: ["vcal", "vplan", "vride"],
    rows: people.map((row) => [pressMore(row.name, "vteam", row.hrId), row.job, ...input.starts.map((start) => weekStatus(statusOn(row, start)))]),
    show: "ap",
    source: from("Phoenix CRM"),
  });
}

/** One person's half-days. `customers` holds the names on each half-day; the Planning Calendar has the area instead. */
export function personPlanAnswer(input: {
  halves: Array<{ customers?: string[]; day: string; half: string | null; place?: string | null; what: FinoText }>;
  href: string;
  name: FinoText;
  next: string[];
  page: string;
  today: string;
  weeks: Array<{ start: string; status: WeekStatus }>;
}): FinoAnswer {
  const halves = [...input.halves].sort((a, b) => a.day.localeCompare(b.day) || (a.half ?? "").localeCompare(b.half ?? ""));
  const days = new Set(halves.map((row) => row.day)).size;
  const customers = halves.some((row) => row.customers !== undefined);
  const standing = input.weeks.map((week) => t(`${weekName(week.start, input.today).en}: ${weekStatus(week.status).en}.`, `${weekName(week.start, input.today).ar}: ${weekStatus(week.status).ar}.`));
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    cols: halves.length ? [DAY, HALF, WHAT, customers ? t("Customers", "العملاء") : AREA] : [],
    head: halves.length ? t(`${input.name.en}: ${countEn(days, "day")} planned.`, `${input.name.ar}: ${daysAr(days)} في الخطة.`) : t(`${input.name.en}: no plan sent yet.`, `${input.name.ar}: لسه مفيش خطة اتبعتت.`),
    line: standing.length ? t(standing.map((text) => text.en).join(" "), standing.map((text) => text.ar).join(" ")) : t("This week and the next one. Office days are not on this calendar.", "الأسبوع ده واللي بعده. أيام المكتب مش على الكالندر ده."),
    next: input.next,
    rows: halves.map((row) => [dayText(row.day, input.today), halfText(row.half), row.what, customers ? joined(row.customers ?? []) : orDash(row.place)]),
    show: "hol",
    source: from(input.page),
  });
}

// ── Double visit requests ───────────────────────────────────────────────────────────────────────

export type AnswerState = "accepted" | "declined" | "waiting";
const ANSWER: Record<AnswerState, FinoText> = { accepted: t("Accepted", "اتوافق عليه"), declined: t("Declined", "اترفض"), waiting: t("Waiting", "مستني") };
const answered = (state: AnswerState, on: string | null, today: string): FinoText => (state === "accepted" && on ? t(`Accepted for ${dayText(on, today).en}`, `موافقة على ${dayText(on, today).ar}`) : ANSWER[state]);

export type VisitRequest = { area: string | null; customer: string; days: string[]; id: string; mine: { on: string | null; state: AnswerState } | null; rep: FinoText; sent: string; waitsForMe: boolean };

export function visitRequestsAnswer(input: { href: string; requests: VisitRequest[]; today: string }): FinoAnswer {
  const waiting = input.requests.filter((row) => row.waitsForMe);
  const done = input.requests.length - waiting.length;
  const rows = [...input.requests].sort((a, b) => Number(b.waitsForMe) - Number(a.waitsForMe) || (a.waitsForMe ? a.sent.localeCompare(b.sent) : b.sent.localeCompare(a.sent)));
  const older = done ? t(` ${countEn(done, "other request")} to you ${done === 1 ? "is" : "are"} here too.`, ` وفيه ${countAr(done, "طلب تاني", "طلبين تانيين", "طلبات تانية", "طلب تاني")} كمان هنا.`) : EMPTY;
  return buildAnswer({
    actions: [openPage("Double visit requests", input.href)],
    after: waiting.length ? tell("The oldest is first, {n}.", "الأقدم مكتوب الأول يا {n}.", "curious") : tell("Nobody is waiting for you, {n}.", "مفيش حد مستنيك يا {n}.", "cheer"),
    cols: rows.length ? [CUSTOMER, REP, t("Days offered", "الأيام المعروضة"), t("Your answer", "ردك")] : [],
    head: waiting.length ? t(`${countEn(waiting.length, "double visit request waits", "double visit requests wait")} for your answer.`, `${countAr(waiting.length, "طلب زيارة مزدوجة مستني", "طلبين زيارة مزدوجة مستنيين", "طلبات زيارة مزدوجة مستنية", "طلب زيارة مزدوجة مستني")} ردك.`) : t("No double visit request waits for your answer.", "مفيش طلب زيارة مزدوجة مستني ردك."),
    line: waiting.length
      ? t(`You accept one of the rep's days, or decline, on the page.${older.en}`, `{اختار|اختاري} يوم من أيام المندوب أو {ارفض|ارفضي}، من الصفحة.${older.ar}`)
      : done
        ? t(`Every one of the ${figure(done)} sent to you has your answer.`, `كل الـ ${figure(done)} اللي اتبعتولك {رديت|رديتي} عليهم.`)
        : t("A rep asks for one at the end of a visit, and it comes here.", "المندوب بيطلبها في آخر الزيارة، وبتظهر هنا."),
    next: ["vgap", "vride", "vplan"],
    rows: rows.map((row) => [pressMore(same(row.customer), "vreq", row.id), row.area ? t(`${row.rep.en} · ${row.area}`, `${row.rep.ar} · ${row.area}`) : row.rep, joined(row.days.map((day) => dayText(day, input.today).en), row.days.map((day) => dayText(day, input.today).ar)), row.mine ? answered(row.mine.state, row.mine.on, input.today) : DASH]),
    show: "ap",
    source: from("Double visit requests"),
  });
}

export function visitRequestAnswer(input: { customer: string; days: string[]; href: string; people: Array<{ name: FinoText; on: string | null; state: AnswerState; title: string | null }>; rep: FinoText; sent: string; today: string }): FinoAnswer {
  const days = joined(input.days.map((day) => dayText(day, input.today).en), input.days.map((day) => dayText(day, input.today).ar));
  const left = input.people.filter((row) => row.state === "waiting").length;
  return buildAnswer({
    actions: [openPage("Double visit requests", input.href)],
    cols: [t("Asked", "اتطلب من"), JOB, t("Answer", "الرد")],
    head: left ? t(`${input.rep.en} still waits for ${countEn(left, "answer")}.`, `${input.rep.ar} لسه مستني ${countAr(left, "رد واحد", "ردين", "ردود", "رد")}.`) : t(`${input.rep.en} has every answer.`, `${input.rep.ar} وصله كل الردود.`),
    line: t(`The customer is ${input.customer}. Days offered: ${days.en}. Sent on ${dayText(input.sent, input.today).en}.`, `العميل ${input.customer}. الأيام المعروضة: ${days.ar}. اتبعت ${dayText(input.sent, input.today).ar}.`),
    next: ["vreq", "vgap", "vplan"],
    rows: input.people.map((row) => [row.name, orDash(row.title), answered(row.state, row.on, input.today)]),
    show: "ap",
    source: from("Double visit requests"),
  });
}

// ── DV Planner and the Double Visit Report ──────────────────────────────────────────────────────

/**
 * Both pages leave out a visit by a manager at the reader's own level or above (owner, 4 Sep 2026: "you see yourself and
 * your scope down"), so an empty row there is never "nobody went out with him".
 */
const BELOW_YOU = t("Visits by managers at your level or above are not on it.", "زيارات المديرين اللي في درجتك أو أعلى مش بتظهر فيه.");

export type GapRep = {
  area: string | null;
  hrId: string;
  /** The last double visit the page shows this person for the rep, in its last 180 days. */
  last: string | null;
  lastWith: FinoText | null;
  line: string | null;
  /** The marketer's own last double visit with this rep inside the window, or null. */
  mine: string | null;
  name: FinoText;
};

export function notVisitedAnswer(input: { days: number; href: string; reps: GapRep[]; today: string }): FinoAnswer {
  const left = input.reps.filter((rep) => !rep.mine).sort((a, b) => (a.last ?? "").localeCompare(b.last ?? "") || a.name.en.localeCompare(b.name.en));
  const all = input.reps.length;
  const nobody = left.filter((rep) => !rep.last).length;
  return buildAnswer({
    actions: [openPage("DV Planner", input.href)],
    after: left.length ? tell("Whoever waited longest is first, {n}.", "اللي بقاله أكتر مكتوب الأول يا {n}.", "curious") : !all ? LATER : tell("You went out with everybody, {n}!", "{نزلت|نزلتي} مع الكل يا {n}!", "cheer"),
    cols: left.length ? [REP, AREA, LINE, t("Last double visit shown", "آخر زيارة مزدوجة ظاهرة"), WITH] : [],
    head: !all
      ? t("There is no rep on your line yet.", "لسه مفيش مندوبين في اللاين بتاعك.")
      : left.length
        ? t(`You have not gone out with ${figure(left.length)} of ${countEn(all, "rep")} in the last ${figure(input.days)} days.`, `{منزلتش|منزلتيش} مع ${figure(left.length)} من ${repsAr(all)} في آخر ${figure(input.days)} يوم.`)
        : t(`You went out with every one of ${countEn(all, "rep")} in the last ${figure(input.days)} days.`, `{نزلت|نزلتي} مع كل الـ ${figure(all)} في آخر ${figure(input.days)} يوم.`),
    line: left.length
      ? nobody
        ? t(`For ${figure(nobody)} of them DV Planner shows you no double visit in six months. ${BELOW_YOU.en}${pressRep.en}`, `${figure(nobody)} منهم DV Planner مش عارض لك ليهم زيارة مزدوجة في ست شهور. ${BELOW_YOU.ar}${pressRep.ar}`)
        : t(`Every one of them had a double visit with somebody else. ${BELOW_YOU.en}${pressRep.en}`, `كلهم حد تاني نزل معاهم. ${BELOW_YOU.ar}${pressRep.ar}`)
      : all ? t("Reps count from the day they were hired.", "المندوب بيتحسب من يوم تعيينه.") : t("The page lists every active rep of your line.", "الصفحة فيها كل مندوبين اللاين بتاعك."),
    next: ["vwho", "vride", "vplan"],
    rows: left.map((rep) => [pressMore(rep.name, "vgap", rep.lastWith ? rep.hrId : null), orDash(rep.area), orDash(rep.line), rep.last ? dayText(rep.last, input.today) : t("None in six months", "مفيش في ست شهور"), rep.lastWith ?? DASH]),
    show: "tgt",
    source: from("DV Planner"),
  });
}

export type VisitDayWith = FinoVisits & { day: string; who: FinoText };

/** One rep's double visits, a line for each day and person. */
export function repDoubleVisitsAnswer(input: { days: number; href: string; rep: FinoText; rows: VisitDayWith[]; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => b.day.localeCompare(a.day) || a.who.en.localeCompare(b.who.en));
  const days = new Set(rows.map((row) => row.day)).size;
  return buildAnswer({
    actions: [openPage("DV Planner", input.href)],
    cols: rows.length ? [DAY, WITH, AM, PM, PHARMACIES] : [],
    head: rows.length ? t(`${input.rep.en}: ${countEn(days, "day")} of double visits in the last ${figure(input.days)} days.`, `${input.rep.ar}: ${daysAr(days)} زيارات مزدوجة في آخر ${figure(input.days)} يوم.`) : t(`${input.rep.en}: no double visit in the last ${figure(input.days)} days.`, `${input.rep.ar}: مفيش زيارة مزدوجة في آخر ${figure(input.days)} يوم.`),
    line: t(`AM, PM and pharmacies are counted apart. ${BELOW_YOU.en}`, `الـ AM والـ PM والصيدليات كل واحد لوحده. ${BELOW_YOU.ar}`),
    next: ["vgap", "vwho", "vlist"],
    num: [2, 3, 4],
    rows: rows.map((row) => [dayText(row.day, input.today), row.who, figure(row.am), figure(row.pm), figure(row.pharmacies)]),
    show: "med",
    source: from("DV Planner"),
  });
}

export type Visitor = FinoVisits & { days: number; hrId: string | null; job: FinoText; name: FinoText; reps: number };

export function whoWentAnswer(input: { from: string; href: string; people: Visitor[]; to: string; today: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => b.days - a.days || busiest(a, b) || a.name.en.localeCompare(b.name.en));
  const top = people[0];
  const span = spanText(input.from, input.to, input.today);
  return buildAnswer({
    actions: [openPage("Double Visit Report", input.href)],
    after: top ? tell("Press a name, {n}.", "{اضغط|اضغطي} على أي اسم يا {n}.", "smile") : tell("The month is still open, {n}.", "الشهر لسه مفتوح يا {n}.", "smile"),
    cols: top ? [t("Who", "مين"), JOB, t("Reps", "مندوبين"), t("Days", "أيام"), t("Visits", "زيارات")] : [],
    head: top ? t(`The report shows you ${countEn(people.length, "person", "people")} who went out with your line's reps.`, `التقرير عارض لك ${countAr(people.length, "واحد نزل", "اتنين نزلوا", "أشخاص نزلوا", "شخص نزلوا")} مع مندوبين اللاين بتاعك.`) : t("The report shows you no double visit with your line's reps yet.", "التقرير لسه مش عارض لك زيارات مزدوجة مع مندوبين اللاين بتاعك."),
    line: top ? t(`${span.en}. ${top.name.en} has the most days: ${figure(top.days)}, with ${countEn(top.reps, "rep")}. ${BELOW_YOU.en}${pressRep.en}`, `${span.ar}. أكتر حد ${top.name.ar}: ${daysAr(top.days)}، مع ${repsAr(top.reps)}. ${BELOW_YOU.ar}${pressRep.ar}`) : t(`From ${span.en}. ${BELOW_YOU.en}`, `من ${span.ar}. ${BELOW_YOU.ar}`),
    next: ["vgap", "vride", "vcal"],
    num: [2, 3],
    rows: people.map((row) => [pressMore(row.name, "vwho", row.hrId), row.job, figure(row.reps), figure(row.days), visitsCell(row)]),
    show: "med",
    source: from("Double Visit Report"),
  });
}

export function whoWentRepsAnswer(input: { from: string; href: string; reps: Array<FinoVisits & { area: string | null; days: number; last: string; name: FinoText }>; to: string; today: string; who: FinoText }): FinoAnswer {
  const reps = [...input.reps].sort((a, b) => b.days - a.days || busiest(a, b) || a.name.en.localeCompare(b.name.en));
  const span = spanText(input.from, input.to, input.today);
  return buildAnswer({
    actions: [openPage("Double Visit Report", input.href)],
    cols: [REP, AREA, t("Days", "أيام"), t("Last day", "آخر يوم"), t("Visits", "زيارات")],
    head: t(`${input.who.en} went out with ${countEn(reps.length, "rep")}.`, `${input.who.ar} نزل مع ${repsAr(reps.length)}.`),
    line: t(`${span.en}. AM, PM and pharmacies are counted apart.`, `${span.ar}. الـ AM والـ PM والصيدليات كل واحد لوحده.`),
    next: ["vwho", "vgap", "vcal"],
    num: [2],
    rows: reps.map((row) => [row.name, orDash(row.area), figure(row.days), dayText(row.last, input.today), visitsCell(row)]),
    show: "med",
    source: from("Double Visit Report"),
  });
}

// ── Visits Report, Field Activity and CRM: the last day the reps worked ──────────────────────────

const dayHead = (day: string, today: string): FinoText => {
  const name = dayText(day, today);
  return daysBetween(day, today) === 1 ? t(`Yesterday, ${name.en}`, `امبارح، ${name.ar}`) : name;
};

export type RepDay = FinoVisits & {
  area: string | null;
  /** Minutes of the Cairo day; past midnight goes on from 1,440. Null when no visit of the day has a time. */
  first: number | null;
  hrId: string | null;
  last: number | null;
  name: FinoText;
  with: FinoText[];
};

const silentText = (count: number): FinoText =>
  count ? t(` ${countEn(count, "rep has", "reps have")} nothing recorded that day, and I do not know why.`, ` ${countAr(count, "مندوب واحد ملوش", "مندوبين ملهمش", "مندوبين ملهمش", "مندوب ملهمش")} حاجة متسجلة في اليوم ده، ومعرفش السبب.`) : EMPTY;

/** Every rep and what they recorded on the day. */
export function repVisitsAnswer(input: { day: string; href: string; reps: RepDay[]; today: string }): FinoAnswer {
  const reps = [...input.reps].sort((a, b) => busiest(a, b) || a.name.en.localeCompare(b.name.en));
  const sum = reps.reduce<FinoVisits>((total, row) => ({ am: total.am + row.am, pharmacies: total.pharmacies + row.pharmacies, pm: total.pm + row.pm }), { am: 0, pharmacies: 0, pm: 0 });
  const silent = silentText(reps.filter((row) => !anyVisit(row)).length);
  const day = dayHead(input.day, input.today);
  return buildAnswer({
    actions: [openPage("Visits Report", input.href)],
    after: anyVisit(sum) ? tell("Press any rep, {n}.", "{اضغط|اضغطي} على أي مندوب يا {n}.", "smile") : tell("It was quiet, {n}.", "كان يوم هادي يا {n}.", "smile"),
    cols: reps.length ? [REP, AREA, AM, PM, PHARMACIES] : [],
    head: !reps.length ? t("There is no rep on your line yet.", "لسه مفيش مندوبين في اللاين بتاعك.") : anyVisit(sum) ? t(`${day.en}: ${visitsText(sum).en}.`, `${day.ar}: ${visitsText(sum).ar}.`) : t(`${day.en}: no visit is recorded.`, `${day.ar}: مفيش زيارات متسجلة.`),
    line: t(`The three are counted apart.${silent.en}${anyVisit(sum) ? " Press a rep for the customers and what was written." : ""}`, `التلاتة محسوبين لوحدهم.${silent.ar}${anyVisit(sum) ? " {اضغط|اضغطي} على المندوب وأنا أقول لك العملاء واللي اتكتب." : ""}`),
    next: ["vcust", "vact", "tcov"],
    num: [2, 3, 4],
    rows: reps.map((row) => [pressMore(row.name, "vlist", anyVisit(row) && row.hrId ? `${input.day}:${row.hrId}` : null), orDash(row.area), figure(row.am), figure(row.pm), figure(row.pharmacies)]),
    show: "wr",
    source: from("Visits Report"),
  });
}

export type ReportVisit = { brick: string | null; customer: string; list: VisitList | null; said: string | null; time: string | null; uncounted: "history" | "rejected" | "waiting" | null; with: string | null };
const UNCOUNTED: Record<NonNullable<ReportVisit["uncounted"]>, FinoText> = { history: t("from the old system", "من السيستم القديم"), rejected: t("rejected, not counted", "مرفوضة، مش محسوبة"), waiting: t("waiting for approval, not counted", "مستنية موافقة، مش محسوبة") };

/** One rep's day, customer by customer, in the order the day went. */
export function repDayVisitsAnswer(input: { day: string; href: string; rep: FinoText; today: string; visits: ReportVisit[] }): FinoAnswer {
  const counts = visitsText(countLists(input.visits.filter((visit) => !visit.uncounted)));
  const day = dayHead(input.day, input.today);
  const list = (visit: ReportVisit): FinoText => {
    const name = listText(visit.list);
    const note = visit.uncounted && UNCOUNTED[visit.uncounted];
    return note ? t(`${name.en}, ${note.en}`, `${name.ar}، ${note.ar}`) : name;
  };
  return buildAnswer({
    actions: [openPage("Visits Report", input.href)],
    cols: input.visits.length ? [t("Time", "الساعة"), CUSTOMER, LIST, WITH, SAID] : [],
    head: input.visits.length ? t(`${input.rep.en}: ${counts.en}.`, `${input.rep.ar}: ${counts.ar}.`) : t(`${input.rep.en}: no visit is recorded that day.`, `${input.rep.ar}: مفيش زيارات متسجلة في اليوم ده.`),
    line: t(`${day.en}, in the order of the day.`, `${day.ar}، بترتيب اليوم.`),
    next: ["vlist", "vact", "vcust"],
    rows: input.visits.map((visit) => [orDash(visit.time), visit.brick ? same(`${visit.customer} · ${visit.brick}`) : same(visit.customer), list(visit), orDash(visit.with), orDash(visit.said)]),
    show: "wr",
    source: from("Visits Report"),
  });
}

const clock = (minute: number | null): FinoText => (minute === null ? DASH : clockText(minute));

/** Every rep's field day by the clock: the first visit, the last one, and who went along. */
export function repClockAnswer(input: { day: string; href: string; reps: RepDay[]; today: string }): FinoAnswer {
  const out = input.reps.filter(anyVisit).sort((a, b) => (a.first ?? 9999) - (b.first ?? 9999) || a.name.en.localeCompare(b.name.en));
  const day = dayHead(input.day, input.today);
  const early = out[0];
  const late = [...out].filter((row) => row.last !== null).sort((a, b) => b.last! - a.last!)[0];
  const silent = silentText(input.reps.length - out.length);
  return buildAnswer({
    actions: [openPage("Field Activity", input.href)],
    after: out.length ? tell("Press a rep for the last week, {n}.", "{اضغط|اضغطي} على أي مندوب، أقول لك آخر أسبوع يا {n}.", "smile") : tell("It was quiet, {n}.", "كان يوم هادي يا {n}.", "smile"),
    cols: out.length ? [REP, AREA, t("First visit", "أول زيارة"), t("Last visit", "آخر زيارة"), WITH] : [],
    head: out.length ? t(`${day.en}: ${countEn(out.length, "rep")} in the field.`, `${day.ar}: ${repsAr(out.length)} في الفيلد.`) : t(`${day.en}: no visit is recorded.`, `${day.ar}: مفيش زيارات متسجلة.`),
    line: t(
      `${early?.first != null ? `${early.name.en} saved the first visit, at ${clockText(early.first).en}.` : ""}${late ? ` ${late.name.en} saved the last, at ${clock(late.last).en}.` : ""}${silent.en}`.trim(),
      `${early?.first != null ? `أول زيارة اتسجلت من ${early.name.ar}، ${clockText(early.first).ar}.` : ""}${late ? ` وآخر واحدة من ${late.name.ar}، ${clock(late.last).ar}.` : ""}${silent.ar}`.trim(),
    ),
    next: ["vlist", "vcust", "vwho"],
    rows: out.map((row) => [pressMore(row.name, "vact", row.hrId), orDash(row.area), clock(row.first), clock(row.last), namesText(row.with)]),
    show: "wr",
    source: from("Field Activity"),
  });
}

export type FieldDay = FinoVisits & { day: string; first: number | null; kind: "empty" | "field" | "leave" | "off" | "office"; last: number | null; with: FinoText[] };

/** One rep's last days, each in a line. A leave is said as leave, never its type. */
export function repWeekAnswer(input: { area: string | null; days: FieldDay[]; href: string; rep: FinoText; today: string }): FinoAnswer {
  const days = input.days.filter((day) => day.kind !== "off").sort((a, b) => b.day.localeCompare(a.day));
  const field = days.filter((day) => day.kind === "field");
  const other: Record<Exclude<FieldDay["kind"], "field" | "off">, FinoText> = { empty: t("Nothing recorded", "مفيش حاجة متسجلة"), leave: t("On leave", "إجازة"), office: t("Office", "المكتب") };
  return buildAnswer({
    actions: [openPage("Field Activity", input.href)],
    cols: days.length ? [DAY, t("Visits", "زيارات"), t("From and to", "من وإلى"), WITH] : [],
    head: field.length ? t(`${input.rep.en}: ${countEn(field.length, "field day")} in the last week.`, `${input.rep.ar}: ${countAr(field.length, "يوم فيلد واحد", "يومين فيلد", "أيام فيلد", "يوم فيلد")} في آخر أسبوع.`) : t(`${input.rep.en}: no field day in the last week.`, `${input.rep.ar}: مفيش يوم فيلد في آخر أسبوع.`),
    line: input.area ? t(`${input.area}. The clock is the first and the last saved visit.`, `${input.area}. الوقت هو أول وآخر زيارة متسجلة.`) : t("The clock is the first and the last saved visit.", "الوقت هو أول وآخر زيارة متسجلة."),
    next: ["vact", "vlist", "tcov"],
    rows: days.map((day): Cell[] => {
      if (day.kind !== "field") return [dayText(day.day, input.today), other[day.kind as keyof typeof other], DASH, DASH];
      return [dayText(day.day, input.today), visitsCell(day), day.first === null ? DASH : t(`${clock(day.first).en} to ${clock(day.last).en}`, `${clock(day.first).ar} إلى ${clock(day.last).ar}`), namesText(day.with)];
    }),
    show: "wr",
    source: from("Field Activity"),
  });
}

export type SeenCustomer = { code: string | null; list: VisitList; name: string; reps: FinoText[]; said: string | null; speciality: string | null };

export function classASeenAnswer(input: { all: FinoVisits; customers: SeenCustomer[]; day: string; href: string; today: string }): FinoAnswer {
  const rows = [...input.customers].sort((a, b) => a.list.localeCompare(b.list) || Number(!a.said) - Number(!b.said) || a.name.localeCompare(b.name));
  const of = (list: VisitList) => rows.filter((row) => row.list === list).length;
  const day = dayHead(input.day, input.today);
  return buildAnswer({
    actions: [openPage("CRM", input.href)],
    after: rows.length ? tell("Press a customer for the whole history, {n}.", "{اضغط|اضغطي} على العميل، أقول لك تاريخه كله يا {n}.", "smile") : tell("It was quiet, {n}.", "كان يوم هادي يا {n}.", "smile"),
    cols: rows.length ? [CUSTOMER, LIST, REP, SAID] : [],
    head: rows.length ? t(`${day.en}: ${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers of class A were seen.`, `${day.ar}: ${figure(of("AM"))} AM و${figure(of("PM"))} PM كلاس A اتزاروا.`) : t(`${day.en}: no class A customer was seen.`, `${day.ar}: مفيش عميل كلاس A اتزار.`),
    line: t(`All the classes that day: ${visitsText(input.all).en}.${rows.length ? " Press a customer to see who visited in the last 90 days." : ""}`, `كل الكلاسات في اليوم ده: ${visitsText(input.all).ar}.${rows.length ? " {اضغط|اضغطي} على العميل وأنا أقول لك مين زاره في آخر 90 يوم." : ""}`),
    next: ["vlist", "said", "tcov"],
    rows: rows.map((row) => [pressMore(same(row.name), "vcust", row.code), row.speciality ? same(`${row.list} · ${row.speciality}`) : listText(row.list), namesText(row.reps), orDash(row.said)]),
    show: "pin",
    source: from("CRM"),
  });
}

export function customerHistoryAnswer(input: { days: number; href: string; more: boolean; name: string; today: string; visits: Array<{ day: string; rep: FinoText; said: string | null; with: FinoText[] }> }): FinoAnswer {
  const visits = [...input.visits].sort((a, b) => b.day.localeCompare(a.day));
  const reps = new Set(visits.map((visit) => visit.rep.en)).size;
  return buildAnswer({
    actions: [openPage("CRM", input.href)],
    cols: [DAY, REP, WITH, SAID],
    head: t(`${input.name}: ${countEn(visits.length, "visit")} in the last ${figure(input.days)} days.`, `${input.name}: ${countAr(visits.length, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")} في آخر ${figure(input.days)} يوم.`),
    line: t(`By ${countEn(reps, "rep")}. The newest is first.${input.more ? " There are older ones on the page." : ""}`, `من ${repsAr(reps)}. الأحدث مكتوب الأول.${input.more ? " وفيه أقدم منهم في الصفحة." : ""}`),
    next: ["vcust", "vlist", "said"],
    rows: visits.map((visit) => [dayText(visit.day, input.today), visit.rep, namesText(visit.with), orDash(visit.said)]),
    show: "med",
    source: from("CRM"),
  });
}

// ── Younis ──────────────────────────────────────────────────────────────────────────────────────

export function younisAnswer(input: { href: string; reps: Array<{ area: string | null; line: string | null; name: FinoText; region: string | null; seat: string }>; today: string }): FinoAnswer {
  const reps = [...input.reps].sort((a, b) => (a.line ?? "").localeCompare(b.line ?? "") || (a.region ?? "").localeCompare(b.region ?? "") || a.name.en.localeCompare(b.name.en));
  const month = monthText(input.today.slice(0, 7), input.today);
  return buildAnswer({
    actions: [openPage("Younis", input.href)],
    after: reps.length ? tell("Press a rep and I read the sheet, {n}.", "{اضغط|اضغطي} على أي مندوب وأنا أقرا لك الشيت يا {n}.", "smile") : tell("Soon, {n}.", "قريب يا {n}.", "smile"),
    cols: reps.length ? [REP, AREA, REGION, LINE] : [],
    head: t("Younis is one rep's month on one sheet.", "يونس هو شهر مندوب واحد في شيت واحد."),
    line: reps.length
      ? t(`Every validated doctor against every day: the visits, the class and the days between. You can open ${countEn(reps.length, "rep")}. Press one for ${month.en}.`, `كل دكتور متفلديت قدام كل يوم: الزيارات والكلاس والأيام اللي بينهم. {تقدر تفتح|تقدري تفتحي} ${repsAr(reps.length)}. {اضغط|اضغطي} على واحد وأنا أقول لك ${month.ar}.`)
      : t("There is no rep on your list yet.", "لسه مفيش مندوبين عندك."),
    next: ["tfreq", "tcov", "vlist"],
    rows: reps.map((rep) => [pressMore(rep.name, "vyou", rep.seat), orDash(rep.area), orDash(rep.region), orDash(rep.line)]),
    show: "wr",
    source: from("Younis"),
  });
}

export type YounisDoctor = { brick: string | null; days: string[]; grade: string | null; list: "AM" | "PM"; name: string; target: number | null; visits: number };
type YounisSide = { coverage: number | null; doctors: number };

export function younisRepAnswer(input: { am: YounisSide; doctors: YounisDoctor[]; href: string; month: string; pm: YounisSide; rep: FinoText; territory: string; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const left = (row: YounisDoctor) => (row.visits === 0 ? 0 : row.target !== null && row.visits < row.target ? 1 : 2);
  const rows = [...input.doctors].sort((a, b) => left(a) - left(b) || (a.grade ?? "~").localeCompare(b.grade ?? "~") || a.name.localeCompare(b.name));
  const unseen = (list: "AM" | "PM") => rows.filter((row) => row.list === list && row.visits === 0).length;
  const short = (list: "AM" | "PM") => rows.filter((row) => row.list === list && left(row) === 1).length;
  const side = (name: string, value: YounisSide) => (value.coverage === null ? t(`no ${name} customers`, `مفيش عملاء ${name}`) : t(`${name} coverage ${figure(value.coverage)}%`, `كافريدج ${name} ${figure(value.coverage)}%`));
  return buildAnswer({
    actions: [openPage("Younis", input.href)],
    after: tell("Those not seen yet are first, {n}.", "اللي لسه متزاروش مكتوبين الأول يا {n}.", "smile"),
    cols: rows.length ? [CUSTOMER, t("List and class", "اللستة والكلاس"), t("Brick", "البريك"), t("Visits", "زيارات"), t("Days of the month", "أيام الشهر")] : [],
    head: t(`${input.rep.en}, ${month.en}: ${side("PM", input.pm).en}, ${side("AM", input.am).en}.`, `${input.rep.ar}، ${month.ar}: ${side("PM", input.pm).ar}، ${side("AM", input.am).ar}.`),
    line: t(
      `${input.territory}. Not seen yet: ${figure(unseen("PM"))} PM and ${figure(unseen("AM"))} AM. Seen, and still short of their class: ${figure(short("PM"))} PM and ${figure(short("AM"))} AM.`,
      `${input.territory}. لسه متزاروش: ${figure(unseen("PM"))} PM و${figure(unseen("AM"))} AM. اتزاروا ولسه ناقصهم على الكلاس: ${figure(short("PM"))} PM و${figure(short("AM"))} AM.`,
    ),
    next: ["vyou", "tfreq", "vlist"],
    rows: rows.map((row) => {
      const days = [...new Set(row.days)].sort().map((day) => String(Number(day.slice(8, 10))));
      return [same(row.name), row.grade ? t(`${row.list}, class ${row.grade}`, `${row.list}، كلاس ${row.grade}`) : same(row.list), orDash(row.brick), row.target === null ? figure(row.visits) : t(`${figure(row.visits)} of ${figure(row.target)}`, `${figure(row.visits)} من ${figure(row.target)}`), joined(days)];
    }),
    show: "wr",
    source: from("Younis"),
  });
}

// ── the Planning Calendar and the old plans ─────────────────────────────────────────────────────

export type CalendarPerson = { hrId: string; job: FinoText; name: FinoText; next: number; now: number; with: FinoText[] };

export function calendarAnswer(input: { href: string; more: boolean; people: CalendarPerson[]; today: string; weekEnd: string; weekStart: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => b.now - a.now || b.next - a.next || a.name.en.localeCompare(b.name.en));
  const now = people.filter((row) => row.now > 0).length;
  const next = people.filter((row) => row.next > 0).length;
  const span = spanText(input.weekStart, input.weekEnd, input.today);
  return buildAnswer({
    actions: [openPage("Planning Calendar", input.href)],
    after: people.length ? tell("Press a name, {n}.", "{اضغط|اضغطي} على أي اسم يا {n}.", "smile") : LATER,
    cols: people.length ? [t("Person", "الاسم"), JOB, t("Days this week", "أيام الأسبوع ده"), t("Days next week", "أيام الأسبوع الجاي"), t("With whom", "مع مين")] : [],
    head: now ? t(`${countEn(now, "person has", "people have")} days planned this week.`, `${countAr(now, "واحد مخطط", "اتنين مخططين", "أشخاص مخططين", "شخص مخططين")} أيام الأسبوع ده.`) : t("No plan is on your calendar for this week yet.", "لسه مفيش خطط على الكالندر بتاعك الأسبوع ده."),
    line: t(
      `${span.en}. ${next ? `${countEn(next, "person has", "people have")} the next week on it already.` : "The next week is not on it yet."} Only plans that were sent, and no office days.${input.more ? " The month is long and I could not read all of it." : ""}${people.length ? pressRep.en : ""}`,
      `${span.ar}. ${next ? `${countAr(next, "واحد حاطط", "اتنين حاطين", "أشخاص حاطين", "شخص حاطين")} الأسبوع الجاي كمان.` : "الأسبوع الجاي لسه مش عليه."} الخطط اللي اتبعتت بس، ومن غير أيام المكتب.${input.more ? " الشهر طويل ومقدرتش أقراه كله." : ""}${people.length ? pressRep.ar : ""}`,
    ),
    next: ["vplan", "vwho", "vgap"],
    num: [2, 3],
    rows: people.map((row) => [pressMore(row.name, "vcal", row.hrId), row.job, figure(row.now), figure(row.next), namesText(row.with)]),
    show: "hol",
    source: from("Planning Calendar"),
  });
}

const OLD_STATUS_AR: Record<string, string> = {
  cancelled: "اتلغت", ceo_approved: "الرئيس التنفيذي وافق", ceo_rejected: "الرئيس التنفيذي رفض", ceo_returned: "رجعت من الرئيس التنفيذي", draft: "مسودة، مااتبعتتش", final_approved: "متوافق عليها", hr_acknowledged: "متوافق عليها والـ HR استلمها",
  manager_approved: "المدير وافق", manager_rejected: "المدير رفض", manager_returned: "رجعت من المدير", submitted: "اتبعتت",
};
export type OldPlan = { days: number; end: string; id: string; start: string; status: string; statusLabel: string };
const oldStatus = (plan: Pick<OldPlan, "status" | "statusLabel">): FinoText => t(plan.statusLabel, OLD_STATUS_AR[plan.status] ?? plan.statusLabel);

export function oldPlansAnswer(input: { href: string; plans: OldPlan[]; today: string }): FinoAnswer {
  const plans = [...input.plans].sort((a, b) => b.start.localeCompare(a.start));
  const last = plans[0];
  return buildAnswer({
    actions: [openPage("Weekly / Monthly Plan", input.href)],
    after: last ? tell("Press a week, {n}.", "{اضغط|اضغطي} على أي أسبوع يا {n}.", "smile") : tell("Your new plans are in Phoenix CRM, {n}.", "خططك الجديدة في Phoenix CRM يا {n}.", "smile"),
    cols: last ? [t("Period", "الفترة"), t("Where it ended", "وقفت على إيه"), t("Days in it", "أيام فيها")] : [],
    head: last ? t(`You have ${countEn(plans.length, "old plan")} here.`, `عندك ${countAr(plans.length, "خطة قديمة واحدة", "خطتين قدام", "خطط قديمة", "خطة قديمة")} هنا.`) : t("You filed no plan on the old page.", "{مبعتش|مبعتيش} خطط على الصفحة القديمة."),
    line: last ? t(`The last one is ${spanText(last.start, last.end, input.today).en}. Plans are written in Phoenix CRM now, and these are to read only.`, `آخر واحدة ${spanText(last.start, last.end, input.today).ar}. الخطط دلوقتي بتتكتب في Phoenix CRM، ودي للقراية بس.`) : t("Plans are written in Phoenix CRM now.", "الخطط دلوقتي بتتكتب في Phoenix CRM."),
    next: ["vcal", "vday", "vmine"],
    num: [2],
    rows: plans.map((plan) => [pressMore(spanText(plan.start, plan.end, input.today), "vold", plan.days ? plan.id : null), oldStatus(plan), figure(plan.days)]),
    show: "hol",
    source: from("Weekly / Monthly Plan"),
  });
}

export function oldPlanAnswer(input: { href: string; items: Array<{ area: string | null; day: string; note: string | null; what: FinoText; with: string | null }>; plan: OldPlan; today: string }): FinoAnswer {
  const span = spanText(input.plan.start, input.plan.end, input.today);
  const status = oldStatus(input.plan);
  return buildAnswer({
    actions: [openPage("Weekly / Monthly Plan", input.href)],
    cols: [DAY, WHAT, WITH, AREA, t("Note", "ملاحظة")],
    head: t(`${span.en}: ${countEn(input.plan.days, "day")} planned.`, `${span.ar}: ${daysAr(input.plan.days)} في الخطة.`),
    line: t(`${status.en}.`, `${status.ar}.`),
    next: ["vold", "vcal", "vmine"],
    rows: [...input.items].sort((a, b) => a.day.localeCompare(b.day)).map((item) => [dayText(item.day, input.today), item.what, orDash(item.with), orDash(item.area), orDash(item.note)]),
    show: "hol",
    source: from("Weekly / Monthly Plan"),
  });
}
/** An old plan's activity by its own word ("Double Visit", "Office"). */
export const activityText = (label: string): FinoText => t(label, ACTIVITY_AR[label] ?? label);

// ── the Private Calendar's month ────────────────────────────────────────────────────────────────

const FINDING_AR: Record<string, string> = {
  "Absence risk": "احتمال غياب",
  "Attendance during vacation": "بصمة في يوم إجازة",
  "Late arrival": "وصول متأخر",
  "No Activity Recorded": "مفيش حاجة متسجلة",
  "Planned, but nothing recorded": "كان فيه خطة ومفيش حاجة اتسجلت",
  "Short day": "يوم أقصر من المطلوب",
  "Single punch": "بصمة واحدة بس",
};
const NOTHING = "No Activity Recorded";

/** The page's own marks on the month. A source that could not be read is named, so an empty list is never an "all good". */
export function monthDaysAnswer(input: { findings: Array<{ day: string; title: string }>; href: string; month: string; today: string; unread: FinoText[] }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const days = [...new Set(input.findings.map((row) => row.day))].sort((a, b) => b.localeCompare(a));
  const empty = days.filter((day) => input.findings.some((row) => row.day === day && row.title === NOTHING));
  const others = days.length - empty.length;
  const missing = input.unread.length ? t(` I could not read ${input.unread.map((text) => text.en).join(" and ")}, so a day may look emptier than it was.`, ` مقدرتش أقرا ${input.unread.map((text) => text.ar).join(" و")}، فممكن يوم يبان فاضي وهو مش فاضي.`) : EMPTY;
  return buildAnswer({
    actions: [openPage("Private Calendar", input.href)],
    after: empty.length ? tell("A day is explained from the page, {n}.", "أي يوم بيتشرح من الصفحة يا {n}.", "care") : tell("Nothing is empty, {n}!", "مفيش يوم فاضي يا {n}!", "cheer"),
    cols: days.length ? [DAY, t("What the page marks", "الصفحة كاتبة إيه")] : [],
    head: empty.length
      ? t(`${countEn(empty.length, "day")} in ${month.en} ${empty.length === 1 ? "has" : "have"} nothing recorded for you.`, `${daysAr(empty.length)} في ${month.ar} ${empty.length === 1 ? "مفيهوش" : "مفيهمش"} حاجة متسجلة ليك.`)
      : t(`No day in ${month.en} is marked empty for you.`, `مفيش يوم في ${month.ar} مكتوب إنه فاضي عندك.`),
    line: t(`${others ? `${empty.length ? countEn(others, "other day has", "other days have") : countEn(others, "day has", "days have")} a mark on the fingerprint or the plan.` : "No other mark this month."}${missing.en}`, `${others ? `${empty.length ? countAr(others, "يوم تاني عليه", "يومين تانيين عليهم", "أيام تانية عليها", "يوم تاني عليهم") : countAr(others, "يوم واحد عليه", "يومين عليهم", "أيام عليها", "يوم عليهم")} علامة على البصمة أو الخطة.` : "مفيش علامات تانية الشهر ده."}${missing.ar}`),
    next: ["rec", "vmine", "vplan"],
    rows: days.map((day) => {
      const titles = [...new Set(input.findings.filter((row) => row.day === day).map((row) => row.title))];
      return [dayText(day, input.today), joined(titles, titles.map((title) => FINDING_AR[title] ?? title))];
    }),
    show: "wr",
    source: from("Private Calendar"),
  });
}
