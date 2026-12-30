/**
 * What Fino says about sales: the published Monthly Closing and nothing else (owner, 28 Dec 2026: "source of truth is
 * monthly closing published only"). Pure, like answers.ts. Values only: boxes of two products are never added, and an
 * unpublished month is not in any figure here.
 *
 * One sentence, one table. A name in the table opens the level below it: a line its products, a product its areas, an
 * area its products, a district its reps, a rep the products sold.
 */
import { AREA, buildAnswer, DASH, LINE, openPage, t, type Cell, type Draft } from "./answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { countAr, countEn, figure, monthText, percentText, wholeText } from "./words.ts";

/** A share is a fraction (0.88), and null when there is no target: "no target" is never written as 0%. */
export type FinoScore = { achievement: number | null; sales: number; target: number };

export const TARGET = t("Target, EGP", "التارجت، جنيه");
export const SALES = t("Sales, EGP", "المبيعات، جنيه");
export const ACHIEVEMENT = t("Achievement", "الأتشيفمنت");
export const PRODUCT = t("Product", "المنتج");
export const REP = t("Rep", "المندوب");
const NO_TARGET = t("No target", "من غير تارجت");
const same = (value: string): FinoText => t(value, value);
export const shareCell = (share: number | null): FinoText => (share === null ? NO_TARGET : same(percentText(share)));
const targetCell = (target: number): Cell => (target > 0 ? wholeText(target) : DASH);

/** Under every sales answer, whatever page it opens. */
export const PUBLISHED = t("From the published Monthly Closing.", "من الإقفال الشهري المنشور.");

// ── what a press asks ───────────────────────────────────────────────────────────────────────────

export type ClosingLevel = "area" | "dist" | "line" | "prod" | "rep";
/** `now` is the last published month by the parts below; the others are the same thing cut another way. */
export type ClosingView = "areas" | "months" | "now" | "products";
/** The server finds it again inside the viewer's own reach, so a key typed by hand gives nobody else's. */
export type ClosingKey = { code: string; level: ClosingLevel; line: string; view: ClosingView };

const CLOSING_KEY = "cl:";
export const isClosingKey = (key: string) => key.startsWith(CLOSING_KEY);
export const closingKey = ({ code, level, line, view }: ClosingKey) => `${CLOSING_KEY}${view}:${level}:${line}:${code}`;
export function readClosingKey(key: string): ClosingKey | null {
  const found = /^cl:(areas|months|now|products):(area|dist|line|prod|rep):([a-z_]*):(.*)$/.exec(key);
  return found && (found[3] || found[4]) ? { code: found[4], level: found[2] as ClosingLevel, line: found[3], view: found[1] as ClosingView } : null;
}
export const pressClosing = (name: FinoText, key: ClosingKey): Cell => ({ href: `ask:@${closingKey(key)}`, text: name });
const VIEW_NAME: Record<ClosingView, FinoText> = {
  areas: t("By area", "بالمناطق"),
  months: t("Month by month", "شهر بشهر"),
  now: t("The last month", "آخر شهر"),
  products: t("By product", "بالمنتجات"),
};
/** The same thing cut another way, one press away. */
export const closingViews = (key: Omit<ClosingKey, "view">, views: readonly ClosingView[]): NonNullable<Draft["actions"]> => views.map((view) => ({ ...VIEW_NAME[view], href: `ask:@${closingKey({ ...key, view })}` }));

// ── a month of something, by the parts it is made of ────────────────────────────────────────────

export type ClosingMonths = Array<{ line: string; period: string }>;

/** "November", or "their last published months" when the lines did not close the same one. */
const monthsText = (months: ClosingMonths, today: string): { note: FinoText; text: FinoText } => {
  if (new Set(months.map((row) => row.period)).size === 1) return { note: t("", ""), text: monthText(months[0].period, today) };
  const each = months.map((row) => ({ line: row.line, month: monthText(row.period, today) }));
  return {
    note: t(` The lines did not close the same month: ${each.map((row) => `${row.line} ${row.month.en}`).join(", ")}.`, ` اللاينات مش على نفس الشهر: ${each.map((row) => `${row.line} ${row.month.ar}`).join("، ")}.`),
    text: t("the last published month", "آخر شهر منشور"),
  };
};

/** `empty`: a seat with nobody on it. Its figure is shown, and it is never "the furthest" or one of the reps counted. */
export type ClosingPart = FinoScore & { cells: Cell[]; empty?: boolean; name: FinoText };

/** How the parts are counted in a sentence: "5 of 31 areas", «5 من 31 منطقة». */
export type PartWords = { ar: [string, string, string, string]; en: [string, string] };
export const PART: Record<"areas" | "products" | "reps", PartWords> = {
  areas: { ar: ["منطقة واحدة", "منطقتين", "مناطق", "منطقة"], en: ["area", "areas"] },
  products: { ar: ["منتج واحد", "منتجين", "منتجات", "منتج"], en: ["product", "products"] },
  reps: { ar: ["مندوب واحد", "مندوبين", "مندوبين", "مندوب"], en: ["rep", "reps"] },
};

export function partsAnswer(input: {
  actions?: NonNullable<Draft["actions"]>;
  href: string;
  /** The heads of the columns before Target, Sales and Achievement. */
  lead: FinoText[];
  months: ClosingMonths;
  /** Said first: the month asked about is not published, or a line is missing in it. */
  note?: FinoText;
  next: string[];
  page: string;
  parts: ClosingPart[];
  /** Whose month this is: a line, a product, an area, a rep, or "Your areas". */
  subject: FinoText;
  today: string;
  total: FinoScore;
  words: PartWords;
}): FinoAnswer {
  const { note, text: month } = monthsText(input.months, input.today);
  const { achievement, sales, target } = input.total;
  const gap = target - sales;
  // The furthest first; what carries no target has no distance and comes last.
  const parts = [...input.parts].sort((a, b) => Number(a.target <= 0) - Number(b.target <= 0) || (a.achievement ?? 0) - (b.achievement ?? 0) || b.sales - a.sales);
  const graded = parts.filter((row) => row.target > 0 && !row.empty);
  const reached = graded.filter((row) => row.sales >= row.target).length;
  const far = graded.find((row) => row.sales < row.target);
  const missing = target > 0 && gap > 0;
  const counted = graded.length > 1 ? t(` ${figure(reached)} of ${countEn(graded.length, ...input.words.en)} reached target.`, ` ${figure(reached)} من ${countAr(graded.length, ...input.words.ar)} وصلوا التارجت.`) : t("", "");
  const furthest = far && graded.length > 1 ? t(` The furthest is ${far.name.en}, at ${percentText(far.achievement ?? 0)}.`, ` الأبعد ${far.name.ar}، على ${percentText(far.achievement ?? 0)}.`) : t("", "");
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...(input.actions ?? [])],
    after: missing
      ? { ar: ["الأبعد مكتوب الأول يا {n}.", ""], en: ["The furthest is first, {n}.", ""], feel: "smile" }
      : { ar: ["شغل جامد يا {n}!", ""], en: ["Good work, {n}!", ""], feel: "cheer" },
    cols: parts.length ? [...input.lead, TARGET, SALES, ACHIEVEMENT] : [],
    head:
      achievement === null
        ? t(`${input.subject.en}: EGP ${wholeText(sales)} sold in ${month.en}, with no target.`, `${input.subject.ar}: مبيعات ${wholeText(sales)} جنيه في ${month.ar}، من غير تارجت.`)
        : t(`${input.subject.en}: ${percentText(achievement)} of target in ${month.en}.`, `${input.subject.ar}: ${percentText(achievement)} من التارجت في ${month.ar}.`),
    line: t(
      `${input.note?.en ?? ""}${target > 0 ? `Sales EGP ${wholeText(sales)}, ${missing ? `EGP ${wholeText(gap)} short` : `EGP ${wholeText(-gap)} above target`}.` : "The last published closing."}${counted.en}${furthest.en}${note.en}`,
      `${input.note?.ar ?? ""}${target > 0 ? `المبيعات ${wholeText(sales)} جنيه، ${missing ? `ناقص ${wholeText(gap)} جنيه` : `فوق التارجت بـ ${wholeText(-gap)} جنيه`}.` : "آخر إقفال منشور."}${counted.ar}${furthest.ar}${note.ar}`,
    ),
    next: input.next,
    num: [0, 1, 2].map((at) => input.lead.length + at),
    rows: parts.map((row) => [...row.cells, targetCell(row.target), wholeText(row.sales), shareCell(row.target > 0 ? row.achievement : null)]),
    show: "tgt",
    source: PUBLISHED,
  });
}

// ── month by month ──────────────────────────────────────────────────────────────────────────────

export type ClosingMonth = FinoScore & { period: string; /** Lines of the reach with no published closing that month. */ without: string[] };

export function monthsAnswer(input: { actions?: NonNullable<Draft["actions"]>; href: string; months: ClosingMonth[]; next: string[]; page: string; subject: FinoText; today: string }): FinoAnswer {
  const months = [...input.months].sort((a, b) => b.period.localeCompare(a.period));
  const [last, before] = months;
  const month = monthText(last.period, input.today);
  const without = (row: ClosingMonth) => (row.without.length ? t(`, without ${row.without.join(" and ")}`, `، من غير ${row.without.join(" و")}`) : t("", ""));
  // Two months are compared only when the same lines are in both of them.
  const comparable = before && before.sales > 0 && last.without.join() === before.without.join();
  const change = comparable ? last.sales / before.sales - 1 : null;
  const prior = before ? monthText(before.period, input.today) : null;
  const up = (change ?? 0) >= 0;
  const best = months.filter((row) => row.achievement !== null).sort((a, b) => (b.achievement ?? 0) - (a.achievement ?? 0))[0];
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...(input.actions ?? [])],
    after: change === null || up
      ? { ar: ["ماشيين لقدام يا {n}.", ""], en: ["Moving forward, {n}.", ""], feel: "proud" }
      : { ar: ["الشهر الجاي بتاعنا يا {n}.", ""], en: ["The next one is ours, {n}.", ""], feel: "care" },
    cols: [t("Month", "الشهر"), TARGET, SALES, ACHIEVEMENT],
    head:
      change === null || !prior
        ? t(`${input.subject.en}: EGP ${wholeText(last.sales)} in ${month.en}${without(last).en}.`, `${input.subject.ar}: ${wholeText(last.sales)} جنيه في ${month.ar}${without(last).ar}.`)
        : t(
            `${input.subject.en}: EGP ${wholeText(last.sales)} in ${month.en}, ${percentText(Math.abs(change))} ${up ? "above" : "below"} ${prior.en}.`,
            `${input.subject.ar}: ${wholeText(last.sales)} جنيه في ${month.ar}، ${up ? "أعلى" : "أقل"} من ${prior.ar} بـ ${percentText(Math.abs(change))}.`,
          ),
    line: t(
      `${best && months.length > 1 ? `The best month against target is ${monthText(best.period, input.today).en}, at ${percentText(best.achievement ?? 0)}. ` : ""}Published closings only: a month is added the day it is published, and weekly figures are not counted.`,
      `${best && months.length > 1 ? `أحسن شهر قصاد التارجت ${monthText(best.period, input.today).ar}، على ${percentText(best.achievement ?? 0)}. ` : ""}الإقفالات المنشورة بس: الشهر بيتضاف يوم ما يتنشر، والأسبوعي مش محسوب.`,
    ),
    next: input.next,
    num: [1, 2, 3],
    rows: months.map((row) => {
      const name = monthText(row.period, input.today);
      return [t(`${name.en}${without(row).en}`, `${name.ar}${without(row).ar}`), targetCell(row.target), wholeText(row.sales), shareCell(row.target > 0 ? row.achievement : null)];
    }),
    show: "tgt",
    source: PUBLISHED,
  });
}

/** A quarter: its published months added up by value, and which of the three are not in it. */
export function quarterAnswer(input: { actions?: NonNullable<Draft["actions"]>; href: string; missing: string[]; months: ClosingMonth[]; next: string[]; page: string; quarter: FinoText; subject: FinoText; today: string; total: FinoScore }): FinoAnswer {
  const months = [...input.months].sort((a, b) => a.period.localeCompare(b.period));
  const list = (periods: string[]) => {
    const names = periods.map((period) => monthText(period, input.today));
    return t(names.map((name) => name.en).join(" and "), names.map((name) => name.ar).join(" و"));
  };
  const [counted, left] = [list(months.map((row) => row.period)), list(input.missing)];
  const { achievement, sales, target } = input.total;
  const gap = target - sales;
  const without = (row: ClosingMonth) => (row.without.length ? t(`, without ${row.without.join(" and ")}`, `، من غير ${row.without.join(" و")}`) : t("", ""));
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...(input.actions ?? [])],
    after: gap <= 0 ? { ar: ["شغل جامد يا {n}!", ""], en: ["Good work, {n}!", ""], feel: "cheer" } : { ar: ["ده اللي اتنشر لحد دلوقتي يا {n}.", ""], en: ["That is what is published so far, {n}.", ""], feel: "smile" },
    cols: [t("Month", "الشهر"), TARGET, SALES, ACHIEVEMENT],
    head:
      achievement === null
        ? t(`${input.subject.en}: EGP ${wholeText(sales)} sold in ${input.quarter.en}, with no target.`, `${input.subject.ar}: مبيعات ${wholeText(sales)} جنيه في ${input.quarter.ar}، من غير تارجت.`)
        : t(`${input.subject.en}: ${percentText(achievement)} of target in ${input.quarter.en}.`, `${input.subject.ar}: ${percentText(achievement)} من التارجت في ${input.quarter.ar}.`),
    line: t(
      `Counted: ${counted.en}.${input.missing.length ? ` ${left.en} ${input.missing.length === 1 ? "is" : "are"} not published yet.` : ""}${target > 0 ? ` Sales EGP ${wholeText(sales)}, ${gap > 0 ? `EGP ${wholeText(gap)} short` : `EGP ${wholeText(-gap)} above target`}.` : ""}`,
      `المحسوب: ${counted.ar}.${input.missing.length ? ` ${left.ar} لسه ${input.missing.length === 1 ? "متنشرش" : "متنشروش"}.` : ""}${target > 0 ? ` المبيعات ${wholeText(sales)} جنيه، ${gap > 0 ? `ناقص ${wholeText(gap)} جنيه` : `فوق التارجت بـ ${wholeText(-gap)} جنيه`}.` : ""}`,
    ),
    next: input.next,
    num: [1, 2, 3],
    rows: months.map((row) => {
      const name = monthText(row.period, input.today);
      return [t(`${name.en}${without(row).en}`, `${name.ar}${without(row).ar}`), targetCell(row.target), wholeText(row.sales), shareCell(row.target > 0 ? row.achievement : null)];
    }),
    show: "tgt",
    source: PUBLISHED,
  });
}

// ── the pharmacies, by name ─────────────────────────────────────────────────────────────────────

const PHARMACY_LISTS = ["buy", "dry", "less", "stopped"] as const;
export type PharmacyList = (typeof PHARMACY_LISTS)[number];
const PHARMACY_KEY = "ph:";
export const isPharmacyKey = (key: string) => key.startsWith(PHARMACY_KEY);
/** The same list of another line of the viewer's own. */
export const pharmacyKey = (list: PharmacyList, line: string) => `${PHARMACY_KEY}${list}:${line}`;
export function readPharmacyKey(key: string): { line: string; list: PharmacyList } | null {
  const found = /^ph:(buy|dry|less|stopped):(.+)$/.exec(key);
  return found ? { line: found[2], list: found[1] as PharmacyList } : null;
}

export type FinoPharmacy = { area: string; before: number; lastBought: string | null; name: string; now: number; share: number | null };

/** What the page shows of one list, before it is put into words. */
export type PharmacyInput = {
  /** How many closings before the last one it is compared with. */
  behind: number;
  /** How many the page counts, listed here or not. */
  count: number;
  href: string;
  /** What they buy: the line, or a Product Manager's own products of it. */
  goods: FinoText;
  list: Exclude<PharmacyList, "dry">;
  otherLines: string[];
  page: string;
  period: string;
  pharmacies: FinoPharmacy[];
  today: string;
  /** EGP a month the whole list stands for. */
  value: number;
};

const PHARMACY = t("Pharmacy", "الصيدلية");
const pharmaciesEn = (count: number) => countEn(count, "pharmacy", "pharmacies");
const otherLines = (list: PharmacyList, lines: string[]): NonNullable<Draft["actions"]> => lines.map((line) => ({ ...same(line), href: `ask:@${pharmacyKey(list, line)}` }));

export function pharmaciesAnswer(input: PharmacyInput): FinoAnswer {
  const month = monthText(input.period, input.today);
  const { count, goods, list } = input;
  const shown = input.pharmacies.length;
  const first = input.pharmacies[0];
  const listed = list !== "buy" && count > shown ? t(` The ${figure(shown)} biggest are here; the page has them all.`, ` هنا أكبر ${figure(shown)}، والصفحة فيها الكل.`) : t("", "");
  const lost = t(`${input.behind === 1 ? "the closing" : `the ${figure(input.behind)} closings`} before it`, input.behind === 1 ? "الإقفال اللي قبله" : `الـ ${figure(input.behind)} إقفالات اللي قبله`);
  const words: Record<PharmacyInput["list"], { cols: FinoText[]; head: FinoText; line: FinoText; row: (row: FinoPharmacy) => Cell[] }> = {
    buy: {
      cols: [PHARMACY, AREA, SALES, t("Share of the pharmacies' sales", "نصيبها من مبيعات الصيدليات")],
      head: first
        ? t(`${first.name} was the biggest buyer of ${goods.en} in ${month.en}: EGP ${wholeText(first.now)}.`, `${first.name} أكتر صيدلية اشترت ${goods.ar} في ${month.ar}: ${wholeText(first.now)} جنيه.`)
        : t(`No pharmacy bought ${goods.en} in ${month.en}.`, `مفيش صيدلية اشترت ${goods.ar} في ${month.ar}.`),
      line: t(`The ${figure(shown)} biggest of the month, wholesalers and warehouses left out.`, `أكبر ${figure(shown)} في الشهر، من غير تجار الجملة والمخازن.`),
      row: (row) => [row.name, row.area, wholeText(row.now), row.share === null ? DASH : percentText(row.share)],
    },
    less: {
      cols: [PHARMACY, AREA, t("Used to buy, EGP a month", "كانت بتشتري، جنيه في الشهر"), t(`${month.en}, EGP`, `${month.ar}، جنيه`)],
      head: count
        ? t(`${pharmaciesEn(count)} ${count === 1 ? "cut its" : "cut their"} buying of ${goods.en} by at least 30% in ${month.en}.`, `${countAr(count, "صيدلية واحدة اشترت", "صيدليتين اشتروا", "صيدليات اشترت", "صيدلية اشترت")} ${goods.ar} أقل بـ 30% أو أكتر في ${month.ar}.`)
        : t(`No pharmacy cut its buying of ${goods.en} by 30% in ${month.en}.`, `مفيش صيدلية اشترت ${goods.ar} أقل بـ 30% في ${month.ar}.`),
      line: t(`Compared with their average over ${lost.en}. Those with the most lost are first.${listed.en}`, `بالمقارنة بمتوسطهم في ${lost.ar}. اللي نقص أكتر مكتوب الأول.${listed.ar}`),
      row: (row) => [row.name, row.area, wholeText(row.before), wholeText(row.now)],
    },
    stopped: {
      cols: [PHARMACY, AREA, t("Last bought", "آخر شراء"), t("Used to buy, EGP a month", "كانت بتشتري، جنيه في الشهر")],
      head: count
        ? t(`${pharmaciesEn(count)} stopped buying ${goods.en} in ${month.en}.`, `${countAr(count, "صيدلية واحدة بطلت تشتري", "صيدليتين بطلوا يشتروا", "صيدليات بطلت تشتري", "صيدلية بطلت تشتري")} ${goods.ar} في ${month.ar}.`)
        : t(`No pharmacy stopped buying ${goods.en} in ${month.en}.`, `مفيش صيدلية بطلت تشتري ${goods.ar} في ${month.ar}.`),
      line: count
        ? t(`They bought in ${lost.en}: EGP ${wholeText(input.value)} a month together.${listed.en}`, `كانوا بيشتروا في ${lost.ar}: ${wholeText(input.value)} جنيه في الشهر مع بعض.${listed.ar}`)
        : t(`Compared with ${lost.en}.`, `بالمقارنة بـ${lost.ar}.`),
      row: (row) => [row.name, row.area, row.lastBought ? monthText(row.lastBought, input.today) : DASH, wholeText(row.before)],
    },
  };
  const { cols, head, line: under, row } = words[list];
  const good = list === "buy" ? count > 0 : !count;
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...otherLines(list, input.otherLines)],
    after: good
      ? list === "buy"
        ? { ar: ["دول أكبر ناس عندك يا {n}.", ""], en: ["These are your biggest, {n}.", ""], feel: "proud" }
        : { ar: ["كله ماشي يا {n}!", ""], en: ["All good here, {n}!", ""], feel: "proud" }
      : { ar: ["الأكبر مكتوب الأول يا {n}.", ""], en: ["The biggest is first, {n}.", ""], feel: "care" },
    cols: shown ? cols : [],
    head,
    line: under,
    next: (["stopped", "less", "buy"] as const).filter((id) => id !== list),
    num: list === "stopped" ? [3] : [2, 3],
    rows: input.pharmacies.map(row),
    show: shown ? "pin" : undefined,
    source: PUBLISHED,
  });
}

/** The bricks of the viewer's areas where no pharmacy bought in any closing of the window. */
export function dryBricksAnswer(input: { bricks: Array<{ area: string; name: string }>; closings: number; /** How many the page counts, listed here or not. */ count: number; goods: FinoText; href: string; otherLines: string[]; page: string; period: string; today: string }): FinoAnswer {
  const { count } = input;
  const shown = input.bricks.length;
  const cut = count > shown ? t(` ${figure(shown)} of them are here; the page has them all.`, ` هنا ${figure(shown)} منهم، والصفحة فيها الكل.`) : t("", "");
  const month = monthText(input.period, input.today);
  const bricksAr = countAr(count, "بريك واحد مفيش صيدلية فيه اشترت", "بريكين مفيش صيدلية فيهم اشترت", "بريكات مفيش صيدلية فيها اشترت", "بريك مفيش صيدلية فيهم اشترت");
  const span = t(`the last ${countEn(input.closings, "published closing")}, up to ${month.en}`, `آخر ${countAr(input.closings, "إقفال منشور واحد", "إقفالين منشورين", "إقفالات منشورة", "إقفال منشور")}، لحد ${month.ar}`);
  return buildAnswer({
    actions: [openPage(input.page, input.href), ...otherLines("dry", input.otherLines)],
    after: count ? { ar: ["دي فرصة يا {n}.", ""], en: ["There is a chance here, {n}.", ""], feel: "curious" } : { ar: ["كل بريك بيشتري يا {n}!", ""], en: ["Every brick buys, {n}!", ""], feel: "proud" },
    cols: count ? [t("Brick", "البريك"), AREA] : [],
    head: count ? t(`No pharmacy in ${countEn(count, "brick")} bought ${input.goods.en}.`, `${bricksAr} ${input.goods.ar}.`) : t(`Every brick has a pharmacy that buys ${input.goods.en}.`, `كل بريك فيه صيدلية بتشتري ${input.goods.ar}.`),
    line: t(
      `Over ${span.en}. A wholesaler's sales are shared over its whole city, so they show in no brick.${cut.en}`,
      `في ${span.ar}. مبيعات تجار الجملة بتتوزع على المدينة كلها، فمش بتظهر في بريك.${cut.ar}`,
    ),
    next: ["buy", "stopped", "less"],
    rows: [...input.bricks].sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name)).map((brick) => [brick.name, brick.area]),
    show: count ? "pin" : undefined,
    source: PUBLISHED,
  });
}

/** How many pharmacies bought, last month and the one before. The parts do not add up: one pharmacy buys several products. */
export function pharmacyCountAnswer(input: {
  by: "line" | "product" | "rep";
  gained: number | null;
  href: string;
  lost: number | null;
  months: { before: string | null; last: string };
  page: string;
  rows: Array<{ before: number | null; name: string; now: number }>;
  today: string;
  total: { before: number | null; now: number };
}): FinoAnswer {
  const last = monthText(input.months.last, input.today);
  const before = input.months.before ? monthText(input.months.before, input.today) : null;
  const { now } = input.total;
  const change = before && input.total.before !== null ? now - input.total.before : null;
  const bought = countAr(now, "صيدلية واحدة اشترت", "صيدليتين اشتروا", "صيدليات اشترت", "صيدلية اشترت");
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: (change ?? 0) >= 0 ? { ar: ["كل صيدلية متحسوبة مرة يا {n}.", ""], en: ["Each pharmacy is counted once, {n}.", ""], feel: "smile" } : { ar: ["نرجّعهم يا {n}.", ""], en: ["Let us win them back, {n}.", ""], feel: "care" },
    cols: input.rows.length ? [input.by === "rep" ? REP : input.by === "line" ? LINE : PRODUCT, ...(before ? [before] : []), last] : [],
    head:
      change === null || !before
        ? t(`${pharmaciesEn(now)} bought in ${last.en}.`, `${bought} في ${last.ar}.`)
        : change === 0
          ? t(`${pharmaciesEn(now)} bought in ${last.en}, the same as ${before.en}.`, `${bought} في ${last.ar}، زي ${before.ar}.`)
          : t(`${pharmaciesEn(now)} bought in ${last.en}, ${figure(Math.abs(change))} ${change > 0 ? "more" : "fewer"} than ${before.en}.`, `${bought} في ${last.ar}، ${change > 0 ? "أكتر" : "أقل"} من ${before.ar} بـ ${figure(Math.abs(change))}.`),
    line: t(
      `${input.gained !== null && input.lost !== null && before ? `${figure(input.gained)} bought that did not buy in ${before.en}, and ${figure(input.lost)} bought in ${before.en} and not now. ` : ""}A pharmacy that is in two rows is counted once in the total.`,
      `${input.gained !== null && input.lost !== null && before ? `${figure(input.gained)} اشتروا وماكانوش اشتروا في ${before.ar}، و${figure(input.lost)} اشتروا في ${before.ar} ومش دلوقتي. ` : ""}الصيدلية اللي في صفين بتتحسب مرة واحدة في الإجمالي.`,
    ),
    next: ["stopped", "less", "buy"],
    num: before ? [1, 2] : [1],
    rows: input.rows.map((row) => [row.name, ...(before ? [row.before === null ? DASH : figure(row.before)] : []), figure(row.now)]),
    show: "pin",
    source: PUBLISHED,
  });
}

/** The Training Manager's: shares only, as the page keeps them, and never an amount. */
export function belowTargetAnswer(input: { all: number; href: string; month: string; page: string; reps: Array<{ line: string; name: FinoText; share: number; weakest: { name: string; share: number } | null }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const reps = [...input.reps].sort((a, b) => a.share - b.share);
  const count = reps.length;
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: count ? { ar: ["أضعف منتج جنب كل واحد يا {n}.", ""], en: ["The weakest product is beside each one, {n}.", ""], feel: "curious" } : { ar: ["كلهم وصلوا يا {n}!", ""], en: ["All of them made it, {n}!", ""], feel: "cheer" },
    cols: count ? [REP, LINE, ACHIEVEMENT, t("Weakest product", "أضعف منتج")] : [],
    head: count
      ? t(`${figure(count)} of ${countEn(input.all, "rep")} closed ${month.en} below target.`, `${figure(count)} من ${countAr(input.all, ...PART.reps.ar)} قفلوا ${month.ar} تحت التارجت.`)
      : t(`Every rep reached the target in ${month.en}.`, `كل المندوبين وصلوا التارجت في ${month.ar}.`),
    line: t("The furthest is first. Reps with no target are not counted.", "الأبعد مكتوب الأول. اللي ملهمش تارجت مش محسوبين."),
    next: ["needs", "nocoach", "tprob"],
    num: [2],
    rows: reps.map((row) => [row.name, row.line, percentText(row.share), row.weakest ? `${row.weakest.name}, ${percentText(row.weakest.share)}` : DASH]),
    show: count ? "tgt" : undefined,
    source: PUBLISHED,
  });
}
