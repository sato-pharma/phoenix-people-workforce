/**
 * What Fino says about field work: customers, visits, plans and the KPIs. Pure, like answers.ts: the figures come from
 * the page (src/lib/fino/field-sources.ts).
 *
 * AM, PM and Pharmacies are three counts, always side by side and never one sum. A medical rep is told about their own
 * work and nothing else: no distance, no check, no flag, and nobody to compare with (Phoenix CRM's first golden rule).
 */
import { AREA, buildAnswer, DASH, from, LINE, MANAGER, openPage, person, t, type Cell, type FinoWho } from "./answers.ts";
import { classAText, pressRep, repActions } from "./team-answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { whenText } from "./clarify.ts";
import { customerKey, type CustomerAspect } from "./customers.ts";
import { clockText, countAr, countEn, dayText, daysText, figure, monthText, weekdayText } from "./words.ts";

const CUSTOMER = t("Customer", "العميل");
const REP = t("Rep", "المندوب");
const BRICK = t("Brick", "البريك");
const AM = t("AM", "AM");
const PM = t("PM", "PM");
const PHARMACIES = t("Pharmacies", "الصيدليات");
const CUSTOMERS = t("Customers", "العملاء");
const NEVER = t("Not yet", "لسه");
const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const customersAr = (count: number) => countAr(count, "عميل واحد", "عميلين", "عملاء", "عميل");

/** Visits, the three apart: "3 AM, 8 PM and 4 pharmacy visits". */
export type FinoVisits = { am: number; pharmacies: number; pm: number };
const visitsText = (visits: FinoVisits): FinoText =>
  t(`${figure(visits.am)} AM, ${figure(visits.pm)} PM and ${figure(visits.pharmacies)} pharmacy visits`, `${figure(visits.am)} زيارة AM و${figure(visits.pm)} PM و${figure(visits.pharmacies)} صيدليات`);

/** Phoenix CRM asks this phone for a fingerprint first, and Fino does not go round it. */
export function lockedAnswer(href: string): FinoAnswer {
  return buildAnswer({
    actions: [openPage("Phoenix CRM", href)],
    after: { ar: ["بصمتك الأول يا {n}، وبعدها أنا معاك.", ""], en: ["Your fingerprint first, {n}, then I am all yours.", ""], feel: "smile" },
    head: t("Phoenix CRM is closed on this phone.", "Phoenix CRM مقفول على الموبايل ده."),
    line: t("Open it with your fingerprint or face, then ask me again.", "{افتحه|افتحيه} ببصمتك أو وشك، و{اسألني|اسأليني} تاني."),
    next: ["kpi", "tar", "rank"],
    source: from("Phoenix CRM"),
  });
}

// ── the medical rep ─────────────────────────────────────────────────────────────────────────────

/** `id`: the asker's own customer, so a press on the name opens the card. */
export type FinoCustomer = { brick: string | null; grade: string | null; id?: string; lastVisit: string | null; list: string; name: string };

const pressCustomer = ({ id, name }: Pick<FinoCustomer, "id" | "name">): Cell => (id ? { href: `ask:@${customerKey(id)}`, text: same(name) } : same(name));

const listText = (row: Pick<FinoCustomer, "grade" | "list">): FinoText => (row.grade ? t(`${row.list}, class ${row.grade}`, `${row.list}، كلاس ${row.grade}`) : same(row.list));

/** The rep's AM and PM customers with no visit this month. Pharmacies have no monthly number, so they are not here. */
export function stillToVisitAnswer(input: { customers: FinoCustomer[]; href: string; today: string; total: number }): FinoAnswer {
  const month = monthText(input.today.slice(0, 7), input.today);
  const left = [...input.customers].sort((a, b) => (a.lastVisit ?? "").localeCompare(b.lastVisit ?? "") || a.name.localeCompare(b.name));
  const of = (list: string) => left.filter((row) => row.list === list).length;
  const classA = classAText(left);
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: left.length
      ? { ar: ["اللي مستني أكتر مكتوب الأول يا {n}.", ""], en: ["The longest wait is first, {n}.", ""], feel: "smile" }
      : { ar: ["مفيش عميل ناقص يا {n}!", ""], en: ["Not one is left, {n}!", ""], feel: "cheer" },
    cols: [CUSTOMER, t("List", "اللستة"), BRICK, t("Last visit", "آخر زيارة")],
    head: !input.total
      ? t("I found no customers on your list.", "ملقتش عملاء على لستتك.")
      : left.length
        ? t(`Still to visit in ${month.en}: ${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers.`, `لسه مزرتهمش في ${month.ar}: ${figure(of("AM"))} AM و${figure(of("PM"))} PM.`)
        : t(`You visited every AM and PM customer in ${month.en}.`, `زرت كل عملاء الـ AM والـ PM في ${month.ar}.`),
    line: left.length
      ? t(`${classA.en}Pharmacies are not in this list.`, `${classA.ar}الصيدليات مش في القايمة دي.`)
      : t("Pharmacies are not in this list.", "الصيدليات مش في القايمة دي."),
    next: ["plan", "doc", "kpi"],
    rows: left.map((row) => [pressCustomer(row), listText(row), orDash(row.brick), row.lastVisit ? dayText(row.lastVisit, input.today) : NEVER]),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

export type FinoWindow = { end: number | null; start: number };

const windowText = ({ end, start }: FinoWindow): FinoText =>
  end === null ? t(`From ${clockText(start).en}`, `من ${clockText(start).ar}`) : t(`${clockText(start).en} to ${clockText(end).en}`, `${clockText(start).ar} لـ ${clockText(end).ar}`);

const windowsText = (windows: FinoWindow[]): FinoText => {
  const texts = [...windows].sort((a, b) => a.start - b.start).map(windowText);
  return t(texts.map((text) => text.en).join(", "), texts.map((text) => text.ar).join("، "));
};

/** The next day the customer stands in the rep's own plan. */
export type FinoNextPlan = {
  day: string | null;
  status: FinoPlanStatus;
  /** The last day a plan of theirs reaches; null when no plan is made from today on. */
  through: string | null;
};

const PLAN_NOTE: Record<Exclude<FinoPlanStatus, null>, FinoText> = {
  approved: t("", ""),
  draft: t(" The plan is not sent yet.", " الخطة لسه متبعتتش."),
  returned: t(" The plan was returned to you.", " الخطة رجعت لك."),
  submitted: t(" The plan is with your manager.", " الخطة عند مديرك."),
};

/**
 * One customer of the rep's own, whole: the last visits and what was covered, this month, the next planned day, the
 * class and the clinic hours. The headline answers what was asked, and its rows come first.
 */
export function customerAnswer(input: {
  aspect: CustomerAspect;
  /** Visits a month the customer's class asks for; null when the company set none, or for a customer with no class. */
  asks: number | null;
  customer: FinoCustomer;
  href: string;
  /** Null when the plan could not be read. */
  next: FinoNextPlan | null;
  /** The places, each with its windows by weekday (Sunday 0). */
  places: Array<{ brick: string | null; label: string | null; week: Array<{ weekday: number; windows: FinoWindow[] }> }>;
  /** The visits that count this month, as every screen counts them. */
  thisMonth: number;
  today: string;
  tomorrow: number;
  /** Every saved visit, the newest first. */
  visits: Array<{ day: string; products: string[] }>;
  /** Nobody has validated the customer's place yet. */
  waiting: boolean;
}): FinoAnswer {
  const { aspect, customer, next } = input;
  const { name } = customer;
  const days = [...new Set(input.visits.map((visit) => visit.day))].map((day) => ({ day, products: [...new Set(input.visits.filter((visit) => visit.day === day).flatMap((visit) => visit.products))] }));
  const [last, before] = days;
  const on = (day: string) => dayText(day, input.today);
  const visitRow = ({ day, products }: { day: string; products: string[] }, label: FinoText): Cell[] => [
    label,
    products.length ? t(`${on(day).en}. Products: ${products.join(", ")}`, `${on(day).ar}. المنتجات: ${products.join("، ")}`) : on(day),
  ];
  const visits: Cell[][] = days.length
    ? days.slice(0, 3).map((visit, index) => visitRow(visit, [t("Last visit", "آخر زيارة"), t("The one before it", "الزيارة اللي قبلها"), t("And before that", "واللي قبلهم")][index]))
    : [[t("Last visit", "آخر زيارة"), NEVER]];

  const month = monthText(input.today.slice(0, 7), input.today);
  const saved = input.visits.filter((visit) => visit.day.startsWith(input.today.slice(0, 7))).length;
  const uncounted = Math.max(0, saved - input.thisMonth);
  const made = t(input.thisMonth ? countEn(input.thisMonth, "visit") : "no visit", input.thisMonth ? countAr(input.thisMonth, "زيارة واحدة", "زيارتين", "زيارات", "زيارة") : "مفيش زيارة");
  const askedText = input.asks === null ? t("", "") : t(` Class ${customer.grade} asks for ${countEn(input.asks, "visit")} a month.`, ` كلاس ${customer.grade} محتاج ${countAr(input.asks, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")} في الشهر.`);
  const extra = uncounted ? t(` ${countEn(uncounted, "more visit is", "more visits are")} saved and not counted.`, ` وفيه ${countAr(uncounted, "زيارة", "زيارتين", "زيارات", "زيارة")} متسجلة ومش محسوبة.`) : t("", "");
  const monthRow: Cell[] = [t(`Visits in ${month.en}`, `زيارات ${month.ar}`), t(`${made.en[0].toUpperCase()}${made.en.slice(1)}.${askedText.en}${extra.en}`, `${made.ar}.${askedText.ar}${extra.ar}`)];

  const planText = !next
    ? t("The plan could not be read.", "الخطة ماتقرتش.")
    : next.day
      ? t(`${on(next.day).en}.${next.status ? PLAN_NOTE[next.status].en : ""}`, `${on(next.day).ar}.${next.status ? PLAN_NOTE[next.status].ar : ""}`)
      : next.through
        ? t(`Not in your plan up to ${on(next.through).en}.`, `مش في خطتك لحد ${on(next.through).ar}.`)
        : t("No plan is made for the coming days yet.", "لسه مفيش خطة للأيام الجاية.");
  const planRow: Cell[] = [t("Next in your plan", "في خطتك"), planText];

  const bricks = [...new Set(input.places.map((place) => place.brick).filter((brick): brick is string => Boolean(brick)))];
  const list = listText(customer);
  const who: Cell[][] = [
    [t("On your list", "على لستتك"), input.waiting ? t(`${list.en}. Not validated yet.`, `${list.ar}. لسه مش Validated.`) : list],
    ...(bricks.length ? [[BRICK, same(bricks.join(", "))] as Cell[]] : []),
  ];

  // Days with the same hours at the same place are one line.
  const several = input.places.length > 1;
  const hours = input.places.flatMap((place) => {
    const same = new Map<string, { days: FinoText[]; open: FinoText }>();
    for (const day of place.week.filter(({ windows }) => windows.length)) {
      const open = windowsText(day.windows);
      const line = same.get(open.en) ?? { days: [], open };
      line.days.push(weekdayText(day.weekday));
      same.set(open.en, line);
    }
    const at = several ? [place.label, place.brick].filter(Boolean).join(", ") : "";
    return [...same.values()].map(({ days: on, open }): Cell[] => [
      t("Clinic hours", "مواعيد العيادة"),
      t(`${on.map((day) => day.en).join(", ")}: ${open.en}.${at ? ` ${at}` : ""}`, `${on.map((day) => day.ar).join("، ")}: ${open.ar}.${at ? ` ${at}` : ""}`),
    ]);
  });
  const openDays = [6, 0, 1, 2, 3, 4, 5].filter((weekday) => input.places.some((place) => place.week.some((day) => day.weekday === weekday && day.windows.length)));
  const hoursRows = hours.length ? hours : [[t("Clinic hours", "مواعيد العيادة"), t("None are saved.", "مفيش مواعيد محفوظة.")] as Cell[]];
  const open = input.places.flatMap((place) => place.week.find((day) => day.weekday === input.tomorrow)?.windows ?? []);

  const none = t(`${name} has no visit yet.`, `${name} لسه مفيش زيارة.`);
  const HEAD: Record<CustomerAspect, () => FinoText> = {
    before: () =>
      before
        ? t(`The visit to ${name} before the last one was on ${on(before.day).en}.`, `الزيارة اللي قبل الأخيرة لـ ${name} كانت ${on(before.day).ar}.`)
        : last
          ? t(`${name} has one visit only, on ${on(last.day).en}.`, `${name} ليه زيارة واحدة بس، ${on(last.day).ar}.`)
          : none,
    class: () => (customer.grade ? t(`${name} is class ${customer.grade}, on your ${customer.list} list.`, `${name} كلاس ${customer.grade}، على لستة الـ ${customer.list}.`) : t(`${name} has no class yet.`, `${name} لسه ملوش كلاس.`)),
    count: () => t(`${name}: ${made.en} in ${month.en}.`, `${name}: ${made.ar} في ${month.ar}.`),
    hours: () =>
      openDays.length
        ? t(`${name} receives on ${openDays.map((day) => weekdayText(day).en).join(", ")}.`, `${name} بيستقبل يوم ${openDays.map((day) => weekdayText(day).ar).join("، ")}.`)
        : t(`No clinic hours are saved for ${name}.`, `مفيش مواعيد محفوظة لـ ${name}.`),
    last: () => (last ? t(`The last visit to ${name} was on ${on(last.day).en}.`, `آخر زيارة لـ ${name} كانت ${on(last.day).ar}.`) : none),
    next: () => (next?.day ? t(`${name} is in your plan on ${on(next.day).en}.`, `${name} في خطتك ${on(next.day).ar}.`) : t(`${name}: ${planText.en[0].toLowerCase()}${planText.en.slice(1)}`, `${name}: ${planText.ar}`)),
    said: () =>
      !last
        ? none
        : last.products.length
          ? t(`The last visit to ${name} covered ${last.products.join(", ")}.`, `آخر زيارة لـ ${name} كانت عن ${last.products.join("، ")}.`)
          : t(`The last visit to ${name} has no product written in it.`, `آخر زيارة لـ ${name} مفيش فيها منتج مكتوب.`),
    where: () => (bricks.length ? t(`${name} is in ${bricks.join(", ")}.`, `${name} في ${bricks.join("، ")}.`) : t(`No brick is saved for ${name}.`, `مفيش بريك محفوظ لـ ${name}.`)),
  };
  const ORDER: Record<CustomerAspect, Cell[][][]> = {
    before: [visits, [monthRow], [planRow], hoursRows, who],
    class: [who, [monthRow], visits, [planRow], hoursRows],
    count: [[monthRow], visits, [planRow], hoursRows, who],
    hours: [hoursRows, visits, [monthRow], [planRow], who],
    last: [visits, [monthRow], [planRow], hoursRows, who],
    next: [[planRow], hoursRows, visits, [monthRow], who],
    said: [visits, [monthRow], [planRow], hoursRows, who],
    where: [who, hoursRows, visits, [monthRow], [planRow]],
  };
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: open.length
      ? { ar: ["العيادة فاتحة بكرة يا {n}.", `${windowsText(open).ar}.`], en: ["The clinic is open tomorrow, {n}.", `${windowsText(open).en}.`], feel: "smile" }
      : { ar: ["بكرة مش من أيام العيادة يا {n}.", ""], en: ["Tomorrow is not a clinic day, {n}.", ""], feel: "smile" },
    // Facts about one customer, each with its own name: no heading over them (the box draws them as a list).
    cols: [t("", ""), t("", "")],
    head: HEAD[aspect](),
    line: t(`${list.en}. ${made.en[0].toUpperCase()}${made.en.slice(1)} this month.`, `${list.ar}. ${made.ar} الشهر ده.`),
    next: ["mycu", "vis", "plan"],
    rows: ORDER[aspect].flat(),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

/** Every customer on the rep's list: class A first, and the longest wait first inside a class. */
export function myCustomersAnswer(input: { customers: Array<FinoCustomer & { thisMonth: number }>; href: string; today: string }): FinoAnswer {
  const rows = [...input.customers].sort(
    (a, b) => (a.grade ?? "Z").localeCompare(b.grade ?? "Z") || Number(a.list === "Pharmacy") - Number(b.list === "Pharmacy") || (a.lastVisit ?? "").localeCompare(b.lastVisit ?? "") || a.name.localeCompare(b.name),
  );
  const of = (listed: string, grade?: string) => figure(rows.filter((row) => row.list === listed && (!grade || row.grade === grade)).length);
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: { ar: ["{اضغط|اضغطي} على أي اسم وأنا أقول لك كل حاجة عنه يا {n}.", ""], en: ["Press any name and I will tell you all about it, {n}.", ""], feel: "smile" },
    cols: rows.length ? [CUSTOMER, t("List", "اللستة"), BRICK, t("Last visit", "آخر زيارة"), t("This month", "الشهر ده")] : [],
    head: rows.length
      ? t(`On your list: ${of("AM")} AM, ${of("PM")} PM and ${countEn(rows.filter((row) => row.list === "Pharmacy").length, "pharmacy", "pharmacies")}.`, `على لستتك: ${of("AM")} AM و${of("PM")} PM و${countAr(rows.filter((row) => row.list === "Pharmacy").length, "صيدلية واحدة", "صيدليتين", "صيدليات", "صيدلية")}.`)
      : t("I found no customers on your list.", "ملقتش عملاء على لستتك."),
    line: rows.length
      ? t(`Class A comes first: ${of("AM", "A")} AM and ${of("PM", "A")} PM. In each class the longest wait is first.`, `كلاس A الأول: ${of("AM", "A")} AM و${of("PM", "A")} PM. وفي كل كلاس اللي مستني أكتر الأول.`)
      : t("They come once customers are added to your territory.", "بيظهروا لما يتضاف عملاء على منطقتك."),
    next: ["vis", "freq", "plan"],
    num: rows.length ? [4] : [],
    rows: rows.map((row) => [pressCustomer(row), listText(row), orDash(row.brick), row.lastVisit ? dayText(row.lastVisit, input.today) : NEVER, figure(row.thisMonth)]),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

/** The question asked with no name: how to ask for one customer, and the clinics that receive today. */
export function clinicsTodayAnswer(input: { customers: Array<FinoCustomer & { windows: FinoWindow[] }>; href: string; today: string }): FinoAnswer {
  const open = [...input.customers].sort((a, b) => Math.min(...a.windows.map((w) => w.start)) - Math.min(...b.windows.map((w) => w.start)) || a.name.localeCompare(b.name));
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: { ar: ["{اكتب|اكتبي} الاسم وأنا أقول لك يا {n}.", ""], en: ["Type a name and I will tell you, {n}.", ""], feel: "curious" },
    cols: open.length ? [CUSTOMER, t("Hours today", "مواعيد النهارده"), BRICK, t("Last visit", "آخر زيارة")] : [],
    head: t("Type the customer's name, or press one here.", "{اكتب|اكتبي} اسم العميل، أو {اضغط|اضغطي} على اسم من هنا."),
    line: open.length
      ? t(`${countEn(open.length, "customer receives", "customers receive")} today. The earliest is first.`, `${customersAr(open.length)} بيستقبلوا النهارده. الأبدر مكتوب الأول.`)
      : t("No customer of yours receives today.", "مفيش عميل عندك بيستقبل النهارده."),
    next: ["mycu", "vis", "plan"],
    rows: open.map((row) => [pressCustomer(row), windowsText(row.windows), orDash(row.brick), row.lastVisit ? dayText(row.lastVisit, input.today) : NEVER]),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

export type FinoPlanStatus = "approved" | "draft" | "returned" | "submitted" | null;

export function planAnswer(input: {
  activities: Array<{ halfDay: boolean; name: FinoText }>;
  /** How many customers the plan holds, also while it is not sent. */
  count: number;
  day: string;
  href: string;
  status: FinoPlanStatus;
  stops: Array<{ brick: string | null; id?: string; list: string; name: string; windows: FinoWindow[] }>;
  today: string;
}): FinoAnswer {
  const day = dayText(input.day, input.today);
  // "tomorrow" and "today" as people say them; any other day by its name.
  const on = whenText(input.day, input.today);
  const forDay = t(on.en === day.en ? `for ${on.en}` : on.en, on.ar);
  const of = (list: string) => input.stops.filter((stop) => stop.list === list).length;
  const sent = input.status === "approved" || input.status === "submitted";
  const first = (stop: { windows: FinoWindow[] }) => Math.min(1e6, ...stop.windows.map((window) => window.start));
  const stops = [...input.stops].sort((a, b) => first(a) - first(b) || a.name.localeCompare(b.name));
  const other = input.activities.map(({ halfDay, name }) => (halfDay ? t(`${name.en}, half a day`, `${name.ar}، نص يوم`) : name));
  const alsoEn = other.length ? ` Also in the plan: ${other.map((text) => text.en).join(", ")}.` : "";
  const alsoAr = other.length ? ` وكمان في الخطة: ${other.map((text) => text.ar).join("، ")}.` : "";
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: sent
      ? { ar: ["يوم حلو يا {n}.", ""], en: ["A good day, {n}.", ""], feel: "smile" }
      : { ar: ["{ابعت|ابعتي} الخطة وأنا أوريهالك يا {n}.", ""], en: ["Send the plan and I will show it, {n}.", ""], feel: "care" },
    cols: stops.length ? [CUSTOMER, t("List", "اللستة"), BRICK, t("Clinic hours", "مواعيد العيادة")] : [],
    head: sent
      ? stops.length
        ? t(`You have ${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers planned ${forDay.en}.`, `عندك ${on.ar} ${figure(of("AM"))} AM و${figure(of("PM"))} PM.`)
        : t(`No customer is planned for ${on.en}.`, `مفيش عملاء في خطة ${on.ar}.`)
      : input.status === "returned"
        ? t(`Your plan for ${on.en} was returned to you.`, `خطة ${on.ar} رجعت لك.`)
        : input.status === "draft"
          ? t(`Your plan for ${on.en} is not sent yet.`, `خطة ${on.ar} لسه متبعتتش.`)
          : t(`There is no plan for ${on.en} yet.`, `لسه مفيش خطة ${on.ar}.`),
    line: sent
      ? t(`${day.en}. ${input.status === "approved" ? "The plan is approved." : "The plan is with your manager."}${alsoEn}`, `${day.ar}. ${input.status === "approved" ? "الخطة معتمدة." : "الخطة عند مديرك."}${alsoAr}`)
      : t(`${day.en}. ${input.count ? `It holds ${countEn(input.count, "customer")}.` : "It holds no customer."}${alsoEn}`, `${day.ar}. ${input.count ? `فيها ${customersAr(input.count)}.` : "مفيهاش عملاء."}${alsoAr}`),
    next: ["vis", "doc", "kpi"],
    rows: stops.map((stop) => [pressCustomer(stop), same(stop.list), orDash(stop.brick), stop.windows.length ? windowsText(stop.windows) : t("Not a clinic day", "مش يوم عيادة")]),
    show: "cal",
    source: from("Phoenix CRM"),
  });
}

/** A rate as the page prints it: one decimal, and words where there is none. */
const rate = (value: number | null): FinoText => (value === null ? DASH : same(figure(Math.round(value * 10) / 10)));
const share = (value: number | null): FinoText => (value === null ? DASH : same(`${figure(Math.round(value))}%`));

export type FinoRates = { am: number | null; coverage: number | null; frequency: number | null; pharmacies: number | null; pm: number | null };

export function myKpisAnswer(input: {
  /** Contracted for afternoons only: AM is "not asked", never a zero. */
  amNotAsked: boolean;
  amShare: number | null;
  holidaysRead: boolean;
  href: string;
  month: string;
  pmShare: number | null;
  rates: FinoRates;
  targets: { am: number; coverage: number; pm: number };
  today: string;
  /** Too few days in the field to be judged. */
  tooNew: boolean;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const { rates } = input;
  const measured = rates.coverage !== null || rates.frequency !== null;
  const over = input.month < input.today.slice(0, 7);
  const behind = !over && !input.tooNew && rates.coverage !== null && rates.coverage < input.targets.coverage;
  const notAsked = t("Not asked", "مش مطلوب");
  const missing = input.holidaysRead ? t("", "") : t(" The holiday calendar could not be read, so the rates may read low.", " تقويم الإجازات متقراش، فالأرقام ممكن تكون أقل من الحقيقي.");
  return buildAnswer({
    actions: [openPage("KPIs", input.href)],
    after: input.tooNew
      ? { ar: ["لسه في أولك يا {n}.", "الأرقام دي للعلم بس."], en: ["You have only just started, {n}.", "These are only for you to see."], feel: "smile" }
      : behind
        ? { ar: ["الكافريدج محتاج شدة صغيرة يا {n}.", ""], en: ["Coverage is the one to lift, {n}.", ""], feel: "care" }
        : over
          ? { ar: ["ده كان الشهر كله يا {n}.", ""], en: ["That was the whole month, {n}.", ""], feel: "smile" }
          : { ar: ["ماشي كويس يا {n}.", ""], en: ["Going well, {n}.", ""], feel: "grin" },
    cols: [t("Measure", "القياس"), AM, PM, PHARMACIES],
    head:
      rates.pm === null
        ? over
          ? t(`There is no call rate for ${month.en}.`, `مفيش كول ريت لـ ${month.ar}.`)
          : t(`There is no call rate for ${month.en} yet.`, `لسه مفيش كول ريت لـ ${month.ar}.`)
        : input.amNotAsked || rates.am === null
          ? t(`In ${month.en} you made ${rate(rates.pm).en} PM visits a day.`, `عملت ${rate(rates.pm).ar} زيارة PM في اليوم في ${month.ar}.`)
          : t(`In ${month.en} you made ${rate(rates.am).en} AM and ${rate(rates.pm).en} PM visits a day.`, `عملت ${rate(rates.am).ar} زيارة AM و${rate(rates.pm).ar} PM في اليوم في ${month.ar}.`),
    line: t(
      `${measured ? `Coverage is ${share(rates.coverage).en} and frequency is ${share(rates.frequency).en}.` : "There is no list to measure coverage by yet."} AM, PM and pharmacies are counted apart.${missing.en}`,
      `${measured ? `الكافريدج ${share(rates.coverage).ar} والفريكونسي ${share(rates.frequency).ar}.` : "لسه مفيش لستة نقيس عليها الكافريدج."} الـ AM والـ PM والصيدليات كل واحد لوحده.${missing.ar}`,
    ),
    next: ["freq", "vis", "tar"],
    num: [1, 2, 3],
    rows: [
      [t("Visits a day", "زيارات في اليوم"), input.amNotAsked ? notAsked : rate(rates.am), rate(rates.pm), rate(rates.pharmacies)],
      [t("Target a day", "التارجت في اليوم"), input.amNotAsked ? notAsked : same(figure(input.targets.am)), same(figure(input.targets.pm)), DASH],
      [t("Share of target", "النسبة من التارجت"), input.amNotAsked ? notAsked : share(input.amShare), share(input.pmShare), DASH],
    ],
    show: "tgt",
    source: from("KPIs"),
  });
}

/** One customer short of what their class asks for, the way the Frequency page lists them. */
export type FinoShortCustomer = { asked: number; grade: string | null; lastVisit: string | null; made: number; name: string | null; owed: number };

/**
 * The rep's frequency as the Frequency page works it out: the share of customers whose visits reached what is asked of
 * them. There is no pass mark for it, so none is named, and the owed visits are never one sum (AM and PM stay apart).
 */
export function frequencyAnswer(input: {
  customers: FinoShortCustomer[];
  href: string;
  /** "One more visit each to the customers one visit short": the page's own line. */
  lift: { doctors: number; pct: number } | null;
  month: string;
  /** Whose it is, when a manager asks about one of the team. Null = the rep's own. */
  rep: { hrId: string; name: FinoText } | null;
  summary: { judged: number; notDue: number; passing: number; pct: number; ungraded: number };
  today: string;
  /** Too few days in the field to be judged. */
  tooNew: boolean;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const { customers, rep, summary } = input;
  // A month that is over: nobody can still be visited in it.
  const over = input.month < input.today.slice(0, 7);
  const lift = over ? null : input.lift;
  const short = customers.length;
  const who = rep ? t(`${rep.name.en}: `, `${rep.name.ar}: `) : t("", "");
  const apart = [
    summary.ungraded > 0 && t(` Not counted: ${countEn(summary.ungraded, "customer")} with no class yet.`, ` ${customersAr(summary.ungraded)} من غير كلاس لسه، ومش في الحسبة.`),
    summary.notDue > 0 && t(` Not counted yet: ${countEn(summary.notDue, "customer")} planned for later.`, ` ${customersAr(summary.notDue)} في الخطة لقدام، ولسه مش في الحسبة.`),
  ].filter((text): text is FinoText => Boolean(text));
  return buildAnswer({
    actions: [openPage("Frequency", input.href), ...(rep ? repActions(rep.hrId, ["cov", "vis", "sale"], over ? input.month : undefined) : [])],
    ...(lift && !input.tooNew
      ? {
          advice: {
            body: t(
              `${countEn(lift.doctors, "customer needs", "customers need")} only one more visit. Seeing ${lift.doctors === 1 ? "that one" : "them"} brings ${rep ? "the" : "your"} frequency to ${figure(lift.pct)}%.`,
              `${customersAr(lift.doctors)} ${lift.doctors === 1 ? "ناقصه" : "ناقصهم"} زيارة واحدة بس. لو ${rep ? (lift.doctors === 1 ? "اتزار" : "اتزاروا") : `{زرت|زرتي}${lift.doctors === 1 ? "ه" : "هم"}`} الفريكونسي هتبقى ${figure(lift.pct)}%.`,
            ),
            title: rep ? t("Start with these", "البداية بدول") : t("Start with these", "{ابدأ|ابدئي} بدول"),
          },
        }
      : {}),
    after: input.tooNew
      ? rep
        ? { ar: ["ده لسه بادئ في الفيلد يا {n}.", "الأرقام دي للعلم بس."], en: ["This rep has only just started, {n}.", "These are only for you to see."], feel: "smile" }
        : { ar: ["لسه في أولك يا {n}.", "الأرقام دي للعلم بس."], en: ["You have only just started, {n}.", "These are only for you to see."], feel: "smile" }
      : short
        ? { ar: ["اللي ناقصه زيارة واحدة مكتوب الأول يا {n}.", ""], en: ["Those who need one visit are first, {n}.", ""], feel: "smile" }
        : { ar: ["كل العملاء واخدين زياراتهم يا {n}!", ""], en: ["Every customer has their visits, {n}!", ""], feel: "cheer" },
    cols: short ? [CUSTOMER, t("Class", "الكلاس"), over ? t("Visits that month", "زيارات الشهر") : t("Visits this month", "زيارات الشهر"), over ? t("Short by", "ناقصه") : t("Still needs", "لسه محتاج"), t("Last visit", "آخر زيارة")] : [],
    // The question is "who", so the customers come before the percentage (owner, 28 Dec 2026: "not only % but reply with names").
    head: short && over
      ? t(`${who.en}${countEn(short, "customer was", "customers were")} short of visits in ${month.en}.`, `${who.ar}${customersAr(short)} ${short === 1 ? "كان ناقصه" : "كان ناقصهم"} زيارات في ${month.ar}.`)
      : short
        ? t(`${who.en}${countEn(short, "customer still needs", "customers still need")} a visit in ${month.en}.`, `${who.ar}${customersAr(short)} لسه ${short === 1 ? "محتاج" : "محتاجين"} زيارة في ${month.ar}.`)
        : t(`${who.en}${rep ? "no" : "No"} customer is short of a visit in ${month.en}.`, `${who.ar}مفيش عميل ناقصه زيارة في ${month.ar}.`),
    line: t(
      `${rep ? "Frequency" : "Your frequency"} is ${figure(summary.pct)}%: ${figure(summary.passing)} of ${countEn(summary.judged, "customer")} ${summary.passing === 1 ? "has" : "have"} all the visits their class asks for.${apart.map((text) => text.en).join("")}`,
      `الفريكونسي ${rep ? "" : "بتاعتك "}${figure(summary.pct)}%: ${figure(summary.passing)} من ${customersAr(summary.judged)} خدوا كل الزيارات اللي الكلاس بتاعهم محتاجها.${apart.map((text) => text.ar).join("")}`,
    ),
    next: rep ? ["tfreq", "tcov", "clsa"] : ["vis", "plan", "kpi"],
    rows: customers.map((row) => [orDash(row.name), orDash(row.grade), t(`${figure(row.made)} of ${figure(row.asked)}`, `${figure(row.made)} من ${figure(row.asked)}`), t(countEn(row.owed, "visit"), countAr(row.owed, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")), row.lastVisit ? dayText(row.lastVisit, input.today) : NEVER]),
    show: "tgt",
    source: from("Frequency"),
  });
}

/** The measures of Phoenix Ranks Fino names, with the page's own English words. The rest are on the page. */
const PILLAR_AR: Record<string, string> = {
  amCallRate: "الكول ريت AM",
  consistency: "أيام في الفيلد",
  coverage: "الكافريدج",
  frequency: "الفريكونسي",
  plan: "الالتزام بالخطة",
  pmCallRate: "الكول ريت PM",
  productsPerVisit: "منتجات في الزيارة",
  visitNotes: "ملاحظات الزيارات",
};
export const FINO_RANK_MEASURES = Object.keys(PILLAR_AR);

export function rankAnswer(input: {
  all: number;
  href: string;
  line: { all: number; name: string; position: number } | null;
  measures: Array<{ key: string; label: string; score: number }>;
  position: number | null;
  reason: "no_field_work" | "no_working_days" | "too_few_days" | null;
  /** The month of the board, `YYYY-MM`. */
  month: string;
  today: string;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const over = input.month < input.today.slice(0, 7);
  const measures = [...input.measures].sort((a, b) => b.score - a.score);
  const best = measures[0];
  const name = (row: { key: string; label: string }): FinoText => t(row.label, PILLAR_AR[row.key] ?? row.label);
  const why =
    input.reason === "too_few_days"
      ? t("There are too few days in the field to rank yet.", "لسه أيام الفيلد قليلة على الترتيب.")
      : t("There is no field work to rank in this period yet.", "لسه مفيش شغل فيلد يترتب في الفترة دي.");
  return buildAnswer({
    actions: [openPage("Phoenix Ranks", input.href)],
    after:
      input.position === null
        ? { ar: ["قريب إن شاء الله يا {n}.", ""], en: ["Soon, {n}.", ""], feel: "smile" }
        : input.position <= 10
          ? { ar: ["من العشرة الأوائل يا {n}!", ""], en: ["In the top ten, {n}!", ""], feel: "cheer" }
          : over
            ? { ar: ["ده كان ترتيب الشهر كله يا {n}.", ""], en: ["That was the whole month, {n}.", ""], feel: "smile" }
            : { ar: [`فاضل ${countAr(input.position - 10, "مركز واحد", "مركزين", "مراكز", "مركز")} على العشرة الأوائل يا {n}.`, ""], en: [`${countEn(input.position - 10, "place")} to the top ten, {n}.`, ""], feel: "proud" },
    cols: measures.length ? [t("Measure", "القياس"), t("Your score", "درجتك")] : [],
    head: input.position === null ? over ? t(`You had no place in the ranks of ${month.en}.`, `ملكش ترتيب في ${month.ar}.`) : t("You have no place in the ranks yet.", "لسه ملكش ترتيب.") : t(`You ${over ? "were" : "are"} number ${figure(input.position)} of ${figure(input.all)} in Phoenix Ranks.`, `${over ? "كان ترتيبك" : "{إنت|إنتي}"} رقم ${figure(input.position)} من ${figure(input.all)} في Phoenix Ranks.`),
    line:
      input.position === null
        ? why
        : t(
            `${month.en}.${input.line ? ` Number ${figure(input.line.position)} of ${figure(input.line.all)} in ${input.line.name}.` : ""}${best ? ` ${best.label} is your strongest point.` : ""}`,
            `${month.ar}.${input.line ? ` رقم ${figure(input.line.position)} من ${figure(input.line.all)} في ${input.line.name}.` : ""}${best ? ` أقوى نقطة عندك ${name(best).ar}.` : ""}`,
          ),
    next: ["kpi", "tar", "vis"],
    num: [1],
    rows: measures.map((row) => [name(row), figure(Math.round(row.score * 10) / 10)]),
    show: "med",
    source: from("Phoenix Ranks"),
  });
}

export type FinoRecordedDay = { date: string; entries: Array<{ text: string; what: FinoText }>; unread: string[]; visits: FinoVisits };

export function recordedAnswer(input: { days: FinoRecordedDay[]; href: string; today: string }): FinoAnswer {
  // The first day is the one the headline is about: today, or the day that was asked for.
  const [first] = input.days;
  const isToday = first.date === input.today;
  const on = whenText(first.date, input.today);
  const onEn = on.en[0].toUpperCase() + on.en.slice(1);
  const visits = (day: FinoRecordedDay) => day.visits.am + day.visits.pm + day.visits.pharmacies > 0;
  const empty = (day: FinoRecordedDay) => !visits(day) && !day.entries.length;
  const unread = [...new Set(input.days.flatMap((day) => day.unread))];
  const missing = unread.length ? t(` I could not read: ${unread.join(", ")}.`, ` مقدرتش أقرا: ${unread.join("، ")}.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Private Calendar", input.href)],
    after: empty(first) && !isToday ? { ar: ["ده اللي لقيته يا {n}.", ""], en: ["That is what I found, {n}.", ""], feel: "smile" } : empty(first) ? { ar: ["اليوم لسه مخلصش يا {n}.", ""], en: ["The day is not over yet, {n}.", ""], feel: "smile" } : { ar: ["كله متسجل يا {n}.", ""], en: ["It is all recorded, {n}.", ""], feel: "grin" },
    cols: [t("Day", "اليوم"), t("What", "إيه"), t("Details", "التفاصيل")],
    head: empty(first)
      ? isToday
        ? t("Nothing is recorded for today yet.", "لسه مفيش حاجة متسجلة النهارده.")
        : t(`Nothing is recorded for ${on.en}.`, `مفيش حاجة متسجلة ${on.ar}.`)
      : visits(first)
        ? t(`${onEn}: ${visitsText(first.visits).en}.`, `${on.ar}: ${visitsText(first.visits).ar}.`)
        : t(`${onEn}: ${first.entries[0].what.en}.`, `${on.ar}: ${first.entries[0].what.ar}.`),
    line: t(`AM, PM and pharmacies are counted apart.${missing.en}`, `الـ AM والـ PM والصيدليات كل واحد لوحده.${missing.ar}`),
    next: ["plan", "vis", "disp"],
    rows: input.days.flatMap((day): Cell[][] => {
      const when = dayText(day.date, input.today);
      if (empty(day)) return [[when, t("Nothing recorded", "مفيش حاجة متسجلة"), day.unread.length ? t("Not everything could be read", "مش كله اتقرا") : DASH]];
      return [...(visits(day) ? [[when, t("Visits", "زيارات"), visitsText(day.visits)] as Cell[]] : []), ...day.entries.map((entry): Cell[] => [when, entry.what, orDash(entry.text)])];
    }),
    show: "wr",
    source: from("Private Calendar"),
  });
}

// ── the sales managers ──────────────────────────────────────────────────────────────────────────

/** Names, half a day and the last day. The leave type is never named to a colleague or a manager here. */
export function teamLeaveAnswer(input: { href: string; people: Array<{ lastDay: string; part: string; who: FinoWho }>; today: string }): FinoAnswer {
  const count = input.people.length;
  const last = [...input.people].map((row) => row.lastDay).sort().at(-1);
  return buildAnswer({
    actions: [openPage("Vacation Report", input.href)],
    after: count ? { ar: ["المعتمد بس يا {n}.", ""], en: ["Approved leave only, {n}.", ""], feel: "smile" } : { ar: ["الفريق كله معاك النهارده يا {n}.", ""], en: ["The whole team is with you today, {n}.", ""], feel: "proud" },
    cols: [REP, t("Job", "الوظيفة"), t("On leave until", "إجازة لحد")],
    head: count ? t(`${countEn(count, "person", "people")} in your team ${count === 1 ? "is" : "are"} on leave today.`, `${countAr(count, "واحد من فريقك إجازة", "اتنين من فريقك إجازة", "من فريقك إجازة", "من فريقك إجازة")} النهارده.`) : t("Nobody in your team is on leave today.", "مفيش حد من فريقك إجازة النهارده."),
    line: last ? t(`The last one is on leave until ${dayText(last, input.today).en}.`, `آخر واحد إجازته لحد ${dayText(last, input.today).ar}.`) : t("A request that is still waiting is not counted.", "الطلب اللي لسه مستني مش محسوب."),
    next: ["inb", "nvis", "tvis", "clsa"],
    rows: input.people.map((row) => [person(row.who), row.who.job, /^(AM|PM) only$/.test(row.part) ? t(`${dayText(row.lastDay, input.today).en}, half a day`, `${dayText(row.lastDay, input.today).ar}، نص يوم`) : dayText(row.lastDay, input.today)]),
    show: "hol",
    source: from("Vacation Report"),
  });
}

export function classAAnswer(input: { href: string; reps: Array<{ am: number; area: string | null; classA: { am: number; pm: number }; hrId: string | null; name: FinoText; pm: number }>; today: string; vacant: number }): FinoAnswer {
  const month = monthText(input.today.slice(0, 7), input.today);
  const total = (row: { am: number; pm: number }) => row.am + row.pm;
  const reps = input.reps.filter((row) => total(row) > 0).sort((a, b) => total(b) - total(a) || a.name.en.localeCompare(b.name.en));
  const am = reps.reduce((sum, row) => sum + row.am, 0);
  const pm = reps.reduce((sum, row) => sum + row.pm, 0);
  const all = (list: "am" | "pm") => figure(input.reps.reduce((sum, row) => sum + row.classA[list], 0));
  const vacant = input.vacant ? t(` ${countEn(input.vacant, "vacant area is", "vacant areas are")} not here.`, ` ${countAr(input.vacant, "منطقة فاضية مش هنا", "منطقتين فاضيين مش هنا", "مناطق فاضية مش هنا", "منطقة فاضية مش هنا")}.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: reps.length ? { ar: ["اللي عنده أكتر مكتوب الأول يا {n}.", ""], en: ["Whoever has the most is first, {n}.", ""], feel: "curious" } : { ar: ["كلهم اتزاروا يا {n}!", ""], en: ["Every one was visited, {n}!", ""], feel: "cheer" },
    cols: [REP, AREA, t("Class A", "كلاس A"), t("Not visited, AM", "محدش زارهم، AM"), t("Not visited, PM", "محدش زارهم، PM")],
    head: reps.length
      ? t(`Class A with no visit in ${month.en}: ${figure(am)} AM and ${figure(pm)} PM customers.`, `كلاس A محدش زارهم في ${month.ar}: ${figure(am)} AM و${figure(pm)} PM.`)
      : t(`Every class A customer was visited in ${month.en}.`, `كل عملاء كلاس A اتزاروا في ${month.ar}.`),
    line: t(`Out of ${all("am")} AM and ${all("pm")} PM validated class A customers. A visit of a rep or a manager counts.${vacant.en}${reps.length ? " Press a rep for the customers by name." : ""}`, `من أصل ${all("am")} AM و${all("pm")} PM كلاس A متفلديتين. زيارة المندوب أو المدير بتتحسب.${vacant.ar}${reps.length ? " {اضغط|اضغطي} على اسم المندوب، وأنا أقول لك العملاء بالاسم." : ""}`),
    next: ["tfreq", "tcov", "tvis", "nvis"],
    num: [2, 3, 4],
    rows: reps.map((row) => [pressRep(row.name, "vis", row.hrId), orDash(row.area), t(`${figure(row.classA.am)} AM, ${figure(row.classA.pm)} PM`, `${figure(row.classA.am)} AM، ${figure(row.classA.pm)} PM`), figure(row.am), figure(row.pm)]),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

export function teamVisitsAnswer(input: {
  day: string;
  href: string;
  page: string;
  reps: Array<FinoVisits & { area: string | null; name: FinoText; note: FinoText | null; waiting: number }>;
  today: string;
  /** What the page could not read, in its own words. */
  unread: FinoText[];
}): FinoAnswer {
  const sum = input.reps.reduce((total, row) => ({ am: total.am + row.am, pharmacies: total.pharmacies + row.pharmacies, pm: total.pm + row.pm, waiting: total.waiting + row.waiting }), { am: 0, pharmacies: 0, pm: 0, waiting: 0 });
  const day = dayText(input.day, input.today);
  const none = input.reps.filter((row) => !row.am && !row.pm && !row.pharmacies && !row.waiting && !row.note).length;
  const waiting = sum.waiting ? t(` ${countEn(sum.waiting, "visit is", "visits are")} to customers not validated yet, and count in none of them.`, ` وفيه ${countAr(sum.waiting, "زيارة واحدة لعميل", "زيارتين لعملاء", "زيارات لعملاء", "زيارة لعملاء")} لسه مش متفلديت، مش محسوبة فيهم.`) : t("", "");
  const missing = input.unread.length ? t(` I could not read ${input.unread.map((text) => text.en).join(" and ")}.`, ` مقدرتش أقرا ${input.unread.map((text) => text.ar).join(" و")}.`) : t("", "");
  const rows = [...input.reps].sort((a, b) => b.pm - a.pm || b.am - a.am || b.pharmacies - a.pharmacies || a.name.en.localeCompare(b.name.en));
  const notes = rows.some((row) => row.note);
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: none
      ? { ar: [`${countAr(none, "واحد ملوش", "اتنين ملهمش", "ملهمش", "ملهمش")} حاجة متسجلة يا {n}.`, ""], en: [`${countEn(none, "person has", "people have")} nothing recorded, {n}.`, ""], feel: "curious" }
      : { ar: ["الكل متسجل يا {n}.", ""], en: ["Everybody is recorded, {n}.", ""], feel: "grin" },
    cols: [REP, AREA, AM, PM, PHARMACIES, ...(notes ? [t("Instead", "بدلها")] : [])],
    head: t(`${day.en}: ${visitsText(sum).en}.`, `${day.ar}: ${visitsText(sum).ar}.`),
    line: t(`The three are counted apart.${waiting.en}${missing.en}`, `التلاتة محسوبين لوحدهم.${waiting.ar}${missing.ar}`),
    next: ["clsa", "trep", "tleave"],
    num: [2, 3, 4],
    rows: rows.map((row) => [row.name, orDash(row.area), figure(row.am), figure(row.pm), figure(row.pharmacies), ...(notes ? [row.note ?? DASH] : [])]),
    show: "wr",
    source: from(input.page),
  });
}

export function withoutPotentialAnswer(input: { href: string; reps: Array<{ area: string; customers: number; line: string; manager: FinoText | null; name: FinoText; without: number }>; vacant: number }): FinoAnswer {
  const reps = input.reps.filter((row) => row.without > 0).sort((a, b) => b.without - a.without || a.name.en.localeCompare(b.name.en));
  const total = reps.reduce((sum, row) => sum + row.without, 0);
  const all = input.reps.reduce((sum, row) => sum + row.customers, 0);
  const vacant = input.vacant ? t(` ${countEn(input.vacant, "vacant area is", "vacant areas are")} not counted.`, ` ${countAr(input.vacant, "منطقة فاضية مش محسوبة", "منطقتين فاضيين مش محسوبين", "مناطق فاضية مش محسوبة", "منطقة فاضية مش محسوبة")}.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Customer potential", input.href)],
    after: reps.length ? { ar: ["الأكتر مكتوب الأول يا {n}.", ""], en: ["The most is first, {n}.", ""], feel: "curious" } : { ar: ["البوتنشال كله اتملى يا {n}!", ""], en: ["Every potential is filled, {n}!", ""], feel: "cheer" },
    cols: [REP, AREA, MANAGER, CUSTOMERS, t("No potential", "من غير بوتنشال")],
    head: reps.length
      ? t(`${countEn(reps.length, "rep still has", "reps still have")} customers with no potential.`, `${countAr(reps.length, "مندوب واحد لسه عنده", "مندوبين لسه عندهم", "مندوبين لسه عندهم", "مندوب لسه عندهم")} عملاء من غير بوتنشال.`)
      : t("Every validated customer has a potential.", "كل عميل متفلديت ليه بوتنشال."),
    line: t(`${figure(total)} of ${countEn(all, "validated PM customer")}.${vacant.en}`, `${figure(total)} من ${figure(all)} عميل PM متفلديت.${vacant.ar}`),
    next: ["zreg", "zrep", "zline", "clsa"],
    num: [3, 4],
    rows: reps.map((row) => [row.name, same(`${row.area} · ${row.line}`), row.manager ?? DASH, figure(row.customers), figure(row.without)]),
    show: "mg",
    source: from("Customer potential"),
  });
}

export function zeroPotentialAnswer(input: { by: "line" | "region" | "rep"; groups: Array<{ customers: number; name: FinoText; note: FinoText | null; zero: number }>; href: string; page: string }): FinoAnswer {
  const groups = [...input.groups].sort((a, b) => b.zero - a.zero || a.name.en.localeCompare(b.name.en));
  const total = groups.reduce((sum, row) => sum + row.zero, 0);
  const all = groups.reduce((sum, row) => sum + row.customers, 0);
  const most = groups[0];
  const shown = input.by === "rep" ? groups.filter((row) => row.zero > 0) : groups;
  const notes = shown.some((row) => row.note);
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: total ? { ar: [`يعني واحد من كل ${figure(Math.max(1, Math.round(all / total)))} يا {n}.`, ""], en: [`That is 1 in ${figure(Math.max(1, Math.round(all / total)))}, {n}.`, ""], feel: "curious" } : { ar: ["ولا عميل على صفر يا {n}!", ""], en: ["Not one at zero, {n}!", ""], feel: "cheer" },
    cols: [input.by === "line" ? LINE : input.by === "rep" ? REP : t("Region", "المنطقة"), ...(notes ? [input.by === "rep" ? AREA : MANAGER] : []), CUSTOMERS, t("At zero", "على صفر")],
    head: t(`${countEn(total, "customer is", "customers are")} at zero potential.`, `${customersAr(total)} البوتنشال بتاعهم صفر.`),
    line: t(
      `${most?.zero ? `${most.name.en} has the most: ${figure(most.zero)}. ` : ""}Zero is what the rep saved. A customer with nothing saved is not here.`,
      `${most?.zero ? `${most.name.ar} عنده أكتر عدد: ${figure(most.zero)}. ` : ""}الصفر هو اللي المندوب سجله. اللي مفيش ليه حاجة متسجلة مش هنا.`,
    ),
    next: ["tpot", "clsa", "close"],
    num: notes ? [2, 3] : [1, 2],
    rows: shown.map((row) => [row.name, ...(notes ? [row.note ?? DASH] : []), figure(row.customers), figure(row.zero)]),
    show: "mg",
    source: from(input.page),
  });
}

export function placeChecksAnswer(input: { capped: boolean; href: string; places: Array<{ brick: string | null; customer: string; rep: FinoText; since: string }>; today: string }): FinoAnswer {
  const places = [...input.places].sort((a, b) => a.since.localeCompare(b.since));
  const count = places.length;
  return buildAnswer({
    actions: [openPage("Place checks", input.href)],
    after: count ? { ar: ["الأقدم مكتوب الأول يا {n}.", ""], en: ["The oldest is first, {n}.", ""], feel: "smile" } : { ar: ["كله خلص يا {n}.", ""], en: ["All done, {n}.", ""], feel: "proud" },
    cols: [CUSTOMER, REP, BRICK, t("Saved on", "اتسجل يوم")],
    head: count ? t(`${countEn(count, "place is", "places are")} still being checked.`, `${countAr(count, "مكان واحد لسه بيتراجع", "مكانين لسه بيتراجعوا", "أماكن لسه بتتراجع", "مكان لسه بيتراجعوا")}.`) : t("No place is being checked.", "مفيش أماكن بتتراجع."),
    line: count
      ? t(`Saved at the door, not validated yet.${input.capped ? " The list is long, so this is only a part of it." : ""}`, `اتسجلوا على الباب ولسه متفلدتوش.${input.capped ? " القايمة طويلة، فدي جزء منها بس." : ""}`)
      : t("Every place your team saved is settled.", "كل الأماكن اللي فريقك سجلها خلصت."),
    next: ["clsa", "tpot", "tvis"],
    rows: places.map((row) => [same(row.customer), row.rep, orDash(row.brick), dayText(row.since, input.today)]),
    show: "pin",
    source: from("Place checks"),
  });
}

// ── the SFE Manager ─────────────────────────────────────────────────────────────────────────────

export function lowestLineAnswer(input: { holidaysRead: boolean; href: string; lines: Array<FinoRates & { name: string }>; month: string; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const lowest = (key: keyof FinoRates) => input.lines.filter((row) => row[key] !== null).sort((a, b) => (a[key] ?? 0) - (b[key] ?? 0))[0];
  const pm = lowest("pm");
  const am = lowest("am");
  const coverage = lowest("coverage");
  const frequency = lowest("frequency");
  const parts = [
    am && t(`AM: ${am.name}, ${rate(am.am).en}.`, `الـ AM: ${am.name}، ${rate(am.am).ar}.`),
    coverage && t(`Coverage: ${coverage.name}, ${share(coverage.coverage).en}.`, `الكافريدج: ${coverage.name}، ${share(coverage.coverage).ar}.`),
    frequency && t(`Frequency: ${frequency.name}, ${share(frequency.frequency).en}.`, `الفريكونسي: ${frequency.name}، ${share(frequency.frequency).ar}.`),
  ].filter((part): part is FinoText => Boolean(part));
  const missing = input.holidaysRead ? t("", "") : t(" The holiday calendar could not be read, so the rates may read low.", " تقويم الإجازات متقراش، فالأرقام ممكن تكون أقل من الحقيقي.");
  return buildAnswer({
    actions: [openPage("KPIs", input.href)],
    after: { ar: ["كل قياس لوحده يا {n}.", ""], en: ["Each measure on its own, {n}.", ""], feel: "curious" },
    cols: [LINE, t("AM a day", "AM في اليوم"), t("PM a day", "PM في اليوم"), t("Pharmacies a day", "صيدليات في اليوم"), t("Coverage", "الكافريدج"), t("Frequency", "الفريكونسي")],
    head: pm
      ? t(`${pm.name} is the lowest in PM visits a day: ${rate(pm.pm).en} in ${month.en}.`, `${pm.name} أقل لاين في زيارات الـ PM: ${rate(pm.pm).ar} في اليوم في ${month.ar}.`)
      : t(`No line has a call rate for ${month.en} yet.`, `لسه مفيش كول ريت لأي لاين في ${month.ar}.`),
    line: t(`The lowest of the others. ${parts.map((part) => part.en).join(" ")}${missing.en}`, `الأقل في الباقي. ${parts.map((part) => part.ar).join(" ")}${missing.ar}`),
    next: ["nval", "dlc", "stopped"],
    num: [1, 2, 3, 4, 5],
    rows: input.lines.map((row) => [same(row.name), rate(row.am), rate(row.pm), rate(row.pharmacies), share(row.coverage), share(row.frequency)]),
    show: "tgt",
    source: from("KPIs"),
  });
}

export function notValidatedAnswer(input: { href: string; reps: Array<{ area: string; left: number; line: string; manager: FinoText | null; name: FinoText; newStarter: boolean; total: number }>; vacantSeats: number }): FinoAnswer {
  const reps = input.reps.filter((row) => row.left > 0).sort((a, b) => b.left - a.left || a.name.en.localeCompare(b.name.en));
  const total = reps.reduce((sum, row) => sum + row.left, 0);
  const fresh = reps.filter((row) => row.newStarter).length;
  return buildAnswer({
    actions: [openPage("List Validation", input.href)],
    after: reps.length ? { ar: ["الأكتر مكتوب الأول يا {n}.", ""], en: ["The most is first, {n}.", ""], feel: "curious" } : { ar: ["كله متفلديت يا {n}!", ""], en: ["All validated, {n}!", ""], feel: "cheer" },
    cols: [REP, AREA, MANAGER, CUSTOMERS, t("Not validated", "مش متفلديت")],
    head: reps.length ? t(`${countEn(reps.length, "rep still has", "reps still have")} customers not validated.`, `${countAr(reps.length, "مندوب واحد لسه عنده", "مندوبين لسه عندهم", "مندوبين لسه عندهم", "مندوب لسه عندهم")} عملاء مش متفلديت.`) : t("Every customer is validated.", "كل العملاء متفلديت."),
    line: t(
      `${countEn(total, "customer")} in all, AM and PM lists only.${fresh ? ` ${countEn(fresh, "rep", "reps")} of them only just started.` : ""}`,
      `${customersAr(total)} في المجموع، لستة الـ AM والـ PM بس.${fresh ? ` ${countAr(fresh, "واحد منهم", "اتنين منهم", "منهم", "منهم")} لسه بادئين.` : ""}`,
    ),
    next: ["far", "dlc", "low"],
    num: [3, 4],
    rows: reps.map((row) => [row.name, same(`${row.area} · ${row.line}`), row.manager ?? DASH, figure(row.total), figure(row.left)]),
    show: "pin",
    source: from("List Validation"),
  });
}

/** Nothing on that page waits for anybody: a far visit is refused by rule, and the page only shows who tried. */
export function farVisitsAnswer(input: { days: number; href: string; today: string; visits: Array<{ customer: string; day: string; rep: FinoText; territory: string }> }): FinoAnswer {
  const count = input.visits.length;
  const byRep = new Map<string, { count: number; rep: FinoText }>();
  for (const { rep } of input.visits) byRep.set(rep.en, { count: (byRep.get(rep.en)?.count ?? 0) + 1, rep });
  const most = [...byRep.values()].sort((a, b) => b.count - a.count)[0];
  const span = daysText(input.days);
  return buildAnswer({
    actions: [openPage("Far Visits Held", input.href)],
    after: most && most.count > 1 ? { ar: [`${most.rep.ar} عنده ${figure(most.count)} منهم يا {n}.`, ""], en: [`${most.rep.en} has ${figure(most.count)} of them, {n}.`, ""], feel: "curious" } : { ar: ["مفيش حاجة مستنياك هنا يا {n}.", ""], en: ["Nothing here waits for you, {n}.", ""], feel: "smile" },
    cols: [REP, AREA, CUSTOMER, t("Day of the visit", "يوم الزيارة")],
    head: count ? t(`${countEn(count, "far visit was", "far visits were")} refused in the last ${span.en}.`, `${countAr(count, "زيارة بعيدة واحدة اترفضت", "زيارتين بعاد اترفضوا", "زيارات بعيدة اترفضت", "زيارة بعيدة اترفضت")} في آخر ${span.ar}.`) : t(`No far visit was refused in the last ${span.en}.`, `مفيش زيارات بعيدة اترفضت في آخر ${span.ar}.`),
    line: t("They are refused by rule and count in no figure. Nobody has to decide them.", "بتترفض لوحدها ومش محسوبة في أي رقم. مفيش حد لازم يقرر فيها."),
    next: ["nval", "dlc", "low"],
    rows: input.visits.map((visit) => [visit.rep, same(visit.territory), same(visit.customer), dayText(visit.day, input.today)]),
    show: "pin",
    source: from("Far Visits Held"),
  });
}

const CHANGE: Record<string, FinoText> = { add: t("Add", "إضافة"), regrade: t("Change of class", "تغيير الكلاس"), remove: t("Remove", "حذف") };

export function listChangesAnswer(input: { changes: Array<{ action: string; customer: string; list: string; manager: FinoText | null; rep: FinoText; since: string }>; crmWaiting: number; href: string; today: string }): FinoAnswer {
  const changes = [...input.changes].sort((a, b) => a.since.localeCompare(b.since));
  const count = changes.length;
  const crm = input.crmWaiting
    ? t(` In Phoenix CRM itself, ${countEn(input.crmWaiting, "list request also waits", "list requests also wait")} for a manager.`, ` وفي Phoenix CRM نفسه ${countAr(input.crmWaiting, "طلب لستة كمان مستني", "طلبين لستة كمان مستنيين", "طلبات لستة كمان مستنية", "طلب لستة كمان مستني")} مدير.`)
    : t(" No list request in Phoenix CRM waits for a manager.", " ومفيش طلب لستة في Phoenix CRM مستني مدير.");
  return buildAnswer({
    actions: [openPage("Doctor List Changes", input.href)],
    after: count || input.crmWaiting ? { ar: ["تذكير صغير يحلها يا {n}.", ""], en: ["A short reminder would do it, {n}.", ""], feel: "smile" } : { ar: ["مفيش حاجة واقفة يا {n}.", ""], en: ["Nothing is held up, {n}.", ""], feel: "proud" },
    cols: count ? [REP, t("Change", "التعديل"), CUSTOMER, t("Waiting for", "مستني"), t("Since", "من")] : [],
    head: count ? t(`${countEn(count, "doctor-list change is", "doctor-list changes are")} waiting for a manager.`, `${countAr(count, "تعديل واحد مستني", "تعديلين مستنيين", "تعديلات مستنية", "تعديل مستني")} مدير.`) : t("No change on this page is waiting for a manager.", "مفيش تعديل على الصفحة دي مستني مدير."),
    line: t(`${count ? `The oldest came on ${dayText(changes[0].since, input.today).en}.` : ""}${crm.en}`.trim(), `${count ? `أقدمهم من ${dayText(changes[0].since, input.today).ar}.` : ""}${crm.ar}`.trim()),
    next: ["nval", "far", "low"],
    rows: changes.map((row) => [row.rep, CHANGE[row.action] ?? same(row.action), same(`${row.customer} · ${row.list}`), row.manager ?? DASH, dayText(row.since, input.today)]),
    show: "st",
    source: from("Doctor List Changes"),
  });
}

// ── the product and marketing managers ──────────────────────────────────────────────────────────

const OBJECTION_AR: Record<string, string> = {
  competitor: "بيكتب منافس",
  efficacy: "مش مقتنع إنه بيجيب نتيجة",
  formulary: "مش على لستة المستشفى",
  no_time: "مفيش وقت يسمع",
  price: "السعر",
  safety: "أعراض جانبية أو أمان",
};

export type FinoTally = { am: number; pm: number };

/** What the visits recorded about each product. Two counts, AM and PM, and never a rate or a "no objection" figure. */
export function heardAnswer(input: { from: string; href: string; objections: FinoTally; products: Array<{ name: string; top: (FinoTally & { key: string; label: string }) | null; visits: FinoTally }>; to: string; today: string }): FinoAnswer {
  const products = input.products;
  const heard = products.filter((row) => row.top);
  const span = t(`${dayText(input.from, input.today).en} to ${dayText(input.to, input.today).en}`, `من ${dayText(input.from, input.today).ar} لـ ${dayText(input.to, input.today).ar}`);
  const any = input.objections.am + input.objections.pm > 0;
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href)],
    after: any ? { ar: ["ده كلامهم زي ما اتسجل يا {n}.", ""], en: ["That is what was written down, {n}.", ""], feel: "curious" } : { ar: ["مفيش اعتراض متسجل يا {n}.", ""], en: ["No objection was written down, {n}.", ""], feel: "smile" },
    cols: products.length ? [t("Product", "المنتج"), t("Heard most", "أكتر حاجة اتقالت"), t("Said in AM visits", "في زيارات AM"), t("Said in PM visits", "في زيارات PM")] : [],
    head: !products.length
      ? t("No visit spoke about your products in this period.", "مفيش زيارة اتكلمت عن منتجاتك في الفترة دي.")
      : any
        ? t(`Doctors raised an objection in ${countEn(input.objections.am, "AM visit")} and ${countEn(input.objections.pm, "PM visit")}.`, `الدكاترة اعترضوا في ${figure(input.objections.am)} زيارة AM و${figure(input.objections.pm)} زيارة PM.`)
        : t("No objection was written down on your products.", "مفيش اعتراض اتسجل على منتجاتك."),
    line: t(`${span.en}. The notes themselves are on the page.`, `${span.ar}. الملاحظات نفسها في الصفحة.`),
    next: ["pclose", "recall", "trial"],
    num: [2, 3],
    rows: [...heard, ...products.filter((row) => !row.top)].map((row) => [same(row.name), row.top ? t(row.top.label, OBJECTION_AR[row.top.key] ?? row.top.label) : t("Nothing written down", "مفيش حاجة اتسجلت"), figure(row.top?.am ?? 0), figure(row.top?.pm ?? 0)]),
    show: "wr",
    source: from("Phoenix CRM"),
  });
}
