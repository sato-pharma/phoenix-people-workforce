// Market Watch — who is told, and of what (owner, 2026-12-24: "a notice the day a recall names our product or a
// competitor's", and "a weekly digest"). The bell only: no email, no Telegram, no push. The same three marketing
// roles as Clinical Trials (owner, 2026-12-23), a Product and a Group Product Manager of their own products only (owner,
// 2026-12-27); a notice about our own product also reaches the Super Admin.

import type { PhoenixRole } from "@/lib/auth/permissions";
import { alreadyTold, readListeners, TOLD_ROLES } from "@/lib/clinical-trials/notify";
import { listWatches } from "@/lib/clinical-trials/service";
import { todayInCairo } from "@/lib/date-only";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";

import { buildFeeds, type FeedSources, type ProductFeed } from "./feed";
import { addDays, classMeaning, weekLabel, weekStart, weekStories, withMentions, type NoticeRow } from "./rules";
import { listFeedSources, listWatchedProducts, readStates } from "./service";
import type { WatchedProduct } from "./types";

const PAGE_PATH = "/employee-portals/market-watch";
const LINES_TOLD = 5;

/** `watchIds` null: every product. `ownOnly`: told of our own products and nothing else. */
export type MarketListener = { hrId: string; watchIds: ReadonlySet<string> | null; ownOnly: boolean };
export type MarketNotice = { eventType: "our_product" | "competitor_product" | "weekly_news"; hrId: string; key: string; link: string; message: string; title: string };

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

/** Every notice due today, before asking who has already had it. Pure. */
export function marketNoticesFor(input: {
  notices: readonly NoticeRow[];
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
function lastWeekOf(sources: FeedSources, products: readonly WatchedProduct[], start: string, today: string) {
  const end = addDays(start, 7);
  const feeds = buildFeeds(sources, products, start, today).map((feed) => ({ ...feed, items: feed.items.filter((item) => item.day >= start && item.day < end) }));
  return { feeds, marketStories: weekStories(sources.news, start, products).filter((story) => story.mentions.length === 0).length, start };
}

/** Rings the bell for everything new. One that fails is logged and tried again at the next run; the rest go. */
export async function tellMarketWatch(options: { dryRun?: boolean; now?: Date } = {}): Promise<{ failed: number; notices: MarketNotice[] }> {
  const now = options.now ?? new Date();
  const today = todayInCairo(now);
  const thisWeek = weekStart(today);
  const start = addDays(thisWeek, -7);
  const [sources, products, states, listeners] = await Promise.all([
    listFeedSources(start),
    listWatchedProducts(),
    readStates(),
    listWatches().then((watches) => readListeners(watches, [...TOLD_ROLES, "Super Admin" satisfies PhoenixRole])),
  ]);
  // Only a week read to its end is told: a digest that rings early would leave the last days out.
  const whole = states.news.read_until !== null && todayInCairo(new Date(states.news.read_until)) >= thisWeek;
  const due = marketNoticesFor({
    lastWeek: whole ? lastWeekOf(sources, products, start, today) : null,
    listeners: listeners.map(({ hrId, role, watchIds }) => ({ hrId, ownOnly: role === "Super Admin", watchIds })),
    notices: withMentions(sources.notices, products, today),
  });
  const told = await alreadyTold(due.map((notice) => notice.key));
  const fresh = due.filter((notice) => !told.has(notice.key));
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
          metadata: { idempotencyKey: notice.key },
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
