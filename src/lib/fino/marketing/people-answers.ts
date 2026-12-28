/**
 * What Fino says to the three marketing seats about people: the approvals on their desk, their team, the CVs sent to
 * them, probation, and their own attendance, trips and requests. Pure, like ../answers.ts.
 *
 * Never here: a leave type, a salary, the amount of a deduction, or another person's money.
 */
import { AREA, buildAnswer, DASH, type Cell, EMPLOYEE, type FinoWho, from, JOB, LINE, MANAGER, openPage, person, t } from "../answers.ts";
import type { FinoAnswer, FinoFeeling, FinoText } from "../types.ts";
import { countAr, countEn, dayText, daysBetween, daysText, figure, monthText, spanText, wholeText } from "../words.ts";

import { pressMore } from "./press.ts";

const DAY = t("Day", "اليوم");
const STANDS = t("Where it stands", "واقف فين");
const WHAT = t("What", "إيه");
const VALUE = t("Answer", "الإجابة");
const NOTHING = t("", "");

const after = (en: string, ar: string, feel: FinoFeeling) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel });
const join = (parts: FinoText[]): FinoText => t(parts.map((part) => part.en).filter(Boolean).join(" "), parts.map((part) => part.ar).filter(Boolean).join(" "));
const listed = (names: FinoText[]): FinoText => t(names.map((name) => name.en).join(", "), names.map((name) => name.ar).join("، "));
const words = (text: string | null | undefined): Cell => text?.trim() || DASH;
const agoText = (days: number): FinoText =>
  days <= 0 ? t("since today", "من النهارده") : days === 1 ? t("since yesterday", "من امبارح") : t(`for ${countEn(days, "day")}`, `من ${daysText(days).ar}`);

// ── the approvals on their desk ─────────────────────────────────────────────────────────────────

export type DeskKind = "excuse" | "leave" | "plan";
export type DeskRow = { code: string | null; decided: { at: string; how: "approved" | "rejected" | "returned" } | null; sent: string | null; what: FinoText; who: FinoWho };

const DESK = {
  excuse: {
    count: (n: number) => t(countEn(n, "excuse"), countAr(n, "إذن واحد", "إذنين", "أذونات", "إذن")),
    id: "hex",
    many: t("excuse", "أذونات"),
    page: "Excuse Approvals",
    what: t("Excuse", "الإذن"),
  },
  leave: {
    count: (n: number) => t(countEn(n, "leave request"), countAr(n, "طلب إجازة واحد", "طلبين إجازة", "طلبات إجازة", "طلب إجازة")),
    id: "hlv",
    many: t("leave request", "طلبات إجازة"),
    page: "Leave Approvals",
    what: t("Days", "الأيام"),
  },
  plan: {
    count: (n: number) => t(countEn(n, "plan"), countAr(n, "خطة واحدة", "خطتين", "خطط", "خطة")),
    id: "hpl",
    many: t("plan", "خطط"),
    page: "Plan Approvals",
    what: t("Plan", "الخطة"),
  },
} as const;

const DECIDED: Record<"approved" | "rejected" | "returned", FinoText> = {
  approved: t("You approved it", "{وافقت|وافقتي} عليه"),
  rejected: t("You refused it", "{رفضته|رفضتيه}"),
  returned: t("You sent it back", "{رجّعته|رجّعتيه}"),
};

/** What waits on one approval page by name, then the last answers given there. */
export function deskAnswer(input: { decidedTotal: number; href: string; kind: DeskKind; rows: DeskRow[]; today: string }): FinoAnswer {
  const desk = DESK[input.kind];
  const waiting = input.rows.filter((row) => !row.decided);
  const shown = input.rows.length - waiting.length;
  const count = desk.count(waiting.length);
  const oldest = Math.max(0, ...waiting.map((row) => (row.sent ? daysBetween(row.sent, input.today) : 0)));
  const history = input.decidedTotal
    ? t(
        shown < input.decidedTotal ? `You answered ${figure(input.decidedTotal)} before; the last ${figure(shown)} are here.` : `You answered ${countEn(shown, "request")} before, shown here.`,
        shown < input.decidedTotal ? `{رديت|رديتي} قبل كده على ${figure(input.decidedTotal)}، وآخر ${figure(shown)} هنا.` : `{رديت|رديتي} قبل كده على ${countAr(shown, "طلب واحد", "طلبين", "طلبات", "طلب")}، وموجود هنا.`,
      )
    : t("I found no answer of yours in its history.", "ملقيتش في السجل رد ليك قبل كده.");
  const age = waiting.length ? (oldest > 0 ? t(`The oldest has waited ${daysText(oldest).en}.`, `الأقدم مستني من ${daysText(oldest).ar}.`) : t("It came in today.", "وصل النهارده.")) : NOTHING;
  return buildAnswer({
    actions: [openPage(desk.page, input.href)],
    after: waiting.length ? after("These wait for your answer, {n}.", "دول مستنيين ردك إنت يا {n}.", "care") : after("Your desk is clear, {n}.", "مكتبك نضيف يا {n}.", "proud"),
    cols: input.rows.length ? [EMPLOYEE, desk.what, STANDS] : [],
    head: waiting.length
      ? t(`${count.en} ${waiting.length === 1 ? "waits" : "wait"} for your answer.`, `${count.ar} في انتظار ردك.`)
      : t(`No ${desk.many.en} waits for you.`, `مفيش ${desk.many.ar} مستنية ردك.`),
    line: join([age, history]),
    next: (["hlv", "hex", "hpl", "hoa"] as const).filter((id) => id !== desk.id),
    rows: input.rows.map((row) => {
      const at = row.decided ? dayText(row.decided.at, input.today) : null;
      const since = row.sent ? agoText(daysBetween(row.sent, input.today)) : NOTHING;
      return [
        row.code ? pressMore(row.who.name, desk.id, row.code) : person(row.who),
        row.what,
        row.decided && at ? t(`${DECIDED[row.decided.how].en}, ${at.en}`, `${DECIDED[row.decided.how].ar}، ${at.ar}`) : t(`Waits for you ${since.en}`.trim(), `مستني ردك ${since.ar}`.trim()),
      ];
    }),
    show: waiting.length ? "st" : undefined,
    source: from(desk.page),
  });
}

export type StepState = "approved" | "closed" | "rejected" | "returned" | "waiting";
const STEP: Record<StepState, FinoText> = {
  approved: t("Approved", "وافق"),
  closed: t("Closed", "اتقفل"),
  rejected: t("Refused", "رفض"),
  returned: t("Sent back", "رجّعه"),
  waiting: t("Waiting", "لسه مردش"),
};

/** One leave request, step by step. */
export function leaveStepsAnswer(input: { days: number; end: string; href: string; sent: string; start: string; steps: Array<{ at: string | null; state: StepState; who: FinoWho }>; today: string; who: FinoWho }): FinoAnswer {
  const days = daysText(input.days);
  const span = spanText(input.start, input.end, input.today);
  const waits = input.steps.find((step) => step.state === "waiting");
  const closed = input.steps.find((step) => step.state === "rejected" || step.state === "returned" || step.state === "closed");
  const sent = dayText(input.sent, input.today);
  return buildAnswer({
    actions: [openPage("Leave Approvals", input.href)],
    cols: input.steps.length ? [t("Step", "الخطوة"), t("Who", "مين"), VALUE, t("When", "إمتى")] : [],
    head: t(`${input.who.name.en}: ${days.en} of leave, ${span.en}.`, `${input.who.name.ar}: إجازة ${days.ar}، ${span.ar}.`),
    line: join([
      t(`Sent on ${sent.en}.`, `اتبعتت ${sent.ar}.`),
      closed
        ? t(`${closed.who.name.en}: ${STEP[closed.state].en.toLowerCase()}.`, `${closed.who.name.ar}: ${STEP[closed.state].ar}.`)
        : waits
          ? t(`It waits for ${waits.who.name.en} now.`, `دلوقتي مستنية ${waits.who.name.ar}.`)
          : input.steps.length
            ? t("Everybody approved it.", "الكل وافق عليها.")
            : t("I found no steps for it on the page.", "ملقيتش خطواتها في الصفحة."),
    ]),
    next: ["hlv", "hlvt"],
    rows: input.steps.map((step, index) => [figure(index + 1), person(step.who), STEP[step.state], step.at ? dayText(step.at, input.today) : DASH]),
    source: from("Leave Approvals"),
  });
}

const HALF = t("Half day", "نص اليوم");
const WEEK_STATE: Record<string, FinoText> = {
  approved: t("approved", "متوافق عليها"),
  draft: t("not sent yet", "لسه متبعتتش"),
  first_approved: t("approved once, waiting for the second approval", "متوافق عليها مرة، ومستنية الموافقة التانية"),
  returned: t("sent back", "رجعت للتعديل"),
  submitted: t("waiting for approval", "مستنية الموافقة"),
};

/** One product manager's week, half-day by half-day, as the approver reads it. */
export function planWeekAnswer(input: { href: string; rows: Array<{ day: string; half: "AM" | "PM"; what: string }>; status: string; today: string; week: string; who: FinoText }): FinoAnswer {
  const week = dayText(input.week, input.today);
  const planned = input.rows.length;
  const state = WEEK_STATE[input.status] ?? DASH;
  return buildAnswer({
    actions: [openPage("Plan Approvals", input.href)],
    cols: planned ? [DAY, HALF, t("Planned", "المخطط")] : [],
    head: t(`${input.who.en}'s plan, week of ${week.en}.`, `خطة ${input.who.ar}، أسبوع ${week.ar}.`),
    line: planned
      ? t(`${countEn(planned, "half-day is", "half-days are")} planned. The plan is ${state.en}.`, `المخطط فيها ${figure(planned)} نص يوم. الخطة ${state.ar}.`)
      : t("No half-day is planned in it.", "مفيش فيه أي نص يوم مخطط."),
    next: ["hpl", "hlv"],
    rows: input.rows.map((row) => [dayText(row.day, input.today), row.half === "AM" ? t("Morning", "الصبح") : t("Evening", "المسا"), row.what]),
    show: "cal",
    source: from("Plan Approvals"),
  });
}

// ── other approvals ─────────────────────────────────────────────────────────────────────────────

const KIND: Record<string, FinoText> = {
  contract_renewal: t("Contract renewal", "تجديد عقد"),
  direct_order: t("Direct order", "أوردر مباشر"),
  excuse: t("Excuse", "إذن"),
  leave: t("Leave", "إجازة"),
  marketing: t("Marketing request", "طلب تسويق"),
  marketing_request: t("Marketing request", "طلب تسويق"),
  outstation: t("Trip", "مأمورية"),
  payroll_expense: t("Expense", "مصاريف"),
  resignation: t("Resignation", "استقالة"),
  weekly_plan: t("Plan", "خطة"),
};
const kindOf = (module: string) => KIND[module] ?? t("Request", "طلب");
const BY: Record<"approved" | "rejected" | "returned", FinoText> = { approved: t("approved it", "وافق عليه"), rejected: t("refused it", "رفضه"), returned: t("sent it back", "رجّعه") };

export function otherDeskAnswer(input: {
  decided: Array<{ at: string; by: FinoText; how: "approved" | "rejected" | "returned"; module: string; who: FinoWho }>;
  href: string;
  marketingWaits: boolean;
  today: string;
  waiting: Array<{ module: string; sent: string; who: FinoWho }>;
}): FinoAnswer {
  const count = input.waiting.length;
  const decided = input.decided.length;
  return buildAnswer({
    actions: [openPage("Other Approvals", input.href)],
    after: count ? after("These wait for your answer, {n}.", "دول مستنيين ردك إنت يا {n}.", "care") : after("Nothing here needs you, {n}.", "مفيش هنا حاجة محتاجاك يا {n}.", "smile"),
    cols: count + decided ? [EMPLOYEE, t("Request", "الطلب"), STANDS] : [],
    head: count
      ? t(`${countEn(count, "other request waits", "other requests wait")} for you.`, `${countAr(count, "طلب تاني مستني", "طلبين تانيين مستنيين", "طلبات تانية مستنية", "طلب تاني مستني")} ردك.`)
      : t("No other request waits for you here.", "مفيش طلبات تانية مستنية ردك هنا."),
    line: join([
      input.marketingWaits ? t("Marketing requests do wait for you, on their own page.", "بس فيه طلبات تسويق مستنياك في صفحتها.") : NOTHING,
      decided
        ? t(`In the last 90 days somebody else answered ${countEn(decided, "request")} from your people. They are here.`, `في آخر 90 يوم حد تاني رد على ${countAr(decided, "طلب واحد", "طلبين", "طلبات", "طلب")} من ناسك. دول هنا.`)
        : t("Nobody else answered a request of your people in the last 90 days.", "محدش تاني رد على طلب من ناسك في آخر 90 يوم."),
    ]),
    next: input.marketingWaits ? ["wait", "hlv", "hpl"] : ["hlv", "hex", "hpl"],
    rows: [
      ...input.waiting.map((row): Cell[] => {
        const since = agoText(daysBetween(row.sent, input.today));
        return [person(row.who), kindOf(row.module), t(`Waits for you ${since.en}`, `مستني ردك ${since.ar}`)];
      }),
      ...input.decided.map((row): Cell[] => {
        const at = dayText(row.at, input.today);
        return [person(row.who), kindOf(row.module), t(`${row.by.en} ${BY[row.how].en}, ${at.en}`, `${row.by.ar} ${BY[row.how].ar}، ${at.ar}`)];
      }),
    ],
    source: from("Other Approvals"),
  });
}

// ── the team, and the company's chart ───────────────────────────────────────────────────────────

const peopleAr = (count: number) => countAr(count, "موظف واحد", "موظفين اتنين", "موظفين", "موظف");
const PEOPLE = t("People", "الناس");
const REPORTS = t("Reports to", "بيرجع لـ");

export function teamAnswer(input: { direct: FinoText[]; href: string; managers: Array<{ code: string; line: string | null; people: number; who: FinoWho }>; total: number }): FinoAnswer {
  const managers = input.managers.length;
  return buildAnswer({
    actions: [openPage("Employee 360", input.href)],
    after: input.total ? after("Press a manager for the people under them.", "{دوس|دوسي} على المدير يطلع لك اللي تحته.", "smile") : undefined,
    cols: managers ? [MANAGER, JOB, LINE, PEOPLE] : [],
    head: input.total
      ? t(`You follow ${countEn(input.total, "person", "people")} in Employee 360, under ${countEn(managers, "manager")}.`, `{بتتابع|بتتابعي} ${peopleAr(input.total)} في Employee 360، تحت ${countAr(managers, "مدير واحد", "مديرين اتنين", "مديرين", "مدير")}.`)
      : t("Employee 360 shows nobody but you.", "Employee 360 مش بيوريك حد غيرك."),
    line: input.direct.length
      ? t(`${listed(input.direct).en} ${input.direct.length === 1 ? "reports" : "report"} to you directly.`, `اللي بيرجع لك على طول: ${listed(input.direct).ar}.`)
      : t("Nobody reports to you directly.", "مفيش حد بيرجع لك على طول."),
    next: ["horg", "hatm", "hpro"],
    num: [3],
    rows: input.managers.map((row) => [pressMore(row.who.name, "hteam", `m:${row.code}`), row.who.job, words(row.line), figure(row.people)]),
    source: from("Employee 360"),
  });
}

export function managerPeopleAnswer(input: { href: string; manager: FinoText; people: Array<{ area: string | null; code: string | null; line: string | null; who: FinoWho }> }): FinoAnswer {
  const count = input.people.length;
  return buildAnswer({
    actions: [openPage("Employee 360", input.href)],
    cols: [EMPLOYEE, JOB, AREA, LINE],
    head: t(`${countEn(count, "person reports", "people report")} to ${input.manager.en}.`, `${peopleAr(count)} تحت ${input.manager.ar}.`),
    line: input.people.some((row) => row.code) ? t("Press a rep for this month's visits.", "{دوس|دوسي} على المندوب تطلع لك زيارات الشهر ده.") : t("Press a name to open their page.", "{دوس|دوسي} على الاسم تفتح صفحته."),
    next: ["hteam", "horg"],
    rows: input.people.map((row) => [row.code ? pressMore(row.who.name, "hteam", `p:${row.code}`) : person(row.who), row.who.job, words(row.area), words(row.line)]),
    source: from("Employee 360"),
  });
}

/** One rep's month in the field. AM, PM and pharmacies are three counts and are never added. */
export function repMonthAnswer(input: {
  area: string | null;
  figures: { activeDays: number; am: number; customers: number; doubles: number; perDay: number; pharmacies: number; pm: number } | null;
  href: string;
  line: string | null;
  manager: FinoText | null;
  month: string;
  today: string;
  who: FinoWho;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const own = input.figures;
  const none = !own || own.am + own.pm + own.pharmacies === 0;
  const about: Cell[][] = [
    [JOB, input.who.job],
    [LINE, words(input.line)],
    [AREA, words(input.area)],
    [REPORTS, input.manager ?? DASH],
  ];
  return buildAnswer({
    actions: [openPage("Employee 360", input.who.href ?? input.href)],
    cols: [WHAT, VALUE],
    head: none
      ? t(`${input.who.name.en} has no visit recorded in ${month.en}.`, `مفيش زيارات متسجلة لـ ${input.who.name.ar} في ${month.ar}.`)
      : t(
          `${input.who.name.en} in ${month.en}: ${figure(own.am)} AM, ${figure(own.pm)} PM and ${figure(own.pharmacies)} pharmacy visits.`,
          `${input.who.name.ar} في ${month.ar}: ${figure(own.am)} زيارة AM، و${figure(own.pm)} زيارة PM، و${figure(own.pharmacies)} زيارة صيدليات.`,
        ),
    line: none ? t("The page holds no visit for this month so far.", "الصفحة مفيهاش زيارات للشهر ده لحد دلوقتي.") : t(`The month so far, over ${countEn(own.activeDays, "working day")}.`, `الشهر لحد دلوقتي، في ${countAr(own.activeDays, "يوم شغل واحد", "يومين شغل", "أيام شغل", "يوم شغل")}.`),
    next: ["hteam", "horg"],
    rows: none
      ? about
      : [
          ...about,
          [t("AM visits", "زيارات AM"), figure(own.am)],
          [t("PM visits", "زيارات PM"), figure(own.pm)],
          [t("Pharmacy visits", "زيارات الصيدليات"), figure(own.pharmacies)],
          [t("Different customers", "عملاء مختلفين"), figure(own.customers)],
          [t("Visits in a working day", "زيارات في يوم الشغل"), figure(own.perDay)],
          [t("Visits with a manager or a colleague", "زيارات مع مدير أو زميل"), figure(own.doubles)],
        ],
    source: from("Employee 360"),
  });
}

/** A seat on the chart. `who: null` = nobody is in it. */
export type ChartSeat = { area: string | null; job: FinoText; line: string | null; who: FinoWho | null };
const emptyAr = (count: number) => (count ? countAr(count, "مكان واحد فاضي", "مكانين فاضيين", "أماكن فاضية", "مكان فاضي") : "مفيش أماكن فاضية");
const EMPTY_SEAT = t("Empty seat", "مكان فاضي");
const seatName = (seat: ChartSeat): FinoText => seat.who?.name ?? (seat.area ? t(`Empty seat, ${seat.area}`, `مكان فاضي، ${seat.area}`) : EMPTY_SEAT);

export function chartAnswer(input: { empty: number; href: string; managers: Array<{ above: FinoText | null; code: string; empty: number; people: number; seat: ChartSeat }>; people: number }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Organogram", input.href)],
    after: input.managers.length ? after("Press a manager to see the team, the empty seats too.", "{دوس|دوسي} على المدير يطلع لك فريقه، والأماكن الفاضية كمان.", "smile") : undefined,
    cols: input.managers.length ? [MANAGER, JOB, REPORTS, PEOPLE, t("Empty seats", "أماكن فاضية")] : [],
    head: input.people
      ? t(`${countEn(input.people, "person is", "people are")} on your chart, and ${countEn(input.empty, "seat is", "seats are")} empty.`, `عندك في الهيكل ${peopleAr(input.people)}، و${emptyAr(input.empty)}.`)
      : t("Your chart has nobody on it.", "الهيكل بتاعك مفيهوش حد."),
    line: input.managers.length ? t("Every manager, who is above them, and the seats right under them.", "كل مدير، ومين فوقه، والأماكن اللي تحته على طول.") : t("Ask HR which line you follow.", "{اسأل|اسألي} الـ HR إنت على أنهي لاين."),
    next: ["hteam", "vacp"],
    num: [3, 4],
    rows: input.managers.map((row) => [pressMore(seatName(row.seat), "horg", row.code), row.seat.job, row.above ?? DASH, figure(row.people), figure(row.empty)]),
    source: from("Organogram"),
  });
}

export function chartTeamAnswer(input: { href: string; manager: ChartSeat; team: Array<ChartSeat & { code: string | null }> }): FinoAnswer {
  const empty = input.team.filter((seat) => !seat.who).length;
  const people = input.team.length - empty;
  const name = seatName(input.manager);
  return buildAnswer({
    actions: [openPage("Organogram", input.href)],
    cols: [EMPLOYEE, JOB, AREA, LINE],
    head: t(`${name.en}: ${countEn(people, "person", "people")} right under, ${countEn(empty, "empty seat")}.`, `${name.ar}: ${peopleAr(people)} تحته على طول، و${emptyAr(empty)}.`),
    line: input.team.some((seat) => seat.code) ? t("Press a manager to go one level down.", "{دوس|دوسي} على مدير تنزل مستوى تحته.") : t("This is the last level.", "ده آخر مستوى."),
    next: ["horg", "vacp"],
    rows: input.team.map((seat) => [seat.code ? pressMore(seat.who?.name ?? EMPTY_SEAT, "horg", seat.code) : seat.who ? person(seat.who) : EMPTY_SEAT, seat.job, words(seat.area), words(seat.line)]),
    source: from("Organogram"),
  });
}

// ── candidates ──────────────────────────────────────────────────────────────────────────────────

export function candidatesAnswer(input: {
  closed: number;
  href: string;
  managers: Array<{ name: FinoText; waiting: number }>;
  rows: Array<{ code: string; daysLeft: number | null; experience: number | null; job: string | null; name: string; sent: string | null }>;
  today: string;
}): FinoAnswer {
  const count = input.rows.length;
  const theirs = input.managers.filter((row) => row.waiting > 0);
  const said = join([
    count ? t("Press a name for the summary; the CV opens on the page.", "{دوس|دوسي} على الاسم يطلع لك ملخصه، والـ CV بيفتح في الصفحة.") : NOTHING,
    input.closed ? t(`${countEn(input.closed, "other is", "others are")} already answered or closed.`, `وفيه ${countAr(input.closed, "واحد تاني", "اتنين تانيين", "تانيين", "تاني")} خلاص اترد عليه أو اتقفل.`) : NOTHING,
    theirs.length ? t(`In your team: ${theirs.map((row) => `${row.name.en} has ${figure(row.waiting)}`).join(", ")}.`, `وفي فريقك: ${theirs.map((row) => `عند ${row.name.ar} ${figure(row.waiting)}`).join("، ")}.`) : NOTHING,
  ]);
  return buildAnswer({
    actions: [openPage("My Candidates", input.href)],
    after: count ? after("They wait for your word, {n}.", "مستنيين رأيك يا {n}.", "care") : undefined,
    cols: count ? [t("Candidate", "المرشح"), t("For the job", "على وظيفة"), t("Experience, years", "الخبرة، سنين"), t("Sent to you", "اتبعت لك"), t("Days left to answer", "أيام باقية للرد")] : [],
    head: count
      ? t(`${countEn(count, "candidate waits", "candidates wait")} for your opinion.`, `${countAr(count, "مرشح واحد مستني", "مرشحين اتنين مستنيين", "مرشحين مستنيين", "مرشح مستني")} رأيك.`)
      : t("No candidate waits for your opinion.", "مفيش مرشحين مستنيين رأيك."),
    line: said.en ? said : t("No CV was sent to you.", "محدش بعت لك CV."),
    next: ["vacp", "horg"],
    num: [2, 4],
    rows: input.rows.map((row) => [pressMore(t(row.name, row.name), "hcv", row.code), words(row.job), row.experience === null ? DASH : figure(row.experience), row.sent ? dayText(row.sent, input.today) : DASH, row.daysLeft === null ? DASH : figure(row.daysLeft)]),
    source: from("My Candidates"),
  });
}

export function candidateAnswer(input: {
  area: string | null;
  background: string | null;
  daysLeft: number | null;
  employer: string | null;
  experience: number | null;
  href: string;
  job: string | null;
  name: string;
  now: string | null;
  sent: string | null;
  today: string;
}): FinoAnswer {
  return buildAnswer({
    actions: [openPage("My Candidates", input.href)],
    cols: [WHAT, VALUE],
    head: t(`${input.name}, for ${input.job ?? "a job not named"}.`, `${input.name}، على وظيفة ${input.job ?? "مش مكتوبة"}.`),
    line:
      input.daysLeft === null
        ? t("Open the page to read the CV and answer.", "{افتح|افتحي} الصفحة علشان {تقرا|تقري} الـ CV و{ترد|تردي}.")
        : t(`You have ${countEn(input.daysLeft, "day")} left to answer; then the CV goes back to recruitment.`, `باقي لك ${daysText(input.daysLeft).ar} للرد، وبعدها الـ CV بيرجع للتوظيف.`),
    next: ["hcv", "vacp"],
    rows: [
      [t("Works now as", "بيشتغل دلوقتي"), words(input.now)],
      [t("At", "في"), words(input.employer)],
      [t("Experience", "الخبرة"), input.experience === null ? DASH : t(countEn(input.experience, "year"), countAr(input.experience, "سنة واحدة", "سنتين", "سنين", "سنة"))],
      [t("Studied", "الدراسة"), words(input.background)],
      [t("Prefers to work in", "عايز يشتغل في"), words(input.area)],
      [t("Sent to you", "اتبعت لك"), input.sent ? dayText(input.sent, input.today) : DASH],
    ],
    source: from("My Candidates"),
  });
}

// ── probation ───────────────────────────────────────────────────────────────────────────────────

export function probationAnswer(input: { href: string; rows: Array<{ area: string | null; code: string; ends: string; overdue: boolean; who: FinoWho }>; today: string }): FinoAnswer {
  const total = input.rows.length;
  const overdue = input.rows.filter((row) => row.overdue).length;
  const soon = input.rows.filter((row) => !row.overdue && daysBetween(input.today, row.ends) <= 30).length;
  return buildAnswer({
    actions: [openPage("Probation Tracker", input.href)],
    cols: total ? [EMPLOYEE, AREA, t("Probation ends", "الاختبار يخلص"), STANDS] : [],
    head: total
      ? !soon
        ? t("No probation ends in the next 30 days.", "مفيش فترة اختبار بتخلص خلال 30 يوم.")
        : t(`${countEn(soon, "probation ends", "probations end")} in the next 30 days.`, `${countAr(soon, "موظف واحد فترة اختباره بتخلص", "موظفين اتنين فترة اختبارهم بتخلص", "موظفين فترة اختبارهم بتخلص", "موظف فترة اختبارهم بتخلص")} خلال 30 يوم.`)
      : t("Nobody you follow is on probation.", "مفيش حد {بتتابعه|بتتابعيه} في فترة اختبار."),
    line: total
      ? join([
          t(`${countEn(total, "person is", "people are")} still open on the tracker.`, `${peopleAr(total)} لسه مفتوحين في المتابعة.`),
          overdue ? t(`${figure(overdue)} ${overdue === 1 ? "has" : "have"} ended with no decision, and ${overdue === 1 ? "comes" : "come"} first.`, `واللي فترتهم خلصت من غير قرار ${figure(overdue)}، ومكتوبين الأول.`) : NOTHING,
        ])
      : t("The tracker is empty for you.", "صفحة المتابعة فاضية عندك."),
    next: ["hfb", "hteam", "horg"],
    rows: input.rows.map((row) => {
      const left = daysBetween(input.today, row.ends);
      return [
        pressMore(row.who.name, "hpro", row.code),
        words(row.area),
        dayText(row.ends, input.today),
        row.overdue
          ? left < 0
            ? t(`Ended ${countEn(-left, "day")} ago, no decision`, `خلصت من ${daysText(-left).ar}، من غير قرار`)
            : t("Ends today, no decision", "بتخلص النهارده، من غير قرار")
          : left === 0
            ? t("Ends today", "بتخلص النهارده")
            : t(`${countEn(left, "day")} left`, `باقي ${daysText(left).ar}`),
      ];
    }),
    show: "cal",
    source: from("Probation Tracker"),
  });
}

export function probationPersonAnswer(input: { above: FinoText | null; area: string | null; ends: string; hired: string | null; href: string; line: string | null; manager: FinoText | null; overdue: boolean; today: string; who: FinoWho }): FinoAnswer {
  const left = daysBetween(input.today, input.ends);
  const ends = dayText(input.ends, input.today);
  return buildAnswer({
    actions: [openPage("Probation Tracker", input.href)],
    cols: [WHAT, VALUE],
    head: input.overdue
      ? t(`${input.who.name.en}'s probation ended on ${ends.en}, and nobody decided yet.`, `فترة اختبار ${input.who.name.ar} خلصت ${ends.ar}، ولسه مفيش قرار.`)
      : t(`${input.who.name.en}'s probation ends on ${ends.en}.`, `فترة اختبار ${input.who.name.ar} بتخلص ${ends.ar}.`),
    line: input.overdue ? t("HR takes the final decision.", "القرار الأخير عند الـ HR.") : t(`${countEn(left, "day")} left. HR takes the final decision.`, `باقي ${daysText(left).ar}. القرار الأخير عند الـ HR.`),
    next: ["hpro", "hfb"],
    rows: [
      [JOB, input.who.job],
      [LINE, words(input.line)],
      [AREA, words(input.area)],
      [t("Joined", "اتعين"), input.hired ? dayText(input.hired, input.today) : DASH],
      [REPORTS, input.manager ?? DASH],
      [t("And above", "واللي فوقه"), input.above ?? DASH],
    ],
    source: from("Probation Tracker"),
  });
}

export function feedbackOwedAnswer(input: { href: string; rows: Array<{ ends: string | null; late: boolean; visitDay: string | null; who: FinoWho }>; today: string }): FinoAnswer {
  const days = input.rows.filter((row) => row.visitDay);
  const late = days.filter((row) => row.late).length;
  const rest = input.rows.length - days.length;
  return buildAnswer({
    actions: [openPage("Probation Tracker", input.href)],
    after: input.rows.length ? after("Write while you remember the day, {n}.", "{اكتب|اكتبي} و{إنت|إنتي} فاكر اليوم يا {n}.", "care") : after("You owe nobody anything, {n}.", "مفيش حد مستني منك حاجة يا {n}.", "proud"),
    cols: input.rows.length ? [EMPLOYEE, t("Probation ends", "الاختبار يخلص"), t("Your double visit", "زيارتك المزدوجة"), t("Your feedback", "رأيك")] : [],
    head: days.length
      ? t(`You owe feedback on ${countEn(days.length, "double-visit day")}.`, `ناقص رأيك في ${countAr(days.length, "يوم زيارات مزدوجة واحد", "يومين زيارات مزدوجة", "أيام زيارات مزدوجة", "يوم زيارات مزدوجة")}.`)
      : t("You owe no probation feedback.", "مفيش رأي مطلوب منك في فترة الاختبار."),
    line:
      input.rows.length === 0
        ? t("No open double-visit day waits for you.", "مفيش يوم زيارات مزدوجة مفتوح مستنيك.")
        : join([
            days.length ? (late ? t(`${figure(late)} ${late === 1 ? "is" : "are"} overdue.`, `المتأخر منهم ${figure(late)}.`) : t("None is overdue.", "مفيش حاجة متأخرة.")) : NOTHING,
            rest ? t(`${countEn(rest, "more person", "more people")} on probation can still have your score, with no visit day opened yet.`, `وممكن {تقيّم|تقيّمي} كمان ${peopleAr(rest)} في فترة الاختبار، لسه مفيش يوم زيارة مفتوح معاك.`) : NOTHING,
          ]),
    next: ["hpro", "hteam"],
    rows: input.rows.map((row) => [
      person(row.who),
      row.ends ? dayText(row.ends, input.today) : DASH,
      row.visitDay ? dayText(row.visitDay, input.today) : t("Not opened yet", "لسه متفتحش"),
      row.visitDay ? (row.late ? t("Overdue", "متأخر") : t("Waiting for you", "مستنيك")) : DASH,
    ]),
    source: from("Probation Tracker"),
  });
}

// ── attendance and excuses ──────────────────────────────────────────────────────────────────────

/** One day that is not a plain full day. A day with no record is never called an absence. */
export type OddDay = { day: string; early: number; excused: boolean; firstPunch: string; kind: "late" | "none" | "short" | "single"; lastPunch: string; late: number; worked: string };
export type MonthDays = { days: OddDay[]; recorded: number };

const clock = (punch: string): Cell => (punch ? t(punch, punch.replace(/AM$/i, "صباحاً").replace(/PM$/i, "مساءً")) : DASH);
const minutes = (count: number): FinoText => (count < 60 ? t(countEn(count, "minute"), countAr(count, "دقيقة واحدة", "دقيقتين", "دقايق", "دقيقة")) : t(`${Math.floor(count / 60)}h ${count % 60}m`, `${Math.floor(count / 60)} س ${count % 60} د`));
const count = (days: OddDay[], kind: OddDay["kind"]) => days.filter((day) => day.kind === kind).length;

function dayWords(day: OddDay): FinoText {
  if (day.kind === "none") return t("No record", "مفيش تسجيل");
  if (day.kind === "single") return t("One punch only", "بصمة واحدة بس");
  if (day.kind === "short") return t(`Short day, ${day.worked} worked`, `يوم ناقص، اشتغل ${day.worked}`);
  const late = minutes(day.late);
  const early = minutes(day.early);
  // On a late day the page's minutes hold an early leave of the same day too, so both are named.
  const what = [day.late ? t(`${late.en} late or out early`, `تأخير أو خروج بدري ${late.ar}`) : null, day.early ? t(`left ${early.en} early`, `خروج بدري ${early.ar}`) : null].filter((part) => part !== null);
  if (day.excused) what.push(t("with an approved excuse", "بإذن معتمد"));
  return listed(what);
}

const attendanceRows = (days: OddDay[], today: string): Cell[][] => days.map((day) => [dayText(day.day, today), clock(day.firstPunch), clock(day.lastPunch), dayWords(day)]);
const ATTENDANCE_COLS = [DAY, t("In", "دخول"), t("Out", "خروج"), t("What happened", "إيه اللي حصل")];

function monthLine(days: OddDay[]): FinoText {
  const none = count(days, "none");
  const single = count(days, "single");
  const short = count(days, "short");
  const excused = days.filter((day) => day.kind === "late" && day.excused).length;
  return join([
    excused ? t(`With an approved excuse: ${daysText(excused).en}.`, `بإذن معتمد: ${daysText(excused).ar}.`) : NOTHING,
    short ? t(`${countEn(short, "other day was", "other days were")} short of hours.`, `وفيه ${daysText(short).ar} كمان ساعاته ناقصة.`) : NOTHING,
    t(`${countEn(single, "day has", "days have")} one punch only, and ${countEn(none, "working day has", "working days have")} no record.`, `بصمة واحدة بس في ${daysText(single).ar}، ومفيش تسجيل في ${daysText(none).ar}.`),
    none ? t("No record is not an absence: it can be the field, leave or a trip.", "مفيش تسجيل مش معناها غياب: ممكن فيلد أو إجازة أو مأمورية.") : NOTHING,
  ]);
}

const fullLine = (recorded: number): FinoText =>
  recorded ? t(`${countEn(recorded, "day")} recorded so far, with nothing missing.`, `المتسجل لحد دلوقتي ${daysText(recorded).ar}، ومفيش حاجة ناقصة.`) : t("Nothing is recorded this month yet.", "لسه مفيش حاجة متسجلة الشهر ده.");
const noDays = t("0 days", "ولا يوم");
const dayCount = (n: number): FinoText => (n === 0 ? noDays : daysText(n));

export function myAttendanceAnswer(input: MonthDays & { href: string; month: string; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const late = count(input.days, "late");
  return buildAnswer({
    actions: [openPage("Attendance Analytics", input.href)],
    after: input.days.length ? after("A day that is wrong can be disputed from the page, {n}.", "لو فيه يوم غلط {اعترض|اعترضي} عليه من الصفحة يا {n}.", "care") : after("Every day is clean, {n}.", "كل أيامك مظبوطة يا {n}.", "proud"),
    cols: input.days.length ? ATTENDANCE_COLS : [],
    head: late
      ? t(`You came late or left early on ${daysText(late).en} in ${month.en}.`, `عندك تأخير أو خروج بدري في ${daysText(late).ar} في ${month.ar}.`)
      : t(`No late arrival and no early leave in ${month.en}.`, `مفيش تأخير ولا خروج بدري في ${month.ar}.`),
    line: input.days.length ? monthLine(input.days) : fullLine(input.recorded),
    next: ["hxc", "hatm", "ded"],
    rows: attendanceRows(input.days, input.today),
    show: "cal",
    source: from("Attendance Analytics"),
  });
}

export function teamAttendanceAnswer(input: { href: string; month: string; team: Array<MonthDays & { code: string; who: FinoWho }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const some = input.team.filter((row) => count(row.days, "late") > 0).length;
  return buildAnswer({
    actions: [openPage("Attendance Analytics", input.href)],
    cols: input.team.length ? [EMPLOYEE, t("Days recorded", "أيام متسجلة"), t("Late or left early", "تأخير أو خروج بدري"), t("One punch", "بصمة واحدة"), t("No record", "مفيش تسجيل")] : [],
    head: input.team.length
      ? some
        ? t(`${countEn(some, "person", "people")} in your team came late or left early in ${month.en}.`, `فيه تأخير أو خروج بدري في ${month.ar} عند ${peopleAr(some)} في فريقك.`)
        : t(`Nobody in your team came late or left early in ${month.en}.`, `مفيش حد في فريقك اتأخر أو خرج بدري في ${month.ar}.`)
      : t("You have nobody on the fingerprint page.", "مفيش حد تحتك في صفحة البصمة."),
    line: input.team.length ? t("Press a name for the days. No record is not an absence: it can be the field, leave or a trip.", "{دوس|دوسي} على الاسم تطلع لك الأيام. مفيش تسجيل مش معناها غياب: ممكن فيلد أو إجازة أو مأمورية.") : t("It shows your own days only.", "بتوريك أيامك إنت بس."),
    next: ["hatt", "hteam", "hlvt"],
    num: [1, 2, 3, 4],
    rows: input.team.map((row) => [pressMore(row.who.name, "hatm", row.code), figure(row.recorded), figure(count(row.days, "late")), figure(count(row.days, "single")), figure(count(row.days, "none"))]),
    source: from("Attendance Analytics"),
  });
}

export function personAttendanceAnswer(input: MonthDays & { href: string; month: string; today: string; who: FinoWho }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const late = count(input.days, "late");
  return buildAnswer({
    actions: [openPage("Attendance Analytics", input.href)],
    cols: input.days.length ? ATTENDANCE_COLS : [],
    head: late
      ? t(`${input.who.name.en} in ${month.en}: late or left early on ${daysText(late).en}.`, `${input.who.name.ar} في ${month.ar}: تأخير أو خروج بدري في ${daysText(late).ar}.`)
      : t(`${input.who.name.en} in ${month.en}: no late arrival, no early leave.`, `${input.who.name.ar} في ${month.ar}: مفيش تأخير ولا خروج بدري.`),
    line: input.days.length ? monthLine(input.days) : fullLine(input.recorded),
    next: ["hatm", "hlvt"],
    rows: attendanceRows(input.days, input.today),
    source: from("Attendance Analytics"),
  });
}

const EXCUSE_STATE: Record<string, FinoText> = {
  approved: t("Approved", "اتوافق عليه"),
  pending_manager: t("Waiting", "لسه مستني"),
  rejected: t("Refused", "اترفض"),
  returned_to_employee: t("Sent back to you", "رجع لك"),
};
export const excusePart = (part: string): FinoText => (part === "morning" ? t("morning", "الصبح") : t("afternoon", "بعد الضهر"));

export function myExcusesAnswer(input: { allowance: number; href: string; left: number; month: string; rows: Array<{ day: string; manager: FinoText | null; part: string; state: string }>; today: string; used: number }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const waiting = input.rows.find((row) => row.state === "pending_manager");
  return buildAnswer({
    actions: [openPage("Excuses", input.href)],
    after: input.left > 0 ? after("Use them well, {n}.", "{استخدمهم|استخدميهم} صح يا {n}.", "smile") : after("The next month starts fresh, {n}.", "الشهر الجاي بيبدأ من جديد يا {n}.", "care"),
    cols: input.rows.length ? [DAY, t("Part of the day", "الوقت"), MANAGER, STANDS] : [],
    head:
      input.left > 0
        ? t(`You have ${countEn(input.left, "excuse")} left in ${month.en}.`, `باقي لك ${countAr(input.left, "إذن واحد", "إذنين", "أذونات", "إذن")} في ${month.ar}.`)
        : t(`You have no excuse left in ${month.en}.`, `مفيش أذونات باقية لك في ${month.ar}.`),
    line: join([
      t(`Used: ${figure(input.used)} of ${figure(input.allowance)}.`, `المستخدم: ${figure(input.used)} من ${figure(input.allowance)}.`),
      waiting ? t(`One waits for ${waiting.manager?.en ?? "your manager"}.`, `وفيه واحد مستني ${waiting.manager?.ar ?? "مديرك"}.`) : NOTHING,
    ]),
    next: ["hatt", "left"],
    rows: input.rows.map((row) => [dayText(row.day, input.today), excusePart(row.part), row.manager ?? DASH, EXCUSE_STATE[row.state] ?? DASH]),
    source: from("Excuses"),
  });
}

// ── their own trips and expenses ────────────────────────────────────────────────────────────────

const PLACE = t("Where", "فين");
const AMOUNT = t("Claimed, EGP", "المطلوب، جنيه");
export type TripState = "approved" | "old" | "pending" | "rejected";
const TRIP: Record<TripState, FinoText> = {
  approved: t("Approved", "اتوافق عليها"),
  old: t("From the old records", "من السجلات القديمة"),
  pending: t("Waiting for HR", "مستنية الـ HR"),
  rejected: t("Refused", "اترفضت"),
};
export type Trip = { amount: number; approved: number | null; day: string; km: number | null; place: string; state: TripState };

const tripsAr = (n: number) => countAr(n, "مأمورية واحدة", "مأموريتين", "مأموريات", "مأمورية");
const sum = (trips: Trip[], of: (trip: Trip) => number) => trips.reduce((total, trip) => total + of(trip), 0);

export function myTripsAnswer(input: { href: string; months: Array<{ month: string; trips: Trip[] }>; today: string }): FinoAnswer {
  const trips = input.months.flatMap((row) => row.trips);
  const waiting = trips.filter((trip) => trip.state === "pending");
  return buildAnswer({
    actions: [openPage("Expense Dashboard", input.href)],
    cols: trips.length ? [t("Month", "الشهر"), t("Trips", "المأموريات"), t("Kilometres", "كيلومترات"), AMOUNT, t("Waiting", "مستنية")] : [],
    head: trips.length
      ? t(`You have ${countEn(trips.length, "trip")} on the dashboard, EGP ${wholeText(sum(trips, (trip) => trip.amount))} claimed.`, `عندك ${tripsAr(trips.length)} في الصفحة، بمطلوب ${wholeText(sum(trips, (trip) => trip.amount))} جنيه.`)
      : t("You have no trip on the dashboard.", "مفيش مأموريات ليك في الصفحة."),
    line: trips.length
      ? waiting.length
        ? t(`${countEn(waiting.length, "trip waits", "trips wait")} for HR, EGP ${wholeText(sum(waiting, (trip) => trip.amount))}. Press a month for its trips.`, `${tripsAr(waiting.length)} لسه مع الـ HR، بـ ${wholeText(sum(waiting, (trip) => trip.amount))} جنيه. {دوس|دوسي} على الشهر تطلع مأمورياته.`)
        : t("None waits for HR. Press a month for its trips.", "مفيش حاجة مستنية الـ HR. {دوس|دوسي} على الشهر تطلع مأمورياته.")
      : t("A trip shows here after you send its claim.", "المأمورية بتظهر هنا بعد ما {تبعت|تبعتي} طلبها."),
    next: ["hclm", "exp"],
    num: [1, 2, 3, 4],
    rows: input.months.map((row) => [pressMore(monthText(row.month, input.today), "hexp", row.month), figure(row.trips.length), wholeText(sum(row.trips, (trip) => trip.km ?? 0)), wholeText(sum(row.trips, (trip) => trip.amount)), figure(row.trips.filter((trip) => trip.state === "pending").length)]),
    show: "coin",
    source: from("Expense Dashboard"),
  });
}

export function monthTripsAnswer(input: { href: string; month: string; today: string; trips: Trip[] }): FinoAnswer {
  const month = monthText(input.month, input.today);
  return buildAnswer({
    actions: [openPage("Expense Dashboard", input.href)],
    cols: [DAY, PLACE, t("Kilometres", "كيلومترات"), AMOUNT, STANDS],
    head: t(`${countEn(input.trips.length, "trip")} in ${month.en}, EGP ${wholeText(sum(input.trips, (trip) => trip.amount))} claimed.`, `${tripsAr(input.trips.length)} في ${month.ar}، بمطلوب ${wholeText(sum(input.trips, (trip) => trip.amount))} جنيه.`),
    line: input.trips.some((trip) => trip.approved !== null && trip.approved !== trip.amount) ? t("Where HR approved another amount, it is written beside the trip.", "لو الـ HR وافق على مبلغ تاني، مكتوب جنب المأمورية.") : t("Your own trips only.", "مأمورياتك إنت بس."),
    next: ["hexp", "hclm"],
    num: [2, 3],
    rows: input.trips.map((trip) => [
      dayText(trip.day, input.today),
      words(trip.place),
      trip.km === null ? DASH : wholeText(trip.km),
      wholeText(trip.amount),
      trip.state === "approved" && trip.approved !== null && trip.approved !== trip.amount ? t(`Approved, EGP ${wholeText(trip.approved)}`, `اتوافق على ${wholeText(trip.approved)} جنيه`) : TRIP[trip.state],
    ]),
    source: from("Expense Dashboard"),
  });
}

export type ClaimState = "arrival_photo" | "departure_photo" | "inconsistent" | "paid" | "passed" | "rejected" | "review" | "workload";
const CLAIM: Record<ClaimState, FinoText> = {
  arrival_photo: t("Your arrival photo", "صورة الوصول منك"),
  departure_photo: t("Your departure photo", "صورة المغادرة منك"),
  inconsistent: t("HR to check the claim", "الـ HR يراجع الطلب"),
  paid: t("Paid", "اتدفعت"),
  passed: t("Approved", "اتوافق عليها"),
  rejected: t("Refused", "اترفضت"),
  review: t("The HR Manager's decision", "قرار مدير الموارد البشرية"),
  workload: t("The day's visits to arrive from Phoenix CRM", "زيارات اليوم توصل من Phoenix CRM"),
};
const SETTLED: ReadonlySet<ClaimState> = new Set(["paid", "passed", "rejected"]);

export function myClaimsAnswer(input: { claims: Array<{ amount: number; day: string; end: string; place: string; sent: string; state: ClaimState }>; href: string; owed: number | null; today: string }): FinoAnswer {
  const waiting = input.claims.filter((claim) => !SETTLED.has(claim.state));
  const settled = input.claims.length - waiting.length;
  const total = waiting.reduce((all, claim) => all + claim.amount, 0);
  const claimsAr = (n: number) => countAr(n, "طلب واحد", "طلبين", "طلبات", "طلب");
  return buildAnswer({
    actions: [openPage("Submit Expense", input.href)],
    after: waiting.length ? after("I will not call it approved before HR does, {n}.", "مش هقول اتوافق قبل ما الـ HR يقول يا {n}.", "care") : undefined,
    cols: input.claims.length ? [t("Trip", "المأمورية"), PLACE, AMOUNT, t("Sent", "اتبعت"), t("Waiting for", "مستني إيه")] : [],
    head: waiting.length
      ? t(`${countEn(waiting.length, "expense claim of yours waits", "expense claims of yours wait")}, EGP ${wholeText(total)}.`, `${claimsAr(waiting.length)} مصاريف ليك لسه في الانتظار، بـ ${wholeText(total)} جنيه.`)
      : t("No expense claim of yours waits.", "مفيش طلب مصاريف ليك مستني."),
    line: join([
      input.claims.length
        ? settled
          ? t(`${countEn(settled, "claim is", "claims are")} already settled.`, `واللي اتقفل قبل كده ${claimsAr(settled)}.`)
          : NOTHING
        : t("You have sent no claim yet.", "لسه {مبعتش|مبعتيش} أي طلب."),
      input.owed === null ? t("I could not read whether a ticket or a photo is still needed from you.", "مقدرتش أقرا لو لسه ناقص منك تذكرة أو صورة.") : input.owed ? t(`${countEn(input.owed, "trip still needs", "trips still need")} a ticket or a photo from you.`, `و${tripsAr(input.owed)} لسه ناقصها منك تذكرة أو صورة.`) : NOTHING,
    ]),
    next: ["hexp", "exp"],
    num: [2],
    rows: [...waiting, ...input.claims.filter((claim) => SETTLED.has(claim.state))].map((claim) => [spanText(claim.day, claim.end, input.today), words(claim.place), wholeText(claim.amount), dayText(claim.sent, input.today), CLAIM[claim.state]]),
    show: waiting.length ? "coin" : undefined,
    source: from("Submit Expense"),
  });
}

// ── their own requests and papers ───────────────────────────────────────────────────────────────

const REPORT: Record<string, FinoText> = { closed: t("Closed", "اتقفل"), under_assessment: t("Being assessed", "بيتراجع") };

export function myReportsAnswer(input: { href: string; rows: Array<{ due: string | null; medicines: string; sent: string; state: string }>; today: string; total: number }): FinoAnswer {
  const open = input.rows.filter((row) => row.state !== "closed").length;
  return buildAnswer({
    actions: [openPage("Report It", input.href)],
    after: after("One side effect reported can save somebody, {n}.", "بلاغ واحد عن عرض جانبي ممكن ينقذ حد يا {n}.", "care"),
    cols: input.rows.length ? [t("Sent", "اتبعت"), t("Medicine", "الدواء"), STANDS] : [],
    head: input.total
      ? t(`You sent ${countEn(input.total, "side-effect report")}.`, `{بعت|بعتي} ${countAr(input.total, "بلاغ واحد", "بلاغين", "بلاغات", "بلاغ")} عن أعراض جانبية.`)
      : t("You have sent no side-effect report.", "لسه {مبعتش|مبعتيش} أي بلاغ عن أعراض جانبية."),
    line: input.total
      ? t(open ? `${countEn(open, "report is", "reports are")} still open with drug safety.` : "They are all closed.", open ? `${countAr(open, "بلاغ واحد لسه مفتوح", "بلاغين لسه مفتوحين", "بلاغات لسه مفتوحة", "بلاغ لسه مفتوح")} عند السلامة الدوائية.` : "كلهم اتقفلوا.")
      : t("If a doctor or a patient tells you about a side effect of any of our products, send it from Report It the same day.", "لو دكتور أو مريض قال لك على عرض جانبي لأي منتج عندنا، {ابعته|ابعتيه} من Report It في نفس اليوم."),
    next: ["hph", "hsup"],
    rows: input.rows.map((row) => [dayText(row.sent, input.today), words(row.medicines), REPORT[row.state] ?? t("Received", "وصل")]),
    source: from("Report It"),
  });
}

const SUPPORT: Record<string, FinoText> = {
  Closed: t("Closed", "اتقفل"),
  "In Progress": t("HR is working on it", "الـ HR شغال عليه"),
  Pending: t("HR has not started it yet", "الـ HR لسه مبدأش فيه"),
  Resolved: t("Solved", "اتحل"),
};

export function mySupportAnswer(input: { href: string; rows: Array<{ sent: string; state: string; subject: string }>; today: string }): FinoAnswer {
  const open = input.rows.filter((row) => row.state === "Pending" || row.state === "In Progress");
  const oldest = Math.max(0, ...open.map((row) => daysBetween(row.sent, input.today)));
  return buildAnswer({
    actions: [openPage("Request Support", input.href)],
    cols: input.rows.length ? [t("Asked for", "الطلب"), t("Sent", "اتبعت"), STANDS] : [],
    head: open.length
      ? t(`${countEn(open.length, "HR request of yours is", "HR requests of yours are")} still open.`, `${countAr(open.length, "طلب واحد ليك لسه مفتوح", "طلبين ليك لسه مفتوحين", "طلبات ليك لسه مفتوحة", "طلب ليك لسه مفتوح")} عند الـ HR.`)
      : t("No HR request of yours is open.", "مفيش طلب ليك مفتوح عند الـ HR."),
    line: open.length
      ? t(oldest ? `The oldest was sent ${countEn(oldest, "day")} ago.` : "Sent today.", oldest ? `الأقدم اتبعت من ${daysText(oldest).ar}.` : "اتبعت النهارده.")
      : input.rows.length
        ? t("What you sent before is here.", "اللي {بعته|بعتيه} قبل كده هنا.")
        : t("You have sent none. Write what you need on the page and HR answers there.", "لسه {مبعتش|مبعتيش} حاجة. {اكتب|اكتبي} طلبك في الصفحة والـ HR بيرد هناك."),
    next: ["hph", "hcard", "disp"],
    rows: input.rows.map((row) => [row.subject, dayText(row.sent, input.today), SUPPORT[row.state] ?? DASH]),
    source: from("Request Support"),
  });
}

export function phoenixSupportAnswer(input: { closed: "off" | "seat" | null; href: string }): FinoAnswer {
  const off = input.closed !== null;
  return buildAnswer({
    actions: [openPage("Phoenix Support", input.href)],
    cols: off ? [] : [t("Step", "الخطوة"), t("What to do", "تعمل إيه")],
    head: off ? t("Phoenix Support cannot be opened just now.", "Phoenix Support مش متاح دلوقتي.") : t("Phoenix Support answers you on Telegram, at any time.", "Phoenix Support بيرد عليك على تليجرام في أي وقت."),
    line:
      input.closed === "seat"
        ? t("Leave the seat view first: it answers people as themselves.", "{اخرج|اخرجي} من عرض المقعد الأول: هو بيرد على كل واحد بنفسه.")
        : off
          ? t("Send what you need from Request Support, or try again later.", "{ابعت|ابعتي} طلبك من Request Support، أو {جرب|جربي} بعدين.")
          : t("Write in Arabic or English: a page that does not open, or how to do something.", "{اكتب|اكتبي} عربي أو إنجليزي: صفحة مش بتفتح، أو حاجة مش {عارف|عارفة} تتعمل إزاي."),
    next: ["hsup", "hrep"],
    num: off ? [] : [0],
    rows: off
      ? []
      : [
          ["1", t("Open the Phoenix Support page and press the Telegram button.", "{افتح|افتحي} صفحة Phoenix Support و{دوس|دوسي} على زرار تليجرام.")],
          ["2", t("In Telegram, press START.", "في تليجرام {دوس|دوسي} START.")],
          ["3", t("Write your question or send a picture of the screen.", "{اكتب|اكتبي} سؤالك أو {ابعت|ابعتي} صورة الشاشة.")],
        ],
    source: from("Phoenix Support"),
  });
}

/** The lines printed on a card or in a signature; an empty one is said to be missing. */
export type PaperLines = { email: string; line: string; mobile: string; name: string; title: string };
const PAPER: ReadonlyArray<readonly [keyof PaperLines, FinoText]> = [
  ["name", t("Name", "الاسم")],
  ["title", JOB],
  ["line", t("Line and area", "اللاين والمنطقة")],
  ["mobile", t("Mobile", "الموبايل")],
  ["email", t("Email", "الإيميل")],
];
const paperRows = (lines: PaperLines): Cell[][] => PAPER.map(([key, label]) => [label, lines[key].trim() || t("Missing", "ناقص")]);
const missing = (lines: PaperLines) => PAPER.filter(([key]) => !lines[key].trim()).map(([, label]) => label);

const CARD: Record<string, FinoText> = {
  Cancelled: t("It was cancelled", "اتلغى"),
  "In Progress": t("It is being prepared", "بيتجهز"),
  Pending: t("HR has not started it yet", "الـ HR لسه مبدأش فيه"),
  Printed: t("It is printed", "اتطبع"),
};

export function myCardAnswer(input: { card: PaperLines | null; href: string; requests: Array<{ sent: string; state: string }>; today: string }): FinoAnswer {
  const last = input.requests[0] ?? null;
  const state = last ? CARD[last.state] ?? DASH : null;
  const sent = last ? dayText(last.sent, input.today) : null;
  const gaps = input.card ? missing(input.card) : [];
  return buildAnswer({
    actions: [openPage("Business Cards", input.href)],
    cols: input.card ? [t("On the card", "على الكارت"), VALUE] : [],
    head: state ? t(`Your last card request: ${state.en.charAt(0).toLowerCase()}${state.en.slice(1)}.`, `آخر طلب كارت ليك: ${state.ar}.`) : t("You have asked for no business card.", "لسه {مطلبتش|مطلبتيش} كارت شخصي."),
    line: join([
      sent ? t(`You asked on ${sent.en}.`, `{طلبته|طلبتيه} ${sent.ar}.`) : t("Ask for it from the page; HR prints it.", "{اطلبه|اطلبيه} من الصفحة، والـ HR بيطبعه."),
      input.card ? (gaps.length ? t(`Missing on it: ${listed(gaps).en}.`, `ناقص عليه: ${listed(gaps).ar}.`) : t("The table shows what it would say today.", "الجدول فيه اللي هيتكتب عليه النهارده.")) : t("Your card could not be built from your record; HR can correct it.", "الكارت متعملش من بياناتك، والـ HR يقدر يصلحها."),
    ]),
    next: ["hsig", "hsup"],
    rows: input.card ? paperRows(input.card) : [],
    source: from("Business Cards"),
  });
}

export function mySignatureAnswer(input: { href: string; lines: PaperLines | null }): FinoAnswer {
  const gaps = input.lines ? missing(input.lines) : [];
  return buildAnswer({
    actions: [openPage("Email Signature", input.href)],
    cols: input.lines ? [t("In the signature", "في التوقيع"), VALUE] : [],
    head: input.lines ? t("Your email signature is ready to copy.", "توقيع الإيميل بتاعك جاهز للنسخ.") : t("Your email signature cannot be built yet.", "توقيع الإيميل بتاعك لسه مش جاهز."),
    line: input.lines
      ? join([
          gaps.length ? t(`Missing: ${listed(gaps).en}. HR can add it to your record.`, `ناقص: ${listed(gaps).ar}. الـ HR يقدر يضيفه.`) : NOTHING,
          t("Copy it once from the page and paste it in your mail app.", "{انسخه|انسخيه} مرة من الصفحة و{حطه|حطيه} في برنامج الإيميل."),
        ])
      : t("Your name is missing from your record. Ask HR to add it.", "اسمك ناقص في بياناتك. {اطلب|اطلبي} من الـ HR يضيفه."),
    next: ["hcard", "hsup"],
    rows: input.lines ? paperRows(input.lines) : [],
    source: from("Email Signature"),
  });
}

// ── the vacation report ─────────────────────────────────────────────────────────────────────────

export type LeaveState = "approved" | "cancelled" | "rejected" | "returned" | "waiting";
export type LeaveRow = { days: number; end: string; start: string; state: LeaveState };
const LEAVE_STATE: Record<LeaveState, FinoText> = {
  approved: t("Approved", "متوافق عليها"),
  cancelled: t("Cancelled", "اتلغت"),
  rejected: t("Refused", "اترفضت"),
  returned: t("Sent back", "رجعت للتعديل"),
  waiting: t("Waiting", "لسه مستنية"),
};

/** Somebody can have taken more than the year gives: that is said in words, never as "-1 days left". */
const balance = (left: number): FinoText => (left < 0 ? t(`${daysText(-left).en} over`, `زيادة ${daysText(-left).ar}`) : t(figure(left), figure(left)));

export function leaveReportAnswer(input: { href: string; people: Array<{ code: string; leave: LeaveRow[]; left: number | null; who: FinoWho }>; today: string }): FinoAnswer {
  const real = (row: LeaveRow) => row.state === "approved";
  const off = input.people.filter((one) => one.leave.some((row) => real(row) && row.start <= input.today && row.end >= input.today));
  const coming = input.people.flatMap((one) => one.leave.filter((row) => real(row) && row.start > input.today).map((row) => ({ row, who: one.who }))).sort((a, b) => a.row.start.localeCompare(b.row.start));
  const next = coming[0];
  const nextDay = next ? spanText(next.row.start, next.row.end, input.today) : null;
  return buildAnswer({
    actions: [openPage("Vacation Report", input.href)],
    cols: input.people.length ? [EMPLOYEE, JOB, t("Last or next leave", "آخر أو أقرب إجازة"), t("Yearly days left", "باقي من السنوي")] : [],
    head: input.people.length
      ? off.length
        ? t(`${listed(off.map((one) => one.who.name)).en} ${off.length === 1 ? "is" : "are"} on leave today.`, `إجازة النهارده: ${listed(off.map((one) => one.who.name)).ar}.`)
        : t("Nobody on your report is on leave today.", "مفيش حد عندك في التقرير إجازة النهارده.")
      : t("Your vacation report shows nobody but you.", "تقرير الإجازات عندك مفيهوش حد غيرك."),
    line: !input.people.length ? t("Your own leave is in the same page.", "إجازاتك إنت في نفس الصفحة.") : next && nextDay ? t(`Next: ${next.who.name.en}, ${nextDay.en}.`, `الجاية: ${next.who.name.ar}، ${nextDay.ar}.`) : t("No approved leave is coming. Press a name for all of their leave.", "مفيش إجازة معتمدة جاية. {دوس|دوسي} على الاسم تطلع كل إجازاته."),
    next: ["hlv", "left", "hatm"],
    num: [3],
    rows: input.people.map((one) => {
      const mine = one.leave.filter(real);
      const ahead = mine.filter((row) => row.end >= input.today).sort((a, b) => a.start.localeCompare(b.start))[0];
      const last = ahead ?? [...mine].sort((a, b) => b.start.localeCompare(a.start))[0];
      return [pressMore(one.who.name, "hlvt", one.code), one.who.job, last ? spanText(last.start, last.end, input.today) : DASH, one.left === null ? DASH : balance(one.left)];
    }),
    show: "hol",
    source: from("Vacation Report"),
  });
}

export function personLeaveAnswer(input: { href: string; leave: LeaveRow[]; left: number | null; today: string; who: FinoWho }): FinoAnswer {
  const taken = input.leave.filter((row) => row.state === "approved");
  const days = taken.reduce((total, row) => total + row.days, 0);
  return buildAnswer({
    actions: [openPage("Vacation Report", input.href)],
    cols: input.leave.length ? [t("Leave", "الإجازة"), t("Days", "الأيام"), STANDS] : [],
    head: input.leave.length
      ? t(`${input.who.name.en}: ${countEn(taken.length, "approved leave")}, ${dayCount(days).en} in all.`, `${input.who.name.ar}: ${countAr(taken.length, "إجازة واحدة معتمدة", "إجازتين معتمدين", "إجازات معتمدة", "إجازة معتمدة")}، مجموعها ${dayCount(days).ar}.`)
      : t(`${input.who.name.en} has no leave on the report.`, `مفيش إجازات لـ ${input.who.name.ar} في التقرير.`),
    line: input.left === null ? t("The yearly balance is not on the report.", "الرصيد السنوي مش مكتوب في التقرير.") : input.left < 0 ? t(`Taken above the yearly leave: ${daysText(-input.left).en}.`, `الزيادة عن السنوي: ${daysText(-input.left).ar}.`) : t(`${dayCount(input.left).en} of the yearly leave left.`, `باقي من السنوي ${dayCount(input.left).ar}.`),
    next: ["hlvt", "hlv"],
    num: [1],
    rows: input.leave.map((row) => [spanText(row.start, row.end, input.today), figure(row.days), LEAVE_STATE[row.state]]),
    source: from("Vacation Report"),
  });
}
