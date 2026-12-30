/**
 * What Fino tells a field manager about each rep's customers, by name (owner, 28 Dec 2026: "Field managers first:
 * frequency, coverage and unvisited customers by name, per rep"). Pure, like answers.ts.
 *
 * The first answer is the reps; pressing one opens that rep's customers. AM and PM customers with no visit are two
 * counts side by side. Nothing here says where a visit was made from, or that anybody was checked.
 */
import { AREA, buildAnswer, DASH, from, openPage, t, type Cell, type Draft } from "./answers.ts";
import { whenText } from "./clarify.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { clockText, countAr, countEn, dayText, figure, monthText, shiftDay } from "./words.ts";

/** What stands behind a rep's name: three lists of customers, one day's plan, and the products sold in the last published month. */
export const REP_LISTS = ["freq", "cov", "vis", "plan", "sale"] as const;
export type RepList = (typeof REP_LISTS)[number];

const REP_KEY = "rep:";
/** What the browser asks when a rep's name is pressed. The server looks the rep up in the viewer's own team again. */
export const repKey = (list: RepList, hrId: string) => `${REP_KEY}${list}:${hrId}`;
/** The ranking read from its other end: "the lowest ten reps". It is on no list, and stands behind the question «best». */
export const WEAKEST = { ar: "مين أبعد المندوبين عن التارجت؟", en: "Which reps are furthest from target?", key: "weak:reps" } as const;

export const isRepKey = (key: string) => key.startsWith(REP_KEY);
export function readRepKey(key: string): { hrId: string; list: RepList } | null {
  const found = /^rep:(freq|cov|plan|sale|vis):(.+)$/.exec(key);
  return found ? { hrId: found[2], list: found[1] as RepList } : null;
}

/** `ask:` is answered inside his box; every other address is a page. */
// Sales are the last published closing, whatever month the visits were asked about.
const askHref = (list: RepList, hrId: string, month?: string) => `ask:@${repKey(list, hrId)}${month && (list === "freq" || list === "cov") ? `~${month}` : ""}`;
export const pressRep = (name: FinoText, list: RepList, hrId: string | null, month?: string): Cell => (hrId ? { href: askHref(list, hrId, month), text: name } : name);

const LIST_NAME: Record<RepList, FinoText> = {
  cov: t("Not covered yet", "اللي لسه مش متغطيين"),
  freq: t("Short of visits", "اللي ناقصهم زيارات"),
  plan: t("Today's plan", "خطة النهارده"),
  sale: t("Sales by product", "المبيعات بالمنتج"),
  vis: t("No visit this month", "اللي محدش زارهم الشهر ده"),
};
/** The rep's other lists, one press away. */
export const repActions = (hrId: string, lists: readonly RepList[], month?: string): NonNullable<Draft["actions"]> =>
  // "Nobody saw them this month" and today's plan are about now, and are not offered from a month that is over.
  lists.filter((list) => !month || (list !== "vis" && list !== "plan")).map((list) => ({ ...LIST_NAME[list], href: askHref(list, hrId, month) }));

const CUSTOMER = t("Customer", "العميل");
const CLASS = t("Class", "الكلاس");
const BRICK = t("Brick", "البريك");
const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const customersAr = (count: number) => countAr(count, "عميل واحد", "عميلين", "عملاء", "عميل");
const repsAr = (count: number) => countAr(count, "مندوب واحد", "مندوبين", "مندوبين", "مندوب");

export type FinoTeamRep = { area: string | null; hrId: string | null; name: FinoText; pct: number; short: number; tooNew: boolean };

/** Every rep of the team on one measure, whoever has the most customers left first. */
export function teamCustomersAnswer(input: {
  /** The team's own figure as the page works it out, or null when nobody can be measured yet. */
  figure: number | null;
  href: string;
  /** Coverage has a target. Frequency has none, and none is made up for it. */
  floor: number | null;
  list: "cov" | "freq";
  month: string;
  /** Reps with nothing planned: they are not at zero. */
  noPlan: number;
  reps: FinoTeamRep[];
  today: string;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const over = input.month < input.today.slice(0, 7);
  const freq = input.list === "freq";
  const name = freq ? t("Frequency", "الفريكونسي") : t("Coverage", "الكافريدج");
  const reps = [...input.reps].sort((a, b) => Number(a.tooNew) - Number(b.tooNew) || b.short - a.short || a.name.en.localeCompare(b.name.en));
  const left = reps.filter((rep) => rep.short > 0).length;
  const all = reps.length;
  const target = input.floor === null ? t("", "") : t(`, and the target is ${figure(input.floor)}%`, `، والتارجت ${figure(input.floor)}%`);
  const noPlan = input.noPlan ? t(` ${countEn(input.noPlan, "rep has", "reps have")} no plan to measure yet.`, ` ${repsAr(input.noPlan)} لسه مفيش خطة تتقاس.`) : t("", "");
  const press = left ? t(" Press a rep for the customers by name.", " {اضغط|اضغطي} على اسم المندوب، وأنا أقول لك العملاء بالاسم.") : t("", "");
  return buildAnswer({
    actions: [openPage(freq ? "Frequency" : "Coverage", input.href)],
    after: left
      ? { ar: ["{اضغط|اضغطي} على أي مندوب يا {n}.", "وأنا أقول لك العملاء بالاسم."], en: ["Press any rep, {n}.", "I will name the customers."], feel: "smile" }
      : { ar: ["مفيش حد ناقصه حاجة يا {n}!", ""], en: ["Nobody has any left, {n}!", ""], feel: "cheer" },
    cols: all ? [t("Rep", "المندوب"), AREA, name, freq ? t("Customers still short", "عملاء ناقصهم زيارات") : t("Customers not covered", "عملاء لسه مش متغطيين")] : [],
    head: !all
      ? t("Nobody in your team can be measured yet.", "لسه مفيش حد في فريقك يتقاس.")
      : left && over
        ? freq
          ? t(`${figure(left)} of ${countEn(all, "rep")} had customers short of visits in ${month.en}.`, `${repsAr(left)} من ${figure(all)} كان ${left === 1 ? "عنده" : "عندهم"} عملاء ناقصهم زيارات في ${month.ar}.`)
          : t(`${figure(left)} of ${countEn(all, "rep")} had customers not covered in ${month.en}.`, `${repsAr(left)} من ${figure(all)} كان ${left === 1 ? "عنده" : "عندهم"} عملاء مش متغطيين في ${month.ar}.`)
        : left
          ? freq
            ? t(`${figure(left)} of ${countEn(all, "rep")} ${left === 1 ? "has" : "have"} customers who still need a visit.`, `${repsAr(left)} من ${figure(all)} ${left === 1 ? "عنده" : "عندهم"} عملاء لسه محتاجين زيارة.`)
            : t(`${figure(left)} of ${countEn(all, "rep")} ${left === 1 ? "has" : "have"} customers not covered yet.`, `${repsAr(left)} من ${figure(all)} ${left === 1 ? "عنده" : "عندهم"} عملاء لسه مش متغطيين.`)
          : t(`No rep has a customer left in ${month.en}.`, `مفيش مندوب عنده عميل ناقص في ${month.ar}.`),
    line: t(
      `${input.figure === null ? `There is no team figure for ${month.en} yet.` : `The team's ${name.en.toLowerCase()} in ${month.en} is ${figure(input.figure)}%${target.en}.`}${noPlan.en}${press.en}`,
      `${input.figure === null ? `لسه مفيش رقم للفريق في ${month.ar}.` : `${name.ar} بتاعة الفريق في ${month.ar} ${figure(input.figure)}%${target.ar}.`}${noPlan.ar}${press.ar}`,
    ),
    next: freq ? ["tcov", "clsa", "trep"] : ["tfreq", "clsa", "trep"],
    num: [2, 3],
    rows: reps.map((rep) => [
      pressRep(rep.name, input.list, rep.short ? rep.hrId : null, over ? input.month : undefined),
      orDash(rep.area),
      rep.tooNew ? t(`${figure(rep.pct)}%, just started`, `${figure(rep.pct)}%، لسه بادئ`) : `${figure(rep.pct)}%`,
      figure(rep.short),
    ]),
    show: "tgt",
    source: from(freq ? "Frequency" : "Coverage"),
  });
}

export type FinoUncovered = { brick: string | null; grade: string | null; name: string | null; planDates: string[] };

/** One rep's planned customers who were not seen yet: those whose day has passed first. */
export function repCoverageAnswer(input: { customers: FinoUncovered[]; hrId: string; href: string; month: string; pct: number; planned: number; rep: FinoText; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = input.customers
    .map((row) => {
      const days = [...row.planDates].sort();
      const ahead = days.find((day) => day >= input.today) ?? null;
      return { ...row, ahead, day: ahead ?? days[days.length - 1] ?? null };
    })
    .sort((a, b) => Number(a.ahead !== null) - Number(b.ahead !== null) || (a.grade ?? "~").localeCompare(b.grade ?? "~") || (a.day ?? "").localeCompare(b.day ?? "") || (a.name ?? "~").localeCompare(b.name ?? "~"));
  const passed = rows.filter((row) => row.ahead === null).length;
  const over = input.month < input.today.slice(0, 7);
  return buildAnswer({
    actions: [openPage("Coverage", input.href), ...repActions(input.hrId, ["freq", "vis", "sale"], over ? input.month : undefined)],
    after: rows.length
      ? { ar: ["اللي ميعاده عدى مكتوب الأول يا {n}.", ""], en: ["Those whose day has passed are first, {n}.", ""], feel: "smile" }
      : { ar: ["كلهم اتزاروا يا {n}!", ""], en: ["Every one was seen, {n}!", ""], feel: "cheer" },
    cols: rows.length ? [CUSTOMER, CLASS, BRICK, t("Planned day", "يوم الخطة")] : [],
    head: rows.length
      ? t(`${input.rep.en}: ${countEn(rows.length, "customer")} not covered ${over ? "" : "yet "}in ${month.en}.`, `${input.rep.ar}: ${customersAr(rows.length)} ${over ? "" : "لسه "}مش ${rows.length === 1 ? "متغطي" : "متغطيين"} في ${month.ar}.`)
      : t(`${input.rep.en}: every planned customer is covered in ${month.en}.`, `${input.rep.ar}: كل عملاء الخطة متغطيين في ${month.ar}.`),
    line: t(
      `Coverage is ${figure(input.pct)}% of ${countEn(input.planned, "planned customer")}.${rows.length ? ` ${passed ? `${figure(passed)} of the ${figure(rows.length)} had their planned day already.` : "Their planned days are still ahead."}` : ""}`,
      `الكافريدج ${figure(input.pct)}% من ${customersAr(input.planned)} في الخطة.${rows.length ? ` ${passed ? `${figure(passed)} من الـ ${figure(rows.length)} يومهم في الخطة عدى.` : "أيامهم في الخطة لسه جاية."}` : ""}`,
    ),
    next: ["tcov", "tfreq", "clsa"],
    rows: rows.map((row) => {
      const day = row.day ? dayText(row.day, input.today) : DASH;
      return [orDash(row.name), orDash(row.grade), orDash(row.brick), row.ahead || !row.day ? day : t(`${day.en}, passed`, `${day.ar}، عدى`)];
    }),
    show: "tgt",
    source: from("Coverage"),
  });
}

export type FinoUnvisited = { brick: string | null; grade: string | null; lastVisit: string | null; list: string; name: string };

/** How many of these are class A, AM and PM apart as everywhere. Nothing when none is. */
export function classAText(rows: ReadonlyArray<{ grade: string | null; list: string }>): FinoText {
  const of = (list: string) => rows.filter((row) => row.grade === "A" && row.list === list).length;
  const [am, pm] = [of("AM"), of("PM")];
  return am + pm ? t(`Class A of them: ${figure(am)} AM and ${figure(pm)} PM. `, `كلاس A منهم: ${figure(am)} AM و${figure(pm)} PM. `) : t("", "");
}

/** One rep's validated customers nobody has visited this month, class A first and the longest wait next. */
export function repUnvisitedAnswer(input: { customers: FinoUnvisited[]; hrId: string; href: string; rep: FinoText; today: string; total: number }): FinoAnswer {
  const month = monthText(input.today.slice(0, 7), input.today);
  const rows = [...input.customers].sort((a, b) => (a.grade ?? "~").localeCompare(b.grade ?? "~") || (a.lastVisit ?? "").localeCompare(b.lastVisit ?? "") || a.name.localeCompare(b.name));
  const of = (list: string) => rows.filter((row) => row.list === list).length;
  const classA = classAText(rows);
  return buildAnswer({
    actions: [openPage("Phoenix CRM", input.href), ...repActions(input.hrId, ["freq", "cov", "sale"])],
    after: rows.length
      ? { ar: ["كلاس A مكتوب الأول يا {n}.", ""], en: ["Class A is first, {n}.", ""], feel: "smile" }
      : { ar: ["كلهم اتزاروا يا {n}!", ""], en: ["Every one was visited, {n}!", ""], feel: "cheer" },
    cols: rows.length ? [CUSTOMER, t("List", "اللستة"), BRICK, t("Last visit", "آخر زيارة")] : [],
    head: !input.total
      ? t(`${input.rep.en}: there is no validated customer yet.`, `${input.rep.ar}: لسه مفيش عملاء متفلديتين.`)
      : rows.length
        ? t(`${input.rep.en}: ${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers with no visit in ${month.en}.`, `${input.rep.ar}: ${figure(of("AM"))} AM و${figure(of("PM"))} PM محدش زارهم في ${month.ar}.`)
        : t(`${input.rep.en}: every AM and PM customer was visited in ${month.en}.`, `${input.rep.ar}: كل عملاء الـ AM والـ PM اتزاروا في ${month.ar}.`),
    line: t(
      `${classA.en}Validated customers only. A visit of the rep or a manager counts.`,
      `${classA.ar}العملاء المتفلديتين بس. زيارة المندوب أو المدير بتتحسب.`,
    ),
    next: ["clsa", "tfreq", "tcov"],
    rows: rows.map((row) => [same(row.name), row.grade ? t(`${row.list}, class ${row.grade}`, `${row.list}، كلاس ${row.grade}`) : same(row.list), orDash(row.brick), row.lastVisit ? dayText(row.lastVisit, input.today) : t("Not yet", "لسه")]),
    show: "pin",
    source: from("Phoenix CRM"),
  });
}

export type FinoRepStop = { brick: string | null; grade: string | null; list: string; name: string; /** The visit was saved off the plan, and what became of it. */ offPlan: "approved" | "recorded" | "refused" | "waiting" | null; standing: "ahead" | "not_visited" | "not_yet" | "on_leave" | "visited"; visitedAt: number | null };

const STANDING: Record<FinoRepStop["standing"], FinoText> = {
  ahead: t("Planned", "في الخطة"),
  not_visited: t("Not visited", "متزارش"),
  not_yet: t("Not yet", "لسه"),
  on_leave: t("On leave", "إجازة"),
  visited: t("Visited", "اتزار"),
};

/** An off-plan visit counts in nothing until it is approved, so it is never called visited before that. */
const OFF_PLAN: Record<NonNullable<FinoRepStop["offPlan"]>, FinoText> = {
  approved: t("Visited off the plan, approved", "اتزار بره الخطة، واتوافق عليها"),
  recorded: t("Saved off the plan", "اتسجلت بره الخطة"),
  refused: t("Saved off the plan, refused", "اتسجلت بره الخطة، واترفضت"),
  waiting: t("Saved off the plan, waiting for approval", "اتسجلت بره الخطة، ومستنية موافقة"),
};
const isVisited = (stop: FinoRepStop): boolean => stop.standing === "visited" && (stop.offPlan === null || stop.offPlan === "approved");

/** One rep's plan for one day, as the Daily Plan report shows it to this manager. */
export function repPlanAnswer(input: {
  activities: string[];
  day: string;
  hrId: string;
  href: string;
  onLeave: boolean;
  rep: FinoText;
  state: "approved" | "draft" | "none" | "not_sent" | "returned" | "submitted";
  stops: FinoRepStop[];
  today: string;
}): FinoAnswer {
  const day = dayText(input.day, input.today);
  const on = whenText(input.day, input.today);
  const sent = input.state === "approved" || input.state === "submitted" || input.state === "returned";
  const of = (list: string) => input.stops.filter((stop) => stop.list === list).length;
  const order = [...input.stops].sort((a, b) => a.list.localeCompare(b.list) || (a.visitedAt ?? 1e6) - (b.visitedAt ?? 1e6) || a.name.localeCompare(b.name));
  const seen = (list: string) => input.stops.filter((stop) => stop.list === list && isVisited(stop)).length;
  // Of the planned customers alone, and only of a plan he shows: a visit to somebody else is in no plan.
  const [byNow, now] = input.day === input.today ? [" so far", " لحد دلوقتي"] : ["", ""];
  const already = sent && input.day <= input.today && input.stops.length ? t(` Visited of them${byNow}: ${figure(seen("AM"))} AM and ${figure(seen("PM"))} PM.`, ` اتزار منهم${now}: ${figure(seen("AM"))} AM و${figure(seen("PM"))} PM.`) : t("", "");
  const also = input.activities.length ? t(` Also in the plan: ${input.activities.join(", ")}.`, ` وكمان في الخطة: ${input.activities.join("، ")}.`) : t("", "");
  const STATE: Record<typeof input.state, FinoText> = {
    approved: t("The week is approved.", "الأسبوع معتمد."),
    draft: t("The week is not sent yet.", "الأسبوع لسه متبعتش."),
    none: t("There is no plan for that week.", "مفيش خطة للأسبوع ده."),
    not_sent: t("The week was not sent before that day.", "الأسبوع متبعتش قبل اليوم ده."),
    returned: t("The week was returned for changes.", "الأسبوع رجع للتعديل."),
    submitted: t("The week is sent and waits for a decision.", "الأسبوع اتبعت ومستني قرار."),
  };
  const others = [shiftDay(input.today, -1), input.today, shiftDay(input.today, 1)].filter((other) => other !== input.day);
  return buildAnswer({
    actions: [
      openPage("Phoenix CRM", input.href),
      ...others.map((other) => {
        const said = whenText(other, input.today);
        return { ar: `خطة ${said.ar}`, en: `The plan for ${said.en}`, href: `ask:@${repKey("plan", input.hrId)}~${other}` };
      }),
      ...repActions(input.hrId, ["freq", "vis"]),
    ],
    after: sent && input.stops.length ? { ar: ["دي خطة اليوم يا {n}.", ""], en: ["That is the day, {n}.", ""], feel: "smile" } : { ar: ["مفيش خطة أوريهالك يا {n}.", ""], en: ["There is no plan to show, {n}.", ""], feel: "care" },
    cols: sent && input.stops.length ? [CUSTOMER, t("List", "اللستة"), BRICK, t("Visit", "الزيارة")] : [],
    head: input.onLeave
      ? t(`${input.rep.en} is on leave ${on.en}.`, `${input.rep.ar} إجازة ${on.ar}.`)
      : sent && input.stops.length
        ? t(`${input.rep.en}: ${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers planned for ${on.en}.`, `${input.rep.ar}: ${figure(of("AM"))} AM و${figure(of("PM"))} PM في خطة ${on.ar}.`)
        : sent
          ? t(`${input.rep.en}: no customer is planned for ${on.en}.`, `${input.rep.ar}: مفيش عملاء في خطة ${on.ar}.`)
          : t(`${input.rep.en} has no sent plan for ${on.en}.`, `${input.rep.ar}: مفيش خطة متبعتة لـ${on.ar}.`),
    line: t(`${day.en}. ${STATE[input.state].en}${already.en}${also.en}`, `${day.ar}. ${STATE[input.state].ar}${already.ar}${also.ar}`),
    next: ["tcov", "tfreq", "tvis"],
    rows: sent
      ? order.map((stop) => {
          const clock = stop.standing === "visited" && stop.visitedAt !== null ? clockText(stop.visitedAt) : null;
          const word = stop.standing === "visited" && stop.offPlan ? OFF_PLAN[stop.offPlan] : STANDING[stop.standing];
          return [same(stop.name), stop.grade ? t(`${stop.list}, class ${stop.grade}`, `${stop.list}، كلاس ${stop.grade}`) : same(stop.list), orDash(stop.brick), clock ? t(`${word.en}, ${clock.en}`, `${word.ar}، ${clock.ar}`) : word];
        })
      : [],
    show: "cal",
    source: from("Phoenix CRM"),
  });
}
