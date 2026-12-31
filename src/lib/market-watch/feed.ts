// Market Watch — everything found, product by product, each item saying in one line what it is about. Pure.
//
// Owner, 2026-12-27: "I do not know which product this is about", and "put the product's name beside the news, and a
// short summary: I am going in to read this". So nothing here is shown without the product it touches, why, and the fact
// itself: the price from and to, the batch, the shortage. What names no product of ours is on its own page.

import { utcDate } from "@/lib/format/cairo-datetime";
import { runSteps } from "@/lib/platform/yield-to-event-loop";

import { bestSentence, priceMoves, type PriceMove } from "./article";
import { foldText } from "./fold";
import { newsMentions, noticeMentions, priceMentions, reportMentions } from "./names";
import { egp, egpNumber, packName, packSize, samePack } from "./packs";
import { packUrl } from "./price-site";
import { addDays, newsDay, noticeDate, noticeDay } from "./rules";
import type { Mention, NewsTopic, PriceChange, StoredNews, StoredNotice, StoredPrice, StoredReport, WatchedProduct } from "./types";

export const FEED_TOPICS = ["price", "launch", "recall", "shortage", "safety", "market"] as const;
export type FeedTopic = (typeof FEED_TOPICS)[number];

export const FEED_TOPIC_LABELS: Record<FeedTopic, string> = {
  launch: "New competitors",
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
  /** What the bell remembers it by, the same in every paper and at every run. Empty: it does not ring the day it is found. */
  tellKeys: string[];
};

export type ProductFeed = { watchId: string | null; productName: string; ingredients: string[]; items: FeedItem[] };

export type FeedSources = {
  news: readonly StoredNews[];
  notices: readonly StoredNotice[];
  reports: readonly StoredReport[];
  packs: readonly StoredPrice[];
  changes: readonly PriceChange[];
};

/** "price cut from 54 to 27 EGP (50% lower)" */
export function priceMoveText({ from, to }: Pick<PriceMove, "from" | "to">): string {
  const share = Math.round((Math.abs(to - from) / from) * 100);
  const size = share === 0 ? "" : ` (${share}% ${to < from ? "lower" : "higher"})`;
  return `price ${to < from ? "cut" : "up"} from ${egpNumber(from)} to ${egp(to)}${size}`;
}

const NEWS_FEED_TOPIC: Record<NewsTopic, FeedTopic> = { competitor: "market", price: "price", recall: "recall", shortage: "shortage" };
const STORY_ABOUT: Record<FeedTopic, string> = {
  launch: "new medicines",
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
    tellKeys: [],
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
    tellKeys: [],
    topic: report.kind,
    url: report.url,
  };
}

/** The names that lead to this product, for reading an article's own sentences. */
function namesOf(product: WatchedProduct, mention: Mention): string[] {
  return mention.kind === "ours" ? product.ownNames : [...product.competitorNames, ...product.sameIngredient.map((other) => other.name), ...product.ingredients];
}

/** "Dopaminect 54>27" */
function moveKey(mention: Mention, { from, to }: Pick<PriceMove, "from" | "to">): string {
  return `${mention.productName} ${from}>${to}`;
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
      // Ours by its figures alone: the price site records the same change some days after the papers.
      tellKeys: moves.map((move) => (mention.kind === "ours" ? moveKey(mention, move) : `${mention.productName} ${foldText(move.label)} ${move.from}>${move.to}`)),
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

function changeMade(change: PriceChange, pack: StoredPrice | undefined, mention: Mention): Made {
  return {
    alsoIn: [],
    day: change.changedOn,
    dayLabel: utcDate(change.changedOn),
    detail: null,
    headline: `${pack ? packName(pack.name) : change.name}: ${priceMoveText({ from: change.oldPrice, to: change.newPrice })}`,
    id: `price:${change.itemId}:${change.changedOn}`,
    source: "egyptdwa.com",
    tellKeys: [mention.kind === "ours" ? moveKey(mention, { from: change.oldPrice, to: change.newPrice }) : `pack ${change.itemId} ${change.changedOn}`],
    topic: "price",
    url: packUrl(change.itemId),
  };
}

/** The last pack on the price site on 27 December 2026. It numbers them in the order it adds them, so a later one is new. */
export const LAST_PACK_BEFORE = 30_071;

type NewPack = { pack: StoredPrice; brandKnown: boolean };

/**
 * The packs the site added since. A pack it already had is not new: the site has loaded its whole list twice, and would
 * number every old pack again at a third time. `brandKnown`: another pack of the same brand was there before.
 */
export function newPacks(packs: readonly StoredPrice[]): NewPack[] {
  const brand = (pack: StoredPrice) => foldText(pack.name).split(" ")[0]!;
  const before = packs.filter((pack) => pack.id <= LAST_PACK_BEFORE);
  const known = new Set(before.map((pack) => samePack(pack.name)));
  const brands = new Set(before.map(brand));
  const added: NewPack[] = [];
  for (const pack of [...packs].sort((left, right) => left.id - right.id)) {
    if (known.has(samePack(pack.name))) continue;
    known.add(samePack(pack.name));
    added.push({ brandKnown: brands.has(brand(pack)), pack });
  }
  return added;
}

function launchMade({ brandKnown, pack }: NewPack, day: string): Made {
  const size = packSize(pack);
  return {
    alsoIn: [],
    day,
    dayLabel: utcDate(day),
    detail: joined(size ? sentence(`${egp(pack.price / size.count)} per ${size.unit}`) : "", sentence(pack.contents.split(" · ").at(-1), "Made by ")),
    headline: `${brandKnown ? "New pack of a competitor" : "New competitor"}: ${packName(pack.name)}, ${egp(pack.price)}`,
    id: `pack:${pack.id}`,
    source: "egyptdwa.com",
    tellKeys: [`pack ${pack.id}`],
    topic: "launch",
    url: packUrl(pack.id),
  };
}

/** Every followed product with what was found about it since a day, the latest first; an unended shortage always counts. */
export function buildFeeds(sources: FeedSources, products: readonly WatchedProduct[], since: string, todayIso: string): ProductFeed[] {
  return runSteps(buildFeedsSteps(sources, products, since, todayIso));
}

/** The same, one source at a time: hearing every medicine's name in a month of news takes over a second. */
export function* buildFeedsSteps(sources: FeedSources, products: readonly WatchedProduct[], since: string, todayIso: string): Generator<void, ProductFeed[]> {
  const feeds = new Map<string, ProductFeed>(products.filter((product) => product.watchId !== null).map((product) => [product.productName, { ingredients: product.ingredients, items: [], productName: product.productName, watchId: product.watchId }]));
  const byName = new Map(products.map((product) => [product.productName, product]));
  const add = (mention: Mention, made: Made, always = false) => {
    if (made.day < since && !always) return;
    // A product of ours nobody follows has no box of its own until something names it.
    const feed = feeds.get(mention.productName) ?? { ingredients: [], items: [], productName: mention.productName, watchId: mention.watchId };
    feeds.set(mention.productName, feed);
    feed.items.push(item(mention, made, todayIso));
  };

  for (const notice of sources.notices) {
    yield;
    for (const mention of noticeMentions(notice, products)) add(mention, noticeMade(notice));
  }
  for (const report of sources.reports) {
    yield;
    for (const mention of reportMentions(report, products)) add(mention, reportMade(report), report.ongoing);
  }
  const packs = new Map(sources.packs.map((pack) => [pack.id, pack]));
  for (const change of sources.changes) {
    yield;
    const pack = packs.get(change.itemId);
    for (const mention of priceMentions(pack ?? { contents: "", name: change.name, nameAr: change.name }, products)) add(mention, changeMade(change, pack, mention));
  }
  for (const added of newPacks(sources.packs)) {
    if (!added.pack.firstSeenOn) continue;
    yield;
    for (const mention of priceMentions(added.pack, products)) if (mention.kind === "competitor") add(mention, launchMade(added, added.pack.firstSeenOn));
  }
  const stories = new Map<string, { mention: Mention; made: NewsMade[] }>();
  for (const news of sources.news) {
    yield;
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
