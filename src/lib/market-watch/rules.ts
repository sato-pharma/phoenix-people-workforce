// Market Watch — what the screen says and which rows it shows. Pure: "today" is handed in.

import { addDaysToDateOnly, todayInCairo } from "@/lib/date-only";
import { utcDate } from "@/lib/format/cairo-datetime";
import { runSteps } from "@/lib/platform/yield-to-event-loop";

import { wholeSummary } from "./article";
import { foldText } from "./fold";
import { newsMentions, noticeMentions } from "./names";
import { soundsLike } from "./spelling";
import { groupStories, newsTopic } from "./news-topics";
import { NEWS_TOPICS, type Mention, type NewsTopic, type NoticeKind, type StoredNews, type StoredNotice, type WatchedProduct } from "./types";

export const NOTICES_PER_PAGE = 20;
/** How long a notice counts as news. The bell's own key makes it once; this keeps last year's from ringing. */
export const FRESH_DAYS = 14;

export const TOPIC_LABELS: Record<NewsTopic, string> = {
  competitor: "Companies and market",
  price: "Prices",
  recall: "Recalls and bans",
  shortage: "Shortages and supply",
};

export function kindLabel(kind: NoticeKind): string {
  if (kind === "recall") return "Recall";
  return kind === "fake" ? "Fake packs" : "Warning letter";
}

/** The Authority's three classes, in words. */
export function classMeaning(recallClass: StoredNotice["recallClass"]): string | null {
  if (recallClass === "I") return "Class I, the most serious";
  if (recallClass === "II") return "Class II";
  return recallClass === "III" ? "Class III, the least serious" : null;
}

/**
 * Is the file's date the notice's own? The Authority moved its older letters in September 2025, so a June letter's file
 * says September. A letter goes up in the month it prints or the one after; any other day is not shown.
 */
export function isOwnDay(day: string | null, month: string | null): boolean {
  if (day === null || month === null) return day !== null;
  return day >= `${month}-01` && day < addDays(`${month}-01`, 62);
}

/** "23 Dec 2026", or "Jun 2025" from the letter where the file's date is not its own. */
export function noticeDate(notice: Pick<StoredNotice, "publishedOn" | "issuedMonth">): string {
  if (notice.publishedOn) return utcDate(notice.publishedOn);
  return notice.issuedMonth ? utcDate(`${notice.issuedMonth}-01`).replace(/^\S+ /, "") : "Date not given";
}

/** The day to sort by: the letter's own, else the first of the month it prints, else the start of its year. */
export function noticeDay(notice: Pick<StoredNotice, "publishedOn" | "issuedMonth" | "year">): string {
  return notice.publishedOn ?? (notice.issuedMonth ? `${notice.issuedMonth}-01` : `${notice.year}-01-01`);
}

export type NoticeRow = StoredNotice & { mentions: Mention[]; fresh: boolean };
/** `summary`: the paper's own few lines, whole sentences only. */
export type NewsRow = { url: string; title: string; summary: string | null; language: string; source: string; day: string; topic: NewsTopic; mentions: Mention[]; alsoIn: { url: string; source: string }[] };

export function addDays(day: string, days: number): string {
  return addDaysToDateOnly(day, days)!;
}

/** The Sunday that begins this day's week. */
export function weekStart(day: string): string {
  return addDays(day, -new Date(`${day}T00:00:00Z`).getUTCDay());
}

/** "20 Dec 2026 to 26 Dec 2026" */
export function weekLabel(start: string): string {
  return `${utcDate(start)} to ${utcDate(addDays(start, 6))}`;
}

/** feed: product by product. market: the stories that name no product of ours. */
export const VIEWS = ["feed", "prices", "market", "notices", "names"] as const;
/** How far back the first page looks. A year, because a product has a handful of items in one. */
export const PERIODS = [7, 30, 90, 365] as const;
const DEFAULT_PERIOD = 365;

export type MarketFilters = {
  view: (typeof VIEWS)[number];
  /** A watch id, or "all" the products this person sees. */
  product: string;
  topic: "all" | "price" | "launch" | "recall" | "shortage" | "safety" | "market";
  days: number;
  about: "all" | "ours" | "competitor" | "named";
  kind: "all" | NoticeKind;
  year: number;
  search: string;
  page: number;
  /** The Sunday of the week whose news is shown. */
  week: string;
};

type Params = Record<string, string | string[] | undefined>;

function one(params: Params, key: string): string {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export type FilterChoices = {
  years: readonly number[];
  weeks: readonly string[];
  /** The products this person sees. */
  products: readonly { watchId: string | null }[];
  /** True for somebody who answers for some products only: a notice about no product of theirs is never listed. */
  ownOnly: boolean;
};

export function readFilters(params: Params, { ownOnly, products, weeks, years }: FilterChoices, todayIso: string): MarketFilters {
  const about = one(params, "about");
  const kind = one(params, "kind");
  const topic = one(params, "topic");
  const year = Number(one(params, "year"));
  const week = one(params, "week");
  const product = one(params, "product");
  // "news" is what the bell's links said before 27 Dec 2026.
  const asked = one(params, "view") === "news" ? "market" : one(params, "view");
  const view = VIEWS.find((item) => item === asked) ?? "feed";
  return {
    about: about === "ours" || about === "competitor" || (about === "all" && !ownOnly) ? about : "named",
    days: PERIODS.find((days) => String(days) === one(params, "days")) ?? DEFAULT_PERIOD,
    kind: kind === "recall" || kind === "fake" || kind === "alert" ? kind : "all",
    page: Math.max(1, Math.floor(Number(one(params, "page"))) || 1),
    product: products.some((item) => item.watchId !== null && item.watchId === product) ? product : "all",
    search: one(params, "q").slice(0, 80),
    topic: topic === "price" || topic === "launch" || topic === "recall" || topic === "shortage" || topic === "safety" || topic === "market" ? topic : "all",
    // The whole market names no product, so nobody who answers for some products only is shown it.
    view: ownOnly && view === "market" ? "feed" : view,
    week: weeks.includes(week) ? week : (weeks[0] ?? weekStart(todayIso)),
    year: years.includes(year) ? year : (years[0] ?? Number(todayIso.slice(0, 4))),
  };
}

export function filterQuery(filters: MarketFilters, change: Partial<MarketFilters>): string {
  const next = { ...filters, page: 1, ...change };
  const query = new URLSearchParams({ view: next.view });
  if (next.view !== "market" && next.product !== "all") query.set("product", next.product);
  if (next.view === "feed") {
    if (next.topic !== "all") query.set("topic", next.topic);
    if (next.days !== DEFAULT_PERIOD) query.set("days", String(next.days));
    if (next.page > 1) query.set("page", String(next.page));
  }
  if (next.view === "market") query.set("week", next.week);
  if (next.view === "notices") {
    query.set("year", String(next.year));
    if (next.about !== "named") query.set("about", next.about);
    if (next.kind !== "all") query.set("kind", next.kind);
    if (next.search) query.set("q", next.search);
    if (next.page > 1) query.set("page", String(next.page));
  }
  return query.toString();
}

export function withMentions(notices: readonly StoredNotice[], products: readonly WatchedProduct[], todayIso: string): NoticeRow[] {
  return runSteps(withMentionsSteps(notices, products, todayIso));
}

/** The same, with a place to pause before each notice. */
export function* withMentionsSteps(notices: readonly StoredNotice[], products: readonly WatchedProduct[], todayIso: string): Generator<void, NoticeRow[]> {
  const since = addDays(todayIso, -FRESH_DAYS);
  const rows: NoticeRow[] = [];
  for (const notice of notices) {
    yield;
    rows.push({ ...notice, fresh: notice.publishedOn !== null && notice.publishedOn >= since, mentions: noticeMentions(notice, products) });
  }
  return rows;
}

export type NoticeBoard = { rows: NoticeRow[]; total: number; page: number; pages: number };

export function buildNoticeBoard(all: readonly NoticeRow[], filters: MarketFilters): NoticeBoard {
  const about = (kind: Mention["kind"]) => (notice: NoticeRow) => notice.mentions.some((mention) => mention.kind === kind);
  const words = foldText(filters.search).split(" ").filter(Boolean);
  const text = (notice: NoticeRow) => foldText([notice.product, notice.maker, notice.batches, notice.reason, notice.number].filter(Boolean).join(" "));
  const chosen = all
    .filter((notice) => notice.year === filters.year)
    // A warning letter is about fake packs too, so the two are one choice.
    .filter((notice) => filters.kind === "all" || (filters.kind === "recall") === (notice.kind === "recall"))
    .filter((notice) => filters.about === "all" || (filters.about === "named" ? notice.mentions.length > 0 : about(filters.about)(notice)))
    .map((notice) => ({ notice, text: text(notice) }));
  const written = chosen.filter((entry) => words.every((word) => entry.text.includes(word)));
  // Nothing as typed: the name is read by its sound, and a product of ours finds its competitors' notices too.
  const found = written.length > 0 || words.length === 0 ? written : chosen.filter((entry) => entry.notice.mentions.some((mention) => soundsLike(filters.search, mention.productName)) || entry.text.split(" ").some((word) => soundsLike(filters.search, word)));
  const shown = found
    .map((entry) => entry.notice)
    .sort((left, right) => noticeDay(right).localeCompare(noticeDay(left)) || right.number - left.number);
  const pages = Math.max(1, Math.ceil(shown.length / NOTICES_PER_PAGE));
  const page = Math.min(filters.page, pages);
  return {
    page,
    pages,
    rows: shown.slice((page - 1) * NOTICES_PER_PAGE, page * NOTICES_PER_PAGE),
    total: shown.length,
  };
}

export function newsDay(news: Pick<StoredNews, "publishedAt">): string {
  return todayInCairo(new Date(news.publishedAt));
}

/** The weeks that hold news, the latest first. */
export function weeksWithNews(news: readonly Pick<StoredNews, "publishedAt">[]): string[] {
  return [...new Set(news.map((item) => weekStart(newsDay(item))))].sort().reverse();
}

/**
 * One week's stories by subject, prices first; inside a subject the story most papers carried comes first, then the
 * latest. Each is sorted by its own words again here, so a stricter word list clears the old rows too.
 */
export function weekStories(news: readonly StoredNews[], week: string, products: readonly WatchedProduct[]): NewsRow[] {
  return runSteps(weekStoriesSteps(news, week, products));
}

/** The same, with a place to pause before each headline. */
export function* weekStoriesSteps(news: readonly StoredNews[], week: string, products: readonly WatchedProduct[]): Generator<void, NewsRow[]> {
  const ofWeek: Array<StoredNews & { topic: NewsTopic }> = [];
  for (const item of news) {
    yield;
    if (weekStart(newsDay(item)) !== week) continue;
    const topic = newsTopic(item, newsMentions(item, products).length > 0);
    if (topic) ofWeek.push({ ...item, topic });
  }
  const rows: NewsRow[] = [];
  for (const { alsoIn, news: item } of groupStories(ofWeek)) {
    yield;
    const sources = new Map(alsoIn.filter((other) => other.source !== item.source).map((other) => [other.source, { source: other.source, url: other.url }]));
    rows.push({ alsoIn: [...sources.values()], day: newsDay(item), language: item.language, mentions: newsMentions(item, products), source: item.source, summary: wholeSummary(item.about, item.title), title: item.title, topic: item.topic, url: item.url });
  }
  return rows
    .sort((left, right) => NEWS_TOPICS.indexOf(left.topic) - NEWS_TOPICS.indexOf(right.topic) || right.alsoIn.length - left.alsoIn.length || right.day.localeCompare(left.day));
}
