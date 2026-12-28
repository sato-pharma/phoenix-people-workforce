/**
 * What Fino says to the HR seats about the people on record: the chart, their files, leavers, probation, devices,
 * requests to HR. Pure, like ../answers.ts.
 *
 * Never here: a pay figure, a number from an identity paper, an age, a phone, the words of a request or a conversation.
 */
import { AREA, buildAnswer, DASH, type Cell, EMPLOYEE, type FinoWho, from, JOB, LINE, MANAGER, openPage, person, t } from "../answers.ts";
import { pressMore } from "../marketing/press.ts";
import type { FinoAnswer, FinoFeeling, FinoText } from "../types.ts";
import { agreeAr, clockText, countAr, countEn, daysBetween, daysText, dayText, figure, percentText } from "../words.ts";

/** The longest table he draws. A longer list says how long it really is. */
export const SHOWN = 40;

const NOTHING = t("", "");
const WHAT = t("What", "إيه");
const VALUE = t("Answer", "الإجابة");
const LAST_DAY = t("Last working day", "آخر يوم شغل");
const STANDS = t("Where it stands", "واقف فين");
const JOINED = t("Joined", "اتعين");
const PEOPLE = t("People", "عدد الناس");
const MISSING = t("Missing", "الناقص");

const after = (en: string, ar: string, feel: FinoFeeling) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel });
const join = (parts: Array<FinoText | null>): FinoText => t(parts.map((part) => part?.en).filter(Boolean).join(" "), parts.map((part) => part?.ar).filter(Boolean).join(" "));
const listed = (items: FinoText[]): FinoText => t(items.map((item) => item.en).join(", "), items.map((item) => item.ar).join("، "));
const words = (text: string | null | undefined): Cell => text?.trim() || DASH;
const peopleEn = (count: number) => countEn(count, "person", "people");
const peopleAr = (count: number) => countAr(count, "شخص واحد", "شخصين", "أشخاص", "شخص");
/** People with their verb: one person takes his own form of it. */
const peopleWhoAr = (count: number, one: string, many: string) => `${peopleAr(count)} ${count === 1 ? one : many}`;
const cut = (total: number, sort: FinoText): FinoText => (total > SHOWN ? t(`The first ${SHOWN} of ${figure(total)} are here, ${sort.en}.`, `هنا أول ${SHOWN} من ${figure(total)}، ${sort.ar}.`) : NOTHING);
const day = (iso: string | null | undefined, today: string): FinoText => (iso ? dayText(iso, today) : t("Not written", "مش مكتوب"));
/** Days since a day, as people say it. */
const ago = (iso: string | null | undefined, today: string): FinoText => {
  if (!iso) return t("Not known", "مش معروف");
  const days = daysBetween(iso, today);
  return days <= 0 ? t("Today", "النهارده") : days === 1 ? t("Yesterday", "امبارح") : t(`${countEn(days, "day")} ago`, `من ${daysText(days).ar}`);
};
/** A row whose person's name opens the level below it. */
const pressName = (who: FinoWho, id: string, code: string | null | undefined): Cell => (code ? pressMore(who.name, id, code) : person(who));

// ── the Talent Acquisition seat's overview ──────────────────────────────────────────────────────

export type DeskItem = { days: number | null; detail: string; name: string };
export type DeskTask = { count: number; items: DeskItem[]; key: string };

const TASK: Record<string, { ar: (count: number) => string; en: (count: number) => string; one: FinoText }> = {
  "advance-interviews": { ar: (n) => countAr(n, "مقابلة واحدة واقفة", "مقابلتين واقفين", "مقابلات واقفة", "مقابلة واقفة"), en: (n) => countEn(n, "interview standing still", "interviews standing still"), one: t("Interview waiting for its next step", "مقابلة مستنية الخطوة الجاية") },
  "chase-offers": { ar: (n) => countAr(n, "عرض واحد مجاش رد عليه", "عرضين مجاش رد عليهم", "عروض مجاش رد عليها", "عرض مجاش رد عليه"), en: (n) => countEn(n, "offer with no answer", "offers with no answer"), one: t("Offer with no answer", "عرض مجاش رد عليه") },
  "close-filled-requisitions": { ar: (n) => countAr(n, "طلب توظيف واحد على مكان اتملى", "طلبين توظيف على أماكن اتملت", "طلبات توظيف على أماكن اتملت", "طلب توظيف على أماكن اتملت"), en: (n) => countEn(n, "request open on a filled seat", "requests open on a filled seat"), one: t("Request still open, seat filled", "طلب مفتوح والمكان اتملى") },
  "raise-requisitions": { ar: (n) => countAr(n, "مكان فاضي من غير طلب", "مكانين فاضيين من غير طلب", "أماكن فاضية من غير طلب", "مكان فاضي من غير طلب"), en: (n) => countEn(n, "empty seat with no request", "empty seats with no request"), one: t("Empty seat, no request raised", "مكان فاضي من غير طلب توظيف") },
  "screen-candidates": { ar: (n) => countAr(n, "CV واحد مستني فرز", "اتنين CV مستنيين فرز", "CVs مستنية فرز", "CV مستني فرز"), en: (n) => countEn(n, "CV to screen", "CVs to screen"), one: t("CV to screen", "CV مستني فرز") },
};

export function deskTodayAnswer(input: {
  href: string;
  interviews: Array<{ candidate: string; job: FinoText; start: number }>;
  joiners: Array<{ day: string; job: string; name: string }>;
  tasks: DeskTask[];
  today: string;
  unread: string[];
}): FinoAnswer {
  const tasks = input.tasks.filter((task) => task.count > 0);
  const waiting = tasks.reduce((sum, task) => sum + task.count, 0);
  const counts = tasks.map((task) => t(TASK[task.key]?.en(task.count) ?? figure(task.count), TASK[task.key]?.ar(task.count) ?? figure(task.count)));
  const short = tasks.some((task) => task.items.length < task.count);
  const interviews = input.interviews.length;
  const rows: Cell[][] = [
    ...input.interviews.map((row): Cell[] => [t("Interview today", "مقابلة النهارده"), row.candidate, row.job, clockText(row.start)]),
    ...tasks.flatMap((task) => task.items.map((item): Cell[] => [TASK[task.key]?.one ?? DASH, item.name, words(item.detail), item.days === null ? DASH : item.days === 0 ? t("Since today", "من النهارده") : t(`For ${countEn(item.days, "day")}`, `من ${daysText(item.days).ar}`)])),
    ...input.joiners.map((row): Cell[] => [t("Joins soon", "هينضم قريب"), row.name, words(row.job), dayText(row.day, input.today)]),
  ];
  return buildAnswer({
    actions: [openPage("Overview", input.href)],
    after: rows.length ? after("Today's interviews are first, {n}.", "مقابلات النهارده مكتوبة الأول يا {n}.", "smile") : undefined,
    cols: rows.length ? [WHAT, t("Who", "مين"), t("Job or place", "الوظيفة أو المكان"), t("When", "إمتى")] : [],
    head: waiting || interviews
      ? t(
          `${waiting ? `${countEn(waiting, "thing waits", "things wait")} on your hiring desk` : "Nothing waits on your hiring desk"}, and ${interviews ? countEn(interviews, "interview is", "interviews are") : "no interview is"} booked today.`,
          `${waiting ? `فيه ${countAr(waiting, "حاجة واحدة", "حاجتين", "حاجات", "حاجة")} مستنية في التوظيف` : "مفيش حاجة مستنية في التوظيف"}، و${interviews ? `فيه ${countAr(interviews, "مقابلة واحدة", "مقابلتين", "مقابلات", "مقابلة")}` : "مفيش مقابلات"} النهارده.`,
        )
      : input.unread.length
        ? t("I found nothing waiting in what I could read.", "ملقتش حاجة مستنية في اللي قدرت أقراه.")
        : t("Your hiring desk is clear today.", "مكتب التوظيف بتاعك فاضي النهارده."),
    line: join([
      counts.length ? t(`${listed(counts).en}.`, `${listed(counts).ar}.`) : NOTHING,
      short ? t("The longest waiting of each kind are here.", "هنا أقدم اللي مستني من كل نوع.") : NOTHING,
      input.joiners.length ? t(`${countEn(input.joiners.length, "person joins", "people join")} in the next days.`, `${peopleWhoAr(input.joiners.length, "هينضم", "هينضموا")} قريب.`) : NOTHING,
      input.unread.length ? t(`I could not read: ${input.unread.join(", ")}.`, `مقدرتش أقرا: ${input.unread.join("، ")}.`) : NOTHING,
    ]),
    next: ["iv", "scr", "offers"],
    rows,
    show: "wr",
    source: from("Overview"),
  });
}

// ── everybody who works here ────────────────────────────────────────────────────────────────────

export type DirectoryPerson = { area: string | null; joined: string | null; who: FinoWho };

export function directoryAnswer(input: { href: string; lines: Array<{ code: string; line: string | null; newest: DirectoryPerson | null; people: number }>; today: string; total: number }): FinoAnswer {
  const newest = input.lines.map((row) => row.newest).filter((one): one is DirectoryPerson => Boolean(one?.joined)).sort((a, b) => b.joined!.localeCompare(a.joined!))[0];
  return buildAnswer({
    actions: [openPage("Employees", input.href)],
    after: input.total ? after("Press a line and I name everybody in it, {n}.", "{دوس|دوسي} على اللاين أقول لك مين فيه بالاسم يا {n}.", "smile") : undefined,
    cols: input.total ? [LINE, PEOPLE, t("Newest in it", "أحدث واحد فيه"), JOINED] : [],
    head: input.total ? t(`${countEn(input.total, "person works", "people work")} here now.`, `بيشتغل معانا دلوقتي ${peopleAr(input.total)}.`) : t("The employee list has nobody working now.", "كشف الموظفين مفيهوش حد شغال دلوقتي."),
    line: newest ? t(`The newest is ${newest.who.name.en}, who joined on ${dayText(newest.joined, input.today).en}.`, `أحدث واحد ${newest.who.name.ar}، انضم ${dayText(newest.joined, input.today).ar}.`) : t("People who left are not counted.", "اللي ساب الشركة مش محسوب."),
    next: ["join", "echart", "gaps"],
    num: [1],
    rows: input.lines.map((row) => [pressMore(row.line ? t(row.line, row.line) : t("No line written", "من غير لاين"), "edir", row.code), figure(row.people), row.newest ? person(row.newest.who) : DASH, row.newest ? day(row.newest.joined, input.today) : DASH]),
    source: from("Employees"),
  });
}

export function lineOfPeopleAnswer(input: { href: string; line: string | null; people: DirectoryPerson[]; today: string }): FinoAnswer {
  const name = input.line ? t(input.line, input.line) : t("No line written", "من غير لاين");
  return buildAnswer({
    actions: [openPage("Employees", input.href)],
    cols: [EMPLOYEE, JOB, AREA, JOINED],
    head: t(`${name.en}: ${peopleEn(input.people.length)}.`, `${name.ar}: ${peopleAr(input.people.length)}.`),
    line: t("The newest are first.", "الأحدث مكتوب الأول."),
    next: ["edir", "echart"],
    rows: input.people.map((row) => [person(row.who), row.who.job, words(row.area), day(row.joined, input.today)]),
    source: from("Employees"),
  });
}

// ── the field force ─────────────────────────────────────────────────────────────────────────────

export function fieldTeamsAnswer(input: { href: string; managers: Array<{ code: string; line: string | null; people: number; who: FinoWho }>; total: number }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Employee 360", input.href)],
    after: input.managers.length ? after("Press a manager, then a rep, and you get the month's visits.", "{دوس|دوسي} على المدير وبعدين المندوب تطلع زيارات الشهر.", "smile") : undefined,
    cols: input.managers.length ? [MANAGER, JOB, LINE, PEOPLE] : [],
    head: input.total ? t(`Employee 360 shows you ${peopleEn(input.total)} of the field force, under ${countEn(input.managers.length, "manager")}.`, `Employee 360 فيه ${peopleAr(input.total)} من الفيلد، تحت ${countAr(input.managers.length, "مدير واحد", "مديرين", "مديرين", "مدير")}.`) : t("Employee 360 shows you nobody.", "Employee 360 مفيهوش حد يظهر لك."),
    line: input.total ? t("Every name opens the person's own page.", "كل اسم بيفتح صفحة صاحبه.") : t("The page lists the field force only.", "الصفحة فيها ناس الفيلد بس."),
    next: ["echart", "eready"],
    num: [3],
    rows: input.managers.map((row) => [pressMore(row.who.name, "eteam", row.code), row.who.job, words(row.line), figure(row.people)]),
    source: from("Employee 360"),
  });
}

export function managerTeamAnswer(input: { href: string; manager: FinoText; people: Array<{ area: string | null; code: string | null; line: string | null; who: FinoWho }> }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Employee 360", input.href)],
    cols: [EMPLOYEE, JOB, AREA, LINE],
    head: t(`${input.manager.en}: ${peopleEn(input.people.length)}.`, `${input.manager.ar}: ${peopleAr(input.people.length)}.`),
    line: input.people.some((row) => row.code) ? t("Press a rep for this month's visits.", "{دوس|دوسي} على المندوب تطلع زيارات الشهر ده.") : t("Press a name for the person's own page.", "{دوس|دوسي} على الاسم يفتح صفحة صاحبه."),
    next: ["eteam", "echart"],
    rows: input.people.map((row) => [pressName(row.who, "eteam", row.code), row.who.job, words(row.area), words(row.line)]),
    source: from("Employee 360"),
  });
}

export function repVisitsAnswer(input: { area: string | null; figures: { activeDays: number; am: number; customers: number; doubles: number; pharmacies: number; pm: number } | null; href: string; line: string | null; manager: FinoText | null; month: FinoText; who: FinoWho }): FinoAnswer {
  const { figures } = input;
  return buildAnswer({
    actions: [...(input.who.href ? [openPage(input.who.name.en, input.who.href)] : []), openPage("Employee 360", input.href)],
    cols: [WHAT, VALUE],
    head: figures
      ? t(`${input.who.name.en} in ${input.month.en}: ${figure(figures.am)} AM, ${figure(figures.pm)} PM and ${countEn(figures.pharmacies, "pharmacy visit")}.`, `${input.who.name.ar} في ${input.month.ar}: ${figure(figures.am)} AM و${figure(figures.pm)} PM و${figure(figures.pharmacies)} صيدليات.`)
      : t(`No visit of ${input.who.name.en} was read for ${input.month.en}.`, `مفيش زيارات متسجلة لـ ${input.who.name.ar} في ${input.month.ar}.`),
    line: t("AM, PM and pharmacies are three counts, never one.", "الـ AM والـ PM والصيدليات تلات أعداد لوحدهم."),
    next: ["eteam", "eready"],
    rows: [
      [JOB, input.who.job],
      [LINE, words(input.line)],
      [AREA, words(input.area)],
      [MANAGER, input.manager ?? DASH],
      ...(figures
        ? [
            [t("Days with visits", "أيام فيها زيارات"), figure(figures.activeDays)],
            [t("Different customers", "عملاء مختلفين"), figure(figures.customers)],
            [t("Double visits with a manager", "زيارات مزدوجة مع مدير"), figure(figures.doubles)],
          ]
        : []),
    ],
    source: from("Employee 360"),
  });
}

// ── performance record ──────────────────────────────────────────────────────────────────────────

export function recordSubjectsAnswer(input: { href: string; managers: Array<{ code: string; district: string | null; line: string | null; national: boolean; who: FinoWho }> }): FinoAnswer {
  const national = input.managers.filter((row) => row.national).length;
  const districts = input.managers.length - national;
  return buildAnswer({
    actions: [openPage("Performance Record", input.href)],
    after: input.managers.length ? after("Press a name and I tell you who they went out with.", "{دوس|دوسي} على الاسم أقول لك نزل مع مين.", "smile") : undefined,
    cols: input.managers.length ? [MANAGER, JOB, LINE, t("District", "المنطقة")] : [],
    head: input.managers.length ? t(`You can make a record for ${countEn(input.managers.length, "manager")}.`, `{تقدر|تقدري} {تطلع|تطلعي} سجل لـ ${countAr(input.managers.length, "مدير واحد", "مديرين", "مديرين", "مدير")}.`) : t("No manager can have a record now.", "مفيش مدير ينفع يتعمل له سجل دلوقتي."),
    line: input.managers.length
      ? t(`${countEn(districts, "district manager")} and ${countEn(national, "national sales manager")}. You choose the period on the page, and it comes out as a PDF.`, `${countAr(districts, "مدير منطقة واحد", "مديرين مناطق", "مديرين مناطق", "مدير منطقة")} و${countAr(national, "مدير مبيعات قومي واحد", "مديرين مبيعات قوميين", "مديرين مبيعات قوميين", "مدير مبيعات قومي")}. الفترة بتتحدد في الصفحة، والسجل بينزل PDF.`)
      : t("Only district and national sales managers have one.", "السجل لمديرين المناطق ومديرين المبيعات القوميين بس."),
    next: ["eteam", "echart"],
    rows: input.managers.map((row) => [pressMore(row.who.name, "erec", row.code), row.who.job, words(row.line), words(row.district)]),
    source: from("Performance Record"),
  });
}

type Three = { am: number; pharmacies: number; pm: number };

/** Who a manager went out with, from the visits the record counts. Its sales and coverage take a minute to work out, so they stay on the page. */
export function recordOfManagerAnswer(input: { days: number; doubles: Three; from: string; href: string; own: Three; partners: Array<{ name: FinoText | null; split: Three }>; planKept: number | null; to: string; today: string; waiting: number; who: FinoWho }): FinoAnswer {
  const { doubles, own, partners, who } = input;
  const three = (row: Three) => t(`${figure(row.am)} AM, ${figure(row.pm)} PM and ${countEn(row.pharmacies, "pharmacy", "pharmacies")}`, `${figure(row.am)} AM و${figure(row.pm)} PM و${countAr(row.pharmacies, "صيدلية واحدة", "صيدليتين", "صيدليات", "صيدلية")}`);
  const [from_, to] = [dayText(input.from, input.today), dayText(input.to, input.today)];
  return buildAnswer({
    actions: [openPage("Performance Record", input.href)],
    cols: partners.length ? [t("Went out with", "نزل مع"), t("AM", "AM"), t("PM", "PM"), t("Pharmacies", "صيدليات")] : [],
    head: input.days
      ? t(`${who.name.en} was on double visits on ${countEn(input.days, "day")}: ${three(doubles).en}.`, `${who.name.ar} نزل زيارات مزدوجة في ${daysText(input.days).ar}: ${three(doubles).ar}.`)
      : t(`${who.name.en} has no double visit since ${from_.en}.`, `${who.name.ar} مالوش زيارات مزدوجة من ${from_.ar}.`),
    line: join([
      t(`From ${from_.en} to ${to.en}.`, `من ${from_.ar} لـ ${to.ar}.`),
      t(`Visits alone: ${three(own).en}.`, `زيارات من غير حد معاه: ${three(own).ar}.`),
      input.planKept === null ? NOTHING : t(`${percentText(input.planKept / 100)} of the plan was kept.`, `اتنفذ ${percentText(input.planKept / 100)} من الخطة.`),
      input.waiting ? t(`${countEn(input.waiting, "visit waits", "visits wait")} for the customer to be validated, so not counted.`, `و${countAr(input.waiting, "زيارة واحدة مستنية", "زيارتين مستنيين", "زيارات مستنية", "زيارة مستنية")} العميل يتراجع، فمش محسوبة.`) : NOTHING,
      t("The sales and the coverage are in the PDF on the page.", "المبيعات والكافريدج في الـ PDF اللي في الصفحة."),
    ]),
    next: ["erec", "eteam"],
    num: [1, 2, 3],
    rows: partners.map((row) => [row.name ?? t("Not matched to an employee", "مش معروف مين"), figure(row.split.am), figure(row.split.pm), figure(row.split.pharmacies)]),
    source: from("Performance Record"),
  });
}

// ── the chart ───────────────────────────────────────────────────────────────────────────────────

export type Seat = { area: string | null; job: FinoText; line: string | null; offerOut: boolean; who: FinoWho | null };
const EMPTY_SEAT = t("Empty seat", "مكان فاضي");
const seatName = (seat: Seat): FinoText => seat.who?.name ?? (seat.area ? t(`Empty seat, ${seat.area}`, `مكان فاضي، ${seat.area}`) : EMPTY_SEAT);
const seatsAr = (count: number) => !count ? "مفيش أماكن فاضية" : countAr(count, "مكان واحد فاضي", "مكانين فاضيين", "أماكن فاضية", "مكان فاضي");

export function wholeChartAnswer(input: { empty: number; href: string; managers: Array<{ code: string; empty: number; people: number; seat: Seat }>; people: number }): FinoAnswer {
  const worst = [...input.managers].sort((a, b) => b.empty - a.empty)[0];
  return buildAnswer({
    actions: [openPage("Organogram", input.href)],
    after: input.managers.length ? after("Press a manager to see the team, the empty seats too.", "{دوس|دوسي} على المدير يطلع لك فريقه، والأماكن الفاضية كمان.", "smile") : undefined,
    cols: input.managers.length ? [MANAGER, JOB, PEOPLE, t("Empty seats", "أماكن فاضية")] : [],
    head: input.people
      ? t(`${countEn(input.people, "person is", "people are")} on the chart, and ${input.empty ? countEn(input.empty, "seat is", "seats are") : "no seat is"} empty.`, `في الهيكل ${peopleAr(input.people)}، و${seatsAr(input.empty)}.`)
      : t("The chart has nobody on it.", "الهيكل مفيهوش حد."),
    line: worst?.empty ? t(`Most empty seats: under ${seatName(worst.seat).en}, ${figure(worst.empty)}.`, `أكتر أماكن فاضية تحت ${seatName(worst.seat).ar}: ${figure(worst.empty)}.`) : t("Every manager, with the seats right under them.", "كل مدير، والأماكن اللي تحته على طول."),
    next: ["vacc", "eteam"],
    num: [2, 3],
    rows: input.managers.map((row) => [pressMore(seatName(row.seat), "echart", row.code), row.seat.job, figure(row.people), figure(row.empty)]),
    source: from("Organogram"),
  });
}

export function chartUnderAnswer(input: { above: FinoText | null; href: string; manager: Seat; team: Array<Seat & { code: string | null }> }): FinoAnswer {
  const empty = input.team.filter((seat) => !seat.who).length;
  const people = input.team.length - empty;
  const name = seatName(input.manager);
  return buildAnswer({
    actions: [openPage("Organogram", input.href)],
    cols: [EMPLOYEE, JOB, AREA, LINE],
    head: t(`${name.en}: ${peopleEn(people)} right under, ${empty ? countEn(empty, "empty seat") : "no empty seat"}.`, `${name.ar}: ${peopleAr(people)} تحته على طول، و${seatsAr(empty)}.`),
    line: join([
      input.above ? t(`Above them: ${input.above.en}.`, `واللي فوقه: ${input.above.ar}.`) : NOTHING,
      input.team.some((seat) => seat.code) ? t("Press a manager to go one level down.", "{دوس|دوسي} على مدير تنزل مستوى تحته.") : t("This is the last level.", "ده آخر مستوى."),
    ]),
    next: ["echart", "vacc"],
    rows: input.team.map((seat) => [
      seat.code ? pressMore(seat.who?.name ?? EMPTY_SEAT, "echart", seat.code) : seat.who ? person(seat.who) : seat.offerOut ? t("Empty seat, an offer is out", "مكان فاضي وفيه عرض اتبعت") : EMPTY_SEAT,
      seat.job,
      words(seat.area),
      words(seat.line),
    ]),
    source: from("Organogram"),
  });
}

// ── territory management ────────────────────────────────────────────────────────────────────────

/** `home`: the brick with the shortest way to the rest, as the page works it out; null when the map has no place for them. */
export type VacantArea = { area: string; code: string; home: { averageKm: number; brick: string } | null; line: string; offerOut: boolean };

export function whereToLiveAnswer(input: { areas: VacantArea[]; href: string; withoutArea: number }): FinoAnswer {
  const areas = [...input.areas].sort((a, b) => Number(a.offerOut) - Number(b.offerOut) || a.area.localeCompare(b.area));
  const offers = areas.filter((row) => row.offerOut).length;
  return buildAnswer({
    actions: [openPage("Territory Management", input.href)],
    after: areas.length ? after("Press an area for the other good places in it.", "{دوس|دوسي} على المنطقة تطلع باقي الأماكن المناسبة فيها.", "smile") : undefined,
    cols: areas.length ? [t("Vacant area", "المنطقة الفاضية"), LINE, t("Best place to live", "أحسن مكان للسكن"), t("Average way to a brick", "متوسط المشوار للبريك")] : [],
    head: areas.length ? t(`${countEn(areas.length, "field seat is", "field seats are")} vacant, and this is where a rep should live for each.`, `فيه ${countAr(areas.length, "مكان واحد فاضي", "مكانين فاضيين", "أماكن فاضية", "مكان فاضي")} في الفيلد، وده أحسن سكن للمندوب في كل منطقة.`) : t("No area is vacant.", "مفيش منطقة فاضية."),
    line: join([
      areas.length ? t("The best place is the brick closest to all the others of the area.", "أحسن مكان هو البريك الأقرب لباقي بريكات المنطقة.") : NOTHING,
      offers ? t(`${countEn(offers, "seat has", "seats have")} an offer out already, and ${offers === 1 ? "is" : "are"} last.`, `${countAr(offers, "مكان واحد اتبعت له عرض", "مكانين اتبعت لهم عروض", "أماكن اتبعت لها عروض", "مكان اتبعت له عرض")} ومكتوبين في الآخر.`) : NOTHING,
      input.withoutArea ? t(`${countEn(input.withoutArea, "more open seat has", "more open seats have")} no area, so no place to work out.`, `وفيه ${countAr(input.withoutArea, "مكان واحد", "مكانين", "أماكن", "مكان")} من غير منطقة، فمفيش سكن يتحسب.`) : NOTHING,
    ]),
    next: ["vacc", "echart"],
    num: [3],
    rows: areas.map((row) => [pressMore(t(row.area, row.area), "eterr", row.code), row.line, row.home ? row.home.brick : t("Not on the map yet", "لسه مش على الخريطة"), row.home ? t(`${figure(Math.round(row.home.averageKm))} km`, `${figure(Math.round(row.home.averageKm))} كم`) : DASH]),
    source: from("Territory Management"),
  });
}

export function areaHomesAnswer(input: { area: string; bricks: number; href: string; line: string; manager: string | null; notOnMap: number; offerOut: boolean; options: Array<{ averageKm: number; brick: string; farthest: string; farthestKm: number }> }): FinoAnswer {
  const [best] = input.options;
  const km = (value: number) => t(`${figure(Math.round(value))} km`, `${figure(Math.round(value))} كم`);
  return buildAnswer({
    actions: [openPage("Territory Management", input.href)],
    cols: input.options.length ? [t("Live in", "يسكن في"), t("Average way", "متوسط المشوار"), t("Farthest brick", "أبعد بريك"), t("How far", "بعده")] : [],
    head: best ? t(`${input.area}, ${input.line}: best to live in ${best.brick}.`, `${input.area}، ${input.line}: الأحسن يسكن في ${best.brick}.`) : t(`${input.area}, ${input.line}: its bricks are not on the map yet.`, `${input.area}، ${input.line}: البريكات بتاعتها لسه مش على الخريطة.`),
    line: join([
      t(`${countEn(input.bricks, "brick")} in the area.`, `المنطقة فيها ${countAr(input.bricks, "بريك واحد", "بريكين", "بريكات", "بريك")}.`),
      input.notOnMap ? t(`${figure(input.notOnMap)} of them ${input.notOnMap === 1 ? "has" : "have"} no place on the map, so not counted.`, `${countAr(input.notOnMap, "بريك واحد منهم مالوش", "بريكين منهم مالهمش", "بريكات منهم مالهاش", "بريك منهم مالهمش")} مكان على الخريطة فمش محسوب.`) : NOTHING,
      input.manager ? t(`The rep will report to ${input.manager}.`, `المندوب هيبقى تحت ${input.manager}.`) : NOTHING,
      input.offerOut ? t("An offer is already out for this seat.", "فيه عرض اتبعت للمكان ده.") : NOTHING,
    ]),
    next: ["eterr", "vacc"],
    num: [1, 3],
    rows: input.options.map((row) => [row.brick, km(row.averageKm), row.farthest, km(row.farthestKm)]),
    source: from("Territory Management"),
  });
}

// ── medical insurance ───────────────────────────────────────────────────────────────────────────

const COVER: Array<[RegExp, FinoText]> = [
  [/^Joined after the policy/, t("Joined after the policy started", "انضم بعد ما البوليصة بدأت")],
  [/^Working when the policy/, t("Works here and is not on the policy", "شغال معانا ومش على البوليصة")],
  [/no Phoenix employee record/, t("On the policy, with no employee record", "على البوليصة ومالوش ملف موظف")],
  [/^Declined the offer/, t("Declined the offer and never started", "رفض العرض ومبدأش")],
  [/^Not an employee on/, t("Not an employee on the policy dates", "مكانش موظف في تواريخ البوليصة")],
  [/^Has left/, t("Has left", "ساب الشركة")],
  [/^Is leaving/, t("Is leaving", "ماشي قريب")],
  [/^Covered from before/, t("Covered from before the first day of work", "التغطية بدأت قبل أول يوم شغل")],
  [/^Family of /, t("Family of somebody whose cover ended", "من عيلة حد تغطيته خلصت")],
  [/^No date of birth/, t("No date of birth on file", "تاريخ الميلاد مش مكتوب")],
  [/^Aged /, t("Over the plan's age limit", "عدّى حد السن في الخطة")],
];
export type CoverChange = { from: string; kind: "add" | "remove" | "review"; missing: number; reason: string; who: FinoWho };
const CHANGE: Record<CoverChange["kind"], FinoText> = { add: t("Add", "يتضاف"), remove: t("Take off", "يتشال"), review: t("Check", "يتراجع") };

export function coverChangesAnswer(input: { changes: CoverChange[]; employees: number; family: number; href: string; keptOut: number; today: string }): FinoAnswer {
  const count = (kind: CoverChange["kind"]) => input.changes.filter((row) => row.kind === kind).length;
  const [add, remove, review] = [count("add"), count("remove"), count("review")];
  const short = input.changes.filter((row) => row.missing).length;
  const why = (row: CoverChange): FinoText => {
    const reason = COVER.find(([pattern]) => pattern.test(row.reason))?.[1] ?? t("See the page", "التفاصيل في الصفحة");
    return row.missing ? t(`${reason.en}. ${countEn(row.missing, "detail")} missing`, `${reason.ar}. ناقص ${countAr(row.missing, "بيان واحد", "بيانين", "بيانات", "بيان")}`) : reason;
  };
  const rank = { add: 0, remove: 1, review: 2 };
  const changes = [...input.changes].sort((a, b) => rank[a.kind] - rank[b.kind] || a.from.localeCompare(b.from));
  return buildAnswer({
    actions: [openPage("Medical Insurance", input.href)],
    after: changes.length ? after("Until a leaver is off, the cover goes on, {n}.", "طول ما اللي مشي متشالش، التغطية ماشية يا {n}.", "curious") : after("The policy matches the staff, {n}.", "البوليصة ماشية مع الموظفين يا {n}.", "proud"),
    cols: changes.length ? [t("Person", "الشخص"), t("To do", "المطلوب"), t("Why", "ليه"), t("From", "من يوم")] : [],
    head: changes.length
      ? t(`${countEn(add, "person", "people")} to add to the medical insurance, ${figure(remove)} to take off${review ? ` and ${figure(review)} to check` : ""}.`, `التأمين الطبي: ${figure(add)} يتضاف و${figure(remove)} يتشال${review ? ` و${figure(review)} يتراجع` : ""}.`)
      : t("Nobody waits to be added to the medical insurance or taken off.", "مفيش حد مستني يتضاف للتأمين الطبي أو يتشال."),
    line: join([
      t(`Covered now: ${countEn(input.employees, "employee")} and ${countEn(input.family, "family member")}.`, `متغطي دلوقتي: ${countAr(input.employees, "موظف واحد", "موظفين", "موظفين", "موظف")} و${countAr(input.family, "فرد واحد من العيلة", "اتنين من العيلة", "من العيلة", "من العيلة")}.`),
      input.keptOut ? t(`${countEn(input.keptOut, "person is", "people are")} kept as decided before.`, `و${peopleAr(input.keptOut)} قراره متسجل قبل كده.`) : NOTHING,
      short ? t(`${countEn(short, "person", "people")} cannot be sent yet: details are missing.`, `${peopleAr(short)} مينفعش يتبعت لسه: فيه بيانات ناقصة.`) : NOTHING,
    ]),
    next: ["gaps", "join", "enew"],
    rows: changes.map((row) => [person(row.who), CHANGE[row.kind], why(row), dayText(row.from, input.today)]),
    show: "med",
    source: from("Medical Insurance"),
  });
}

// ── leavers ─────────────────────────────────────────────────────────────────────────────────────

export type OpenThing = "close" | "decide" | "device" | "mailbox";
const OPEN: Record<OpenThing, FinoText> = {
  close: t("Close the resignation", "الاستقالة تتقفل"),
  decide: t("Decide on it", "قرار على الاستقالة"),
  device: t("A company device", "جهاز من الشركة"),
  mailbox: t("The mailbox", "الإيميل"),
};

export function openExitsAnswer(input: { exits: Array<{ lastDay: string | null; open: OpenThing[]; working: boolean; who: FinoWho }>; href: string; stoppedPay: number; today: string }): FinoAnswer {
  const exits = [...input.exits].sort((a, b) => Number(b.open.includes("decide")) - Number(a.open.includes("decide")) || Number(b.open.includes("close")) - Number(a.open.includes("close")) || (b.lastDay ?? "").localeCompare(a.lastDay ?? ""));
  const working = exits.filter((row) => row.working).length;
  const with_ = (thing: OpenThing) => exits.filter((row) => row.open.includes(thing)).length;
  const parts = [
    with_("decide") ? t(`${figure(with_("decide"))} to decide`, `${figure(with_("decide"))} مستني قرار`) : null,
    with_("close") ? t(`${figure(with_("close"))} to close`, `${figure(with_("close"))} مستني يتقفل`) : null,
    with_("device") ? t(`${figure(with_("device"))} with a device`, `${figure(with_("device"))} معاه جهاز`) : null,
    with_("mailbox") ? t(`${figure(with_("mailbox"))} with an open mailbox`, `${figure(with_("mailbox"))} إيميله مفتوح`) : null,
  ].filter((part): part is FinoText => part !== null);
  return buildAnswer({
    actions: [openPage("Resignations", input.href)],
    cols: exits.length ? [EMPLOYEE, JOB, LAST_DAY, t("Still open", "لسه مفتوح")] : [],
    head: exits.length ? t(`${countEn(exits.length, "exit has", "exits have")} something still open.`, `فيه ${countAr(exits.length, "استقالة واحدة", "استقالتين", "استقالات", "استقالة")} لسه فيها حاجة مفتوحة.`) : t("Every exit is closed.", "كل الاستقالات اتقفلت."),
    line: join([
      parts.length ? t(`${listed(parts).en}.`, `${listed(parts).ar}.`) : t("No device and no mailbox is left behind.", "مفيش جهاز ولا إيميل فاضل من حد."),
      working ? t(`${countEn(working, "of them still works", "of them still work")} here.`, `${countAr(working, "واحد منهم لسه شغال", "اتنين منهم لسه شغالين", "منهم لسه شغالين", "منهم لسه شغالين")} معانا.`) : NOTHING,
      input.stoppedPay ? t(`${countEn(input.stoppedPay, "name stopped", "names stopped")} appearing in payroll with no resignation written; they are on the page.`, `و${countAr(input.stoppedPay, "اسم واحد اختفى", "اسمين اختفوا", "أسماء اختفت", "اسم اختفى")} من المرتبات من غير استقالة مكتوبة، وموجودين في الصفحة.`) : NOTHING,
      cut(exits.length, t("the ones to decide first", "اللي محتاج قرار الأول")),
    ]),
    next: ["ebox", "holds", "join"],
    rows: exits.slice(0, SHOWN).map((row) => [person(row.who), row.who.job, day(row.lastDay, input.today), listed(row.open.map((thing) => OPEN[thing]))]),
    show: exits.length ? "wr" : undefined,
    source: from("Resignations"),
  });
}

export function retentionAnswer(input: {
  followUps: Array<{ due: string | null; late: boolean; who: FinoWho }>;
  href: string;
  /** Who left in the last year with no exit conversation written, the newest first. */
  noTalk: Array<{ lastDay: string; who: FinoWho }>;
  risks: Array<{ by: FinoText | null; day: string; who: FinoWho }>;
  talks: number;
  today: string;
}): FinoAnswer {
  const { followUps, noTalk, risks, today } = input;
  const late = followUps.filter((row) => row.late).length;
  const rows: Cell[][] = [
    ...[...followUps].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")).map((row): Cell[] => [person(row.who), row.who.job, row.late ? t("Follow-up, late", "متابعة متأخرة") : t("Follow-up", "متابعة"), row.due ? dayText(row.due, today) : t("No day set", "من غير ميعاد")]),
    ...risks.map((row): Cell[] => [person(row.who), row.who.job, t("High risk of leaving", "خطر كبير يمشي"), dayText(row.day, today)]),
    ...noTalk.map((row): Cell[] => [person(row.who), row.who.job, t("Left with no exit talk", "مشي من غير مقابلة خروج"), dayText(row.lastDay, today)]),
  ];
  return buildAnswer({
    actions: [openPage("Retention Register", input.href)],
    after: input.talks ? undefined : after("One talk before somebody leaves can change their mind, {n}.", "كلمة واحدة قبل ما حد يمشي ممكن تغير رأيه يا {n}.", "care"),
    cols: rows.length ? [EMPLOYEE, JOB, WHAT, t("Day", "اليوم")] : [],
    head: input.talks
      ? t(`${countEn(risks.length, "person is", "people are")} at high risk of leaving, and ${countEn(followUps.length, "follow-up is", "follow-ups are")} open.`, `${peopleWhoAr(risks.length, "عليه خطر كبير يمشي", "عليهم خطر كبير يمشوا")}، و${countAr(followUps.length, "متابعة واحدة مفتوحة", "متابعتين مفتوحين", "متابعات مفتوحة", "متابعة مفتوحة")}.`)
      : t("No stay or exit conversation was written in the last 12 months.", "مفيش أي مقابلة بقاء أو خروج مكتوبة في آخر 12 شهر."),
    line: join([
      late ? t(`${countEn(late, "follow-up is", "follow-ups are")} late.`, `${countAr(late, "متابعة واحدة متأخرة", "متابعتين متأخرين", "متابعات متأخرة", "متابعة متأخرة")}.`) : NOTHING,
      input.talks ? NOTHING : t("So I cannot say who may leave: the register is empty.", "فمقدرش أقول مين ممكن يمشي: السجل فاضي."),
      noTalk.length ? t(`${countEn(noTalk.length, "person", "people")} left in that time with no exit talk.`, `${peopleWhoAr(noTalk.length, "ساب", "سابوا")} في المدة دي من غير مقابلة خروج.`) : NOTHING,
      cut(rows.length, t("what is due first, then the newest leavers", "المطلوب الأول وبعده آخر اللي مشيوا")),
    ]),
    next: ["join", "eexit"],
    rows: rows.slice(0, SHOWN),
    source: from("Retention Register"),
  });
}

export function leaverMailboxesAnswer(input: { boxes: Array<{ appPasswords: boolean; lastDay: string | null; password: boolean; settled: boolean; who: FinoWho }>; closed: number; href: string; today: string }): FinoAnswer {
  const boxes = [...input.boxes].sort((a, b) => Number(a.password) - Number(b.password) || (a.lastDay ?? "9999").localeCompare(b.lastDay ?? "9999"));
  const open = boxes.filter((row) => !row.password).length;
  const left = (row: (typeof boxes)[number]): FinoText =>
    listed([
      ...(row.password ? [] : [t("change the password", "الباسورد يتغير")]),
      ...(row.appPasswords ? [] : [t("clear the app passwords", "باسوردات التطبيقات تتمسح")]),
      ...(row.settled ? [] : [t("decide what happens to it", "يتقرر مصيره")]),
    ]);
  return buildAnswer({
    actions: [openPage("Mailbox Revocation", input.href)],
    after: boxes.length ? after("An open mailbox is an open door, {n}.", "الإيميل المفتوح باب مفتوح يا {n}.", "curious") : after("Every door is shut, {n}.", "كل الأبواب مقفولة يا {n}.", "proud"),
    cols: boxes.length ? [EMPLOYEE, LAST_DAY, t("Can they still sign in?", "لسه يقدر يدخل؟"), t("Still to do", "المطلوب")] : [],
    head: boxes.length ? t(`${countEn(boxes.length, "mailbox of a leaver is", "mailboxes of leavers are")} not closed yet.`, `فيه ${countAr(boxes.length, "إيميل واحد", "إيميلين", "إيميلات", "إيميل")} لناس مشيوا ولسه متقفلتش.`) : t("Every leaver's mailbox is closed.", "إيميلات كل اللي مشيوا اتقفلت."),
    line: join([
      boxes.length ? (open ? t(`${countEn(open, "of them still has", "of them still have")} the old password.`, `${countAr(open, "واحد منهم", "اتنين منهم", "منهم", "منهم")} لسه بالباسورد القديم.`) : t("The password of each was changed.", "الباسورد اتغير في كلهم.")) : NOTHING,
      !input.closed ? NOTHING : t(`${countEn(input.closed, "is", "are")} closed already.`, `واتقفل قبل كده ${countAr(input.closed, "إيميل واحد", "إيميلين", "إيميلات", "إيميل")}.`),
      cut(boxes.length, t("the oldest first", "الأقدم الأول")),
    ]),
    next: ["eexit", "enew", "holds"],
    rows: boxes.slice(0, SHOWN).map((row) => [person(row.who), day(row.lastDay, input.today), !row.password ? t("Yes", "أيوه") : row.appPasswords ? t("No", "لأ") : t("From a phone app, maybe", "ممكن من تطبيق على الموبايل"), left(row).en ? left(row) : t("Close it on the page", "يتقفل من الصفحة")]),
    show: boxes.length ? "wr" : undefined,
    source: from("Mailbox Revocation"),
  });
}

// ── the new people ──────────────────────────────────────────────────────────────────────────────

export type NewBox = { address: boolean; joined: string | null; left: boolean; login: boolean; who: FinoWho };

export function newMailboxesAnswer(input: { boxes: NewBox[]; href: string; today: string }): FinoAnswer {
  const here = input.boxes.filter((row) => !row.left).sort((a, b) => (b.joined ?? "").localeCompare(a.joined ?? ""));
  const gone = input.boxes.filter((row) => row.left);
  const boxes = [...here, ...gone];
  const noAddress = here.filter((row) => !row.address).length;
  const why = (row: NewBox): FinoText =>
    row.left
      ? t("Left: take them off the list", "ساب الشركة: يتشال من القايمة")
      : !row.address
        ? t("No work email written yet", "إيميل الشغل لسه مش مكتوب")
        : !row.login
          ? t("No Phoenix account yet", "لسه مالوش حساب على Phoenix")
          : t("The mailbox is not connected to Phoenix", "الإيميل لسه مش متوصل بـ Phoenix");
  return buildAnswer({
    actions: [openPage("New Hire Mailboxes", input.href)],
    cols: boxes.length ? [EMPLOYEE, JOB, JOINED, t("Why it waits", "واقف ليه")] : [],
    head: here.length ? t(`${countEn(here.length, "person here waits", "people here wait")} for a mailbox that works.`, `${peopleAr(here.length)} معانا لسه مستنيين إيميل شغال.`) : t("Nobody who works here waits for a mailbox.", "مفيش حد شغال معانا مستني إيميل."),
    line: join([
      noAddress ? t(`${countEn(noAddress, "of them has", "of them have")} no work email written.`, `${countAr(noAddress, "واحد منهم مالوش", "اتنين منهم مالهمش", "منهم مالهمش", "منهم مالهمش")} إيميل شغل مكتوب.`) : NOTHING,
      gone.length ? t(`${countEn(gone.length, "more has", "more have")} left and only ${gone.length === 1 ? "needs" : "need"} to come off the list.`, `و${countAr(gone.length, "واحد كمان ساب الشركة ولازم", "اتنين كمان سابوا الشركة ولازم", "كمان سابوا الشركة ولازم", "كمان سابوا الشركة ولازم")} يتشال من القايمة.`) : NOTHING,
      boxes.length ? cut(boxes.length, t("the newest first", "الأحدث الأول")) : t("A new person comes on the list the day their record is made.", "الموظف الجديد بيظهر في القايمة يوم ما ملفه يتعمل."),
    ]),
    next: ["papers", "ebox", "join"],
    rows: boxes.slice(0, SHOWN).map((row) => [person(row.who), row.who.job, day(row.joined, input.today), why(row)]),
    source: from("New Hire Mailboxes"),
  });
}

export type BadgeGroup = { code: string; day: string; people: number; title: string };

export function badgesAnswer(input: { badges: number; course: { late: number; open: number } | null; groups: BadgeGroup[]; holders: number; href: string; none: number; today: string }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Badges", input.href)],
    after: input.groups.length ? after("Press a training and I name everybody in it.", "{دوس|دوسي} على التدريب أقول لك مين فيه بالاسم.", "smile") : undefined,
    cols: input.groups.length ? [t("Training or project", "التدريب أو المشروع"), t("Day", "اليوم"), PEOPLE] : [],
    head: input.badges ? t(`${countEn(input.holders, "person holds", "people hold")} ${countEn(input.badges, "badge")}.`, `${peopleAr(input.holders)} ${agreeAr(input.holders, "معاه", "معاهم")} ${countAr(input.badges, "بادج واحد", "بادجين", "بادجات", "بادج")}.`) : t("No badge was given yet.", "لسه مفيش بادجات اتوزعت."),
    line: join([
      input.none ? t(`${countEn(input.none, "person who works here has", "people who work here have")} none; they are in the last row.`, `و${peopleWhoAr(input.none, "شغال معانا مالوش ولا بادج، وهو", "شغالين معانا مالهمش ولا بادج، وهما")} في آخر سطر.`) : input.badges ? t("Everybody who works here has one.", "كل اللي شغالين معانا معاهم.") : NOTHING,
      input.course?.open ? t(`The training video of the first month: ${countEn(input.course.open, "person has", "people have")} not finished it${input.course.late ? `, ${figure(input.course.late)} late` : ""}.`, `فيديو تدريب أول شهر: ${peopleWhoAr(input.course.open, "لسه مخلصش", "لسه مخلصوش")}${input.course.late ? `، منهم ${figure(input.course.late)} متأخر` : ""}.`) : NOTHING,
    ]),
    next: ["join", "edir"],
    num: [2],
    rows: [
      ...input.groups.map((row): Cell[] => [pressMore(t(row.title, row.title), "ebadge", row.code), day(row.day, input.today), figure(row.people)]),
      ...(input.none ? [[pressMore(t("Works here with no badge", "شغال معانا من غير بادج"), "ebadge", "none"), DASH, figure(input.none)] as Cell[]] : []),
    ],
    source: from("Badges"),
  });
}

export function badgePeopleAnswer(input: { day: string | null; href: string; people: Array<{ job: FinoText; name: FinoText }>; title: string | null; today: string }): FinoAnswer {
  const count = input.people.length;
  return buildAnswer({
    actions: [openPage("Badges", input.href)],
    cols: [EMPLOYEE, JOB],
    head: input.title ? t(`${input.title}: ${peopleEn(count)}.`, `${input.title}: ${peopleAr(count)}.`) : t(`${countEn(count, "person works", "people work")} here with no badge.`, `${peopleWhoAr(count, "شغال", "شغالين")} معانا من غير بادج.`),
    line: input.title ? t(input.day ? `On ${dayText(input.day, input.today).en}.` : "The day is not written.", input.day ? `يوم ${dayText(input.day, input.today).ar}.` : "اليوم مش مكتوب.") : t("A badge comes with a recorded training or project.", "البادج بيطلع مع تدريب أو مشروع متسجل."),
    next: ["ebadge", "edir"],
    rows: input.people.map((row) => [row.name, row.job]),
    source: from("Badges"),
  });
}

// ── devices ─────────────────────────────────────────────────────────────────────────────────────

const DEVICE: Record<string, FinoText> = { laptop: t("Laptop", "لابتوب"), other: t("Other device", "جهاز تاني"), phone: t("Phone", "موبايل"), tablet: t("Tablet", "تابلت") };
const SHELF: Record<string, FinoText> = {
  in_stock: t("In stock", "في المخزن"),
  lost: t("Lost", "ضايع"),
  repair: t("In repair", "في التصليح"),
  reserved: t("Kept for somebody who joins", "محجوز لحد هينضم"),
  stolen: t("Stolen", "مسروق"),
};
const deviceName = (category: string, model: string): Cell => {
  const kind = DEVICE[category] ?? DEVICE.other;
  return model ? t(`${kind.en}, ${model}`, `${kind.ar}، ${model}`) : kind;
};

export type HeldDevice = { category: string; left: boolean; model: string; since: string | null; status: string; who: FinoWho | null };

export function devicesAnswer(input: { devices: HeldDevice[]; href: string; retired: number; today: string }): FinoAnswer {
  const rank = (row: HeldDevice) => (row.left ? 0 : row.status === "lost" || row.status === "stolen" ? 1 : row.who ? 2 : 3);
  const devices = [...input.devices].sort((a, b) => rank(a) - rank(b) || (a.who?.name.en ?? "").localeCompare(b.who?.name.en ?? ""));
  const held = devices.filter((row) => row.who).length;
  const left = devices.filter((row) => row.left).length;
  return buildAnswer({
    actions: [openPage("Device Custody", input.href)],
    cols: devices.length ? [t("With", "مع"), t("Device", "الجهاز"), t("Since", "من يوم"), STANDS] : [],
    head: devices.length ? t(`${countEn(held, "company device is", "company devices are")} with people, and ${figure(devices.length - held)} not.`, `${countAr(held, "جهاز واحد", "جهازين", "أجهزة", "جهاز")} مع الناس، و${figure(devices.length - held)} مش مع حد.`) : t("The register has no device in use.", "السجل مفيهوش جهاز شغال."),
    line: join([
      left ? t(`${countEn(left, "is", "are")} still with somebody who left.`, `${countAr(left, "جهاز واحد لسه مع حد", "جهازين لسه مع ناس", "أجهزة لسه مع ناس", "جهاز لسه مع ناس")} ساب الشركة.`) : t("None is with somebody who left.", "مفيش جهاز مع حد ساب الشركة."),
      input.retired ? t(`${countEn(input.retired, "old device is", "old devices are")} out of use and not listed.`, `و${countAr(input.retired, "جهاز قديم خرج", "جهازين قدام خرجوا", "أجهزة قديمة خرجت", "جهاز قديم خرج")} من الخدمة ومش مكتوب.`) : NOTHING,
      cut(devices.length, t("leavers first", "اللي مشيوا الأول")),
    ]),
    next: ["holds", "etab", "eexit"],
    rows: devices.slice(0, SHOWN).map((row) => [row.who ? person(row.who) : t("Nobody", "محدش"), deviceName(row.category, row.model), row.who ? day(row.since, input.today) : DASH, row.left ? t("With somebody who left", "مع حد ساب الشركة") : row.who ? t("With staff", "مع موظف") : SHELF[row.status] ?? DASH]),
    show: left ? "rp" : undefined,
    source: from("Device Custody"),
  });
}

export function playStoreAnswer(input: { apps: Array<{ forced: boolean; title: string }> | null; href: string; tablets: number }): FinoAnswer {
  const apps = input.apps ?? [];
  return buildAnswer({
    actions: [openPage("Managed Google Play", input.href)],
    cols: apps.length ? [t("App", "الأبلكيشن"), t("How it reaches a tablet", "بينزل إزاي على التابلت")] : [],
    head: input.apps
      ? t(`The company's Google Play is connected, with ${countEn(apps.length, "app")} on its tablet list.`, `متجر Google Play بتاع الشركة مربوط، وعليه ${countAr(apps.length, "أبلكيشن واحد", "اتنين أبلكيشن", "أبلكيشنز", "أبلكيشن")} للتابلتات.`)
      : t("The company's Google Play is not connected to Phoenix yet.", "متجر Google Play بتاع الشركة لسه مش مربوط بـ Phoenix."),
    line: input.apps
      ? t(input.tablets ? `${countEn(input.tablets, "tablet follows", "tablets follow")} it.` : "No tablet follows it: the rep tablets take their apps from the company's own tablet server.", input.tablets ? `${countAr(input.tablets, "تابلت واحد ماشي", "تابلتين ماشيين", "تابلتات ماشية", "تابلت ماشي")} عليه.` : "مفيش تابلت ماشي عليه: تابلتات المندوبين بتاخد الأبلكيشنز من سيرفر الشركة.")
      : t("The page is where it is connected, once. The rep tablets do not wait for it.", "بيتربط من الصفحة مرة واحدة. تابلتات المندوبين مش مستنياه."),
    next: ["etab", "edash", "ehold"],
    rows: apps.map((app) => [app.title, app.forced ? t("By itself", "لوحده") : t("The user takes it from the store", "المستخدم ينزله من المتجر")]),
    source: from("Managed Google Play"),
  });
}

export type TabletGap = "app" | "custody" | "location" | "screen" | "sim";
const GAP: Record<TabletGap, FinoText> = {
  app: t("the company app is an old version", "أبلكيشن الشركة إصدار قديم"),
  custody: t("not in Device Custody", "مش في سجل العهدة"),
  location: t("no position yet", "مبعتش مكانه لسه"),
  screen: t("remote help not ready", "المساعدة عن بعد مش جاهزة"),
  sim: t("no SIM written", "الشريحة مش مكتوبة"),
};
export type TabletRow = { battery: number | null; charging: boolean; gaps: TabletGap[]; model: string; reserved: boolean; seen: string | null; silent: boolean; who: FinoWho | null };
const holder = (row: TabletRow): Cell => (row.who ? person(row.who) : row.reserved ? t("Kept for somebody", "محجوز لحد") : t("Nobody", "محدش"));
const NO_SERVER = {
  head: t("The company's tablet server is not connected here.", "سيرفر تابلتات الشركة مش متوصل هنا."),
  line: t("So I cannot read the tablets. The page says the same.", "فمقدرش أقرا التابلتات. والصفحة بتقول نفس الكلام."),
};

export function repTabletsAnswer(input: { href: string; registerRead: boolean; tablets: TabletRow[] | null }): FinoAnswer {
  const base = { actions: [openPage("Rep Tablets", input.href)], next: ["edash", "ehold"], source: from("Rep Tablets") };
  if (!input.tablets) return buildAnswer({ ...base, ...NO_SERVER });
  const tablets = [...input.tablets].sort((a, b) => b.gaps.length - a.gaps.length);
  const ready = tablets.filter((row) => !row.gaps.length).length;
  return buildAnswer({
    ...base,
    cols: tablets.length ? [t("With", "مع"), JOB, t("Tablet", "التابلت"), t("Left to set up", "ناقص يتظبط")] : [],
    head: tablets.length ? t(`${countEn(tablets.length, "tablet is", "tablets are")} enrolled, and ${figure(ready)} fully set up.`, `${countAr(tablets.length, "تابلت واحد متسجل", "تابلتين متسجلين", "تابلتات متسجلة", "تابلت متسجل")}، و${figure(ready)} جاهز بالكامل.`) : t("No tablet is enrolled.", "مفيش تابلت متسجل."),
    line: input.registerRead ? (tablets.length ? t("The ones with most left to do are first.", "اللي ناقصه أكتر مكتوب الأول.") : t("A tablet is enrolled from the page with a code.", "التابلت بيتسجل من الصفحة بكود.")) : t("Device Custody could not be read, so I cannot name who holds each.", "مقدرتش أقرا سجل العهدة، فمش هقدر أقول كل تابلت مع مين."),
    rows: tablets.map((row) => [holder(row), row.who?.job ?? DASH, words(row.model), row.gaps.length ? listed(row.gaps.map((gap) => GAP[gap])) : t("Nothing, it is ready", "ولا حاجة، جاهز")]),
  });
}

/** `quietDays`: from how many days without a word a tablet is called silent. `low`: from which battery it is low. */
export function tabletsSilentAnswer(input: { href: string; low: number; online: number; quietDays: number; registerRead: boolean; tablets: TabletRow[] | null; today: string }): FinoAnswer {
  const base = { actions: [openPage("Tablet Dashboard", input.href)], next: ["etab", "ehold"], source: from("Tablet Dashboard") };
  if (!input.tablets) return buildAnswer({ ...base, ...NO_SERVER });
  const low = (row: TabletRow) => row.battery !== null && row.battery <= input.low && !row.charging;
  const tablets = [...input.tablets].sort((a, b) => (a.seen ?? "").localeCompare(b.seen ?? ""));
  const quiet = tablets.filter((row) => row.silent).length;
  const empty = tablets.filter(low).length;
  return buildAnswer({
    ...base,
    cols: tablets.length ? [t("With", "مع"), t("Last heard from", "آخر مرة اتصل"), t("Battery then", "البطارية وقتها"), STANDS] : [],
    head: tablets.length
      ? t(`${countEn(quiet, "tablet has", "tablets have")} been silent for ${figure(input.quietDays)} days or more, and ${figure(empty)} had a low battery.`, `${countAr(quiet, "تابلت واحد ساكت", "تابلتين ساكتين", "تابلتات ساكتة", "تابلت ساكت")} من ${daysText(input.quietDays).ar} أو أكتر، و${figure(empty)} بطاريته كانت واطية.`)
      : t("No tablet is enrolled.", "مفيش تابلت متسجل."),
    line: join([
      tablets.length ? t(`${figure(input.online)} of ${figure(tablets.length)} spoke to the server in the last 24 hours.`, `${figure(input.online)} من ${figure(tablets.length)} كلموا السيرفر في آخر 24 ساعة.`) : NOTHING,
      input.registerRead ? NOTHING : t("Device Custody could not be read, so I cannot name who holds each.", "مقدرتش أقرا سجل العهدة، فمش هقدر أقول كل تابلت مع مين."),
    ]),
    rows: tablets.map((row) => [holder(row), row.seen ? ago(row.seen, input.today) : t("Never", "ولا مرة"), row.battery === null ? DASH : `${figure(row.battery)}%`, row.silent ? t("Silent", "ساكت") : low(row) ? t("Low battery", "بطارية واطية") : t("Fine", "تمام")]),
  });
}

// ── papers and cards ────────────────────────────────────────────────────────────────────────────

export type FileOfPapers = { code: string; joined: string | null; late: number; missing: number; noScan: number; received: number; total: number; who: FinoWho };

export function hiringFilesAnswer(input: { files: FileOfPapers[]; href: string; people: number; today: string }): FinoAnswer {
  const files = [...input.files].sort((a, b) => b.late - a.late || b.missing - a.missing || (b.joined ?? "").localeCompare(a.joined ?? ""));
  const late = files.filter((row) => row.late).length;
  const missing = files.filter((row) => row.missing).length;
  const noScan = files.reduce((sum, row) => sum + row.noScan, 0);
  return buildAnswer({
    actions: [openPage("Hiring Documents", input.href)],
    after: files.length ? after("Press a name and I tell you which papers.", "{دوس|دوسي} على الاسم أقول لك أنهي ورق.", "smile") : after("Every file is whole, {n}.", "كل الملفات كاملة يا {n}.", "proud"),
    cols: files.length ? [EMPLOYEE, JOINED, t("Papers received", "الورق اللي وصل"), t("Marked missing or late", "ناقص أو متأخر")] : [],
    head: files.length ? t(`${figure(files.length)} of ${countEn(input.people, "hiring file")} ${files.length === 1 ? "is" : "are"} short of papers.`, `${figure(files.length)} من ${figure(input.people)} ملف تعيين ناقصهم ورق.`) : t("Every hiring file is complete.", "كل ملفات التعيين كاملة."),
    line: join([
      late ? t(`${countEn(late, "person is", "people are")} past a date you set.`, `${peopleWhoAr(late, "عدّى الميعاد اللي اتحدد له", "عدّوا الميعاد اللي اتحدد لهم")}.`) : NOTHING,
      missing ? t(`${countEn(missing, "person has", "people have")} a paper marked missing.`, `${peopleWhoAr(missing, "عليه ورق", "عليهم ورق")} متعلم إنه ناقص.`) : NOTHING,
      noScan ? t(`${countEn(noScan, "paper is", "papers are")} marked received with no scan.`, `و${countAr(noScan, "ورقة واحدة", "ورقتين", "ورقات", "ورقة")} متعلمة إنها وصلت من غير سكان.`) : NOTHING,
      cut(files.length, t("late and missing first, then the newest people", "المتأخر والناقص الأول وبعده الأحدث")),
    ]),
    next: ["papers", "eforms", "gaps"],
    rows: files.slice(0, SHOWN).map((row) => [pressMore(row.who.name, "edocs", row.code), day(row.joined, input.today), t(`${figure(row.received)} of ${figure(row.total)}`, `${figure(row.received)} من ${figure(row.total)}`), row.late || row.missing ? listed([...(row.late ? [t(`${figure(row.late)} late`, `${figure(row.late)} متأخر`)] : []), ...(row.missing ? [t(`${figure(row.missing)} missing`, `${figure(row.missing)} ناقص`)] : [])]) : DASH]),
    source: from("Hiring Documents"),
  });
}

export type PaperState = "complete" | "missing" | "overdue" | "pending" | "unevidenced";
const PAPER: Record<PaperState, FinoText> = {
  complete: t("Received", "وصل"),
  missing: t("Missing", "ناقص"),
  overdue: t("Late", "متأخر"),
  pending: t("Not received yet", "لسه موصلش"),
  unevidenced: t("Received, no scan", "وصل من غير سكان"),
};
const PAPER_RANK: Record<PaperState, number> = { complete: 4, missing: 1, overdue: 0, pending: 2, unevidenced: 3 };

export function personPapersAnswer(input: { href: string; papers: Array<{ due: string | null; name: string; state: PaperState }>; today: string; who: FinoWho }): FinoAnswer {
  const papers = [...input.papers].sort((a, b) => PAPER_RANK[a.state] - PAPER_RANK[b.state]);
  const owed = papers.filter((row) => PAPER_RANK[row.state] < 3).length;
  return buildAnswer({
    actions: [openPage("Hiring Documents", input.href), ...(input.who.href ? [openPage(input.who.name.en, input.who.href)] : [])],
    cols: [t("Paper", "الورقة"), STANDS, t("Due", "الميعاد")],
    head: owed ? t(`${input.who.name.en} still owes ${countEn(owed, "paper")}.`, `${input.who.name.ar} لسه عليه ${countAr(owed, "ورقة واحدة", "ورقتين", "ورقات", "ورقة")}.`) : t(`${input.who.name.en} owes no paper.`, `${input.who.name.ar} مش عليه أي ورق.`),
    line: t(`${figure(papers.length - owed)} of ${figure(papers.length)} received.`, `وصل ${figure(papers.length - owed)} من ${figure(papers.length)}.`),
    next: ["edocs", "papers"],
    rows: papers.map((row) => [row.name, PAPER[row.state], row.due ? dayText(row.due, input.today) : DASH]),
    source: from("Hiring Documents"),
  });
}

/** `paper` is null for a paper that is nobody else's business (a warning, a hospital letter): only that it was printed. */
export type PrintedPaper = { by: FinoText | null; day: string; for: FinoText; paper: FinoText | null };

export function printedFormsAnswer(input: { atLeast: boolean; href: string; papers: PrintedPaper[]; today: string; week: number }): FinoAnswer {
  const [last] = input.papers;
  const week = t(`${input.atLeast ? "at least " : ""}${countEn(input.week, "form")}`, `${input.atLeast ? "على الأقل " : ""}${countAr(input.week, "ورقة واحدة", "ورقتين", "ورقات", "ورقة")}`);
  return buildAnswer({
    actions: [openPage("HR Forms", input.href)],
    cols: input.papers.length ? [t("Form", "الورقة"), t("For", "لمين"), t("Printed", "اتطبعت"), t("By", "طبعها")] : [],
    head: input.papers.length ? t(`HR printed ${week.en} in the last 7 days.`, `الـ HR طبع ${week.ar} في آخر 7 أيام.`) : t("No HR form was printed yet.", "لسه مفيش ورق HR اتطبع."),
    line: last ? t(`The last was for ${last.for.en}, on ${dayText(last.day, input.today).en}. The newest ${figure(input.papers.length)} are here.`, `آخر واحدة كانت لـ ${last.for.ar}، ${dayText(last.day, input.today).ar}. هنا أحدث ${figure(input.papers.length)}.`) : t("Every print is numbered and kept from the day it is made.", "كل طباعة بتاخد رقم وبتتسجل من يومها."),
    next: ["edocs", "contract"],
    rows: input.papers.map((row) => [row.paper ?? t("A private paper", "ورقة خاصة"), row.for, dayText(row.day, input.today), row.by ?? DASH]),
    source: from("HR Forms"),
  });
}

export type CardGap = "area" | "mobile" | "title";
const CARD_GAP: Record<CardGap, FinoText> = { area: t("line and area", "اللاين والمنطقة"), mobile: t("mobile", "الموبايل"), title: t("job title", "الوظيفة") };

export function cardGapsAnswer(input: { gaps: Array<{ missing: CardGap[]; who: FinoWho }>; href: string; people: number; requestsRead: boolean; waiting: Array<{ asked: string; printing: boolean; who: FinoWho }>; today: string }): FinoAnswer {
  const rows: Cell[][] = [
    ...input.gaps.map((row): Cell[] => [person(row.who), row.who.job, t(`Missing: ${listed(row.missing.map((gap) => CARD_GAP[gap])).en}`, `ناقص: ${listed(row.missing.map((gap) => CARD_GAP[gap])).ar}`)]),
    ...[...input.waiting].sort((a, b) => a.asked.localeCompare(b.asked)).map((row): Cell[] => [person(row.who), row.who.job, row.printing ? t(`Being prepared, asked ${dayText(row.asked, input.today).en}`, `بيتجهز، اتطلب ${dayText(row.asked, input.today).ar}`) : t(`Ready to print, asked ${dayText(row.asked, input.today).en}`, `جاهز للطباعة، اتطلب ${dayText(row.asked, input.today).ar}`)]),
  ];
  return buildAnswer({
    actions: [openPage("Business Cards", input.href)],
    cols: rows.length ? [EMPLOYEE, JOB, t("The card", "الكارت")] : [],
    head: input.gaps.length ? t(`${countEn(input.gaps.length, "business card has", "business cards have")} details missing.`, `${countAr(input.gaps.length, "كارت واحد ناقصه", "كارتين ناقصهم", "كروت ناقصها", "كارت ناقصه")} بيانات.`) : t(`All ${figure(input.people)} business cards have their details.`, `كل الـ ${figure(input.people)} كارت بياناتهم كاملة.`),
    line: join([
      input.gaps.length ? t(`The other ${figure(input.people - input.gaps.length)} are ready to print.`, `والباقي، ${figure(input.people - input.gaps.length)}، جاهز للطباعة.`) : NOTHING,
      input.requestsRead ? (input.waiting.length ? t(`${countEn(input.waiting.length, "person who asked for cards waits", "people who asked for cards wait")} for them.`, `${peopleWhoAr(input.waiting.length, "طلب كروت ولسه مستني", "طلبوا كروت ولسه مستنيين")}.`) : NOTHING) : t("What people asked to change on their cards could not be read.", "مقدرتش أقرا اللي الناس طلبت تغيره في كروتها."),
      cut(rows.length, t("the missing details first", "الناقص الأول")),
    ]),
    next: ["ecreq", "edir"],
    rows: rows.slice(0, SHOWN),
    source: from("Business Cards"),
  });
}

export function cardRequestsAnswer(input: { href: string; printed: number; requests: Array<{ asked: string; note: boolean; started: boolean; who: FinoWho }>; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => Number(a.started) - Number(b.started) || a.asked.localeCompare(b.asked));
  const fresh = requests.filter((row) => !row.started).length;
  const oldest = [...requests].sort((a, b) => a.asked.localeCompare(b.asked))[0];
  return buildAnswer({
    actions: [openPage("Business Card Requests", input.href), openPage("Business Cards", "/business-cards")],
    cols: requests.length ? [EMPLOYEE, JOB, t("Asked on", "اتطلب"), STANDS] : [],
    head: requests.length ? t(`${countEn(requests.length, "request for business cards is", "requests for business cards are")} not printed yet.`, `${countAr(requests.length, "طلب كروت واحد لسه متطبعش", "طلبين كروت لسه متطبعوش", "طلبات كروت لسه متطبعتش", "طلب كروت لسه متطبعش")}.`) : t("Nobody waits for business cards.", "مفيش حد مستني كروت."),
    line: join([
      requests.length ? t(`${countEn(fresh, "is", "are")} not started, ${figure(requests.length - fresh)} being prepared.`, `${figure(fresh)} لسه مبدأش، و${figure(requests.length - fresh)} بيتجهز.`) : NOTHING,
      oldest ? t(`The oldest waits since ${dayText(oldest.asked, input.today).en}.`, `الأقدم مستني من ${dayText(oldest.asked, input.today).ar}.`) : NOTHING,
      input.printed ? t(`${countEn(input.printed, "was", "were")} printed before.`, `واتطبع قبل كده ${figure(input.printed)}.`) : NOTHING,
      cut(requests.length, t("the ones not started first", "اللي لسه مبدأش الأول")),
    ]),
    next: ["ecard", "ehelp"],
    rows: requests.slice(0, SHOWN).map((row) => {
      const stands = row.started ? t("Being prepared", "بيتجهز") : t("Not started", "لسه مبدأش");
      return [person(row.who), row.who.job, dayText(row.asked, input.today), row.note ? t(`${stands.en}, with a note`, `${stands.ar}، وفيه ملحوظة`) : stands];
    }),
    source: from("Business Card Requests"),
  });
}

const HELP: Record<string, FinoText> = {
  "Document request": t("A document", "مستند"),
  "HR Request": t("An HR request", "طلب HR"),
  "Leave dispute": t("A leave question", "حاجة في الإجازات"),
  Other: t("Something else", "حاجة تانية"),
  "Payslip & Earnings": t("Their payslip", "قسيمة المرتب"),
  "Policy clarification": t("A policy", "سياسة الشركة"),
  "Profile change": t("A change in their record", "تعديل في البيانات"),
  "System Issue": t("A problem in Phoenix", "مشكلة في Phoenix"),
};

export function helpRequestsAnswer(input: { href: string; more: boolean; requests: Array<{ about: Array<string | null>; sent: string; started: boolean; who: FinoWho }>; settled: number; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => Number(a.started) - Number(b.started) || a.sent.localeCompare(b.sent));
  const oldest = [...requests].sort((a, b) => a.sent.localeCompare(b.sent))[0];
  return buildAnswer({
    actions: [openPage("HR Support Requests", input.href)],
    after: requests.length ? after("What each one wrote is on the page, {n}.", "اللي كل واحد كتبه في الصفحة يا {n}.", "care") : after("Nobody is left waiting, {n}.", "مفيش حد مستني يا {n}.", "proud"),
    cols: requests.length ? [EMPLOYEE, t("About", "عن"), t("Sent", "اتبعت"), STANDS] : [],
    head: requests.length ? t(`${countEn(requests.length, "employee request waits", "employee requests wait")} for HR.`, `${countAr(requests.length, "طلب واحد مستني", "طلبين مستنيين", "طلبات مستنية", "طلب مستني")} رد من الـ HR.`) : t("No employee request waits for HR.", "مفيش طلبات موظفين مستنية الـ HR."),
    line: join([
      oldest ? t(`The oldest was sent on ${dayText(oldest.sent, input.today).en}.`, `الأقدم اتبعت ${dayText(oldest.sent, input.today).ar}.`) : NOTHING,
      input.settled ? t(`${countEn(input.settled, "is", "are")} solved or closed.`, `و${figure(input.settled)} اتحل أو اتقفل.`) : NOTHING,
      input.more ? t("Only the newest 100 requests are read, as on the page.", "بقرا أحدث 100 طلب بس، زي الصفحة.") : NOTHING,
    ]),
    next: ["ecreq", "inb"],
    rows: requests.map((row) => [person(row.who), row.about.map((kind) => HELP[kind?.trim() ?? ""]).find(Boolean) ?? HELP.Other, dayText(row.sent, input.today), row.started ? t("HR is working on it", "الـ HR شغال عليه") : t("Not started", "لسه مبدأش")]),
    source: from("HR Support Requests"),
  });
}

// ── probation ───────────────────────────────────────────────────────────────────────────────────

export type OnProbation = { code: string; ends: string; manager: FinoText | null; overdue: boolean; who: FinoWho };

export function allProbationAnswer(input: { href: string; people: OnProbation[]; today: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.ends.localeCompare(b.ends));
  const overdue = people.filter((row) => row.overdue).length;
  const next = people.find((row) => !row.overdue);
  return buildAnswer({
    actions: [openPage("Probation", input.href)],
    after: people.length ? after("Press a name for what is missing before the decision.", "{دوس|دوسي} على الاسم تطلع إيه الناقص قبل القرار.", "smile") : undefined,
    cols: people.length ? [EMPLOYEE, JOB, t("Probation ends", "آخر يوم في الاختبار"), MANAGER] : [],
    head: people.length
      ? overdue
        ? t(`${countEn(overdue, "probation", "probations")} ended with no decision, and ${figure(people.length - overdue)} ${people.length - overdue === 1 ? "is" : "are"} still running.`, `${countAr(overdue, "فترة اختبار واحدة خلصت", "فترتين اختبار خلصوا", "فترات اختبار خلصت", "فترة اختبار خلصت")} من غير قرار، و${figure(people.length - overdue)} لسه ماشية.`)
        : t(`${countEn(people.length, "person is", "people are")} on probation.`, `${peopleAr(people.length)} في فترة الاختبار.`)
      : t("Nobody is on probation.", "مفيش حد في فترة الاختبار."),
    line: join([
      next ? t(`The next to end: ${next.who.name.en}, on ${dayText(next.ends, input.today).en}.`, `أقرب واحد هتخلص: ${next.who.name.ar}، ${dayText(next.ends, input.today).ar}.`) : NOTHING,
      cut(people.length, t("the ended ones first", "اللي خلصت الأول")),
    ]),
    next: ["prob", "eready", "eout"],
    rows: people.slice(0, SHOWN).map((row) => [pressMore(row.who.name, "eprob", row.code), row.who.job, row.overdue ? t(`${dayText(row.ends, input.today).en}, no decision`, `${dayText(row.ends, input.today).ar}، من غير قرار`) : dayText(row.ends, input.today), row.manager ?? DASH]),
    source: from("Probation"),
  });
}

/** One open case, as the Probation Dashboard works it out. `left` is negative once the period has ended. */
export type ProbationCase = {
  code: string;
  done: number;
  hr: boolean;
  joined: string | null;
  late: number;
  left: number | null;
  line: string | null;
  manager: FinoText | null;
  needed: number;
  ready: boolean;
  score: number | null;
  sfe: boolean;
  who: FinoWho;
};
const lacks = (row: ProbationCase): FinoText[] => [
  ...(row.done < row.needed ? [t(countEn(row.needed - row.done, "evaluation"), countAr(row.needed - row.done, "تقييم واحد", "تقييمين", "تقييمات", "تقييم"))] : []),
  ...(row.hr ? [] : [t("HR's score", "درجة الـ HR")]),
  ...(row.sfe ? [] : [t("the SFE score", "درجة الـ SFE")]),
];
const leftText = (left: number | null): FinoText =>
  left === null ? DASH : left < 0 ? t(`Ended ${countEn(-left, "day")} ago`, `خلصت من ${daysText(-left).ar}`) : left === 0 ? t("Ends today", "بتخلص النهارده") : t(countEn(left, "day"), daysText(left).ar);

export function decisionGapsAnswer(input: { cases: ProbationCase[]; href: string }): FinoAnswer {
  const cases = [...input.cases].sort((a, b) => Number(b.ready) - Number(a.ready) || (a.left ?? 999) - (b.left ?? 999));
  const ready = cases.filter((row) => row.ready).length;
  const ended = cases.filter((row) => row.left !== null && row.left < 0).length;
  const none = cases.filter((row) => row.done === 0).length;
  return buildAnswer({
    actions: [openPage("Probation Dashboard", input.href)],
    after: cases.length ? after("Press a name for the whole case.", "{دوس|دوسي} على الاسم تطلع الحالة كلها.", "curious") : undefined,
    cols: cases.length ? [EMPLOYEE, t("Time left", "الباقي"), t("Evaluations", "التقييمات"), t("Still missing", "لسه ناقص")] : [],
    head: cases.length ? t(`${figure(ready)} of ${countEn(cases.length, "open probation case")} ${ready === 1 ? "is" : "are"} ready for a decision.`, `${figure(ready)} من ${figure(cases.length)} حالة اختبار مفتوحة جاهزة للقرار.`) : t("No probation case is open.", "مفيش حالات اختبار مفتوحة."),
    line: join([
      ended ? t(`${countEn(ended, "case has", "cases have")} already ended.`, `${countAr(ended, "حالة واحدة خلصت مدتها", "حالتين خلصت مدتهم", "حالات خلصت مدتها", "حالة خلصت مدتها")}.`) : NOTHING,
      none ? t(`${countEn(none, "person has", "people have")} no evaluation at all.`, `و${peopleWhoAr(none, "مالوش", "مالهمش")} ولا تقييم.`) : NOTHING,
      cut(cases.length, t("the ready ones, then the ones that ended first", "الجاهز الأول وبعده اللي خلص الأقدم")),
    ]),
    next: ["prob", "eout", "mcv"],
    rows: cases.slice(0, SHOWN).map((row) => [pressMore(row.who.name, "eready", row.code), leftText(row.left), t(`${figure(row.done)} of ${figure(row.needed)}`, `${figure(row.done)} من ${figure(row.needed)}`), row.ready ? t("Nothing: ready", "ولا حاجة: جاهزة") : lacks(row).length ? listed(lacks(row)) : t("See the case", "التفاصيل جوه")]),
    source: from("Probation Dashboard"),
  });
}

/** `page` is the name in the menu of the page the name was pressed on. */
export function probationCaseAnswer(input: { back: string; found: ProbationCase; href: string; page: string; today: string }): FinoAnswer {
  const { found } = input;
  const missing = lacks(found);
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...(found.who.href ? [openPage(found.who.name.en, found.who.href)] : [])],
    cols: [WHAT, VALUE],
    head: found.ready ? t(`${found.who.name.en}'s case is ready for a decision.`, `حالة ${found.who.name.ar} جاهزة للقرار.`) : t(`${found.who.name.en}'s case is not ready for a decision.`, `حالة ${found.who.name.ar} لسه مش جاهزة للقرار.`),
    line: missing.length ? t(`Still missing: ${listed(missing).en}.`, `لسه ناقص: ${listed(missing).ar}.`) : t("Every score is in.", "كل الدرجات وصلت."),
    next: [input.back, "eout"],
    rows: [
      [JOB, found.who.job],
      [LINE, words(found.line)],
      [MANAGER, found.manager ?? DASH],
      [JOINED, day(found.joined, input.today)],
      [t("Time left", "الباقي"), leftText(found.left)],
      [t("Evaluations", "التقييمات"), t(`${figure(found.done)} of ${figure(found.needed)}`, `${figure(found.done)} من ${figure(found.needed)}`)],
      [t("Double visits with no score after the time limit", "زيارات مزدوجة عدّت الميعاد من غير درجة"), figure(found.late)],
      [t("HR's score", "درجة الـ HR"), found.hr ? t("In", "وصلت") : MISSING],
      [t("The SFE score", "درجة الـ SFE"), found.sfe ? t("In", "وصلت") : MISSING],
      [t("Score so far, of 10", "الدرجة لحد دلوقتي من 10"), found.score === null ? t("None yet", "لسه مفيش") : figure(Math.round(found.score * 10) / 10)],
    ],
    source: from(input.page),
  });
}

/** Somebody the tracker shows who has no case on the dashboard. */
export function probationNoCaseAnswer(input: { area: string | null; ends: string; href: string; joined: string | null; line: string | null; manager: FinoText | null; overdue: boolean; today: string; who: FinoWho }): FinoAnswer {
  const ends = dayText(input.ends, input.today);
  return buildAnswer({
    actions: [openPage("Probation", input.href), ...(input.who.href ? [openPage(input.who.name.en, input.who.href)] : [])],
    cols: [WHAT, VALUE],
    head: input.overdue ? t(`${input.who.name.en}'s probation ended on ${ends.en} with no decision.`, `فترة اختبار ${input.who.name.ar} خلصت ${ends.ar} من غير قرار.`) : t(`${input.who.name.en}'s probation ends on ${ends.en}.`, `فترة اختبار ${input.who.name.ar} بتخلص ${ends.ar}.`),
    line: t("No evaluation case is open for them.", "مفيش حالة تقييم مفتوحة ليه."),
    next: ["eprob", "prob"],
    rows: [[JOB, input.who.job], [LINE, words(input.line)], [AREA, words(input.area)], [MANAGER, input.manager ?? DASH], [JOINED, day(input.joined, input.today)]],
    source: from("Probation"),
  });
}

export function outcomesAnswer(input: {
  decided: { passed: number; total: number };
  href: string;
  managers: Array<{ manager: string; passed: number; total: number }>;
  /** Read only when nothing is decided yet: who has cases waiting. */
  waiting: Array<{ ended: number; manager: FinoText; open: number }>;
}): FinoAnswer {
  const { passed, total } = input.decided;
  const base = { actions: [openPage("Probation Analytics", input.href)], next: ["eready", "prob"], source: from("Probation Analytics") };
  if (!total) {
    const open = input.waiting.reduce((sum, row) => sum + row.open, 0);
    const ended = input.waiting.reduce((sum, row) => sum + row.ended, 0);
    return buildAnswer({
      ...base,
      cols: input.waiting.length ? [MANAGER, t("Open cases", "حالات مفتوحة"), t("Time already over", "مدتها خلصت")] : [],
      head: t("No probation decision was written in Phoenix yet, so there is no result to count.", "لسه مفيش قرار اختبار مكتوب على Phoenix، فمفيش نتيجة تتحسب."),
      line: open ? t(`${countEn(open, "case is", "cases are")} open, and the time of ${figure(ended)} is over. By manager, they are here.`, `فيه ${countAr(open, "حالة واحدة مفتوحة", "حالتين مفتوحين", "حالات مفتوحة", "حالة مفتوحة")}، و${figure(ended)} منهم مدتها خلصت. وهنا كل مدير عنده كام.`) : t("No case is open either.", "ومفيش حالات مفتوحة كمان."),
      num: [1, 2],
      rows: [...input.waiting].sort((a, b) => b.ended - a.ended || b.open - a.open).map((row) => [row.manager, figure(row.open), figure(row.ended)]),
    });
  }
  return buildAnswer({
    ...base,
    cols: [MANAGER, t("Passed", "عدّى"), t("Did not", "معدّاش"), t("Share who passed", "نسبة اللي عدّوا")],
    head: t(`${figure(passed)} of ${countEn(total, "decided probation")} passed, and ${figure(total - passed)} did not.`, `من ${figure(total)} قرار اختبار، ${figure(passed)} عدّوا و${figure(total - passed)} لأ.`),
    line: t("Only cases with a decision written are counted.", "محسوب بس اللي قراره اتكتب."),
    num: [1, 2, 3],
    rows: input.managers.map((row) => [row.manager, figure(row.passed), figure(row.total - row.passed), percentText(row.total ? row.passed / row.total : 0)]),
  });
}

const SCORER: Record<string, FinoText> = {
  dm: t("District manager", "مدير المنطقة"),
  hr: t("HR", "الـ HR"),
  nsm: t("National sales manager", "مدير المبيعات القومي"),
  pm_gpm: t("Product manager", "مدير المنتج"),
  sfe: t("SFE", "الـ SFE"),
  tm: t("Training manager", "مدير التدريب"),
};
export type Scorer = { role: "dm" | "hr" | "nsm" | "pm_gpm" | "sfe" | "tm"; times: number; weight: number };

export function probationRulesAnswer(input: { changed: string | null; dueHours: number; href: string; lateHours: number; scale: { max: number; min: number }; scorers: Scorer[]; skills: number; today: string }): FinoAnswer {
  // HR and SFE give one score each beside the evaluations of the double visits, as the cases count them.
  const apart = input.scorers.filter((row) => row.role === "hr" || row.role === "sfe");
  const total = input.scorers.filter((row) => !apart.includes(row)).reduce((sum, row) => sum + row.times, 0);
  const also = { ar: apart.length ? `، ودرجة من ${apart.map((row) => SCORER[row.role].ar).join(" و")}` : "", en: apart.length ? `, and a score from ${apart.map((row) => SCORER[row.role].en).join(" and ")}` : "" };
  return buildAnswer({
    actions: [openPage("Probation Settings", input.href)],
    cols: [t("Who", "مين"), t("How many times", "كام مرة"), t("Weight in the score", "وزنه في الدرجة")],
    head: total ? t(`Each probation needs ${countEn(total, "evaluation")}${also.en} before a decision.`, `كل فترة اختبار محتاجة ${countAr(total, "تقييم واحد", "تقييمين", "تقييمات", "تقييم")}${also.ar} قبل القرار.`) : t("No evaluation is asked for before a decision.", "مفيش تقييم مطلوب قبل القرار."),
    line: join([
      t(`The score is due ${figure(input.dueHours)} hours after the double visit, and late after ${figure(input.lateHours)}.`, `الدرجة مطلوبة خلال ${figure(input.dueHours)} ساعة من الزيارة المزدوجة، وبتبقى متأخرة بعد ${figure(input.lateHours)}.`),
      t(`${countEn(input.skills, "skill")}, each from ${figure(input.scale.min)} to ${figure(input.scale.max)}.`, `${countAr(input.skills, "مهارة واحدة", "مهارتين", "مهارات", "مهارة")}، كل واحدة من ${figure(input.scale.min)} لـ ${figure(input.scale.max)}.`),
      input.changed ? t(`Last changed on ${dayText(input.changed, input.today).en}.`, `آخر تعديل ${dayText(input.changed, input.today).ar}.`) : NOTHING,
    ]),
    next: ["eready", "prob"],
    num: [1, 2],
    rows: input.scorers.map((row) => [SCORER[row.role], row.role === "hr" || row.role === "sfe" ? t("One score", "درجة واحدة") : row.times ? figure(row.times) : t("If they can", "لو أمكن"), percentText(row.weight)]),
    source: from("Probation Settings"),
  });
}
