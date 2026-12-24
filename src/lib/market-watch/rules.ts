// Market Watch — what the screen says and which rows it shows. Pure: "today" is handed in.

import { addDaysToDateOnly, todayInCairo } from "@/lib/date-only";
import { utcDate } from "@/lib/format/cairo-datetime";

import { foldText, newsMentions, noticeMentions } from "./names";
import { groupStories } from "./news-topics";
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
  return kind === "fake" ? "Fake packs" : "Alert";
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

export type NoticeRow = StoredNotice & { mentions: Mention[]; fresh: boolean };
export type NewsRow = { url: string; title: string; language: string; source: string; day: string; topic: NewsTopic; mentions: Mention[]; alsoIn: { url: string; source: string }[] };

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

export const VIEWS = ["news", "notices", "names"] as const;

export type MarketFilters = {
  view: (typeof VIEWS)[number];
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

export function readFilters(params: Params, years: readonly number[], weeks: readonly string[], todayIso: string): MarketFilters {
  const about = one(params, "about");
  const kind = one(params, "kind");
  const year = Number(one(params, "year"));
  const week = one(params, "week");
  return {
    about: about === "ours" || about === "competitor" || about === "named" ? about : "all",
    kind: kind === "recall" || kind === "fake" || kind === "alert" ? kind : "all",
    page: Math.max(1, Math.floor(Number(one(params, "page"))) || 1),
    search: one(params, "q").slice(0, 80),
    view: VIEWS.find((view) => view === one(params, "view")) ?? "news",
    week: weeks.includes(week) ? week : (weeks[0] ?? weekStart(todayIso)),
    year: years.includes(year) ? year : (years[0] ?? Number(todayIso.slice(0, 4))),
  };
}

export function filterQuery(filters: MarketFilters, change: Partial<MarketFilters>): string {
  const next = { ...filters, page: 1, ...change };
  const query = new URLSearchParams({ view: next.view });
  if (next.view === "news") query.set("week", next.week);
  if (next.view === "notices") {
    query.set("year", String(next.year));
    if (next.about !== "all") query.set("about", next.about);
    if (next.kind !== "all") query.set("kind", next.kind);
    if (next.search) query.set("q", next.search);
    if (next.page > 1) query.set("page", String(next.page));
  }
  return query.toString();
}

export function withMentions(notices: readonly StoredNotice[], products: readonly WatchedProduct[], todayIso: string): NoticeRow[] {
  const since = addDays(todayIso, -FRESH_DAYS);
  return notices.map((notice) => ({ ...notice, fresh: notice.publishedOn !== null && notice.publishedOn >= since, mentions: noticeMentions(notice, products) }));
}

export type NoticeBoard = { rows: NoticeRow[]; total: number; page: number; pages: number; figures: { recalls: number; fakes: number; ours: number; competitors: number } };

export function buildNoticeBoard(all: readonly NoticeRow[], filters: MarketFilters): NoticeBoard {
  const ofYear = all.filter((notice) => notice.year === filters.year);
  const about = (kind: Mention["kind"]) => (notice: NoticeRow) => notice.mentions.some((mention) => mention.kind === kind);
  const words = foldText(filters.search).split(" ").filter(Boolean);
  const shown = ofYear
    .filter((notice) => filters.kind === "all" || notice.kind === filters.kind)
    .filter((notice) => filters.about === "all" || (filters.about === "named" ? notice.mentions.length > 0 : about(filters.about)(notice)))
    .filter((notice) => {
      const text = foldText([notice.product, notice.maker, notice.batches, notice.reason, notice.number].filter(Boolean).join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((left, right) => right.number - left.number);
  const pages = Math.max(1, Math.ceil(shown.length / NOTICES_PER_PAGE));
  const page = Math.min(filters.page, pages);
  return {
    figures: {
      competitors: ofYear.filter(about("competitor")).length,
      fakes: ofYear.filter((notice) => notice.kind === "fake").length,
      ours: ofYear.filter(about("ours")).length,
      recalls: ofYear.filter((notice) => notice.kind === "recall").length,
    },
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

/** One week's stories by subject, prices first; inside a subject, what names a product comes first, then the latest. */
export function weekStories(news: readonly StoredNews[], week: string, products: readonly WatchedProduct[]): NewsRow[] {
  const ofWeek = news.filter((item) => weekStart(newsDay(item)) === week);
  return groupStories(ofWeek)
    .map(({ alsoIn, news: item }) => {
      const sources = new Map(alsoIn.filter((other) => other.source !== item.source).map((other) => [other.source, { source: other.source, url: other.url }]));
      return { alsoIn: [...sources.values()], day: newsDay(item), language: item.language, mentions: newsMentions(item, products), source: item.source, title: item.title, topic: item.topic, url: item.url };
    })
    .sort(
      (left, right) =>
        NEWS_TOPICS.indexOf(left.topic) - NEWS_TOPICS.indexOf(right.topic) || Number(right.mentions.length > 0) - Number(left.mentions.length > 0) || right.day.localeCompare(left.day),
    );
}
