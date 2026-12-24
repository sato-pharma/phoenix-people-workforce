// Market Watch — who is told, and of what (owner, 2026-12-24: "a notice the day a recall names our product or a
// competitor's", and "a weekly digest"). The bell only: no email, no Telegram, no push. The same three marketing
// roles as Clinical Trials (owner, 2026-12-23); a notice about our own product also reaches the Super Admin.

import type { PhoenixRole } from "@/lib/auth/permissions";
import { alreadyTold, readListeners, TOLD_ROLES } from "@/lib/clinical-trials/notify";
import { listWatches } from "@/lib/clinical-trials/service";
import { todayInCairo } from "@/lib/date-only";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";

import { addDays, classMeaning, TOPIC_LABELS, weekLabel, weekStart, weekStories, withMentions, type NewsRow, type NoticeRow } from "./rules";
import { listNews, listNotices, listWatchedProducts, readStates } from "./service";
import { NEWS_TOPICS } from "./types";

const PAGE_PATH = "/employee-portals/market-watch";
const HEADLINES_TOLD = 5;

/** `watchIds` null: every product. `ownOnly`: told of our own products and nothing else. */
export type MarketListener = { hrId: string; watchIds: ReadonlySet<string> | null; ownOnly: boolean };
export type MarketNotice = { eventType: "our_product" | "competitor_product" | "weekly_news"; hrId: string; key: string; link: string; message: string; title: string };

function sentence(label: string, text: string | null): string {
  return text ? `${label}${text.replace(/[.\s]+$/, "")}.` : "";
}

function noticeText(notice: NoticeRow): string {
  return [
    `Drug Authority notice ${notice.number} of ${notice.year}.`,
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

/** Last week's stories in one notice: how many of each kind, then the first few headlines. */
function digest(stories: readonly NewsRow[]): { title: string; message: string } {
  const counts = NEWS_TOPICS.map((topic) => ({ count: stories.filter((story) => story.topic === topic).length, label: TOPIC_LABELS[topic].toLowerCase() })).filter((item) => item.count > 0);
  // One of each subject before a second of any: a week of factory visits must not hide the one price cut.
  const turn = new Map<string, number>();
  const ordered = stories
    .map((story) => {
      const at = turn.get(story.topic) ?? 0;
      turn.set(story.topic, at + 1);
      return { at, story };
    })
    .sort((left, right) => left.at - right.at)
    .map(({ story }) => story.title);
  const more = ordered.length - HEADLINES_TOLD;
  return {
    message: `${ordered.slice(0, HEADLINES_TOLD).join("\n")}${more > 0 ? `\nand ${more} more` : ""}`,
    title: `Medicine news last week: ${counts.map((item) => `${item.label} ${item.count}`).join(", ")}`,
  };
}

/** Every notice due today, before asking who has already had it. Pure. */
export function marketNoticesFor(input: { notices: readonly NoticeRow[]; lastWeek: { start: string; stories: readonly NewsRow[] } | null; listeners: readonly MarketListener[] }): MarketNotice[] {
  const due: MarketNotice[] = [];
  for (const notice of input.notices) {
    if (!notice.fresh || notice.mentions.length === 0) continue;
    const ours = notice.mentions.some((mention) => mention.kind === "ours");
    for (const { hrId, ownOnly, watchIds } of input.listeners) {
      if (ownOnly && !ours) continue;
      if (watchIds && !notice.mentions.some((mention) => mention.watchId !== null && watchIds.has(mention.watchId))) continue;
      due.push({
        eventType: ours ? "our_product" : "competitor_product",
        hrId,
        key: `market-watch:notice:${notice.id}:${hrId}`,
        link: `${PAGE_PATH}?view=notices&year=${notice.year}&q=${notice.number}`,
        message: noticeText(notice),
        title: noticeTitle(notice, ours, notice.mentions.map((mention) => mention.productName).join(", ")),
      });
    }
  }
  if (!input.lastWeek || input.lastWeek.stories.length === 0) return due;
  const { start, stories } = input.lastWeek;
  const text = digest(stories);
  for (const { hrId, ownOnly } of input.listeners) {
    if (ownOnly) continue;
    due.push({ eventType: "weekly_news", hrId, key: `market-watch:week:${start}:${hrId}`, link: `${PAGE_PATH}?view=news&week=${start}`, message: `${weekLabel(start)}\n${text.message}`, title: text.title });
  }
  return due;
}

/** Rings the bell for everything new. One that fails is logged and tried again at the next run; the rest go. */
export async function tellMarketWatch(options: { dryRun?: boolean; now?: Date } = {}): Promise<{ failed: number; notices: MarketNotice[] }> {
  const now = options.now ?? new Date();
  const today = todayInCairo(now);
  const thisWeek = weekStart(today);
  const start = addDays(thisWeek, -7);
  const [notices, products, states, news, listeners] = await Promise.all([
    listNotices(),
    listWatchedProducts(),
    readStates(),
    listNews(`${addDays(start, -1)}T00:00:00Z`),
    listWatches().then((watches) => readListeners(watches, [...TOLD_ROLES, "Super Admin" satisfies PhoenixRole])),
  ]);
  // Only a week read to its end is told: a digest that rings early would leave the last days out.
  const whole = states.news.read_until !== null && todayInCairo(new Date(states.news.read_until)) >= thisWeek;
  const due = marketNoticesFor({
    lastWeek: whole ? { start, stories: weekStories(news, start, products) } : null,
    listeners: listeners.map(({ hrId, role, watchIds }) => ({ hrId, ownOnly: role === "Super Admin", watchIds })),
    notices: withMentions(notices, products, today),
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
