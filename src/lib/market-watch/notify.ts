// Market Watch — who is told, and of what (owner, 2026-12-24: "a notice the day a recall names our product or a
// competitor's", and "a weekly digest"). The bell only: no email, no Telegram, no push. The same three marketing
// roles as Clinical Trials (owner, 2026-12-23), a Product and a Group Product Manager of their own products only (owner,
// 2026-12-27); a notice about our own product also reaches the Super Admin. A price that moves and a new competitor ring
// the day they are found (owner, 2026-12-27), in one notice a person, however many there are.

import type { PhoenixRole } from "@/lib/auth/permissions";
import { alreadyTold, readListeners, TOLD_ROLES } from "@/lib/clinical-trials/notify";
import { listWatches } from "@/lib/clinical-trials/service";
import { todayInCairo } from "@/lib/date-only";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { runStepsPaced } from "@/lib/platform/yield-to-event-loop";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { buildFeedsSteps, type FeedItem, type FeedSources, type ProductFeed } from "./feed";
import { addDays, classMeaning, weekLabel, weekStart, weekStoriesSteps, withMentionsSteps, type NoticeRow } from "./rules";
import { listFeedSources, listWatchedProducts, readStates } from "./service";
import type { WatchedProduct } from "./types";

const PAGE_PATH = "/employee-portals/market-watch";
const LINES_TOLD = 5;
/** What was found this many days back still rings: a run that was missed loses nothing, and an old story never rings late. */
const DAYS_TOLD = 3;
const FOUND_KEY = "market-watch:found:";

/** `watchIds` null: every product. `ownOnly`: told of our own products and nothing else. */
export type MarketListener = { hrId: string; watchIds: ReadonlySet<string> | null; ownOnly: boolean };
export type MarketNotice = { eventType: "our_product" | "competitor_product" | "price_change" | "new_competitor" | "weekly_news"; hrId: string; key: string; link: string; message: string; title: string; found?: string[] };

function sentence(label: string, text: string | null): string {
  return text ? `${label}${text.replace(/[.\s]+$/, "")}.` : "";
}

function noticeText(notice: NoticeRow): string {
  return [
    `Drug Authority ${notice.kind === "alert" ? "warning letter" : "notice"} ${notice.number} of ${notice.year}.`,
    sentence("", classMeaning(notice.recallClass)),
    sentence("", notice.reason),
    sentence("Batches: ", notice.batches),
    sentence("Expiry: ", notice.expiry),
    sentence("Maker: ", notice.maker),
  ]
    .filter(Boolean)
    .join(" ");
}

function noticeTitle(notice: NoticeRow, ours: boolean, products: string): string {
  if (ours) return notice.kind === "recall" ? `Recall of our product: ${notice.product}` : `Warning about fake packs of our product: ${notice.product}`;
  return `${notice.kind === "recall" ? "Recall" : "Fake packs"}: ${notice.product}, a competitor of ${products}`;
}

/**
 * Last week for one person: their products, each with what was found, then, for somebody who sees every product, how
 * much there was on the whole market. A product with nothing is not listed, and a week with nothing rings nobody.
 */
function digest(feeds: readonly ProductFeed[], marketStories: number): { title: string; message: string } | null {
  const lines = feeds.flatMap((feed) => feed.items.map((item) => `${feed.productName}. ${item.headline}`));
  if (lines.length === 0 && marketStories === 0) return null;
  const named = feeds.filter((feed) => feed.items.length > 0).map((feed) => feed.productName);
  const more = lines.length - LINES_TOLD;
  const market = marketStories > 0 ? `${marketStories} ${marketStories === 1 ? "story" : "stories"} on the whole market` : "";
  return {
    message: [...lines.slice(0, LINES_TOLD), more > 0 ? `and ${more} more` : "", market].filter(Boolean).join("\n"),
    title: named.length > 0 ? `Market Watch last week: ${named.join(", ")}` : "Market Watch last week: nothing named our products",
  };
}

type Found = { item: FeedItem; products: string[] };

/** Ours first. One pack that competes with two products of ours is one line, under both names; one article may tell of two packs. */
function foundFor(feeds: readonly ProductFeed[], topic: FeedItem["topic"], ownOnly: boolean): Found[] {
  const found = new Map<string, Found>();
  for (const item of feeds.flatMap((feed) => feed.items)) {
    if (item.topic !== topic || (ownOnly && !item.ours)) continue;
    const fact = `${item.id} ${item.headline}`;
    const known = found.get(fact);
    if (known) known.products.push(item.productName);
    else found.set(fact, { item, products: [item.productName] });
  }
  return [...found.values()].sort((left, right) => Number(right.item.ours) - Number(left.item.ours));
}

const FOUND = { launch: { eventType: "new_competitor", many: "new competitors" }, price: { eventType: "price_change", many: "price changes" } } as const;

/** What moved or appeared around one person's products, less what they were already told. `told` holds "<hr id> <tell key>". */
function foundNotice(topic: keyof typeof FOUND, feeds: readonly ProductFeed[], { hrId, ownOnly, watchIds }: MarketListener, told: ReadonlySet<string>): MarketNotice | null {
  const theirs = watchIds ? feeds.filter((feed) => feed.watchId !== null && watchIds.has(feed.watchId)) : feeds;
  const fresh = foundFor(theirs, topic, ownOnly).filter(({ item }) => item.tellKeys.some((key) => !told.has(`${hrId} ${key}`)));
  const [first] = fresh;
  if (!first) return null;
  const { eventType, many } = FOUND[topic];
  const products = [...new Set(fresh.flatMap((entry) => entry.products))];
  const whose = ({ item, products: names }: Found) => (item.ours ? "Our product" : `Competes with ${names.join(" and ")}`);
  const lines = fresh.map((entry) => `${entry.item.headline}. ${whose(entry)}.`);
  const keys = fresh.flatMap(({ item }) => item.tellKeys);
  return {
    eventType,
    found: keys,
    hrId,
    key: `${FOUND_KEY}${topic}:${keys.find((key) => !told.has(`${hrId} ${key}`))}:${hrId}`,
    link: `${PAGE_PATH}?view=feed&topic=${topic}&days=30`,
    message: fresh.length === 1 ? [`${whose(first)}.`, first.item.detail, `${first.item.source}, ${first.item.dayLabel}.`].filter(Boolean).join(" ") : [...lines.slice(0, LINES_TOLD), lines.length > LINES_TOLD ? `and ${lines.length - LINES_TOLD} more` : ""].filter(Boolean).join("\n"),
    title: fresh.length === 1 ? first.item.headline : `${fresh.length} ${many}: ${products.join(", ")}`,
  };
}

/** Every notice due today, before asking who has already had it. Pure. */
export function marketNoticesFor(input: {
  notices: readonly NoticeRow[];
  /** The last few days, product by product, and what each person was already told of them. */
  found?: { feeds: readonly ProductFeed[]; told: ReadonlySet<string> };
  lastWeek: { start: string; feeds: readonly ProductFeed[]; marketStories: number } | null;
  listeners: readonly MarketListener[];
}): MarketNotice[] {
  const due: MarketNotice[] = [];
  for (const notice of input.notices) {
    if (!notice.fresh) continue;
    for (const { hrId, ownOnly, watchIds } of input.listeners) {
      // What the title names is what this person answers for, never a colleague's product.
      const theirs = notice.mentions.filter((mention) => !watchIds || (mention.watchId !== null && watchIds.has(mention.watchId)));
      const ours = theirs.some((mention) => mention.kind === "ours");
      if (theirs.length === 0 || (ownOnly && !ours)) continue;
      due.push({
        eventType: ours ? "our_product" : "competitor_product",
        hrId,
        key: `market-watch:notice:${notice.id}:${hrId}`,
        link: `${PAGE_PATH}?view=notices&year=${notice.year}&q=${notice.number}`,
        message: noticeText(notice),
        title: noticeTitle(notice, ours, theirs.map((mention) => mention.productName).join(", ")),
      });
    }
  }
  if (input.found) {
    for (const listener of input.listeners) {
      for (const topic of ["price", "launch"] as const) {
        const notice = foundNotice(topic, input.found.feeds, listener, input.found.told);
        if (notice) due.push(notice);
      }
    }
  }
  if (!input.lastWeek) return due;
  const { feeds, marketStories, start } = input.lastWeek;
  for (const { hrId, ownOnly, watchIds } of input.listeners) {
    if (ownOnly) continue;
    const text = digest(watchIds ? feeds.filter((feed) => feed.watchId !== null && watchIds.has(feed.watchId)) : feeds, watchIds ? 0 : marketStories);
    if (text) due.push({ eventType: "weekly_news", hrId, key: `market-watch:week:${start}:${hrId}`, link: `${PAGE_PATH}?view=feed&days=30`, message: `${weekLabel(start)}\n${text.message}`, title: text.title });
  }
  return due;
}

/** The seven days from `start`, product by product. A shortage that goes on is told in the week it began, not in every one. */
async function lastWeekOf(sources: FeedSources, products: readonly WatchedProduct[], start: string, today: string) {
  const end = addDays(start, 7);
  const feeds = (await runStepsPaced(buildFeedsSteps(sources, products, start, today))).map((feed) => ({ ...feed, items: feed.items.filter((item) => item.day >= start && item.day < end) }));
  return { feeds, marketStories: (await runStepsPaced(weekStoriesSteps(sources.news, start, products))).filter((story) => story.mentions.length === 0).length, start };
}

/** Each price change and new pack the bell already told, person by person: one notice holds several, so its key is not enough. */
async function alreadyFound(since: string): Promise<Set<string>> {
  const rows = await fetchAllRows<{ employee_hr_id: string | null; metadata: { found?: string[] } | null }>(
    () => getSupabaseAdmin().from("notification_events").select("employee_hr_id, metadata").like("event_key", `${FOUND_KEY}%`).gte("scheduled_for", since),
    "id",
  );
  return new Set(rows.flatMap((row) => (row.metadata?.found ?? []).map((key) => `${row.employee_hr_id} ${key}`)));
}

/** Rings the bell for everything new. One that fails is logged and tried again at the next run; the rest go. */
export async function tellMarketWatch(options: { dryRun?: boolean; now?: Date } = {}): Promise<{ failed: number; notices: MarketNotice[] }> {
  const now = options.now ?? new Date();
  const today = todayInCairo(now);
  const thisWeek = weekStart(today);
  const start = addDays(thisWeek, -7);
  const [sources, products, states, told, listeners] = await Promise.all([
    listFeedSources(start),
    listWatchedProducts(),
    readStates(),
    alreadyFound(addDays(today, -4 * DAYS_TOLD)),
    listWatches().then((watches) => readListeners(watches, [...TOLD_ROLES, "Super Admin" satisfies PhoenixRole])),
  ]);
  // Only a week read to its end is told: a digest that rings early would leave the last days out.
  const whole = states.news.read_until !== null && todayInCairo(new Date(states.news.read_until)) >= thisWeek;
  const due = marketNoticesFor({
    // Every product's name is listened for in every headline: seconds of work, so the page server rests in between.
    found: { feeds: await runStepsPaced(buildFeedsSteps(sources, products, addDays(today, -DAYS_TOLD), today)), told },
    lastWeek: whole ? await lastWeekOf(sources, products, start, today) : null,
    listeners: listeners.map(({ hrId, role, watchIds }) => ({ hrId, ownOnly: role === "Super Admin", watchIds })),
    notices: await runStepsPaced(withMentionsSteps(sources.notices, products, today)),
  });
  const stored = await alreadyTold(due.map((notice) => notice.key));
  const fresh = due.filter((notice) => !stored.has(notice.key));
  if (options.dryRun) return { failed: 0, notices: fresh };
  let failed = 0;
  for (const notice of fresh) {
    try {
      await createSystemNotificationForRecipients(
        {
          actionUrl: notice.link,
          category: "general",
          channels: ["in_app"],
          eventType: notice.eventType,
          message: notice.message,
          metadata: { idempotencyKey: notice.key, ...(notice.found ? { found: notice.found } : {}) },
          module: "market_watch",
          title: notice.title,
        },
        [notice.hrId],
      );
    } catch (error) {
      failed += 1;
      logError("A Market Watch notice was not stored", { error, labels: { event: "market_watch_notice_failed" } });
    }
  }
  return { failed, notices: fresh };
}
