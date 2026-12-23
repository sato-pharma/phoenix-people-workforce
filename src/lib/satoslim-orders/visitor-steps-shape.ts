import { trafficSourceOf } from "./normalize";
import { calendarDayOf, cairoToday, formatCount, shiftDay } from "./summary-shape";

/**
 * WHERE THE SHOP'S VISITORS LEAVE BEFORE ORDERING (owner, 23 Dec 2026) — the rules: what Google Analytics is asked,
 * how its answer is read, and every word the dashboard says. Pure: no key, no network.
 *
 * Google counts VISITORS (browsers), not names: nothing here can say who a visitor was.
 */

/** The Google Analytics property "Satoslim shop" (account "Satoslim"). An address, not a secret. */
export const SATOSLIM_GA_PROPERTY = "571376733";
/** The tag went live on the shop on 23 Dec 2026 at 00:59 Cairo; Google holds nothing from before it. */
export const VISITOR_STEPS_SINCE = "2026-12-23";
/** What Claude's own check visits carry in their address, so they are never counted as buyers. */
export const VISITOR_CHECK_SOURCE = "phoenix_check";
/** Past this many days the table goes by month. */
export const VISITOR_DAYS_LISTED = 31;

/** From this many store orders, Google holding under half of them is said out loud. */
const ORDERS_TO_COMPARE = 5;

/** The four steps, in the order a buyer takes them, by the names the shop's own page sends. */
export const VISITOR_STEPS = [
  { event: "page_view", label: "Visitors", reached: "opened the shop" },
  { event: "view_item", label: "Saw the product", reached: "saw the product" },
  { event: "begin_checkout", label: "Started the order form", reached: "started the order form" },
  { event: "purchase", label: "Placed the order", reached: "placed the order" },
] as const;

/** Visitors at each step, in VISITOR_STEPS' order. */
export type StepCounts = [number, number, number, number];
/** Visitors by the campaign word or number on the ad's link; null = nothing on the link. The biggest first. */
export type VisitorCampaign = { tag: string | null; counts: StepCounts };
export type VisitorSteps = {
  total: StepCounts;
  /** "2026-12-23", or "2026-12" when `by` is month. Newest first; a day Google gave nothing for is absent. */
  spans: Array<{ span: string; counts: StepCounts }>;
  /** The biggest first. */
  sources: Array<{ source: string; counts: StepCounts }>;
  /** Finished days only (finishedWindow). Null when the period holds none yet. */
  campaigns: VisitorCampaign[] | null;
};

/** The part of a period Google can answer for, or null when all of it is before the counting began. */
export function visitorWindow(from: string, to: string): { from: string; to: string; by: "day" | "month" } | null {
  if (to < VISITOR_STEPS_SINCE) return null;
  const start = from < VISITOR_STEPS_SINCE ? VISITOR_STEPS_SINCE : from;
  return { from: start, to, by: shiftDay(start, VISITOR_DAYS_LISTED - 1) < to ? "month" : "day" };
}

/**
 * The finished days of a period, or null when it holds none. Google takes up to two days to finish a day, while Meta's
 * spend is there within the hour: a day still growing would make every campaign look dear for its visitors.
 */
export function finishedWindow(window: { from: string; to: string }, today: string): { from: string; to: string } | null {
  const last = shiftDay(today, -2);
  const to = window.to < last ? window.to : last;
  return to < window.from ? null : { from: window.from, to };
}

/**
 * One request: the whole period, by day or month, by source, and by campaign when the period holds a finished day. The
 * period is asked for by itself because a visitor who came on two days is ONE visitor of the period: the days can never
 * be added up to it.
 */
export function visitorStepsRequest(window: { from: string; to: string; by: "day" | "month" }, finished: { from: string; to: string } | null) {
  const report = (dimensions: string[], days: { from: string; to: string } = window) => ({
    dateRanges: [{ startDate: days.from, endDate: days.to }],
    dimensions: [...dimensions, "eventName"].map((name) => ({ name })),
    metrics: [{ name: "totalUsers" }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          { filter: { fieldName: "eventName", inListFilter: { values: VISITOR_STEPS.map((step) => step.event) } } },
          { notExpression: { filter: { fieldName: "sessionSource", stringFilter: { matchType: "EXACT", value: VISITOR_CHECK_SOURCE } } } },
        ],
      },
    },
    limit: "10000",
  });
  return { requests: [report([]), report([window.by === "month" ? "yearMonth" : "date"]), report(["sessionSource"]), ...(finished ? [report(["sessionCampaignName"], finished)] : [])] };
}

/** Google's name for where a visit came from, in the dashboard's own words. */
export function visitorSourceName(source: string): string {
  if (/^\(direct\)$/i.test(source)) return "Direct";
  if (source === "" || /^\((not set|data not available)\)$/i.test(source)) return "Not known yet";
  return trafficSourceOf(source, null);
}

type GaRow = { dimensionValues?: Array<{ value?: string }>; metricValues?: Array<{ value?: string }> };

/** A campaign as the ad's link carries it. Google writes "(not set)", "(direct)" or "(organic)" when the link carries none. */
export function visitorCampaignTag(name: string): string | null {
  const tag = name.trim();
  return tag === "" || /^\(.*\)$/.test(tag) ? null : tag;
}

/** Google's reports, read strictly: anything unexpected throws, so a broken answer is never a small number. */
export function parseVisitorSteps(body: unknown, withCampaigns: boolean): VisitorSteps {
  const reports = (body as { reports?: Array<{ rows?: GaRow[]; metricHeaders?: unknown[] }> } | null)?.reports;
  if (!Array.isArray(reports) || reports.length !== (withCampaigns ? 4 : 3)) throw new Error("Google's answer did not hold every report asked for");
  const read = (index: number, keyOf: (dimension: string) => string) => {
    const report = reports[index];
    if (!Array.isArray(report.metricHeaders)) throw new Error("Google's answer had a report without its headings");
    const groups = new Map<string, StepCounts>();
    for (const row of report.rows ?? []) {
      const names = (row.dimensionValues ?? []).map((dimension) => dimension.value ?? "");
      const step = VISITOR_STEPS.findIndex((candidate) => candidate.event === names.at(-1));
      const text = row.metricValues?.[0]?.value ?? "";
      if (step < 0 || !/^\d+$/.test(text)) throw new Error("Google's answer held a row Phoenix does not know");
      const key = keyOf(names.length > 1 ? names[0] : "");
      const counts = groups.get(key) ?? ([0, 0, 0, 0] as StepCounts);
      counts[step] += Number(text);
      groups.set(key, counts);
    }
    return groups;
  };
  const spanOf = (digits: string) => {
    const span = digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}` : `${digits.slice(0, 4)}-${digits.slice(4)}`;
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(span) || (digits.length === 8 && !calendarDayOf(span))) throw new Error("Google's answer held a day Phoenix cannot read");
    return span;
  };
  return {
    total: read(0, () => "").get("") ?? [0, 0, 0, 0],
    spans: [...read(1, spanOf)].map(([span, counts]) => ({ span, counts })).sort((a, b) => (a.span < b.span ? 1 : -1)),
    sources: [...read(2, visitorSourceName)].map(([source, counts]) => ({ source, counts })).sort((a, b) => b.counts[0] - a.counts[0] || a.source.localeCompare(b.source)),
    campaigns: withCampaigns ? [...read(3, (name) => visitorCampaignTag(name) ?? "")].map(([tag, counts]) => ({ tag: tag || null, counts })).sort((a, b) => b.counts[0] - a.counts[0]) : null,
  };
}

export type VisitorStepsRead =
  | { state: "read"; steps: VisitorSteps }
  | { state: "not_connected" }
  | { state: "failed"; reason: string };

export type VisitorStepsView = {
  notices: Array<{ tone: "danger" | "warning" | "neutral"; text: string }>;
  cards: Array<{ label: string; value: string; description: string }>;
  /** Where most of them leave, in one sentence. Null when nothing can be said yet. */
  verdict: string | null;
  /** Source or day · Visitors · Saw the product · Started the form · Placed the order · Orders per 100 visitors */
  sources: string[][];
  spans: { by: "day" | "month"; rows: string[][] };
};

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
export const spanLabel = (span: string) => (span.length === 7 ? MONTH.format(new Date(`${span}-15T12:00:00Z`)) : DAY.format(new Date(`${span}T12:00:00Z`)));

/** A share said the way a person says it: a small one keeps a decimal, so 4 in 1,000 is never "0%". */
export function shareLabel(part: number, whole: number): string {
  const share = (part / whole) * 100;
  return `${share > 0 && share < 10 ? share.toFixed(1).replace(/\.0$/, "") : Math.round(share)}%`;
}

export const countCell = (count: number) => (count === 0 ? "None" : formatCount(count));
export const stepCells = (counts: StepCounts) => [...counts.map(countCell), counts[0] === 0 ? "Not known" : counts[3] === 0 ? "None" : ((counts[3] / counts[0]) * 100).toFixed(1)];

/** The step that loses the most visitors. A later step above an earlier one (a visit begun on an earlier day) loses nobody. */
export function biggestLeak(total: StepCounts): { step: number; lost: number } | null {
  let worst: { step: number; lost: number } | null = null;
  for (let step = 0; step < total.length - 1; step += 1) {
    const lost = total[step] - total[step + 1];
    if (lost > 0 && (worst === null || lost > worst.lost)) worst = { step, lost };
  }
  return worst;
}

export function visitorStepsView(input: {
  read: VisitorStepsRead | null;
  from: string;
  to: string;
  /** The store's live orders by Cairo day; null when they could not be read. */
  orderDays: ReadonlyArray<{ day: string; orders: number }> | null;
  now: Date;
}): VisitorStepsView {
  const { read, from, to, orderDays, now } = input;
  const window = visitorWindow(from, to);
  const since = spanLabel(VISITOR_STEPS_SINCE);
  const nothing = { cards: [], verdict: null, sources: [], spans: { by: window?.by ?? ("day" as const), rows: [] } };
  if (!window) return { ...nothing, notices: [{ tone: "neutral", text: `Visitors have been counted since ${since}, so there are no figures for these days.` }] };
  if (!read || read.state === "not_connected") return { ...nothing, notices: [{ tone: "warning", text: "Not connected: this server has no key for Google Analytics, so the visitors are unread, not zero." }] };
  if (read.state === "failed") return { ...nothing, notices: [{ tone: "danger", text: `The shop's visitors could not be read just now: ${read.reason}. They are unread, not zero.` }] };

  const { total, spans, sources } = read.steps;
  if (total.every((count) => count === 0)) {
    return { ...nothing, notices: [{ tone: "neutral", text: `Google has no figures ready for these days yet. It takes up to two days to prepare them, and counting began on ${since}.` }] };
  }

  const notices: VisitorStepsView["notices"] = [];
  if (from < window.from) notices.push({ tone: "neutral", text: `These figures begin on ${since}, when the counting began.` });
  if (window.to >= shiftDay(cairoToday(now), -1)) {
    notices.push({ tone: "neutral", text: "Google takes up to two days to finish a day, so the newest days are still growing." });
  }

  const storeOrders = orderDays?.filter((row) => row.day >= window.from && row.day <= window.to).reduce((sum, row) => sum + row.orders, 0) ?? null;
  if (storeOrders !== null && storeOrders >= ORDERS_TO_COMPARE && total[3] * 2 < storeOrders) {
    notices.push({ tone: "warning", text: `Google has been told of ${total[3] === 0 ? "none" : `only ${formatCount(total[3])}`} of the store's ${formatCount(storeOrders)} live orders so far, so the last step looks worse here than it is.` });
  }
  const cards = VISITOR_STEPS.map((step, index) => {
    const share = index === 0 ? "Different people who opened the shop" : total[0] > 0 ? `${shareLabel(total[index], total[0])} of the visitors` : "";
    const store = index === 3 && storeOrders !== null ? `. The store holds ${storeOrders === 0 ? "no live orders" : storeOrders === 1 ? "1 live order" : `${formatCount(storeOrders)} live orders`} for these days` : "";
    return { label: step.label, value: countCell(total[index]), description: `${share}${store}` };
  });

  const leak = biggestLeak(total);
  const verdict = leak
    ? `Most leave after they ${VISITOR_STEPS[leak.step].reached}: ${formatCount(leak.lost)} of ${formatCount(total[leak.step])} (${shareLabel(leak.lost, total[leak.step])}) never ${["saw the product", "started the order form", "placed the order"][leak.step]}.`
    : null;

  return {
    notices,
    cards,
    verdict,
    sources: sources.map((row) => [row.source, ...stepCells(row.counts)]),
    spans: { by: window.by, rows: spans.map((row) => [spanLabel(row.span), ...stepCells(row.counts)]) },
  };
}
