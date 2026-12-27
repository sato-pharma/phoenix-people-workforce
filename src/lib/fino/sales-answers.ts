/**
 * What Fino says about sales, stock, seats and coaching. Pure, like answers.ts: the figures come worked out from the
 * page (src/lib/fino/sales-sources.ts), and a figure that could not be read never arrives here at all.
 *
 * Shares are fractions here (0.88), and a share is null when there is no target: "no target" is never written as 0%.
 */
import { AREA, buildAnswer, DASH, from, LINE, MANAGER, openPage, person, t, type FinoWho } from "./answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { countAr, countEn, dayText, figure, monthText, percentText, wholeText } from "./words.ts";

const TARGET = t("Target, EGP", "التارجت، جنيه");
const SALES = t("Sales, EGP", "المبيعات، جنيه");
const ACHIEVEMENT = t("Achievement", "الأتشيفمنت");
const PRODUCT = t("Product", "المنتج");
const REP = t("Rep", "المندوب");
const NO_TARGET = t("No target", "من غير تارجت");

const same = (value: string): FinoText => t(value, value);
const shareCell = (share: number | null): FinoText => (share === null ? NO_TARGET : same(percentText(share)));

export type FinoScore = { achievement: number | null; sales: number; target: number };

/** Nothing published, or nothing of this person's: said in words, with the page to open. */
export function noFigureAnswer(input: { body: FinoText; head: FinoText; href: string; next: string[]; page: string }): FinoAnswer {
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: { ar: ["مش هخمّن يا {n}.", ""], en: ["I will not guess, {n}.", ""], feel: "care" },
    head: input.head,
    line: input.body,
    next: input.next,
    source: from(input.page),
  });
}

// ── the medical rep ─────────────────────────────────────────────────────────────────────────────

/** The area's month, which is what Sales vs Target shows a rep: a new rep reads the seat's month, not his own. */
export function targetAnswer(input: { href: string; period: string; products: Array<FinoScore & { name: string }>; today: string; total: FinoScore }): FinoAnswer {
  const month = monthText(input.period, input.today);
  const { achievement, sales, target } = input.total;
  const products = [...input.products].sort((a, b) => b.target - b.sales - (a.target - a.sales));
  const far = products.find((row) => row.target > 0 && row.sales < row.target);
  const gap = target - sales;
  return buildAnswer({
    actions: [openPage("Sales vs Target", input.href)],
    after:
      gap <= 0
        ? { ar: ["عدّيت التارجت يا {n}!", ""], en: ["Above target, {n}!", ""], feel: "cheer" }
        : { ar: ["الشهر الجاي بتاعنا يا {n}.", ""], en: ["The next one is ours, {n}.", ""], feel: "care" },
    cols: [PRODUCT, TARGET, SALES, ACHIEVEMENT],
    head:
      achievement === null
        ? t(`Your area has no target for ${month.en}.`, `منطقتك ملهاش تارجت في ${month.ar}.`)
        : t(`Your area closed ${month.en} at ${percentText(achievement)} of its target.`, `منطقتك قفلت ${month.ar} على ${percentText(achievement)} من التارجت.`),
    line:
      target > 0 && gap > 0
        ? t(
            `EGP ${wholeText(gap)} short.${far ? ` ${far.name} is the furthest: EGP ${wholeText(far.target - far.sales)}.` : ""}`,
            `ناقص ${wholeText(gap)} جنيه.${far ? ` أبعد منتج ${far.name}: ${wholeText(far.target - far.sales)} جنيه.` : ""}`,
          )
        : t("The last published closing.", "آخر إقفال منشور."),
    next: ["inc", "stock", "kpi"],
    num: [1, 2, 3],
    rows: products.map((row) => [row.name, row.target > 0 ? wholeText(row.target) : DASH, wholeText(row.sales), shareCell(row.achievement)]),
    show: "tgt",
    source: from("Sales vs Target"),
  });
}

/** Shares only. The amount comes out of the salary, so it stays on its own page behind its own eye. */
export function incentiveAnswer(input: {
  achievement: number;
  href: string;
  /** The published months counted, YYYY-MM. */
  months: string[];
  sales: number;
  /** Pedia's own half: Guamusin and Ivyronc. */
  sato: (FinoScore & { withheld: boolean }) | null;
  semester: string;
  target: number;
  today: string;
}): FinoAnswer {
  const semester = t(input.semester, input.semester.replace(/^Semester\s+/i, "السيمستر "));
  const months = input.months.map((month) => monthText(month, input.today));
  const count = months.length;
  return buildAnswer({
    actions: [openPage("Incentive", input.href)],
    after:
      input.achievement >= 0.9
        ? { ar: ["شغل جامد يا {n}!", ""], en: ["Good work, {n}!", ""], feel: "cheer" }
        : { ar: ["كل شهر بيقرّبك يا {n}.", ""], en: ["Every month brings you closer, {n}.", ""], feel: "care" },
    cols: [t("What", "إيه"), TARGET, SALES, ACHIEVEMENT],
    head: t(`You are at ${percentText(input.achievement)} of your ${semester.en} target.`, `وصلت ${percentText(input.achievement)} من تارجت ${semester.ar}.`),
    line: t(
      `Counted so far: ${count ? months.map((month) => month.en).join(", ") : "no month yet"}, against the target of the whole semester. The amount is on the Incentive page.`,
      `المحسوب لحد دلوقتي: ${count ? months.map((month) => month.ar).join("، ") : "ولا شهر لسه"}، على تارجت السيمستر كله. المبلغ نفسه في صفحة Incentive.`,
    ),
    next: ["tar", "kpi", "rank"],
    num: [1, 2, 3],
    rows: [
      [t("All your products", "كل منتجاتك"), wholeText(input.target), wholeText(input.sales), percentText(input.achievement)],
      ...(input.sato
        ? [
            [
              input.sato.withheld ? t("Sato products, held until the total reaches 80%", "منتجات ساتو، موقوفة لحد ما الإجمالي يوصل 80%") : t("Sato products", "منتجات ساتو"),
              input.sato.target > 0 ? wholeText(input.sato.target) : DASH,
              wholeText(input.sato.sales),
              shareCell(input.sato.target > 0 ? input.sato.achievement : null),
            ],
          ]
        : []),
    ],
    show: "coin",
    source: from("Incentive"),
  });
}

export function stockAnswer(input: {
  asOf: string;
  href: string;
  /** The person's own line and depots, or the whole company. */
  mine: boolean;
  products: Array<{ name: string; out: boolean; units: number; weeks: number | null }>;
  today: string;
}): FinoAnswer {
  const day = dayText(input.asOf, input.today);
  const sold = input.products.filter((row) => row.out || row.weeks !== null).sort((a, b) => Number(b.out) - Number(a.out) || (a.weeks ?? 0) - (b.weeks ?? 0));
  const low = sold.filter((row) => row.out || (row.weeks ?? 99) < 2);
  const out = sold.filter((row) => row.out).length;
  const first = sold[0];
  const weeks = (row: (typeof sold)[number]): FinoText =>
    row.out ? t("None left", "خلص") : t(`${countEn(row.weeks ?? 0, "week")}`, countAr(row.weeks ?? 0, "أسبوع واحد", "أسبوعين", "أسابيع", "أسبوع"));
  return buildAnswer({
    actions: [openPage("Weekly Stock", input.href)],
    after: low.length
      ? input.mine
        ? { ar: ["{بلّغ|بلّغي} صيدلياتك الأول يا {n}.", ""], en: ["Tell your pharmacies first, {n}.", ""], feel: "care" }
        : { ar: ["دول محتاجين طلب قريب يا {n}.", ""], en: ["These need an order soon, {n}.", ""], feel: "care" }
      : { ar: ["المخزون مطمّن يا {n}.", ""], en: ["The stock looks safe, {n}.", ""], feel: "proud" },
    cols: [PRODUCT, t("Boxes in stock", "العلب في المخزون"), t("Weeks of stock", "يكفي كام أسبوع")],
    head: first
      ? first.out
        ? t(`${countEn(out, "product has", "products have")} run out at the distributors.`, `${countAr(out, "منتج واحد خلص", "منتجين خلصوا", "منتجات خلصت", "منتج خلصوا")} عند الموزعين.`)
        : t(`${first.name} is the lowest: ${weeks(first).en} of stock.`, `${first.name} أقل واحد: يكفي ${weeks(first).ar}.`)
      : t("No product with recent sales is in the stock files.", "مفيش منتج عليه بيع قريب في ملفات المخزون."),
    line: t(
      `${low.length ? `${countEn(low.length, "product is", "products are")} under 2 weeks. ` : ""}From the stock files of the week of ${day.en}.`,
      `${low.length ? `${countAr(low.length, "منتج واحد أقل", "منتجين أقل", "منتجات أقل", "منتج أقل")} من أسبوعين. ` : ""}من ملفات المخزون بتاعة أسبوع ${day.ar}.`,
    ),
    next: input.mine ? ["tar", "vis"] : ["stopped", "low"],
    num: [1, 2],
    rows: sold.map((row) => [row.name, figure(row.units), weeks(row)]),
    source: from("Weekly Stock"),
  });
}

// ── the managers in the field ───────────────────────────────────────────────────────────────────

export type FinoRanked = FinoScore & { manager: FinoText | null; who: FinoWho };

const byScore = (a: FinoScore, b: FinoScore) => (a.achievement ?? 0) - (b.achievement ?? 0);

/** One table for "who is furthest", "who are the best and the weakest" and "which district": the same published month. */
export function rankingAnswer(input: {
  ask: "best" | "district" | "far";
  href: string;
  page: string;
  period: string;
  rows: FinoRanked[];
  /** The team or the line as a whole. */
  team: FinoScore;
  today: string;
}): FinoAnswer {
  const month = monthText(input.period, input.today);
  const graded = input.rows.filter((row) => row.achievement !== null).sort(byScore);
  const none = input.rows.length - graded.length;
  const last = graded[0];
  const top = graded.at(-1);
  const above = graded.filter((row) => (row.achievement ?? 0) >= 1).length;
  const district = input.ask === "district";
  const best = input.ask === "best";
  const share = (row: FinoRanked) => percentText(row.achievement ?? 0);
  const whole = input.team.achievement === null ? t("", "") : t(` The whole team closed at ${percentText(input.team.achievement)}.`, ` الفريق كله قفل على ${percentText(input.team.achievement)}.`);
  const missing = none ? t(` ${countEn(none, "person has", "people have")} no target and are not ranked.`, ` ${countAr(none, "واحد ملوش", "اتنين ملهمش", "ملهمش", "ملهمش")} تارجت فمش في الترتيب.`) : t("", "");
  const rows = best ? [...graded].reverse() : graded;
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: best
      ? { ar: ["الأول يستاهل مكالمة منك يا {n}.", ""], en: ["The first one deserves a call from you, {n}.", ""], feel: "cheer" }
      : { ar: ["الأبعد مكتوب الأول يا {n}.", ""], en: ["The furthest is first, {n}.", ""], feel: "curious" },
    cols: district ? [t("District manager", "مدير المنطقة"), TARGET, SALES, ACHIEVEMENT] : [REP, MANAGER, TARGET, SALES, ACHIEVEMENT],
    head: !last || !top
      ? t(`Nobody has a target in ${month.en}.`, `مفيش حد عليه تارجت في ${month.ar}.`)
      : best
        ? t(`${top.who.name.en} is the best: ${share(top)} in ${month.en}.`, `الأحسن ${top.who.name.ar}: ${share(top)} في ${month.ar}.`)
        : district
          ? t(`The district of ${last.who.name.en} is the furthest: ${share(last)} in ${month.en}.`, `أبعد منطقة بتاعة ${last.who.name.ar}: ${share(last)} في ${month.ar}.`)
          : t(`${last.who.name.en} is the furthest: ${share(last)} in ${month.en}.`, `أبعد واحد ${last.who.name.ar}: ${share(last)} في ${month.ar}.`),
    line: t(
      `${best && last && last !== top ? `${last.who.name.en} is the furthest from target: ${share(last)}.` : above ? `${countEn(above, district ? "district is" : "person is", district ? "districts are" : "people are")} at target or above.` : "Nobody reached the target."}${whole.en}${missing.en}${district ? " A district with no manager is not ranked." : ""}`,
      `${best && last && last !== top ? `الأبعد عن التارجت ${last.who.name.ar}: ${share(last)}.` : above ? `${countAr(above, "واحد وصل", "اتنين وصلوا", "وصلوا", "وصلوا")} التارجت أو عدّوه.` : "محدش وصل التارجت."}${whole.ar}${missing.ar}${district ? " المنطقة اللي من غير مدير مش في الترتيب." : ""}`,
    ),
    next: district ? ["best", "vacp"] : best ? ["dist", "vacp"] : ["clsa", "tvis", "tpot"],
    num: district ? [1, 2, 3] : [2, 3, 4],
    rows: rows.map((row) =>
      district
        ? [person(row.who), wholeText(row.target), wholeText(row.sales), shareCell(row.achievement)]
        : [person(row.who), row.manager ?? DASH, wholeText(row.target), wholeText(row.sales), shareCell(row.achievement)],
    ),
    show: best ? "med" : "tgt",
    source: from(input.page),
  });
}

export type FinoSeat = { area: string | null; job: FinoText; line: string | null; manager: FinoText | null; region: string | null; since: string };

export function vacantAnswer(input: { href: string; page: string; seats: FinoSeat[]; today: string; whole: boolean }): FinoAnswer {
  const seats = [...input.seats].sort((a, b) => a.since.localeCompare(b.since));
  const count = seats.length;
  const lines = new Map<string, number>();
  for (const seat of seats) if (seat.line) lines.set(seat.line, (lines.get(seat.line) ?? 0) + 1);
  const most = [...lines].sort((a, b) => b[1] - a[1])[0];
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    after: count
      ? { ar: ["الأقدم مكتوب الأول يا {n}.", ""], en: ["The oldest one is first, {n}.", ""], feel: "care" }
      : { ar: ["كل الأماكن مليانة يا {n}!", ""], en: ["Every seat is filled, {n}!", ""], feel: "proud" },
    cols: [t("Seat", "الوظيفة"), AREA, LINE, t("Vacant since", "فاضية من")],
    head: count
      ? t(`${countEn(count, "seat is", "seats are")} vacant${input.whole ? "" : " in your areas"}.`, `${countAr(count, "وظيفة واحدة فاضية", "وظيفتين فاضيين", "وظايف فاضية", "وظيفة فاضية")}${input.whole ? "" : " عندك"}.`)
      : t("No seat is vacant.", "مفيش وظيفة فاضية."),
    line: most && lines.size > 1
      ? t(`${most[0]} has the most: ${figure(most[1])}.`, `${most[0]} عنده أكتر عدد: ${figure(most[1])}.`)
      : count
        ? t(`The oldest has been open since ${dayText(seats[0].since, input.today).en}.`, `أقدمهم فاضية من ${dayText(seats[0].since, input.today).ar}.`)
        : t("Open seats only.", "الوظايف المفتوحة بس."),
    next: input.whole ? ["left1", "close", "scr"] : ["best", "dist", "tprob"],
    rows: seats.map((seat) => [seat.job, seat.area ?? seat.region ?? DASH, seat.line ?? DASH, dayText(seat.since, input.today)]),
    show: count ? "pin" : undefined,
    source: from(input.page),
  });
}

// ── the closing ─────────────────────────────────────────────────────────────────────────────────

export type FinoLineClosing = FinoScore & { line: string; period: string };

export function closingAnswer(input: { href: string; lines: FinoLineClosing[]; today: string; unpublished: string[] }): FinoAnswer {
  const lines = [...input.lines].sort((a, b) => (b.achievement ?? -1) - (a.achievement ?? -1));
  const top = lines[0];
  const low = lines.at(-1);
  const months = new Set(lines.map((row) => row.period));
  const month = monthText(lines[0].period, input.today);
  const said = (row: FinoLineClosing) => (row.achievement === null ? NO_TARGET : same(percentText(row.achievement)));
  const missing = input.unpublished.length
    ? t(` No closing is published for ${input.unpublished.join(", ")}.`, ` مفيش إقفال منشور لـ ${input.unpublished.join("، ")}.`)
    : t("", "");
  return buildAnswer({
    actions: [openPage("Monthly Closing", input.href)],
    after:
      (low?.achievement ?? 0) >= 1
        ? { ar: ["كل اللاينات عدّت يا {n}!", ""], en: ["Every line made it, {n}!", ""], feel: "cheer" }
        : { ar: ["دي الأرقام المنشورة يا {n}.", ""], en: ["These are the published figures, {n}.", ""], feel: "smile" },
    cols: [LINE, t("Month", "الشهر"), TARGET, SALES, ACHIEVEMENT],
    head:
      lines.length === 1
        ? t(`${top.line} closed ${month.en} at ${said(top).en}.`, `${top.line} قفل ${month.ar} على ${said(top).ar}.`)
        : t(
            `${top.line} closed best at ${said(top).en}, ${low!.line} lowest at ${said(low!).en}.`,
            `${top.line} أعلى إقفال: ${said(top).ar}، و${low!.line} أقل واحد: ${said(low!).ar}.`,
          ),
    line: t(
      `${months.size > 1 ? "Each line's last published month, and they are not the same month." : "The last published closing of each line."}${missing.en}`,
      `${months.size > 1 ? "آخر شهر منشور لكل لاين، والشهور مش واحدة." : "آخر إقفال منشور لكل لاين."}${missing.ar}`,
    ),
    next: ["pclose", "vacc", "zline"],
    num: [2, 3, 4],
    rows: lines.map((row) => [row.line, monthText(row.period, input.today), row.target > 0 ? wholeText(row.target) : DASH, wholeText(row.sales), shareCell(row.achievement)]),
    show: "tgt",
    source: from("Monthly Closing"),
  });
}

export type FinoProductClosing = FinoScore & { best: { area: string; share: number } | null; line: string; name: string; weakest: { area: string; share: number } | null };

export function productClosingAnswer(input: { href: string; lines: FinoLineClosing[]; products: FinoProductClosing[]; today: string }): FinoAnswer {
  const products = [...input.products].sort((a, b) => (b.achievement ?? -1) - (a.achievement ?? -1));
  const months = new Set(input.lines.map((row) => row.period));
  const sales = input.products.reduce((sum, row) => sum + row.sales, 0);
  const target = input.products.reduce((sum, row) => sum + row.target, 0);
  const month = monthText(input.lines[0].period, input.today);
  const many = new Set(products.map((row) => row.line)).size > 1;
  const graded = products.filter((row) => row.achievement !== null);
  const above = graded.filter((row) => (row.achievement ?? 0) >= 1).length;
  const place = (spot: { area: string; share: number } | null) => (spot ? same(`${spot.area}, ${percentText(spot.share)}`) : DASH);
  return buildAnswer({
    actions: [openPage("Monthly Closing", input.href)],
    after: { ar: ["أحسن وأضعف منطقة جنب كل منتج يا {n}.", ""], en: ["The best and the weakest area are beside each product, {n}.", ""], feel: "curious" },
    cols: [PRODUCT, ...(many ? [LINE] : []), ACHIEVEMENT, t("Best area", "أحسن منطقة"), t("Weakest area", "أضعف منطقة")],
    head:
      months.size === 1 && target > 0
        ? t(`Your products closed ${month.en} at ${percentText(sales / target)} of target.`, `منتجاتك قفلت ${month.ar} على ${percentText(sales / target)} من التارجت.`)
        : t(`${countEn(products.length, "product")} in the last published closing.`, `${countAr(products.length, "منتج واحد", "منتجين", "منتجات", "منتج")} في آخر إقفال منشور.`),
    line: t(
      `${graded.length ? `${figure(above)} of ${figure(graded.length)} reached the target.` : "None of them has a target."}${months.size > 1 ? ` ${input.lines.map((row) => `${row.line}: ${monthText(row.period, input.today).en}`).join(", ")}.` : ""}`,
      `${graded.length ? `${figure(above)} من ${figure(graded.length)} وصلوا التارجت.` : "ولا واحد عليه تارجت."}${months.size > 1 ? ` ${input.lines.map((row) => `${row.line}: ${monthText(row.period, input.today).ar}`).join("، ")}.` : ""}`,
    ),
    next: ["said", "mreq", "roi", "close"],
    num: [many ? 2 : 1],
    rows: products.map((row) => [row.name, ...(many ? [row.line] : []), shareCell(row.achievement), place(row.best), place(row.weakest)]),
    show: "tgt",
    source: from("Monthly Closing"),
  });
}

// ── the SFE Manager and the Marketing Manager ───────────────────────────────────────────────────

export function stoppedAnswer(input: {
  count: number;
  href: string;
  line: string;
  otherLines: string[];
  period: string;
  pharmacies: Array<{ area: string; before: number; lastBought: string | null; name: string }>;
  today: string;
  value: number;
}): FinoAnswer {
  const month = monthText(input.period, input.today);
  const others = input.otherLines.length ? t(` The page has ${input.otherLines.join(" and ")} too.`, ` الصفحة فيها كمان ${input.otherLines.join(" و")}.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Pharmacies to Visit", input.href)],
    after: input.count
      ? { ar: ["أكبرهم مكتوب الأول يا {n}.", ""], en: ["The biggest buyer is first, {n}.", ""], feel: "care" }
      : { ar: ["محدش وقف يا {n}!", ""], en: ["Nobody stopped, {n}!", ""], feel: "proud" },
    cols: [t("Pharmacy", "الصيدلية"), AREA, t("Last bought", "آخر شراء"), t("Used to buy, EGP a month", "كانت بتشتري، جنيه في الشهر")],
    head: input.count
      ? t(
          `${countEn(input.count, "pharmacy", "pharmacies")} stopped buying ${input.line} in ${month.en}.`,
          `${countAr(input.count, "صيدلية واحدة بطلت تشتري", "صيدليتين بطلوا يشتروا", "صيدليات بطلت تشتري", "صيدلية بطلت تشتري")} ${input.line} في ${month.ar}.`,
        )
      : t(`No pharmacy stopped buying ${input.line} in ${month.en}.`, `مفيش صيدلية بطلت تشتري ${input.line} في ${month.ar}.`),
    line: input.count
      ? t(`They bought in the months before: EGP ${wholeText(input.value)} a month together.${others.en}`, `كانوا بيشتروا في الشهور اللي قبله: ${wholeText(input.value)} جنيه في الشهر مع بعض.${others.ar}`)
      : t(`Compared with the closings before it.${others.en}`, `بالمقارنة بالإقفالات اللي قبله.${others.ar}`),
    next: ["weeks", "nval", "low"],
    num: [3],
    rows: input.pharmacies.map((row) => [row.name, row.area, row.lastBought ? monthText(row.lastBought, input.today) : DASH, wholeText(row.before)]),
    show: input.count ? "pin" : undefined,
    source: from("Pharmacies to Visit"),
  });
}

export function satoslimAnswer(input: { day: string; href: string; late: boolean; orders: number; today: string; units: number; value: number }): FinoAnswer {
  const day = dayText(input.day, input.today);
  return buildAnswer({
    actions: [openPage("Satoslim Online Sales", input.href)],
    after: input.late
      ? { ar: ["ممكن يكون لسه فيه أوردرات في السكة.", ""], en: ["More orders may still be on their way to me.", ""], feel: "care" }
      : input.orders
        ? { ar: ["كل علبة محسوبة يا {n}.", ""], en: ["Every box is counted, {n}.", ""], feel: "cheer" }
        : { ar: ["يوم هادي يا {n}.", ""], en: ["A quiet day, {n}.", ""], feel: "care" },
    cols: [t("Day", "اليوم"), t("Orders", "الأوردرات"), t("Boxes", "العلب"), t("Value, EGP", "القيمة، جنيه")],
    head: input.orders
      ? t(`Satoslim sold ${countEn(input.units, "box", "boxes")} online yesterday.`, `ساتوسليم باع ${countAr(input.units, "علبة واحدة", "علبتين", "علب", "علبة")} أونلاين امبارح.`)
      : t("No Satoslim order is recorded for yesterday.", "مفيش أوردر ساتوسليم متسجل امبارح."),
    line: input.late
      ? t("The copy from the store is late, so this may not be the whole day.", "النسخة اللي بتيجي من المتجر متأخرة، فممكن اليوم ميكونش كامل.")
      : t(`In ${countEn(input.orders, "order")}. Cancelled orders are not counted, and shipping is not in the value.`, `في ${countAr(input.orders, "أوردر واحد", "أوردرين", "أوردرات", "أوردر")}. الملغي مش محسوب، والشحن مش في القيمة.`),
    next: ["close", "allreq", "wait"],
    num: [1, 2, 3],
    rows: [[day, figure(input.orders), figure(input.units), wholeText(input.value)]],
    source: from("Satoslim Online Sales"),
  });
}

// ── the Training Manager ────────────────────────────────────────────────────────────────────────

export function noCoachingAnswer(input: { all: number; href: string; people: Array<{ daysSince: number | null; line: string | null; manager: FinoText | null; who: FinoWho }>; year: number }): FinoAnswer {
  const count = input.people.length;
  return buildAnswer({
    actions: [openPage("Rep Development", input.href)],
    after: count
      ? { ar: ["ممكن {تبدأ|تبدئي} باللي عمره ما اتزار يا {n}.", ""], en: ["I would start with those who never had a visit, {n}.", ""], feel: "curious" }
      : { ar: ["كلهم اتعمل لهم كوتشينج يا {n}!", ""], en: ["Every one of them was coached, {n}!", ""], feel: "proud" },
    cols: [REP, LINE, MANAGER, t("Last coaching visit", "آخر زيارة كوتشينج")],
    head: count
      ? t(`${countEn(count, "rep has", "reps have")} no coaching report in ${input.year}.`, `${countAr(count, "مندوب واحد ملوش", "مندوبين اتنين ملهمش", "مندوبين ملهمش", "مندوب ملهمش")} تقرير كوتشينج في ${input.year}.`)
      : t(`Every rep has a coaching report in ${input.year}.`, `كل مندوب ليه تقرير كوتشينج في ${input.year}.`),
    line: t(`Out of ${countEn(input.all, "rep")} working now.`, `من ${countAr(input.all, "مندوب واحد", "مندوبين", "مندوبين", "مندوب")} شغالين دلوقتي.`),
    next: ["needs", "survey", "tprob"],
    rows: input.people.map((row) => [
      person(row.who),
      row.line ?? DASH,
      row.manager ?? DASH,
      row.daysSince === null ? t("None yet", "لسه مفيش") : t(`${countEn(row.daysSince, "day")} ago`, `من ${countAr(row.daysSince, "يوم واحد", "يومين", "أيام", "يوم")}`),
    ]),
    show: count ? "wr" : undefined,
    source: from("Rep Development"),
  });
}

export function trainingNeedsAnswer(input: {
  href: string;
  /** Teams with at least one survey handed in, below a target or not. */
  surveyed: number;
  /** One row a surveyed team that is below a target: its skill with the most reps under it. */
  teams: Array<{ below: number; manager: FinoText; owner: string; rated: number; skill: string }>;
  unrated: number;
}): FinoAnswer {
  const teams = [...input.teams].sort((a, b) => b.below / b.rated - a.below / a.rated);
  const times = new Map<string, number>();
  for (const team of teams) times.set(team.skill, (times.get(team.skill) ?? 0) + 1);
  const most = [...times].sort((a, b) => b[1] - a[1])[0];
  const missing = input.unrated
    ? t(` ${countEn(input.unrated, "team has", "teams have")} no survey handed in yet.`, ` ${countAr(input.unrated, "فريق واحد لسه مسلّمش", "فريقين لسه مسلّموش", "فرق لسه مسلّمتش", "فريق لسه مسلّمش")} الاستبيان.`)
    : t("", "");
  return buildAnswer({
    actions: [openPage("Rep Development", input.href)],
    after: { ar: ["المعرفة بالمنتج والمرض عند البروداكت مانجر يا {n}.", ""], en: ["Product and disease knowledge is the Product Manager's, {n}.", ""], feel: "curious" },
    cols: [t("Team of", "فريق"), t("Needs most", "محتاجين أكتر حاجة"), t("Reps below target", "مندوبين تحت المستوى"), t("Trained by", "التدريب عند")],
    head: most
      ? t(`${most[0]} is what the surveyed teams need first.`, `أكتر حاجة محتاجاها الفرق اللي سلّمت: ${most[0]}.`)
      : t("No surveyed team has a skill below its target.", "مفيش فريق من اللي سلّموا عنده مهارة تحت المستوى."),
    line: t(
      `From the surveys the district managers handed in: ${countEn(input.surveyed, "team")}.${missing.en}`,
      `من الاستبيانات اللي مديرين المناطق سلّموها: ${countAr(input.surveyed, "فريق واحد", "فريقين", "فرق", "فريق")}.${missing.ar}`,
    ),
    next: ["nocoach", "survey"],
    num: [2],
    rows: teams.map((team) => [team.manager, team.skill, same(`${figure(team.below)} / ${figure(team.rated)}`), team.owner]),
    show: "rp",
    source: from("Rep Development"),
  });
}

export function surveyAnswer(input: { all: number; daysLeft: number; href: string; managers: Array<{ left: number; team: number; who: FinoWho }>; quarter: string }): FinoAnswer {
  const managers = [...input.managers].sort((a, b) => b.left - a.left);
  const count = managers.length;
  return buildAnswer({
    actions: [openPage("Coaching Skills Survey", input.href)],
    after: count
      ? { ar: ["تذكير صغير يحلها يا {n}.", ""], en: ["A short reminder would do it, {n}.", ""], feel: "care" }
      : { ar: ["كلهم خلّصوا يا {n}!", ""], en: ["All of them are done, {n}!", ""], feel: "proud" },
    cols: [t("District manager", "مدير المنطقة"), t("Reps in the team", "مندوبين الفريق"), t("Not rated yet", "لسه من غير تقييم")],
    head: count
      ? t(`${countEn(count, "district manager has", "district managers have")} not finished the ${input.quarter} survey.`, `${countAr(count, "مدير منطقة واحد لسه مخلصش", "مديرين اتنين لسه مخلصوش", "مديرين لسه مخلصوش", "مدير لسه مخلصوش")} استبيان ${input.quarter}.`)
      : t(`Every district manager finished the ${input.quarter} survey.`, `كل مديرين المناطق خلّصوا استبيان ${input.quarter}.`),
    line: t(
      `Out of ${figure(input.all)}. ${input.daysLeft === 0 ? "The quarter ends today." : `The quarter ends in ${countEn(input.daysLeft, "day")}.`}`,
      `من ${figure(input.all)}. ${input.daysLeft === 0 ? "الربع بيخلص النهارده." : `الربع بيخلص بعد ${countAr(input.daysLeft, "يوم واحد", "يومين", "أيام", "يوم")}.`}`,
    ),
    next: ["nocoach", "needs"],
    num: [1, 2],
    rows: managers.map((row) => [person(row.who), figure(row.team), figure(row.left)]),
    show: count ? "rp" : undefined,
    source: from("Coaching Skills Survey"),
  });
}
