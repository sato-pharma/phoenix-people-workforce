/**
 * What Fino tells a marketer about the reps in the field: the KPIs and the call rate, who starts the day first, Phoenix
 * Ranks, whose list each customer is on, what each customer can prescribe and what came of it, and who is on nobody's
 * list. Pure, like ../answers.ts: every figure arrives worked out by its own page.
 *
 * A first answer names people or products, and pressing one opens the customers behind it. AM, PM and pharmacies are
 * three counts, and boxes are never added across products.
 */
import { AREA, buildAnswer, DASH, from, LINE, MANAGER, openPage, t, type Cell } from "../answers.ts";
import { repActions } from "../team-answers.ts";
import type { FinoAnswer, FinoText } from "../types.ts";
import { clockText, countAr, countEn, dayText, figure, monthText, spanText } from "../words.ts";
import { pressMore } from "./press.ts";

const NONE = t("", "");
const REP = t("Rep", "المندوب");
const CUSTOMER = t("Customer", "العميل");
const CLASS = t("Class", "الكلاس");
const BRICK = t("Brick", "البريك");
const PRODUCT = t("Product", "المنتج");
const SPECIALITY = t("Speciality", "التخصص");
const LAST_VISIT = t("Last visit", "آخر زيارة");
const COVERAGE = t("Coverage", "الكافريدج");
const FREQUENCY = t("Frequency", "الفريكونسي");
const NOT_YET = t("Not yet", "لسه");
const VACANT = t("Vacant", "فاضية");
const RX = t("Prescriptions a month", "روشتات في الشهر");
const PER_DAY = [t("AM a day", "AM في اليوم"), t("PM a day", "PM في اليوم"), t("Pharmacies a day", "صيدليات في اليوم")];

const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const one = (value: number) => figure(Math.round(value * 10) / 10);
const rate = (value: number | null): FinoText => (value === null ? DASH : same(one(value)));
const share = (value: number | null): FinoText => (value === null ? DASH : same(`${figure(Math.round(value))}%`));
const reps = (count: number) => t(countEn(count, "rep"), countAr(count, "مندوب واحد", "مندوبين", "مندوبين", "مندوب"));
const customers = (count: number) => t(countEn(count, "customer"), countAr(count, "عميل واحد", "عميلين", "عملاء", "عميل"));
const areas = (count: number) => t(countEn(count, "area"), countAr(count, "منطقة واحدة", "منطقتين", "مناطق", "منطقة"));
const join = (...parts: Array<FinoText | false | null>): FinoText => {
  const said = parts.filter((part): part is FinoText => Boolean(part && part.en));
  return t(said.map((part) => part.en).join(" "), said.map((part) => part.ar).join(" "));
};
const areIs = (count: number) => `${figure(count)} ${count === 1 ? "is" : "are"}`;
const press = (en: string, ar: string) => t(`Press ${en}.`, `{اضغط|اضغطي} ${ar}.`);
/** A class of "A" said beside its list: "PM, class A". */
const listClass = (list: string, grade: string | null): FinoText => (list === "Pharmacy" ? t("Pharmacy", "صيدلية") : grade?.trim() ? t(`${list}, class ${grade.trim()}`, `${list}، كلاس ${grade.trim()}`) : same(list));

// ── KPIs, and the call rate ─────────────────────────────────────────────────────────────────────

export type KpiFigures = { am: number | null; coverage: number | null; frequency: number | null; pharmacies: number | null; pm: number | null };
type KpiTargets = { am: number; coverage: number; pm: number };
const KPI_COLUMNS = [...PER_DAY, COVERAGE, FREQUENCY];
const kpiCells = (row: KpiFigures) => [rate(row.am), rate(row.pm), rate(row.pharmacies), share(row.coverage), share(row.frequency)];
const HOLIDAYS_UNREAD = t("The holiday calendar could not be read, so the rates may read low.", "تقويم الإجازات متقراش، فالأرقام ممكن تكون أقل من الحقيقي.");
const byLowest = (a: number | null, b: number | null) => (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY) || 0;

/** The five measures of everybody together, each on its own. */
const kpiLine = (all: KpiFigures, targets: KpiTargets): FinoText =>
  t(
    `All together: ${rate(all.am).en} AM visits a day (target ${targets.am}), ${rate(all.pm).en} PM (target ${targets.pm}) and ${rate(all.pharmacies).en} pharmacies. Coverage is ${share(all.coverage).en} and frequency is ${share(all.frequency).en}.`,
    `الكل مع بعض: ${rate(all.am).ar} زيارة AM في اليوم (التارجت ${targets.am})، و${rate(all.pm).ar} PM (التارجت ${targets.pm})، و${rate(all.pharmacies).ar} صيدلية. الكافريدج ${share(all.coverage).ar} والفريكونسي ${share(all.frequency).ar}.`,
  );

export function kpiTeamsAnswer(input: {
  all: KpiFigures;
  holidaysRead: boolean;
  href: string;
  month: string;
  targets: KpiTargets;
  teams: Array<KpiFigures & { code: string; manager: FinoText | null; place: string }>;
  today: string;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const teams = [...input.teams].sort((a, b) => byLowest(a.coverage, b.coverage) || a.place.localeCompare(b.place));
  const under = teams.filter((team) => team.coverage !== null && team.coverage < input.targets.coverage).length;
  const lowest = teams.find((team) => team.coverage !== null);
  const nameOf = (team: (typeof teams)[number]) => team.manager ?? t(`${team.place}, no manager`, `${team.place}، من غير مدير`);
  return buildAnswer({
    actions: [openPage("KPIs", input.href)],
    after: under
      ? { ar: ["الأقل في الكافريدج مكتوب الأول يا {n}.", ""], en: ["The lowest coverage is first, {n}.", ""], feel: "curious" }
      : { ar: ["ماشيين كويس يا {n}.", ""], en: ["Going well, {n}.", ""], feel: "grin" },
    cols: teams.length ? [t("Team of", "فريق"), AREA, ...KPI_COLUMNS] : [],
    head: !lowest
      ? t(`No team can be measured in ${month.en} yet.`, `لسه مفيش فريق يتقاس في ${month.ar}.`)
      : t(`${nameOf(lowest).en}'s team has the lowest coverage in ${month.en}: ${share(lowest.coverage).en}.`, `فريق ${nameOf(lowest).ar} أقل كافريدج في ${month.ar}: ${share(lowest.coverage).ar}.`),
    line: join(
      lowest ? t(`${figure(under)} of ${countEn(teams.length, "team")} ${under === 1 ? "is" : "are"} under the ${figure(input.targets.coverage)}% target.`, `${figure(under)} من ${countAr(teams.length, "فريق واحد", "فريقين", "فرق", "فريق")} تحت التارجت ${figure(input.targets.coverage)}%.`) : null,
      lowest ? kpiLine(input.all, input.targets) : null,
      !input.holidaysRead && HOLIDAYS_UNREAD,
      teams.length > 0 && press("a team for its reps", "على أي فريق، وأنا أقول لك مندوبينه"),
    ),
    next: ["kcall", "tcov", "tfreq"],
    num: [2, 3, 4, 5, 6],
    rows: teams.map((team) => [pressMore(nameOf(team), "ksum", team.code), same(team.place), ...kpiCells(team)]),
    show: "tgt",
    source: from("KPIs"),
  });
}

export type KpiRep = KpiFigures & { amNotAsked: boolean; area: string | null; hrId: string | null; name: FinoText;
  /** Nothing saved at all in the month: said in words, and never a rate of zero. */
  noVisits: boolean;
  tooNew: boolean };
const NOT_ASKED = t("Not asked", "مش مطلوب");
const repName = (rep: Pick<KpiRep, "name" | "tooNew">): FinoText => (rep.tooNew ? t(`${rep.name.en} (just started)`, `${rep.name.ar} (لسه بادئ)`) : rep.name);
const NO_VISITS = t("No visits", "مفيش زيارات");
const repRates = (rep: KpiRep) => (rep.noVisits ? [rep.amNotAsked ? NOT_ASKED : NO_VISITS, NO_VISITS, NO_VISITS] : [rep.amNotAsked ? NOT_ASKED : rate(rep.am), rate(rep.pm), rate(rep.pharmacies)]);

export function kpiTeamAnswer(input: { all: KpiFigures; href: string; manager: FinoText; month: string; reps: KpiRep[]; targets: KpiTargets; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = [...input.reps].sort((a, b) => Number(a.tooNew) - Number(b.tooNew) || byLowest(a.coverage, b.coverage) || a.name.en.localeCompare(b.name.en));
  return buildAnswer({
    actions: [openPage("KPIs", input.href)],
    cols: rows.length ? [REP, AREA, ...KPI_COLUMNS] : [],
    head: t(`${input.manager.en}'s team in ${month.en}: ${reps(rows.length).en}, coverage ${share(input.all.coverage).en}.`, `فريق ${input.manager.ar} في ${month.ar}: ${reps(rows.length).ar}، والكافريدج ${share(input.all.coverage).ar}.`),
    line: join(kpiLine(input.all, input.targets), press("a rep for the customers visited", "على أي مندوب، وأنا أقول لك زار مين")),
    next: ["ksum", "kcall", "tcov"],
    num: [2, 3, 4, 5, 6],
    rows: rows.map((rep) => [pressMore(repName(rep), "kcall", rep.hrId), orDash(rep.area), ...repRates(rep), share(rep.coverage), share(rep.frequency)]),
    show: "tgt",
    source: from("KPIs"),
  });
}

/** The reps, whoever is furthest below either of the two targets first. AM and PM are never put together. */
export function callRateAnswer(input: { all: KpiFigures; holidaysRead: boolean; href: string; month: string; reps: KpiRep[]; targets: KpiTargets; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const judged = input.reps.filter((rep) => !rep.tooNew);
  const lowest = (key: "am" | "pm") => judged.filter((rep) => rep[key] !== null && !(key === "am" && rep.amNotAsked)).sort((a, b) => byLowest(a[key], b[key]))[0];
  const under = (key: "am" | "pm") => judged.filter((rep) => rep[key] !== null && !(key === "am" && rep.amNotAsked) && (rep[key] ?? 0) < input.targets[key]).length;
  const furthest = (rep: KpiRep) => Math.min(rep.amNotAsked || rep.am === null ? Number.POSITIVE_INFINITY : rep.am / input.targets.am, rep.pm === null ? Number.POSITIVE_INFINITY : rep.pm / input.targets.pm);
  const order = (a: KpiRep, b: KpiRep) => {
    const [left, right] = [furthest(a), furthest(b)];
    return left === right ? 0 : left - right;
  };
  const rows = [...input.reps].sort((a, b) => Number(a.tooNew) - Number(b.tooNew) || order(a, b) || a.name.en.localeCompare(b.name.en));
  const [am, pm] = [lowest("am"), lowest("pm")];
  return buildAnswer({
    actions: [openPage("Call Rate", input.href)],
    after: pm ? { ar: ["الأبعد عن التارجت مكتوب الأول يا {n}.", ""], en: ["The furthest from target is first, {n}.", ""], feel: "curious" } : { ar: ["بتظهر مع أول زيارات يا {n}.", ""], en: ["It comes with the first visits, {n}.", ""], feel: "smile" },
    cols: rows.length ? [REP, AREA, ...PER_DAY] : [],
    head: pm
      ? t(`${pm.name.en} has the lowest PM call rate in ${month.en}: ${rate(pm.pm).en} visits a day.`, `أقل كول ريت PM في ${month.ar} عند ${pm.name.ar}: ${rate(pm.pm).ar} زيارة في اليوم.`)
      : t(`There is no call rate for ${month.en} yet.`, `لسه مفيش كول ريت لـ ${month.ar}.`),
    line: join(
      am ? t(`In AM it is ${am.name.en}: ${rate(am.am).en}.`, `والأقل في الـ AM عند ${am.name.ar}: ${rate(am.am).ar}.`) : null,
      pm ? t(`Of ${reps(judged.length).en}, ${areIs(under("pm"))} under ${input.targets.pm} PM visits a day and ${areIs(under("am"))} under ${input.targets.am} AM.`, `من ${reps(judged.length).ar}، ${figure(under("pm"))} تحت ${input.targets.pm} زيارات PM في اليوم، و${figure(under("am"))} تحت ${input.targets.am} AM.`) : null,
      pm ? t(`All together: ${rate(input.all.am).en} AM, ${rate(input.all.pm).en} PM and ${rate(input.all.pharmacies).en} pharmacies a day. Pharmacies have no target.`, `الكل مع بعض: ${rate(input.all.am).ar} AM و${rate(input.all.pm).ar} PM و${rate(input.all.pharmacies).ar} صيدلية في اليوم. الصيدليات ملهاش تارجت.`) : null,
      !input.holidaysRead && HOLIDAYS_UNREAD,
      rows.length > 0 && press("a rep for the customers visited", "على أي مندوب، وأنا أقول لك زار مين"),
    ),
    next: ["ksum", "tfreq", "tcov"],
    num: [2, 3, 4],
    rows: rows.map((rep) => [pressMore(repName(rep), "kcall", rep.hrId), orDash(rep.area), ...repRates(rep)]),
    show: "rp",
    source: from("Call Rate"),
  });
}

/** One rep's visited customers of the plan, the most visited first, and how many are still to see. */
export function repVisitedAnswer(input: {
  customers: Array<{ grade: string | null; lastVisit: string | null; name: string | null; speciality: string | null; visits: number }>;
  href: string;
  month: string;
  notVisited: number;
  rep: KpiRep;
  targets: KpiTargets;
  today: string;
}): FinoAnswer {
  const month = monthText(input.month, input.today);
  const { rep } = input;
  const rows = [...input.customers].sort((a, b) => b.visits - a.visits || (a.grade ?? "~").localeCompare(b.grade ?? "~") || (a.name ?? "~").localeCompare(b.name ?? "~"));
  const am = rep.amNotAsked ? t("AM is not asked of this rep.", "الـ AM مش مطلوب من المندوب ده.") : t(`AM is ${rate(rep.am).en} a day and the target is ${input.targets.am}.`, `الـ AM ${rate(rep.am).ar} في اليوم والتارجت ${input.targets.am}.`);
  return buildAnswer({
    actions: [openPage("Call Rate", input.href), ...(rep.hrId ? repActions(rep.hrId, ["freq", "cov"]) : [])],
    cols: rows.length ? [CUSTOMER, SPECIALITY, CLASS, t("Visits this month", "زيارات الشهر ده"), LAST_VISIT] : [],
    head: rep.pm === null
      ? t(`${rep.name.en}: no call rate in ${month.en} yet.`, `${rep.name.ar}: لسه مفيش كول ريت في ${month.ar}.`)
      : t(`${rep.name.en} makes ${rate(rep.pm).en} PM visits a day in ${month.en}, and the target is ${input.targets.pm}.`, `زيارات الـ PM عند ${rep.name.ar} في ${month.ar}: ${rate(rep.pm).ar} في اليوم، والتارجت ${input.targets.pm}.`),
    line: join(
      rep.noVisits && t("No visit is saved this month yet.", "لسه مفيش زيارة متسجلة الشهر ده."),
      !rep.noVisits && am,
      !rep.noVisits && t(`Pharmacies: ${rate(rep.pharmacies).en} a day.`, `الصيدليات: ${rate(rep.pharmacies).ar} في اليوم.`),
      rows.length || input.notVisited
        ? t(`Of the customers in the plan, ${figure(rows.length)} were visited and ${figure(input.notVisited)} not yet.`, `من عملاء الخطة، ${figure(rows.length)} اتزاروا و${figure(input.notVisited)} لسه.`)
        : t("There is no customer in the plan this month yet.", "لسه مفيش عملاء في الخطة الشهر ده."),
    ),
    next: ["kcall", "tcov", "tfreq"],
    num: [3],
    rows: rows.map((row) => [orDash(row.name), orDash(row.speciality), orDash(row.grade), figure(row.visits), row.lastVisit ? dayText(row.lastVisit, input.today) : DASH]),
    show: "pin",
    source: from("Call Rate"),
  });
}

// ── Early Birds ─────────────────────────────────────────────────────────────────────────────────

const clock = (minutes: number | null): FinoText => (minutes === null ? DASH : clockText(minutes));

export type BirdDistrict = {
  code: string;
  /** The first of the reps with enough days to be ranked. */
  leader: { area: string | null; name: FinoText; points: number; start: number | null } | null;
  manager: FinoText;
};

export function earlyBirdsAnswer(input: { districts: BirdDistrict[]; from: string; href: string; to: string; today: string }): FinoAnswer {
  const span = spanText(input.from, input.to, input.today);
  const rows = [...input.districts].sort((a, b) => (b.leader?.points ?? -1) - (a.leader?.points ?? -1) || a.manager.en.localeCompare(b.manager.en));
  const top = rows[0]?.leader;
  const led = rows.filter((row) => row.leader).length;
  return buildAnswer({
    actions: [openPage("Early Birds", input.href)],
    after: top ? { ar: ["دول الأوائل يا {n}!", ""], en: ["Here are the first ones, {n}!", ""], feel: "cheer" } : { ar: ["لسه بدري يا {n}.", ""], en: ["It is still early, {n}.", ""], feel: "smile" },
    cols: rows.length ? [t("District", "المنطقة"), t("In front", "في المقدمة"), AREA, t("Usual first visit", "أول زيارة في العادي"), t("Points", "النقط")] : [],
    head: top
      ? t(`${top.name.en} has the most Early Birds points: ${figure(top.points)}.`, `أعلى نقط في Early Birds عند ${top.name.ar}: ${figure(top.points)}.`)
      : t("Nobody can be ranked in Early Birds yet.", "لسه مفيش حد يترتب في Early Birds."),
    line: join(
      t(`${span.en}. Each district has its own race.`, `${span.ar}. كل منطقة ليها سباقها.`),
      led < rows.length && t(`${countEn(rows.length - led, "district has", "districts have")} nobody to rank yet.`, `${areas(rows.length - led).ar} لسه مفيهاش حد يترتب.`),
      t("The district manager confirms the winner after the last day.", "مدير المنطقة بيأكد الفايز بعد آخر يوم."),
      rows.length > 0 && press("a district for its whole ranking", "على أي منطقة، وأنا أقول لك الترتيب كله"),
    ),
    next: ["kstart", "krank", "kcall"],
    num: [4],
    rows: rows.map((row) => [pressMore(row.manager, "kbird", row.code), row.leader?.name ?? t("Nobody yet", "لسه مفيش"), orDash(row.leader?.area), clock(row.leader?.start ?? null), row.leader ? figure(row.leader.points) : DASH]),
    show: "med",
    source: from("Early Birds"),
  });
}

export type BirdRep = { area: string | null; code: string; days: number; name: FinoText; points: number; ranked: boolean; start: number | null; wins: number };

export function birdDistrictAnswer(input: { from: string; href: string; manager: FinoText; reps: BirdRep[]; to: string; today: string }): FinoAnswer {
  const span = spanText(input.from, input.to, input.today);
  const ranked = input.reps.filter((rep) => rep.ranked);
  const top = ranked[0];
  return buildAnswer({
    actions: [openPage("Early Birds", input.href)],
    cols: input.reps.length ? [REP, AREA, t("Usual first visit", "أول زيارة في العادي"), t("Days first", "أيام كان الأول"), t("Points", "النقط")] : [],
    head: top
      ? t(`${input.manager.en}'s district: ${top.name.en} is in front with ${countEn(top.points, "point")}.`, `منطقة ${input.manager.ar}: ${top.name.ar} في المقدمة بـ ${figure(top.points)} نقطة.`)
      : t(`${input.manager.en}'s district: nobody can be ranked yet.`, `منطقة ${input.manager.ar}: لسه مفيش حد يترتب.`),
    line: join(span.en ? t(`${span.en}.`, `${span.ar}.`) : null, input.reps.length > ranked.length ? t(`${reps(input.reps.length - ranked.length).en} at the end ${input.reps.length - ranked.length === 1 ? "has" : "have"} too few days yet.`, `لسه الأيام قليلة على ترتيب ${reps(input.reps.length - ranked.length).ar} في الآخر.`) : null, press("a rep for the days one by one", "على أي مندوب، وأنا أقول لك يوم بيوم")),
    next: ["kbird", "kstart", "krank"],
    num: [3, 4],
    rows: input.reps.map((rep) => [pressMore(rep.name, "kstart", rep.code), orDash(rep.area), clock(rep.start), figure(rep.wins), rep.ranked ? figure(rep.points) : NOT_YET]),
    show: "med",
    source: from("Early Birds"),
  });
}

export function startsAnswer(input: { day: string | null; href: string; reps: Array<{ area: string | null; code: string; manager: FinoText; name: FinoText; start: number | null }>; today: string }): FinoAnswer {
  const isToday = input.day === input.today;
  const when = input.day ? dayText(input.day, input.today) : NONE;
  const started = input.reps.filter((rep) => rep.start !== null);
  const rows = [...input.reps].sort((a, b) => (a.start ?? Number.POSITIVE_INFINITY) - (b.start ?? Number.POSITIVE_INFINITY) || a.name.en.localeCompare(b.name.en));
  const ordered = [...rows.filter((rep) => rep.start !== null), ...rows.filter((rep) => rep.start === null)];
  const [first, last] = [started.length ? ordered[0] : null, started.length > 1 ? ordered[started.length - 1] : null];
  const none = isToday ? NOT_YET : t("No visit", "مفيش زيارة");
  return buildAnswer({
    actions: [openPage("Early Birds", input.href)],
    after: first ? { ar: ["الأبدر مكتوب الأول يا {n}.", ""], en: ["The earliest is first, {n}.", ""], feel: "smile" } : { ar: ["لسه بدري يا {n}.", ""], en: ["It is still early, {n}.", ""], feel: "smile" },
    cols: ordered.length ? [REP, AREA, MANAGER, t("First visit", "أول زيارة")] : [],
    head: first && first.start !== null
      ? t(`${first.name.en} started first ${isToday ? "today" : `on ${when.en}`}, at ${clockText(first.start).en}.`, `أبدر زيارة ${isToday ? "النهارده" : `يوم ${when.ar}`} عند ${first.name.ar}، الساعة ${clockText(first.start).ar}.`)
      : t("No rep has started in these two weeks yet.", "لسه مفيش مندوب بدأ في الأسبوعين دول."),
    line: join(
      input.day && !isToday ? t("Nobody has saved a visit today yet, so this is the last day with visits.", "لسه مفيش حد سجل زيارة النهارده، فده آخر يوم فيه زيارات.") : null,
      first ? t(`${figure(started.length)} of ${reps(ordered.length).en} saved a visit.`, `${figure(started.length)} من ${reps(ordered.length).ar} سجلوا زيارة.`) : null,
      last && last.start !== null ? t(`The latest start was ${last.name.en}, at ${clockText(last.start).en}.`, `وآخر بداية عند ${last.name.ar}، الساعة ${clockText(last.start).ar}.`) : null,
      started.length < ordered.length ? t("Somebody on leave is in the list too.", "اللي في إجازة موجود في اللستة برضه.") : null,
      ordered.length > 0 && press("a rep for the days one by one", "على أي مندوب، وأنا أقول لك يوم بيوم"),
    ),
    next: ["kbird", "kcall", "krank"],
    rows: ordered.map((rep) => [pressMore(rep.name, "kstart", rep.code), orDash(rep.area), rep.manager, rep.start === null ? none : clockText(rep.start)]),
    show: "med",
    source: from("Early Birds"),
  });
}

export function repStartsAnswer(input: { days: Array<{ day: string; expected: boolean; start: number | null; won: boolean }>; from: string; href: string; name: FinoText; start: number | null; to: string; today: string }): FinoAnswer {
  const days = input.days.filter((day) => day.expected || day.start !== null).sort((a, b) => b.day.localeCompare(a.day));
  const won = days.filter((day) => day.won).length;
  const span = spanText(input.from, input.to, input.today);
  return buildAnswer({
    actions: [openPage("Early Birds", input.href)],
    cols: days.length ? [t("Day", "اليوم"), t("First visit", "أول زيارة"), t("First in the district", "الأول في المنطقة")] : [],
    head: input.start === null
      ? t(`${input.name.en} has no first visit in these two weeks yet.`, `${input.name.ar}: لسه مفيش زيارات في الأسبوعين دول.`)
      : t(`${input.name.en} usually starts at ${clockText(input.start).en}.`, `أول زيارة عند ${input.name.ar} في العادي الساعة ${clockText(input.start).ar}.`),
    line: t(`${span.en}. First in the district on ${countEn(won, "day")}.`, `${span.ar}. المركز الأول في المنطقة: ${countAr(won, "يوم واحد", "يومين", "أيام", "يوم")}.`),
    next: ["kstart", "kbird", "kcall"],
    rows: days.map((day) => [dayText(day.day, input.today), day.start === null ? (day.day === input.today ? NOT_YET : t("No visit", "مفيش زيارة")) : clockText(day.start), day.won ? t("Yes", "أيوه") : DASH]),
    show: "med",
    source: from("Early Birds"),
  });
}

// ── Phoenix Ranks ───────────────────────────────────────────────────────────────────────────────

/** The measures he names, in Arabic; ../field-answers.ts says which ones. */
const MEASURE_AR: Record<string, string> = {
  amCallRate: "الكول ريت AM",
  consistency: "أيام في الفيلد",
  coverage: "الكافريدج",
  frequency: "الفريكونسي",
  plan: "الالتزام بالخطة",
  pmCallRate: "الكول ريت PM",
  productsPerVisit: "منتجات في الزيارة",
  visitNotes: "ملاحظات الزيارات",
};

export type RankRow = { area: string | null; code: string; company: number | null; line: string | null; name: FinoText; place: number | null; score: number | null; title: FinoText };

export function ranksAnswer(input: { href: string; month: string | null; rows: RankRow[]; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => (a.company ?? Number.MAX_SAFE_INTEGER) - (b.company ?? Number.MAX_SAFE_INTEGER) || a.name.en.localeCompare(b.name.en));
  const month = input.month ? monthText(input.month, input.today) : NONE;
  const leaders = rows.filter((row) => row.place === 1 && row.line).sort((a, b) => (a.line ?? "").localeCompare(b.line ?? ""));
  const top = rows[0]?.company === null ? undefined : rows[0];
  const waiting = rows.filter((row) => row.company === null).length;
  return buildAnswer({
    actions: [openPage("Phoenix Ranks", input.href)],
    after: top ? { ar: ["ودول الأوائل يا {n}!", ""], en: ["And here are the first ones, {n}!", ""], feel: "cheer" } : { ar: ["لسه بدري يا {n}.", ""], en: ["It is still early, {n}.", ""], feel: "smile" },
    cols: rows.length ? [REP, AREA, LINE, t("Place in the line", "المركز في اللاين"), t("Place in the company", "المركز في الشركة"), t("Score", "الدرجة")] : [],
    head: leaders.length
      ? t(leaders.map((row) => `${row.name.en} leads ${row.line}`).join(", ") + ".", `في المقدمة: ${leaders.map((row) => `${row.name.ar} في ${row.line}`).join("، و")}.`)
      : t("Nobody is ranked in Phoenix Ranks this month yet.", "لسه مفيش حد مترتب في Phoenix Ranks الشهر ده."),
    line: join(
      top ? t(`${month.en}. The score is out of 100. ${top.name.en} has the highest: ${one(top.score ?? 0)}.`, `${month.ar}. الدرجة من 100. أعلى درجة عند ${top.name.ar}: ${one(top.score ?? 0)}.`) : null,
      waiting ? t(`${reps(waiting).en} ${waiting === 1 ? "is" : "are"} not ranked yet.`, `${reps(waiting).ar} لسه من غير ترتيب.`) : null,
      rows.length > 0 && press("a rep for what the score is made of", "على أي مندوب، وأنا أقول لك الدرجة جت منين"),
    ),
    next: ["kcall", "kbird", "tfreq"],
    num: [3, 4, 5],
    rows: rows.map((row) => [pressMore(row.name, "krank", row.code), orDash(row.area), orDash(row.line), row.place === null ? NOT_YET : figure(row.place), row.company === null ? NOT_YET : figure(row.company), row.score === null ? DASH : one(row.score)]),
    show: "med",
    source: from("Phoenix Ranks"),
  });
}

export function rankOfRepAnswer(input: { all: number; href: string; lineAll: number; measures: Array<{ key: string; label: string; score: number }>; month: string; row: RankRow; today: string }): FinoAnswer {
  const { row } = input;
  const month = monthText(input.month, input.today);
  const measures = [...input.measures].sort((a, b) => b.score - a.score);
  const label = (measure: { key: string; label: string }): FinoText => t(measure.label, MEASURE_AR[measure.key] ?? measure.label);
  const [best, least] = [measures[0], measures.at(-1)];
  return buildAnswer({
    actions: [openPage("Phoenix Ranks", input.href)],
    cols: measures.length ? [t("Measure", "القياس"), t("Score out of 100", "الدرجة من 100")] : [],
    head: row.company === null
      ? t(`${row.name.en} is not ranked in ${month.en} yet.`, `${row.name.ar}: لسه مفيش ترتيب في ${month.ar}.`)
      : t(`${row.name.en} is number ${figure(row.company)} of ${figure(input.all)} in the company in ${month.en}.`, `${row.name.ar} رقم ${figure(row.company)} من ${figure(input.all)} في الشركة في ${month.ar}.`),
    line: join(
      row.place !== null && row.line ? t(`Number ${figure(row.place)} of ${figure(input.lineAll)} in ${row.line}.`, `رقم ${figure(row.place)} من ${figure(input.lineAll)} في ${row.line}.`) : null,
      t(`Rank: ${row.title.en}.`, `الرتبة: ${row.title.ar}.`),
      best && least && best !== least ? t(`Strongest in ${label(best).en.toLowerCase().replace(/\b(am|pm)\b/g, (word) => word.toUpperCase())}, weakest in ${label(least).en.toLowerCase().replace(/\b(am|pm)\b/g, (word) => word.toUpperCase())}.`, `أقوى حاجة ${label(best).ar}، وأضعف حاجة ${label(least).ar}.`) : null,
      t("The page has a few more measures.", "الصفحة فيها كام قياس كمان."),
    ),
    next: ["krank", "kcall", "tcov"],
    num: [1],
    rows: measures.map((measure) => [label(measure), one(measure.score)]),
    show: "med",
    source: from("Phoenix Ranks"),
  });
}

// ── Reps List ───────────────────────────────────────────────────────────────────────────────────

export type ListCounts = { am: number; pharmacies: number; pm: number };
const countsText = (counts: ListCounts): FinoText => t(`${figure(counts.am)} AM, ${figure(counts.pm)} PM and ${countEn(counts.pharmacies, "pharmacy", "pharmacies")}`, `${figure(counts.am)} AM و${figure(counts.pm)} PM و${countAr(counts.pharmacies, "صيدلية واحدة", "صيدليتين", "صيدليات", "صيدلية")}`);
const LIST_COLUMNS = [t("AM customers", "عملاء AM"), t("PM customers", "عملاء PM"), t("Pharmacies", "صيدليات")];

export function repsListAnswer(input: { href: string; reps: Array<ListCounts & { area: string; code: string; manager: FinoText | null; name: FinoText }> }): FinoAnswer {
  const rows = [...input.reps].sort((a, b) => a.name.en.localeCompare(b.name.en));
  const total = rows.reduce((sum, row) => ({ am: sum.am + row.am, pharmacies: sum.pharmacies + row.pharmacies, pm: sum.pm + row.pm }), { am: 0, pharmacies: 0, pm: 0 });
  const most = [...rows].sort((a, b) => b.pm - a.pm)[0];
  const empty = rows.filter((row) => row.am === 0 && row.pm === 0).length;
  return buildAnswer({
    actions: [openPage("Reps List", input.href)],
    after: rows.length ? { ar: ["{اضغط|اضغطي} على أي مندوب يا {n}.", "وأنا أقول لك عملاءه بالاسم."], en: ["Press any rep, {n}.", "I will name the customers."], feel: "smile" } : undefined,
    cols: rows.length ? [REP, AREA, MANAGER, ...LIST_COLUMNS] : [],
    head: rows.length ? t(`${reps(rows.length).en} ${rows.length === 1 ? "has" : "have"} ${countsText(total).en} on their lists.`, `${reps(rows.length).ar} عندهم ${countsText(total).ar} على اللستة.`) : t("There is no rep's list for you to read yet.", "لسه مفيش لستة مندوب {تقراها|تقريها}."),
    line: join(
      most ? t(`${most.name.en} has the most PM customers: ${figure(most.pm)}.`, `أكتر عملاء PM عند ${most.name.ar}: ${figure(most.pm)}.`) : null,
      empty ? t(`${reps(empty).en} ${empty === 1 ? "has" : "have"} no AM or PM customer yet.`, `${reps(empty).ar} لسه من غير عملاء AM أو PM.`) : null,
      rows.length > 0 && press("a rep for the customers by name", "على اسم المندوب، وأنا أقول لك العملاء بالاسم"),
    ),
    next: ["kvac", "tcov", "kpot"],
    num: [3, 4, 5],
    rows: rows.map((row) => [pressMore(row.name, "klist", row.code), orDash(row.area), row.manager ?? DASH, figure(row.am), figure(row.pm), figure(row.pharmacies)]),
    show: "pin",
    source: from("Reps List"),
  });
}

export type ListedCustomer = { brick: string | null; grade: string | null; lastVisit: string | null; list: string; name: string; speciality: string | null };
const LIST_ORDER = ["PM", "AM", "Pharmacy"];
const byList = (a: ListedCustomer, b: ListedCustomer) => LIST_ORDER.indexOf(a.list) - LIST_ORDER.indexOf(b.list) || (a.grade ?? "~").localeCompare(b.grade ?? "~") || a.name.localeCompare(b.name);
const ofList = (rows: ListedCustomer[], list: string) => rows.filter((row) => row.list === list).length;

/** The customers on one list, a rep's own or the one a vacant area was left with. */
export function customerListAnswer(input: { customers: ListedCustomer[]; href: string; month: string; next: string[]; owner: FinoText; read: boolean; today: string; vacant: boolean }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = [...input.customers].sort(byList);
  const countOf = (of: ListedCustomer[]): ListCounts => ({ am: ofList(of, "AM"), pharmacies: ofList(of, "Pharmacy"), pm: ofList(of, "PM") });
  const [counts, visited] = [countOf(rows), countOf(rows.filter((row) => row.lastVisit))];
  return buildAnswer({
    actions: [openPage("Reps List", input.href)],
    cols: rows.length ? [CUSTOMER, t("List", "اللستة"), SPECIALITY, BRICK, t("Last visit this month", "آخر زيارة الشهر ده")] : [],
    head: rows.length ? t(`${input.owner.en}: ${countsText(counts).en}.`, `${input.owner.ar}: ${countsText(counts).ar}.`) : t(`${input.owner.en}: there is nobody on the list.`, `${input.owner.ar}: مفيش حد على اللستة.`),
    line: join(
      input.vacant ? t("Nobody is on this area now. This is the list the last rep left.", "مفيش مندوب على المنطقة دي دلوقتي. دي اللستة اللي سابها آخر مندوب.") : null,
      !rows.length
        ? null
        : input.read
          ? t(`Visited in ${month.en}: ${countsText(visited).en}.`, `اتزاروا في ${month.ar}: ${countsText(visited).ar}.`)
          : t("The visits of this month could not be read just now.", "زيارات الشهر ده متقرتش دلوقتي."),
    ),
    next: input.next,
    rows: rows.map((row) => [same(row.name), listClass(row.list, row.grade), orDash(row.speciality), orDash(row.brick), !input.read ? t("Not read", "متقرتش") : row.lastVisit ? dayText(row.lastVisit, input.today) : NOT_YET]),
    show: "pin",
    source: from("Reps List"),
  });
}

export function vacantListsAnswer(input: { areas: Array<ListCounts & { area: string; code: string | null; last: FinoText | null; line: string; region: string | null; until: string | null }>; href: string; today: string }): FinoAnswer {
  const has = (row: ListCounts) => row.am + row.pm + row.pharmacies > 0;
  const rows = [...input.areas].sort((a, b) => Number(has(b)) - Number(has(a)) || b.pm - a.pm || a.area.localeCompare(b.area));
  const left = rows.filter(has);
  const total = left.reduce((sum, row) => ({ am: sum.am + row.am, pharmacies: sum.pharmacies + row.pharmacies, pm: sum.pm + row.pm }), { am: 0, pharmacies: 0, pm: 0 });
  return buildAnswer({
    actions: [openPage("Reps List", input.href)],
    after: rows.length ? { ar: ["أكبر لستة مكتوبة الأول يا {n}.", ""], en: ["The biggest list is first, {n}.", ""], feel: "curious" } : { ar: ["مفيش منطقة فاضية يا {n}!", ""], en: ["No area is vacant, {n}!", ""], feel: "cheer" },
    cols: rows.length ? [AREA, LINE, t("Last rep", "آخر مندوب"), ...LIST_COLUMNS] : [],
    head: !rows.length
      ? t("Every area has a rep.", "كل المناطق فيها مندوبين.")
      : left.length
        ? t(`${countEn(left.length, "vacant area has", "vacant areas have")} customers and no rep.`, `${countAr(left.length, "منطقة فاضية واحدة فيها", "منطقتين فاضيين فيهم", "مناطق فاضية فيهم", "منطقة فاضية فيهم")} عملاء من غير مندوب.`)
        : t(`${countEn(rows.length, "area is", "areas are")} vacant, and no list is left on them.`, `${areas(rows.length).ar} فاضية، ومفيش لستة متسابة عليها.`),
    line: join(
      left.length ? t(`Left on their lists: ${countsText(total).en}.`, `على اللستة بتاعتهم: ${countsText(total).ar}.`) : null,
      rows.length > left.length && left.length > 0 && t(`${countEn(rows.length - left.length, "more vacant area has", "more vacant areas have")} no list left.`, `و${areas(rows.length - left.length).ar} كمان فاضية من غير لستة.`),
      left.length > 0 && press("an area for the customers by name", "على المنطقة، وأنا أقول لك العملاء بالاسم"),
    ),
    next: ["klist", "kpros", "kpot"],
    num: [3, 4, 5],
    rows: rows.map((row) => [pressMore(same(row.region && row.region !== row.area ? `${row.area} · ${row.region}` : row.area), "kvac", has(row) ? row.code : null), same(row.line), row.last ? (row.until ? t(`${row.last.en}, until ${dayText(row.until, input.today).en}`, `${row.last.ar}، لحد ${dayText(row.until, input.today).ar}`) : row.last) : DASH, figure(row.am), figure(row.pm), figure(row.pharmacies)]),
    show: "pin",
    source: from("Reps List"),
  });
}

// ── Customer potential ──────────────────────────────────────────────────────────────────────────

export type PotentialCounts = { filled: number; ready: number; started: number; untouched: number };
const STAGE: Record<keyof PotentialCounts, FinoText> = {
  filled: t("Filled", "متملي"),
  ready: t("Ready to fill", "جاهز يتملي"),
  started: t("Needs pharmacies", "محتاج صيدليات"),
  untouched: t("Nothing yet", "لسه مفيش حاجة"),
};
const STAGES = ["filled", "ready", "started", "untouched"] as const;
const leftOf = (row: PotentialCounts) => row.ready + row.started + row.untouched;

export function potentialRepsAnswer(input: { href: string; reps: Array<PotentialCounts & { area: string; code: string; line: string; name: FinoText }>; vacant: number }): FinoAnswer {
  const rows = [...input.reps].sort((a, b) => leftOf(b) - leftOf(a) || a.name.en.localeCompare(b.name.en));
  const left = rows.reduce((sum, row) => sum + leftOf(row), 0);
  const filled = rows.reduce((sum, row) => sum + row.filled, 0);
  const ready = rows.reduce((sum, row) => sum + row.ready, 0);
  const most = rows[0];
  return buildAnswer({
    actions: [openPage("Customer potential", input.href)],
    after: left ? { ar: ["اللي فاضل عليه أكتر مكتوب الأول يا {n}.", ""], en: ["Whoever has the most left is first, {n}.", ""], feel: "curious" } : { ar: ["كله اتملى يا {n}!", ""], en: ["All filled, {n}!", ""], feel: "cheer" },
    cols: rows.length ? [REP, AREA, ...STAGES.map((stage) => STAGE[stage])] : [],
    head: !rows.length
      ? t("There is no validated PM customer to fill yet.", "لسه مفيش عملاء PM متفلديتين يتملوا.")
      : left
        ? t(`${customers(left).en} still ${left === 1 ? "has" : "have"} no potential.`, `${customers(left).ar} لسه من غير بوتنشال.`)
        : t("Every PM customer has a potential.", "كل عملاء الـ PM ليهم بوتنشال."),
    line: join(
      rows.length > 0 && t(`${figure(filled)} of ${countEn(filled + left, "validated PM customer")} are filled.`, `${figure(filled)} من ${customers(filled + left).ar} PM متفلديتين اتملوا.`),
      ready > 0 && t(`${figure(ready)} ${ready === 1 ? "has the pharmacies and only needs" : "have their pharmacies and only need"} the figure.`, `${figure(ready)} صيدلياتهم متربوطة وناقصهم الرقم بس.`),
      most && leftOf(most) > 0 && t(`${most.name.en} has the most left: ${figure(leftOf(most))}.`, `أكتر عدد فاضل عند ${most.name.ar}: ${figure(leftOf(most))}.`),
      input.vacant > 0 && t(`${countEn(input.vacant, "vacant area is", "vacant areas are")} not counted.`, `${countAr(input.vacant, "منطقة فاضية مش محسوبة", "منطقتين فاضيين مش محسوبين", "مناطق فاضية مش محسوبة", "منطقة فاضية مش محسوبة")}.`),
      rows.length > 0 && press("a rep for the customers by name", "على أي مندوب، وأنا أقول لك العملاء بالاسم"),
    ),
    next: ["krange", "khigh", "kpsal"],
    num: [2, 3, 4, 5],
    rows: rows.map((row) => [pressMore(row.name, "kpot", row.code), same(`${row.area} · ${row.line}`), ...STAGES.map((stage) => figure(row[stage]))]),
    show: "mg",
    source: from("Customer potential"),
  });
}

export type PotentialCustomer = { name: string; pharmacies: string[]; potential: Array<{ family: string; rx: number }>; stage: keyof PotentialCounts };

export function potentialRepAnswer(input: { customers: PotentialCustomer[]; href: string; rep: FinoText }): FinoAnswer {
  const order = ["ready", "started", "untouched", "filled"];
  const sum = (row: PotentialCustomer) => row.potential.reduce((most, entry) => Math.max(most, entry.rx), 0);
  const rows = [...input.customers].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage) || sum(b) - sum(a) || a.name.localeCompare(b.name));
  const left = rows.filter((row) => row.stage !== "filled").length;
  const potentialOf = (row: PotentialCustomer): FinoText => (row.potential.length ? same(row.potential.map((entry) => `${entry.family} ${figure(entry.rx)}`).join(", ")) : STAGE[row.stage]);
  return buildAnswer({
    actions: [openPage("Customer potential", input.href)],
    cols: rows.length ? [CUSTOMER, t("Potential a month", "البوتنشال في الشهر"), t("Pharmacies", "الصيدليات")] : [],
    head: !rows.length
      ? t(`${input.rep.en}: there is no validated PM customer yet.`, `${input.rep.ar}: لسه مفيش عملاء PM متفلديتين.`)
      : left
        ? t(`${input.rep.en}: ${customers(left).en} still with no potential.`, `${input.rep.ar}: ${customers(left).ar} لسه من غير بوتنشال.`)
        : t(`${input.rep.en}: every customer has a potential.`, `${input.rep.ar}: كل العملاء ليهم بوتنشال.`),
    line: rows.length
      ? t(`Filled: ${figure(rows.length - left)} of ${customers(rows.length).en}. The ones still open are first. The number beside a product is prescriptions a month.`, `المتملي: ${figure(rows.length - left)} من ${customers(rows.length).ar}. اللي لسه مفتوحين مكتوبين الأول. الرقم جنب المنتج هو الروشتات في الشهر.`)
      : t("A customer is filled once validated.", "العميل بيتملى بعد ما يتفلدت."),
    next: ["kpot", "krange", "khigh"],
    rows: rows.map((row) => [same(row.name), potentialOf(row), row.pharmacies.length ? same(row.pharmacies.join("، ")) : DASH]),
    show: "mg",
    source: from("Customer potential"),
  });
}

// ── Potential summary ───────────────────────────────────────────────────────────────────────────

/** Customers by prescriptions a month: 0, 1 to 3, 4 to 8, 9 to 15, above 15. */
export type RangeFigures = readonly [number, number, number, number, number];
const RANGE_COLUMNS = [same("0"), t("1 to 3", "1 إلى 3"), t("4 to 8", "4 إلى 8"), t("9 to 15", "9 إلى 15"), t("Above 15", "فوق 15")];

export function rangesAnswer(input: { href: string; products: Array<{ counts: RangeFigures; family: string; line: string }>; vacant: number }): FinoAnswer {
  const rows = [...input.products].sort((a, b) => b.counts[4] - a.counts[4] || a.family.localeCompare(b.family));
  const top = rows[0];
  const some = Boolean(top && top.counts.some((count) => count > 0));
  return buildAnswer({
    actions: [openPage("Potential summary", input.href)],
    after: some ? { ar: ["{اضغط|اضغطي} على المنتج يا {n}.", "وأنا أقول لك العملاء بالاسم."], en: ["Press a product, {n}.", "I will name the customers."], feel: "smile" } : undefined,
    cols: rows.length ? [PRODUCT, LINE, ...RANGE_COLUMNS] : [],
    head: some && top.counts[4] > 0
      ? t(`${top.family} has the most customers above 15 prescriptions a month: ${figure(top.counts[4])}.`, `${top.family} عنده أكتر عملاء فوق 15 روشتة في الشهر: ${figure(top.counts[4])}.`)
      : some
        ? t("No product has a customer above 15 prescriptions a month yet.", "لسه مفيش منتج عنده عميل فوق 15 روشتة في الشهر.")
        : t("No potential is saved for your products yet.", "لسه مفيش بوتنشال متسجل لمنتجاتك."),
    line: join(
      rows.length > 0 && t("The numbers are customers, and the headings are prescriptions a month. A customer with nothing saved is not here.", "الأرقام عملاء، والعناوين روشتات في الشهر. العميل اللي مفيش ليه حاجة متسجلة مش هنا."),
      rows.length > 0 && t("One customer can be on several products, so products are not added together.", "العميل الواحد ممكن يكون على كذا منتج، فالمنتجات مبتتجمعش."),
      input.vacant > 0 && t(`${countEn(input.vacant, "vacant area is", "vacant areas are")} not counted.`, `${countAr(input.vacant, "منطقة فاضية مش محسوبة", "منطقتين فاضيين مش محسوبين", "مناطق فاضية مش محسوبة", "منطقة فاضية مش محسوبة")}.`),
    ),
    next: ["khigh", "kpsum", "kpot"],
    num: [2, 3, 4, 5, 6],
    rows: rows.map((row) => [pressMore(same(row.family), "krange", row.counts[4] > 0 ? row.family : null), same(row.line), ...row.counts.map((count) => figure(count))]),
    show: "mg",
    source: from("Potential summary"),
  });
}

export type HighCustomer = { area: string; brick: string | null; grade: string | null; lastVisit: string | null; name: string; products: Array<{ family: string; rx: number }>; rep: FinoText; rx: number; speciality: string | null };
const lastSeen = (row: HighCustomer, today: string): FinoText => (row.lastVisit ? dayText(row.lastVisit, today) : t("Never", "ولا مرة"));

export function productCustomersAnswer(input: { customers: HighCustomer[]; family: string; href: string; today: string }): FinoAnswer {
  const rows = [...input.customers].sort((a, b) => b.rx - a.rx || a.name.localeCompare(b.name));
  return buildAnswer({
    actions: [openPage("Potential summary", input.href)],
    cols: rows.length ? [CUSTOMER, SPECIALITY, REP, AREA, RX, LAST_VISIT] : [],
    head: rows.length ? t(`${input.family}: ${customers(rows.length).en} above 15 prescriptions a month.`, `${input.family}: ${customers(rows.length).ar} فوق 15 روشتة في الشهر.`) : t(`${input.family}: no customer is above 15 prescriptions a month.`, `${input.family}: مفيش عميل فوق 15 روشتة في الشهر.`),
    line: rows.length ? t("The highest potential is first. The figure is what the rep saved for the customer.", "أعلى بوتنشال مكتوب الأول. الرقم هو اللي المندوب سجله للعميل.") : t("The page has the other ranges.", "الصفحة فيها باقي الشرايح."),
    next: ["krange", "khigh", "kpsal"],
    num: [4],
    rows: rows.map((row) => [same(row.name), orDash(row.speciality), row.rep, same(row.area), figure(row.rx), lastSeen(row, input.today)]),
    show: "mg",
    source: from("Potential summary"),
  });
}

export function highNotVisitedAnswer(input: { all: number; customers: HighCustomer[]; days: number; href: string; today: string }): FinoAnswer {
  const rows = [...input.customers].sort((a, b) => b.rx - a.rx || (a.lastVisit ?? "").localeCompare(b.lastVisit ?? "") || a.name.localeCompare(b.name));
  return buildAnswer({
    actions: [openPage("Potential summary", input.href)],
    after: rows.length ? { ar: ["أعلى بوتنشال مكتوب الأول يا {n}.", ""], en: ["The highest potential is first, {n}.", ""], feel: "curious" } : { ar: ["كلهم اتزاروا يا {n}!", ""], en: ["Every one was visited, {n}!", ""], feel: "cheer" },
    cols: rows.length ? [CUSTOMER, REP, AREA, BRICK, RX, LAST_VISIT] : [],
    head: rows.length
      ? t(`${customers(rows.length).en} of high potential had no visit in ${figure(input.days)} days.`, `${customers(rows.length).ar} البوتنشال بتاعهم عالي ومحدش زارهم من ${figure(input.days)} يوم.`)
      : input.all
        ? t(`Every customer of high potential was visited in the last ${figure(input.days)} days.`, `كل العملاء اللي البوتنشال بتاعهم عالي اتزاروا في آخر ${figure(input.days)} يوم.`)
        : t("No customer is above 15 prescriptions a month yet.", "لسه مفيش عميل فوق 15 روشتة في الشهر."),
    line: t(`High is above 15 prescriptions a month of a product: ${customers(input.all).en} in all. A visit of the rep or a manager counts.`, `العالي يعني فوق 15 روشتة في الشهر من منتج: ${customers(input.all).ar} في المجموع. زيارة المندوب أو المدير بتتحسب.`),
    next: ["krange", "kpsal", "tcov"],
    rows: rows.map((row) => [same(row.name), row.rep, same(row.area), orDash(row.brick), same(row.products.map((entry) => `${entry.family} ${figure(entry.rx)}`).join(", ")), lastSeen(row, input.today)]),
    show: "pin",
    source: from("Potential summary"),
  });
}

// ── Potential vs sales ──────────────────────────────────────────────────────────────────────────

const SALES_RULE = t("One prescription is a target of one box. The boxes are what the pharmacies linked to the customers bought in the published closing.", "كل روشتة تارجتها علبة. العلب هي اللي اشترتها الصيدليات المربوطة بالعملاء في الإقفال المنشور.");
const NOT_CLOSED = t("No month is published yet, so there are no sales to compare.", "لسه مفيش شهر منشور، فمفيش مبيعات نقارن بيها.");

export type ProductReach = { boxes: number; customers: number; family: string; month: string | null; percent: number | null; previous: { boxes: number; month: string } | null; target: number };

export function productReachAnswer(input: { href: string; products: ProductReach[]; today: string }): FinoAnswer {
  const rows = [...input.products].sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1) || b.target - a.target || a.family.localeCompare(b.family));
  const closed = rows.filter((row) => row.month !== null && row.percent !== null);
  const best = [...closed].sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))[0];
  const least = [...closed].sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0))[0];
  const boxesIn = (boxes: number, month: string): FinoText => t(`${one(boxes)} in ${monthText(month, input.today).en}`, `${one(boxes)} في ${monthText(month, input.today).ar}`);
  return buildAnswer({
    actions: [openPage("Potential vs sales", input.href)],
    after: best ? { ar: ["{اضغط|اضغطي} على المنتج يا {n}.", "وأنا أقول لك العملاء بالاسم."], en: ["Press a product, {n}.", "I will name the customers."], feel: "curious" } : undefined,
    cols: rows.length ? [PRODUCT, t("Customers", "العملاء"), RX, t("Boxes, month before", "علب الشهر اللي قبله"), t("Boxes, last closed month", "علب آخر شهر مقفول"), t("Of the potential", "من البوتنشال")] : [],
    head: best
      ? t(`${best.family} reached ${one(best.percent ?? 0)}% of its potential in ${monthText(best.month ?? "", input.today).en}, the most of your products.`, `${best.family} وصل ${one(best.percent ?? 0)}% من البوتنشال بتاعه في ${monthText(best.month ?? "", input.today).ar}، أعلى واحد في منتجاتك.`)
      : rows.length
        ? t("Your products have a potential, and no closed month yet.", "منتجاتك ليها بوتنشال، ولسه مفيش شهر مقفول.")
        : t("No customer has a potential saved yet.", "لسه مفيش عميل ليه بوتنشال متسجل."),
    line: join(best && least && least !== best ? t(`${least.family} is the lowest: ${one(least.percent ?? 0)}%.`, `أقل واحد ${least.family}: ${one(least.percent ?? 0)}%.`) : null, rows.length > 0 && !best && NOT_CLOSED, SALES_RULE),
    next: ["kpsal", "krange", "sprod"],
    num: [1, 2, 5],
    rows: rows.map((row) => [pressMore(same(row.family), "kpsum", row.month ? row.family : null), figure(row.customers), figure(row.target), row.previous ? boxesIn(row.previous.boxes, row.previous.month) : DASH, row.month ? boxesIn(row.boxes, row.month) : t("Not closed yet", "لسه مقفلش"), row.percent === null ? DASH : `${one(row.percent)}%`]),
    show: "st",
    source: from("Potential vs sales"),
  });
}

/** One product of one customer: what he can prescribe a month, and the boxes of the last closed month of his line. */
export type LowCustomer = { area: string; boxes: number; code: string; family: string; month: string; name: string; rep: FinoText; rx: number };
/** The furthest below first; past this many the page is the place to read them. */
export const LOW_SHOWN = 100;

export function lowSalesAnswer(input: {
  href: string;
  /** Customers none of whose pharmacies has a code, so what they bought is not known. */
  noCode: number;
  /** Customers whose line has no closed month to compare with yet. */
  notClosed: number;
  /** One product, when a product was pressed. */
  product: string | null;
  /** Every product above 15 prescriptions a month, the ones that were reached too. */
  rows: LowCustomer[];
  today: string;
}): FinoAnswer {
  const all = new Set(input.rows.map((row) => row.code)).size;
  const below = input.rows.filter((row) => row.boxes < row.rx).sort((a, b) => b.rx - b.boxes - (a.rx - a.boxes) || a.name.localeCompare(b.name) || a.family.localeCompare(b.family));
  const low = new Set(below.map((row) => row.code)).size;
  const buyers = new Set(input.rows.filter((row) => row.boxes > 0).map((row) => row.code)).size;
  const months = [...new Set(input.rows.map((row) => row.month))];
  // The lines may be published on different days, and then each row says its own month.
  const when = months.length === 1 ? monthText(months[0], input.today) : t("the last closed month", "آخر شهر مقفول");
  const boxes = (row: LowCustomer): FinoText => (months.length === 1 ? same(one(row.boxes)) : t(`${one(row.boxes)} in ${monthText(row.month, input.today).en}`, `${one(row.boxes)} في ${monthText(row.month, input.today).ar}`));
  const lead = input.product ? `${input.product}: ` : "";
  return buildAnswer({
    actions: [openPage("Potential vs sales", input.href)],
    after: below.length ? { ar: ["الأبعد عن البوتنشال مكتوب الأول يا {n}.", ""], en: ["The furthest below is first, {n}.", ""], feel: "curious" } : undefined,
    cols: below.length ? [CUSTOMER, REP, AREA, ...(input.product ? [] : [PRODUCT]), RX, t("Boxes bought", "علب اتشرت")] : [],
    head: !all
      ? input.notClosed
        ? t(`${lead}No month is closed to compare the potential with yet.`, `${lead}لسه مفيش شهر مقفول نقارن بيه البوتنشال.`)
        : t(`${lead}No customer of high potential to compare yet.`, `${lead}لسه مفيش عميل البوتنشال بتاعه عالي نقارنه.`)
      : all > buyers
        ? t(`${lead}The pharmacies of ${countEn(all - buyers, "high-potential customer")} bought no box${input.product ? "" : " of those products"} in ${when.en}.`, `${lead}صيدليات ${customers(all - buyers).ar} البوتنشال بتاعهم عالي مشترتش ولا علبة${input.product ? "" : " من المنتجات دي"} في ${when.ar}.`)
        : low
          ? t(`${lead}${customers(low).en} of high potential sold less than their potential in ${when.en}.`, `${lead}${customers(low).ar} البوتنشال بتاعهم عالي ومبيعاتهم أقل منه في ${when.ar}.`)
          : t(`${lead}Every customer of high potential reached it in ${when.en}.`, `${lead}كل العملاء اللي البوتنشال بتاعهم عالي وصلوا له في ${when.ar}.`),
    line: join(
      all > buyers && t(`In all, ${figure(low)} of ${customers(all).en} are below their potential.`, `في المجموع، ${figure(low)} من ${customers(all).ar} أقل من البوتنشال بتاعهم.`),
      t("High is above 15 prescriptions a month of a product.", "العالي يعني فوق 15 روشتة في الشهر من المنتج."),
      SALES_RULE,
      input.noCode > 0 && t(`${customers(input.noCode).en} ${input.noCode === 1 ? "has" : "have"} no pharmacy code, so their sales are not known.`, `${customers(input.noCode).ar} صيدلياتهم من غير كود، فمبيعاتهم مش معروفة.`),
      below.length > LOW_SHOWN && t(`The ${LOW_SHOWN} furthest below are here.`, `أبعد ${LOW_SHOWN} هنا.`),
      below.length > 0 && press("a customer for the pharmacies", "على أي عميل، وأنا أقول لك صيدلياته"),
    ),
    next: ["kpsum", "khigh", "krange"],
    num: input.product ? [3, 4] : [4, 5],
    rows: below.slice(0, LOW_SHOWN).map((row): Cell[] => [pressMore(same(row.name), "kpsal", row.code), row.rep, same(row.area), ...(input.product ? [] : [same(row.family)]), figure(row.rx), boxes(row)]),
    show: "st",
    source: from("Potential vs sales"),
  });
}

export type CustomerShop = { boxes: Array<{ family: string; units: number }>; name: string; shared: number; state: "bought" | "no-code" | "none" | "waiting" };

export function customerSalesAnswer(input: { area: string; href: string; month: string; name: string; products: Array<{ boxes: number; family: string; rx: number }>; rep: FinoText; shops: CustomerShop[]; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const order = ["bought", "none", "no-code", "waiting"];
  const shops = [...input.shops].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name));
  const bought = shops.filter((shop) => shop.state === "bought").length;
  const boughtText = (shop: CustomerShop): FinoText =>
    shop.state === "bought"
      ? same(shop.boxes.map((entry) => `${entry.family} ${one(entry.units)}`).join(", "))
      : shop.state === "none"
        ? t("Nothing of these products", "ولا حاجة من المنتجات دي")
        : shop.state === "no-code"
          ? t("No code on file, not known", "مفيش كود، مش معروف")
          : t("Waiting for its code", "مستنية الكود بتاعها");
  const products = [...input.products].sort((a, b) => b.rx - a.rx);
  return buildAnswer({
    actions: [openPage("Potential vs sales", input.href)],
    cols: shops.length ? [t("Pharmacy", "الصيدلية"), t(`Boxes in ${month.en}`, `العلب في ${month.ar}`), t("Shared with", "مشتركة مع")] : [],
    head: t(`${bought ? figure(bought) : "None"} of the customer's ${countEn(shops.length, "pharmacy", "pharmacies")} bought these products in ${month.en}.`, bought ? `${figure(bought)} من ${countAr(shops.length, "صيدلية واحدة", "صيدليتين", "صيدليات", "صيدلية")} مربوطين بالعميل اشتروا المنتجات دي في ${month.ar}.` : `ولا صيدلية من الـ ${figure(shops.length)} المربوطين بالعميل اشترت المنتجات دي في ${month.ar}.`),
    line: t(
      `${input.name}, ${input.rep.en}, ${input.area}. ${products.map((row) => `${row.family}: ${one(row.boxes)} of ${figure(row.rx)}`).join(", ")}. The boxes are this customer's own share of a shared pharmacy.`,
      `${input.name}، ${input.rep.ar}، ${input.area}. ${products.map((row) => `${row.family}: ${one(row.boxes)} من ${figure(row.rx)}`).join("، ")}. العلب هي نصيب العميل ده لو الصيدلية مشتركة.`,
    ),
    next: ["kpsal", "kpsum", "khigh"],
    rows: shops.map((shop) => [same(shop.name), boughtText(shop), shop.shared ? customers(shop.shared) : t("Nobody", "محدش")]),
    show: "st",
    source: from("Potential vs sales"),
  });
}

// ── Prospection ─────────────────────────────────────────────────────────────────────────────────

export type ProspectRegion = { clinics: number; code: string; doctors: number; hospitals: number; manager: FinoText | null; name: string };
const MAP_NOTE = t("From the open map, so check a place before a visit.", "من الخريطة المفتوحة، {اتأكد|اتأكدي} من المكان قبل الزيارة.");

export function prospectsAnswer(input: { href: string; regions: ProspectRegion[] }): FinoAnswer {
  const rows = [...input.regions].sort((a, b) => b.doctors - a.doctors || a.name.localeCompare(b.name));
  const top = rows[0];
  return buildAnswer({
    actions: [openPage("Prospection", input.href)],
    after: top?.doctors ? { ar: ["{اضغط|اضغطي} على أي منطقة يا {n}.", "وأنا أقول لك الأسماء."], en: ["Press a region, {n}.", "I will tell you the names."], feel: "smile" } : undefined,
    cols: rows.length ? [t("Region", "المنطقة"), MANAGER, t("Doctors", "دكاترة"), t("Clinics", "عيادات"), t("Hospitals", "مستشفيات")] : [],
    head: top?.doctors
      ? t(`${top.name} has the most doctors on nobody's list: ${figure(top.doctors)}.`, `${top.name} فيها أكتر دكاترة مش على لستة حد: ${figure(top.doctors)}.`)
      : t("There is no new doctor on the map of your regions.", "مفيش دكتور جديد على خريطة مناطقك."),
    line: join(t("Only the specialities the line visits, and nobody who is on any rep's list.", "التخصصات اللي اللاين بيزورها بس، ومن غير أي حد على لستة مندوب."), t("Two lines can share a region, so regions are not added together.", "ممكن لاينين يشتركوا في منطقة، فالمناطق مبتتجمعش."), MAP_NOTE),
    next: ["klist", "kvac", "kpot"],
    num: [2, 3, 4],
    rows: rows.map((row) => [pressMore(same(row.name), "kpros", row.doctors + row.clinics + row.hospitals ? row.code : null), row.manager ?? VACANT, figure(row.doctors), figure(row.clinics), figure(row.hospitals)]),
    show: "pin",
    source: from("Prospection"),
  });
}

export type ProspectPlace = { area: string | null; brick: string | null; kind: "clinic" | "doctor" | "hospital"; name: string; phone: string | null; speciality: string | null };
export const PROSPECTS_SHOWN = 300;
const KIND: Record<ProspectPlace["kind"], FinoText> = { clinic: t("Clinic", "عيادة"), doctor: t("Doctor", "دكتور"), hospital: t("Hospital", "مستشفى") };

export function prospectRegionAnswer(input: { href: string; places: ProspectPlace[]; region: string; unstated: number }): FinoAnswer {
  const order = ["doctor", "clinic", "hospital"];
  const rows = [...input.places].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.speciality ?? "~").localeCompare(b.speciality ?? "~") || a.name.localeCompare(b.name));
  const of = (kind: ProspectPlace["kind"]) => rows.filter((row) => row.kind === kind).length;
  return buildAnswer({
    actions: [openPage("Prospection", input.href)],
    cols: rows.length ? [t("Name", "الاسم"), t("Kind", "النوع"), AREA, BRICK, t("Phone", "التليفون")] : [],
    head: rows.length
      ? t(`${input.region}: ${countEn(of("doctor"), "doctor")}, ${countEn(of("clinic"), "clinic")} and ${countEn(of("hospital"), "hospital")} on nobody's list.`, `${input.region}: ${countAr(of("doctor"), "دكتور واحد", "دكتورين", "دكاترة", "دكتور")} و${countAr(of("clinic"), "عيادة واحدة", "عيادتين", "عيادات", "عيادة")} و${countAr(of("hospital"), "مستشفى واحد", "مستشفيين", "مستشفيات", "مستشفى")} مش على لستة حد.`)
      : t(`${input.region}: nobody new is on the map.`, `${input.region}: مفيش حد جديد على الخريطة.`),
    line: join(
      input.unstated > 0 && t(`${countEn(input.unstated, "more place has", "more places have")} no speciality on the map, and ${input.unstated === 1 ? "is" : "are"} left out.`, `و${countAr(input.unstated, "مكان واحد كمان مالوش", "مكانين كمان مالهمش", "أماكن كمان مالهاش", "مكان كمان مالهمش")} تخصص على الخريطة، ومش هنا.`),
      rows.length > PROSPECTS_SHOWN && t(`The first ${PROSPECTS_SHOWN} are here, and the map has them all.`, `أول ${PROSPECTS_SHOWN} هنا، والخريطة فيها الكل.`),
      MAP_NOTE,
    ),
    next: ["kpros", "klist", "kvac"],
    rows: rows.slice(0, PROSPECTS_SHOWN).map((row) => [same(row.name), row.speciality ? t(`${KIND[row.kind].en}, ${row.speciality}`, `${KIND[row.kind].ar}، ${row.speciality}`) : KIND[row.kind], orDash(row.area), orDash(row.brick), orDash(row.phone)]),
    show: "pin",
    source: from("Prospection"),
  });
}
