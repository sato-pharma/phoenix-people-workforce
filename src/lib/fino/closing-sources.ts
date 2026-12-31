/**
 * Where Fino's sales answers come from: the published Monthly Closing alone (owner, 28 Dec 2026). Server only.
 *
 * The figures are src/lib/sales/published-closing-rows.ts, the Sales vs Target page's own rows for this person. The
 * pharmacies are the Source of Sales lists and the Customer Count page, whose loaders read published closings only.
 */
import { canAccess, type AccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { AchievementRow } from "@/lib/sales/monthly-targets";
import type { PublishedClosingRows } from "@/lib/sales/published-closing-rows";

import { AREA, DASH, LINE, t, type Cell, type Draft } from "./answers.ts";
import {
  belowTargetAnswer,
  closingViews,
  dryBricksAnswer,
  monthsAnswer,
  PART,
  partsAnswer,
  pharmaciesAnswer,
  pharmacyCountAnswer,
  pressClosing,
  PRODUCT,
  quarterAnswer,
  REP,
  type ClosingKey,
  type ClosingPart,
  type ClosingView,
  type FinoScore,
  type PharmacyList,
} from "./closing-answers.ts";
import { monthsOfQuarter, whenText } from "./clarify.ts";
import { inPortal, loadPeople, type Ask, type People, type Source } from "./people.ts";
import type { FinoClosingQuestionId } from "./questions.ts";
import { noFigureAnswer } from "./sales-answers.ts";
import { pressRep } from "./team-answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { monthText } from "./words.ts";

export const isRole = (access: AccessContext, roles: readonly PhoenixRole[]) => (roles as readonly string[]).includes(access.role);
const COMPANY: readonly PhoenixRole[] = ["CEO", "SFE Manager", "Super Admin"];

/** The Sales vs Target page's own gate, on either side of Phoenix. */
export const mayReadClosings = async (access: AccessContext): Promise<boolean> => (inPortal(access) || isRole(access, COMPANY)) && canAccess(access, "sales", "read");

export const NOT_PUBLISHED = t("No closing is published for you yet.", "لسه مفيش إقفال منشور ليك.");
export const WHEN_PUBLISHED = t("The figures come the moment the closing is published.", "الأرقام بتظهر أول ما الإقفال يتنشر.");
const PAGE = "Sales vs Target";

const readRows = async (ask: Ask): Promise<PublishedClosingRows> => (await import("@/lib/sales/published-closing-rows")).loadPublishedClosingRows(ask.access);

const groups = (rows: readonly AchievementRow[], keyOf: (row: AchievementRow) => string): AchievementRow[][] => {
  const by = new Map<string, AchievementRow[]>();
  for (const row of rows) by.set(keyOf(row), [...(by.get(keyOf(row)) ?? []), row]);
  return [...by.values()];
};

/** Each line's own last published month: the three lines are published on different days. */
function lastMonths(rows: readonly AchievementRow[]) {
  const last = new Map<string, string>();
  for (const row of rows) if (row.lineCode && row.period > (last.get(row.lineCode) ?? "")) last.set(row.lineCode, row.period);
  return rows.filter((row) => row.lineCode !== null && last.get(row.lineCode) === row.period);
}

type Tools = { data: PublishedClosingRows; lineName: (code: string | null) => string; people: People; score: (rows: AchievementRow[]) => FinoScore };

async function tools(ask: Ask): Promise<Tools> {
  const [data, people, { lineName }, { totalRows }] = await Promise.all([readRows(ask), loadPeople(ask.access), import("@/lib/sales/monthly-targets"), import("@/lib/sales/vs-target")]);
  return {
    data,
    lineName,
    people,
    score: (rows) => {
      const total = totalRows(rows);
      return { achievement: total.achievementValue, sales: total.actualValue, target: total.targetValue };
    },
  };
}

const linesOf = (rows: readonly AchievementRow[]) => new Set(rows.map((row) => row.lineCode)).size;
const monthsOf = ({ lineName }: Tools, rows: readonly AchievementRow[]) => groups(rows, (row) => `${row.lineCode}|${row.period}`).map(([row]) => ({ line: lineName(row.lineCode), period: row.period }));

const productParts = (tool: Tools, rows: readonly AchievementRow[], press: ClosingView | null): ClosingPart[] =>
  groups(rows, (row) => `${row.lineCode}|${row.productCode}`).map((own) => {
    const [{ lineCode, productCode }] = own;
    const word = tool.data.productName(productCode);
    const name = t(word, word);
    return { ...tool.score(own), cells: [press ? pressClosing(name, { code: productCode, level: "prod", line: lineCode ?? "", view: press }) : name, ...(linesOf(rows) > 1 ? [tool.lineName(lineCode)] : [])], name };
  });

const NO_AREA = t("Not in one area", "مش على منطقة واحدة");
/** The person on the area's seat that month, or nobody. */
const repOf = (tool: Tools, rows: readonly AchievementRow[]): FinoText => {
  const held = rows.find((row) => row.repHrId)?.repHrId;
  return held ? tool.people.who(held).name : DASH;
};
const areaParts = (tool: Tools, rows: readonly AchievementRow[]): ClosingPart[] =>
  groups(rows, (row) => `${row.lineCode}|${row.areaCode ?? ""}`).map((own) => {
    const [first] = own;
    const word = tool.data.areaName(first);
    const name = word === null ? NO_AREA : t(word, word);
    const area: Cell = first.areaCode ? pressClosing(name, { code: first.areaCode, level: "area", line: first.lineCode ?? "", view: "now" }) : name;
    return { ...tool.score(own), cells: [area, linesOf(rows) > 1 ? tool.lineName(first.lineCode) : repOf(tool, own)], name };
  });

const repParts = (tool: Tools, rows: readonly AchievementRow[]): ClosingPart[] =>
  groups(rows, (row) => canonicalHrIdKey(row.repHrId) ?? "").map((own) => {
    const [{ repHrId }] = own;
    const name = repHrId ? repOf(tool, own) : t("No rep on the seat", "من غير مندوب");
    const areas = [...new Set(own.map((row) => tool.data.areaName(row)).filter(Boolean))].join(", ");
    return { ...tool.score(own), cells: [pressRep(name, "sale", canonicalHrIdKey(repHrId)), areas || DASH], empty: !repHrId, name };
  });

const areaLead = (rows: readonly AchievementRow[]) => [AREA, linesOf(rows) > 1 ? LINE : REP];
const productLead = (rows: readonly AchievementRow[]) => [PRODUCT, ...(linesOf(rows) > 1 ? [LINE] : [])];

/** Whose figures these are when nothing was pressed. */
const whole = (ask: Ask, tool: Tools): FinoText =>
  tool.data.reach === "company"
    ? t("The company", "الشركة")
    : tool.data.reach === "self"
      ? t("Your area", "منطقتك")
      : tool.data.reach === "areas"
        ? t("Your areas", "مناطقك")
        : isRole(ask.access, ["National Sales Manager"])
          ? t("Your line", "اللاين بتاعك")
          : t("Your products", "منتجاتك");

const nothing = (ask: Ask, head: FinoText = NOT_PUBLISHED) => noFigureAnswer({ body: WHEN_PUBLISHED, head, href: ask.page("smon"), next: ["stopped", "buy"], page: PAGE });

const notPublished = (when: string, today: string): FinoText => {
  const said = whenText(when, today);
  return t(`${said.en} is not published yet, so this is the last published month. `, `${said.ar} لسه متنشرش، فده آخر شهر منشور. `);
};
/** The lines of this reach that did not publish the chosen month, by name. */
const missingLines = (tool: Tools, rows: readonly AchievementRow[], month: string, today: string): FinoText | undefined => {
  const out = linesOf(rows) > 1 ? tool.data.unpublished(month) : [];
  const said = monthText(month, today);
  return out.length ? t(`${out.join(" and ")} did not publish ${said.en} yet. `, `${out.join(" و")} لسه منشروش ${said.ar}. `) : undefined;
};

type Wanted = { actions?: NonNullable<Draft["actions"]>; by: "areas" | "months" | "products" | "reps"; next: string[]; subject: FinoText };

/** Rows of one subject, cut one way. `rows` holds every published month; all but "months" take the last one. */
function cut(ask: Ask, tool: Tools, rows: readonly AchievementRow[], { actions, by, next, subject }: Wanted): FinoAnswer {
  const base = { actions, href: ask.page("smon"), next, page: PAGE, subject, today: ask.today };
  const months = (own: readonly AchievementRow[]) => groups(own, (row) => row.period).map((of) => ({ ...tool.score(of), period: of[0].period, without: linesOf(rows) > 1 ? tool.data.unpublished(of[0].period) : [] }));
  const quarter = monthsOfQuarter(ask.when ?? "");
  const inQuarter = rows.filter((row) => quarter.includes(row.period));
  if (inQuarter.length) {
    const has = new Set(inQuarter.map((row) => row.period));
    return quarterAnswer({ ...base, missing: quarter.filter((month) => !has.has(month)), months: months(inQuarter), quarter: whenText(ask.when!, ask.today), total: tool.score(inQuarter) });
  }
  const chosen = ask.when && !quarter.length ? rows.filter((row) => row.period === ask.when) : [];
  // A period with nothing published in it is said to be so, and the last published month stands in for it.
  const note = !ask.when ? undefined : chosen.length ? missingLines(tool, rows, ask.when, ask.today) : notPublished(ask.when, ask.today);
  if (by === "months" && !ask.when) return monthsAnswer({ ...base, months: months(rows) });
  const now = chosen.length ? chosen : lastMonths(rows);
  const self = tool.data.reach === "self";
  const drawn = {
    areas: { lead: areaLead(now), parts: () => areaParts(tool, now), words: PART.areas },
    products: { lead: productLead(now), parts: () => productParts(tool, now, self ? "months" : "now"), words: PART.products },
    reps: { lead: [REP, AREA], parts: () => repParts(tool, now), words: PART.reps },
  }[by === "months" ? "products" : by];
  return partsAnswer({ ...base, lead: drawn.lead, months: monthsOf(tool, now), note, parts: drawn.parts(), total: tool.score([...now]), words: drawn.words });
}

/** What each level opens on, and the other ways to see it. */
const LEVEL: Record<ClosingKey["level"], { by: Wanted["by"]; next: string[]; views: ClosingView[] }> = {
  area: { by: "products", next: ["sarea", "sprod", "smon"], views: ["months"] },
  dist: { by: "reps", next: ["dist", "best", "smon"], views: ["products", "months"] },
  line: { by: "products", next: ["close", "sarea", "smon"], views: ["areas", "months"] },
  prod: { by: "areas", next: ["sprod", "sarea", "smon"], views: ["months"] },
  rep: { by: "products", next: ["sarea", "sprod", "smon"], views: ["months"] },
};

const isOf = ({ code, level, line }: ClosingKey) => {
  const person = canonicalHrIdKey(code);
  return (row: AchievementRow) =>
    level === "rep"
      ? canonicalHrIdKey(row.repHrId) === person && person !== null
      : level === "dist"
        ? canonicalHrIdKey(row.dmHrId) === person && person !== null
          : (!line || row.lineCode === line) && (level === "line" || (level === "prod" ? row.productCode : row.areaCode) === code);
};

/** One line, product, area, district or rep of the viewer's own reach; null when it is not in it. */
export async function answerClosing(ask: Ask, key: ClosingKey, more: NonNullable<Draft["actions"]> = []): Promise<FinoAnswer | null> {
  const tool = await tools(ask);
  const rows = tool.data.rows.filter(isOf(key));
  if (!rows.length) return null;
  const level = LEVEL[key.level];
  const word = key.level === "line" ? tool.lineName(key.line) : key.level === "prod" ? tool.data.productName(key.code) : key.level === "area" ? tool.data.areaName(rows.at(-1)!) ?? "" : null;
  const name = word === null ? tool.people.who(key.code).name : t(word, word);
  // A Product Manager reads an area or a rep in their own products only, and the answer says so.
  const subject = tool.data.ownProducts && key.level !== "prod" ? t(`Your products, ${name.en}`, `منتجاتك، ${name.ar}`) : name;
  // Somebody who sold before and not in the last published month: that is said, not shown as an older month.
  const last = new Set(lastMonths(tool.data.rows));
  const current = rows.filter((row) => last.has(row));
  if (key.view !== "months" && !ask.when && !current.length) return nothing(ask, t(`${subject.en}: nothing in the last published closing.`, `${subject.ar}: مفيش حاجة في آخر إقفال منشور.`));
  const views = (["now", ...level.views] as ClosingView[]).filter((view) => view !== key.view);
  return cut(ask, tool, key.view === "months" || ask.when ? rows : current, {
    actions: [...closingViews(key, views), ...more],
    by: key.view === "now" ? level.by : key.view,
    next: level.next,
    subject,
  });
}

const overall = (by: Wanted["by"], next: string[]): Source => ({
  answer: async (ask) => {
    const tool = await tools(ask);
    if (tool.data.reach === "none") return nothing(ask, t("I found no sales area in your name.", "ملقتش منطقة مبيعات باسمك."));
    if (!tool.data.rows.length) return nothing(ask);
    return cut(ask, tool, tool.data.rows, { by, next, subject: whole(ask, tool) });
  },
  may: mayReadClosings,
});

// ── the pharmacies ──────────────────────────────────────────────────────────────────────────────

const mayReadPharmacies = async (access: AccessContext) => (await import("@/lib/sales/portal-sos-dashboard")).canReadPharmacyActions(access.role) && canAccess(access, "sales", "read");

/** One list of the Source of Sales page, for one line of the viewer's own. */
export async function answerPharmacies(ask: Ask, list: PharmacyList, line: string | null = null): Promise<FinoAnswer> {
  const [{ loadPortalPharmacyActions }, { loadSalesReleaseKeys }] = await Promise.all([import("@/lib/sales/sos-pharmacy-actions-loader"), import("@/lib/sales/unpublished-sales-access")]);
  // The loader answers an unreadable publication list with "none published", so the list is asked on its own too.
  const [read] = await Promise.all([loadPortalPharmacyActions({ access: ask.access, requestedLine: line }), loadSalesReleaseKeys()]);
  const page = inPortal(ask.access) ? "Source of Sales" : "Pharmacies to Visit";
  const href = ask.page(list);
  const { actions } = read;
  if (!actions?.latestPeriod || !read.line) return noFigureAnswer({ body: WHEN_PUBLISHED, head: t("There is no published closing to compare.", "مفيش إقفال منشور أقارن بيه."), href, next: ["smon"], page });
  // A Product Manager's list is of their own products, and the answer says so.
  const goods = read.productCodes ? t(`your ${read.line} products`, `منتجاتك (${read.line})`) : t(read.line, read.line);
  const base = { goods, href, otherLines: read.availableLines.filter((other) => other !== read.line), page, period: actions.latestPeriod, today: ask.today };
  if (list === "dry") return dryBricksAnswer({ ...base, bricks: actions.untappedBricks.map((brick) => ({ area: brick.areaName || "—", name: brick.brickName })), closings: actions.priorPeriods.length + 1, count: actions.counts.untappedBricks });
  const { count, rows, value } = {
    buy: { count: actions.counts.activePharmacies, rows: actions.top, value: actions.latestTotals.pharmacies },
    less: { count: actions.counts.dropping, rows: actions.dropping, value: actions.valueAtStake.dropping },
    stopped: { count: actions.counts.stopped, rows: actions.stopped, value: actions.valueAtStake.stopped },
  }[list];
  return pharmaciesAnswer({
    ...base,
    behind: actions.priorPeriods.length,
    count,
    list,
    pharmacies: rows.map((row) => ({ area: row.areaName, before: row.priorAverage, lastBought: row.lastBoughtPeriod, name: row.name, now: row.latestValue, share: row.share })),
    value,
  });
}

const pharmacies = (list: PharmacyList): Source => ({ answer: (ask) => answerPharmacies(ask, list), may: mayReadPharmacies });

async function mayCountPharmacies(access: AccessContext): Promise<boolean> {
  if (!inPortal(access)) return isRole(access, COMPANY) && canAccess(access, "sales", access.role === "CEO" ? "read" : "import");
  const { canAccessPortalClosing } = await import("@/lib/sales/monthly-closing-portal");
  return canAccessPortalClosing(access) && access.role !== "Medical Rep" && canAccess(access, "sales", "read");
}

async function countPharmacies(ask: Ask): Promise<FinoAnswer> {
  const [{ loadAdminCustomerCount, loadPortalCustomerCount }, board, { loadSalesReleaseKeys }] = await Promise.all([
    import("@/lib/sales/customer-count-loader"),
    import("@/lib/sales/customer-count-dashboard"),
    import("@/lib/sales/unpublished-sales-access"),
  ]);
  const months = [...new Set([...(await loadSalesReleaseKeys())].map((key) => key.slice(key.indexOf("|") + 1)))].sort().slice(-2);
  const read = await (inPortal(ask.access) ? loadPortalCustomerCount : loadAdminCustomerCount)({ access: ask.access, months });
  const page = "Customer Count";
  if (!read.ok) {
    if (read.status === 404) return noFigureAnswer({ body: WHEN_PUBLISHED, head: NOT_PUBLISHED, href: ask.page("count"), next: ["smon"], page });
    throw new Error(read.message);
  }
  const { payload } = read;
  const total = board.summarize(payload, payload.facts);
  if (!total.latestMonth) return noFigureAnswer({ body: WHEN_PUBLISHED, head: NOT_PUBLISHED, href: ask.page("count"), next: ["smon"], page });
  const by = new Set(payload.facts.map((fact) => fact[board.F_LINE])).size > 1 ? "line" : isRole(ask.access, ["District Manager", "Regional Manager", "National Sales Manager"]) ? "rep" : "product";
  return pharmacyCountAnswer({
    by,
    gained: total.gained,
    href: ask.page("count"),
    lost: total.lost,
    months: { before: total.previousMonth, last: total.latestMonth },
    page,
    rows: board.breakdown(payload, payload.facts, by).map((row) => ({ before: total.previousMonth ? row.perMonth.at(-2) ?? null : null, name: row.label || "—", now: row.perMonth.at(-1) ?? 0 })),
    today: ask.today,
    total: { before: total.previous, now: total.latest },
  });
}

// ── the Training Manager ────────────────────────────────────────────────────────────────────────

async function belowTarget(ask: Ask): Promise<FinoAnswer> {
  const { loadRepProductAchievement } = await import("@/lib/sales/rep-product-achievement-server");
  const data = await loadRepProductAchievement();
  const month = Object.values(data.publishedMonths).flat().sort().at(-1);
  const at = data.columns.findIndex((column) => column.kind === "month" && column.months[0] === month);
  const page = "Rep Achievement";
  if (!month || at < 0) return noFigureAnswer({ body: WHEN_PUBLISHED, head: t("No closing of this semester is published yet.", "لسه مفيش إقفال منشور في السيمستر ده."), href: ask.page("rach"), next: ["needs"], page });
  const people = await loadPeople(ask.access);
  const graded = data.records.filter((record) => !record.left && record.overall[at]?.state === "graded");
  return belowTargetAnswer({
    all: graded.length,
    href: ask.page("rach"),
    month,
    page,
    reps: graded.flatMap((record) => {
      const share = record.overall[at].value ?? 0;
      if (share >= 1) return [];
      const [weakest] = record.products.flatMap((row) => (row.cells[at]?.state === "graded" ? [{ name: row.productName, share: row.cells[at].value ?? 0 }] : [])).sort((a, b) => a.share - b.share);
      return [{ line: record.lineName, name: people.named(record.name) ?? t(record.name, record.name), share, weakest: weakest ?? null }];
    }),
    today: ask.today,
  });
}

/** «تحقيقي نوفمبر»: a rep's own area in one month or one quarter. Without a period the page's own month answers (`tar`). */
export const answerOwnTarget = (ask: Ask): Promise<FinoAnswer> => overall("products", ["smon", "inc", "stopped", "stock"]).answer(ask);

/** Names, the same for everybody, and read again every ten minutes. */
let productNames: { at: number; value: Array<{ code: string; name: string }> } | null = null;
/** The products of the three tracked lines by name, for whoever reads sales: what a person types is a name, never a code. */
export async function productsToAsk(now = Date.now()): Promise<Array<{ code: string; name: string }>> {
  if (productNames && now - productNames.at < 10 * 60_000) return productNames.value;
  const { loadTargetableProducts, SALES_LINES } = await import("@/lib/sales/monthly-targets");
  const lines = await Promise.all(SALES_LINES.map((line) => loadTargetableProducts(line.code, null)));
  const value = lines.flat().map((row) => ({ code: row.productCode, name: row.productName })).filter((row) => row.name !== row.code);
  productNames = { at: now, value };
  return value;
}

/** Somebody asked for a product that is not in their own published sales. */
export const notInYourSales = (ask: Ask): FinoAnswer => nothing(ask, t("This product is not in your own published sales.", "المنتج ده مش في مبيعاتك المنشورة."));

export const CLOSING_SOURCES: Record<FinoClosingQuestionId, Source> = {
  buy: pharmacies("buy"),
  count: { answer: countPharmacies, may: mayCountPharmacies },
  dry: pharmacies("dry"),
  less: pharmacies("less"),
  rach: { answer: belowTarget, may: (access) => canAccess(access, "rep_product_achievement", "read") },
  sarea: overall("areas", ["sprod", "smon", "stopped"]),
  smon: overall("months", ["sprod", "tar", "buy", "stopped"]),
  sprod: overall("products", ["sarea", "smon", "less"]),
  stopped: pharmacies("stopped"),
};
