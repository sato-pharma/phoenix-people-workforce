// Market Watch — everything found, product by product, each item saying in one line what it is about. Pure.
//
// Owner, 2026-12-27: "I do not know which product this is about", and "put the product's name beside the news, and a
// short summary: I am going in to read this". So nothing here is shown without the product it touches, why, and the fact
// itself: the price from and to, the batch, the shortage. What names no product of ours is on its own page.

import { utcDate } from "@/lib/format/cairo-datetime";

import { bestSentence, priceMoves, type PriceMove } from "./article";
import { foldText } from "./fold";
import { newsMentions, noticeMentions, priceMentions, reportMentions } from "./names";
import { packUrl } from "./price-site";
import { addDays, newsDay, noticeDate, noticeDay } from "./rules";
import type { Mention, NewsTopic, PriceChange, StoredNews, StoredNotice, StoredPrice, StoredReport, WatchedProduct } from "./types";

export const FEED_TOPICS = ["price", "recall", "shortage", "safety", "market"] as const;
export type FeedTopic = (typeof FEED_TOPICS)[number];

export const FEED_TOPIC_LABELS: Record<FeedTopic, string> = {
  market: "Company news",
  price: "Prices",
  recall: "Recalls and fake packs",
  safety: "Safety warnings",
  shortage: "Shortages",
};

/** An item is marked New for this many days. */
export const NEW_DAYS = 14;
/** Papers tell one event for about a week: for one product and one subject that is one item. */
const SAME_EVENT_DAYS = 7;

export type FeedItem = {
  id: string;
  topic: FeedTopic;
  productName: string;
  ours: boolean;
  /** What this is, in one English line. */
  headline: string;
  /** The reason, the batch, or the paper's own sentence. */
  detail: string | null;
  /** Why it is under this product. */
  why: string;
  day: string;
  /** "24 Dec 2026", or "Jun 2025" where the source gives a month only. */
  dayLabel: string;
  isNew: boolean;
  source: string;
  url: string;
  alsoIn: { url: string; source: string }[];
};

export type ProductFeed = { watchId: string | null; productName: string; ingredients: string[]; items: FeedItem[] };

export type FeedSources = {
  news: readonly StoredNews[];
  notices: readonly StoredNotice[];
  reports: readonly StoredReport[];
  packs: readonly StoredPrice[];
  changes: readonly PriceChange[];
};

const EGP = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function egp(value: number): string {
  return `${EGP.format(value)} EGP`;
}

/** "price cut from 54 to 27 EGP (50% lower)" */
export function priceMoveText({ from, to }: Pick<PriceMove, "from" | "to">): string {
  const share = Math.round((Math.abs(to - from) / from) * 100);
  const size = share === 0 ? "" : ` (${share}% ${to < from ? "lower" : "higher"})`;
  return `price ${to < from ? "cut" : "up"} from ${EGP.format(from)} to ${egp(to)}${size}`;
}

const NEWS_FEED_TOPIC: Record<NewsTopic, FeedTopic> = { competitor: "market", price: "price", recall: "recall", shortage: "shortage" };
const STORY_ABOUT: Record<FeedTopic, string> = {
  market: "the medicine market",
  price: "medicine prices",
  recall: "recalls and fake packs",
  safety: "medicine safety",
  shortage: "medicine shortages",
};

function whyText(mention: Mention): string {
  if (mention.kind === "ours") return "Our product";
  // The product's own name stands right above this line.
  return mention.ingredient ? `Same ingredient: ${mention.ingredient}` : `Competitor: ${mention.name}`;
}

type Made = Omit<FeedItem, "productName" | "ours" | "why" | "isNew">;

function item(mention: Mention, made: Made, todayIso: string): FeedItem {
  return { ...made, isNew: made.day > addDays(todayIso, -NEW_DAYS), ours: mention.kind === "ours", productName: mention.productName, why: whyText(mention) };
}

function sentence(text: string | null | undefined, label = ""): string {
  return text ? `${label}${text.replace(/[.\s]+$/, "")}.` : "";
}

function joined(...parts: string[]): string | null {
  return parts.filter(Boolean).join(" ") || null;
}

function noticeMade(notice: StoredNotice): Made {
  const recall = notice.kind === "recall";
  return {
    alsoIn: [],
    day: noticeDay(notice),
    dayLabel: noticeDate(notice),
    detail: joined(sentence(notice.reason), sentence(notice.batches, notice.batches?.includes(",") ? "Batches " : "Batch "), sentence(notice.expiry, "Expiry ")),
    headline: `${recall ? "Recall of" : "Fake packs of"} ${notice.product}`,
    id: `notice:${notice.id}`,
    source: `Egyptian Drug Authority, ${notice.kind === "alert" ? "warning letter" : "notice"} ${notice.number} of ${notice.year}`,
    topic: "recall",
    url: notice.letterUrl,
  };
}

const REPORT_SOURCE: Record<StoredReport["source"], { place: string; name: string }> = {
  ema: { name: "European Medicines Agency", place: "Europe" },
  fda: { name: "U.S. Food and Drug Administration", place: "United States" },
  mhra: { name: "UK medicines regulator, MHRA", place: "United Kingdom" },
};

function reportMade(report: StoredReport): Made {
  const { name, place } = REPORT_SOURCE[report.source];
  return {
    alsoIn: [],
    day: report.happenedOn,
    dayLabel: utcDate(report.happenedOn),
    detail: joined(sentence(report.detail), sentence(report.maker, "By ")),
    headline: report.source === "fda" ? `Recalled in the ${place}: ${report.title}` : `${place}: ${report.title}`,
    id: `report:${report.id}`,
    source: name,
    topic: report.kind,
    url: report.url,
  };
}

/** The names that lead to this product, for reading an article's own sentences. */
function namesOf(product: WatchedProduct, mention: Mention): string[] {
  return mention.kind === "ours" ? product.ownNames : [...product.competitorNames, ...product.sameIngredient.map((other) => other.name), ...product.ingredients];
}

type NewsMade = { made: Made; moves: number };

function newsMade(news: StoredNews, mention: Mention, product: WatchedProduct): NewsMade {
  const names = namesOf(product, mention);
  const told = [news.title, ...news.named];
  const moves = priceMoves(told, names, mention.kind === "ours" ? mention.productName : null);
  const topic = moves.length > 0 ? "price" : NEWS_FEED_TOPIC[news.topic];
  const quote = moves.length > 0 ? null : bestSentence(news.named, names);
  return {
    made: {
      alsoIn: [],
      day: newsDay(news),
      dayLabel: utcDate(newsDay(news)),
      // The headline already says the price, so the paper's sentence would only say it again.
      detail: moves.length > 0 ? null : (quote ?? news.title),
      headline: moves.length > 0 ? moves.map((move) => `${move.label}: ${priceMoveText(move)}`).join(". ") : `A story on ${STORY_ABOUT[topic]} names ${mention.kind === "ours" ? mention.productName : mention.name}`,
      id: `news:${news.url}`,
      source: news.source,
      topic,
      url: news.url,
    },
    moves: moves.length,
  };
}

/** One event for one product: the story that says the most leads, the other papers stand beside it. */
function mergeNews(stories: readonly NewsMade[]): Made[] {
  const events: { lead: NewsMade; all: NewsMade[]; from: string }[] = [];
  for (const story of [...stories].sort((left, right) => left.made.day.localeCompare(right.made.day))) {
    const event = events.find(({ from, lead }) => lead.made.topic === story.made.topic && story.made.day <= addDays(from, SAME_EVENT_DAYS));
    if (!event) events.push({ all: [story], from: story.made.day, lead: story });
    else {
      event.all.push(story);
      if (story.moves > event.lead.moves) event.lead = story;
    }
  }
  return events.map(({ all, lead }) => {
    const others = new Map(all.filter(({ made }) => made.source !== lead.made.source).map(({ made }) => [made.source, { source: made.source, url: made.url }]));
    return { ...lead.made, alsoIn: [...others.values()] };
  });
}

function changeMade(change: PriceChange, pack: StoredPrice | undefined): Made {
  return {
    alsoIn: [],
    day: change.changedOn,
    dayLabel: utcDate(change.changedOn),
    detail: null,
    headline: `${pack ? packName(pack.name) : change.name}: ${priceMoveText({ from: change.oldPrice, to: change.newPrice })}`,
    id: `price:${change.itemId}:${change.changedOn}`,
    source: "egyptdwa.com",
    topic: "price",
    url: packUrl(change.itemId),
  };
}

/** Every followed product with what was found about it since a day, the latest first; an unended shortage always counts. */
export function buildFeeds(sources: FeedSources, products: readonly WatchedProduct[], since: string, todayIso: string): ProductFeed[] {
  const feeds = new Map<string, ProductFeed>(products.filter((product) => product.watchId !== null).map((product) => [product.productName, { ingredients: product.ingredients, items: [], productName: product.productName, watchId: product.watchId }]));
  const byName = new Map(products.map((product) => [product.productName, product]));
  const add = (mention: Mention, made: Made, always = false) => {
    if (made.day < since && !always) return;
    // A product of ours nobody follows has no box of its own until something names it.
    const feed = feeds.get(mention.productName) ?? { ingredients: [], items: [], productName: mention.productName, watchId: mention.watchId };
    feeds.set(mention.productName, feed);
    feed.items.push(item(mention, made, todayIso));
  };

  for (const notice of sources.notices) for (const mention of noticeMentions(notice, products)) add(mention, noticeMade(notice));
  for (const report of sources.reports) for (const mention of reportMentions(report, products)) add(mention, reportMade(report), report.ongoing);
  const packs = new Map(sources.packs.map((pack) => [pack.id, pack]));
  for (const change of sources.changes) {
    const pack = packs.get(change.itemId);
    for (const mention of priceMentions(pack ?? { contents: "", name: change.name, nameAr: change.name }, products)) add(mention, changeMade(change, pack));
  }
  const stories = new Map<string, { mention: Mention; made: NewsMade[] }>();
  for (const news of sources.news) {
    for (const mention of newsMentions(news, products)) {
      const product = byName.get(mention.productName);
      if (!product) continue;
      const key = `${mention.productName} ${mention.kind}`;
      const kept = stories.get(key) ?? { made: [], mention };
      kept.made.push(newsMade(news, mention, product));
      stories.set(key, kept);
    }
  }
  for (const { made, mention } of stories.values()) for (const event of mergeNews(made)) add(mention, event);

  return [...feeds.values()]
    .map((feed) => ({ ...feed, items: feed.items.sort((left, right) => right.day.localeCompare(left.day) || Number(right.ours) - Number(left.ours)) }))
    .sort((left, right) => (right.items[0]?.day ?? "").localeCompare(left.items[0]?.day ?? "") || left.productName.localeCompare(right.productName));
}

export const ITEMS_PER_PAGE = 25;

export type FeedList = { items: FeedItem[]; total: number; page: number; pages: number; counts: Record<FeedTopic, number> };

/** Every product's items in one list, the latest first. The counts are taken before the subject is chosen. */
export function listFeed(feeds: readonly ProductFeed[], topic: FeedTopic | "all", wantedPage: number): FeedList {
  const all = feeds.flatMap((feed) => feed.items);
  const shown = all
    .filter((entry) => topic === "all" || entry.topic === topic)
    .sort((left, right) => right.day.localeCompare(left.day) || Number(right.ours) - Number(left.ours) || left.productName.localeCompare(right.productName));
  const pages = Math.max(1, Math.ceil(shown.length / ITEMS_PER_PAGE));
  const page = Math.min(wantedPage, pages);
  return {
    counts: Object.fromEntries(FEED_TOPICS.map((name) => [name, all.filter((entry) => entry.topic === name).length])) as Record<FeedTopic, number>,
    items: shown.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE),
    page,
    pages,
    total: shown.length,
  };
}

/** "tavanic 500mg 5 f.c.tab" → "Tavanic 500 mg 5 film-coated tablets": the site's shorthand in whole words. */
export function packName(name: string): string {
  const written = name
    .replace(/(\d)\s*(mg|mcg|gm|g|ml|iu|i\.u\.)\b/gi, (_, digit: string, unit: string) => `${digit} ${unit.toLowerCase()}`)
    .replace(/\b(?:scored\s+|s\.\s?)(?=f)/gi, "")
    .replace(/(\d)[.,](\d{3})\s*i\.?\s?u\b\.?/gi, "$1,$2 IU")
    .replace(/\bi\.\s?([mv])\b\.?/gi, (_, way: string) => `I${way.toUpperCase()}`)
    .replace(/\binj\b\.?/gi, "injection")
    .replace(/\binf\b\.?/gi, "infusion")
    .replace(/\bsol\b\.?/gi, "solution")
    .replace(/\beff\b\.?/gi, "effervescent")
    .replace(/\bdis\.\s?(?=tab)/gi, "dissolving ")
    .replace(/\bh\.\s?g\.\s?(?=cap)/gi, "hard gelatin ")
    .replace(/\bpaed\.?\s?supp\b\.?/gi, "children's suppositories")
    .replace(/(\d)\s*gm\b/gi, "$1 g")
    .replace(/\bf\.?\s?c\.?\s*tab(?:let)?s?\b\.?/gi, "film-coated tablets")
    .replace(/(\d)\s*\/\s*(?=(?:tab|cap)s?\b)/gi, "$1 ")
    .replace(/\btabs?\b\.?/gi, "tablets")
    .replace(/\bcaps?\b\.?/gi, "capsules")
    .replace(/\bsyp\b\.?|\bsyrp\b/gi, "syrup")
    .replace(/\bsoln\b\.?|\bsloution\b/gi, "solution")
    .replace(/(\d)(?=[a-z]{3})/gi, "$1 ")
    .replace(/\bvitamin ([a-ek])(?=\d|\b)-?/gi, (_, letter: string) => `vitamin ${letter.toUpperCase()}`)
    .replace(/\s+/g, " ")
    .replace(/[\s.]+$/, "")
    .trim();
  return written.charAt(0).toUpperCase() + written.slice(1);
}

export type PackRow = { id: number; name: string; maker: string; price: number; ours: boolean; url: string; change: { from: number; day: string } | null };
export type PriceTable = { watchId: string | null; productName: string; ingredients: string[]; rows: PackRow[] };

/** The same pack listed twice carries the same numbers; the site's prices only rise, so the higher one is the later one. */
function samePack(row: PackRow): string {
  const folded = foldText(row.name);
  return `${folded.split(" ")[0]} ${/drop|syrup|solution|vial|inj|amp|sachet|cream|gel|milk/.exec(folded)?.[0] ?? ""} ${folded.match(/\d+/g)?.join(" ") ?? folded}`;
}

export function buildPriceTables(packs: readonly StoredPrice[], changes: readonly PriceChange[], products: readonly WatchedProduct[]): PriceTable[] {
  const tables = new Map<string, PriceTable>(products.filter((product) => product.watchId !== null).map((product) => [product.productName, { ingredients: product.ingredients, productName: product.productName, rows: [], watchId: product.watchId }]));
  const latest = new Map<number, PriceChange>();
  for (const change of changes) if ((latest.get(change.itemId)?.changedOn ?? "") < change.changedOn) latest.set(change.itemId, change);
  for (const pack of packs) {
    const change = latest.get(pack.id);
    for (const mention of priceMentions(pack, products)) {
      tables.get(mention.productName)?.rows.push({
        change: change ? { day: change.changedOn, from: change.oldPrice } : null,
        id: pack.id,
        maker: pack.contents.split(" · ").at(-1)!.trim(),
        name: packName(pack.name),
        ours: mention.kind === "ours",
        price: pack.price,
        url: packUrl(pack.id),
      });
    }
  }
  return [...tables.values()].map((table) => {
    const single = new Map<string, PackRow>();
    for (const row of table.rows) {
      const known = single.get(samePack(row));
      if (!known || row.price > known.price) single.set(samePack(row), row);
    }
    return { ...table, rows: [...single.values()].sort((left, right) => Number(right.ours) - Number(left.ours) || left.name.localeCompare(right.name, "en", { numeric: true })) };
  });
}
