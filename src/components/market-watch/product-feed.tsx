import Link from "next/link";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { Mark } from "@/components/clinical-trials/trials-board";
import { FEED_TOPICS, FEED_TOPIC_LABELS, type FeedItem } from "@/lib/market-watch/feed";
import { filterQuery, PERIODS } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

import { Pages } from "./pages";

// Product by product (owner, 2026-12-27: "put the product's name beside the news … so I know what I am going in to
// read"). Each row says the product first, then the fact in one line, then the source's own words.

type Props = { data: MarketWatchPage; basePath: string };

const PERIOD_LABELS: Record<(typeof PERIODS)[number], string> = { 7: "7 days", 30: "30 days", 90: "3 months", 365: "12 months" };

/** How much there is of each subject, and the way to see only that. */
function Topics({ data, basePath }: Props) {
  const { filters, list } = data;
  return (
    <div className={cn("grid grid-cols-2 border-l border-t border-slate-200 bg-white @2xl:grid-cols-5", adminPanelDepthClassName)}>
      {FEED_TOPICS.map((topic) => {
        const chosen = filters.topic === topic;
        return (
          <Link
            aria-current={chosen ? "true" : undefined}
            className={cn("block border-b border-r border-slate-200 p-4 transition first:col-span-2 hover:bg-slate-50 @2xl:first:col-span-1", chosen && "bg-slate-50 shadow-[inset_0_-3px_0_0_#ea580c]")}
            href={`${basePath}?${filterQuery(filters, { topic: chosen ? "all" : topic })}`}
            key={topic}
          >
            <span className={cn("block text-2xl font-black tabular-nums", list.counts[topic] > 0 ? "text-slate-900" : "text-slate-400")}>{list.counts[topic].toLocaleString("en-US")}</span>
            <span className="mt-1 block text-xs font-bold text-slate-600">{FEED_TOPIC_LABELS[topic]}</span>
          </Link>
        );
      })}
    </div>
  );
}

function Source({ item }: { item: FeedItem }) {
  return (
    <p className="mt-2 break-words text-xs text-slate-500">
      <a className="font-black text-orange-700 underline underline-offset-2" href={item.url} rel="noreferrer" target="_blank">
        {item.source}
      </a>
      {item.alsoIn.length > 0 ? " Also in " : ""}
      {item.alsoIn.map((other, index) => (
        <span key={other.source}>
          {index > 0 ? ", " : ""}
          <a className="underline underline-offset-2" href={other.url} rel="noreferrer" target="_blank">
            {other.source}
          </a>
        </span>
      ))}
    </p>
  );
}

function Row({ item }: { item: FeedItem }) {
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-2 border-b border-slate-200 p-4 last:border-b-0 @3xl:grid-cols-[12rem_minmax(0,1fr)_9.5rem] @3xl:px-5">
      <div className="min-w-0">
        <p className="break-words text-base font-black leading-6 text-slate-900">{item.productName}</p>
        <p className={cn("break-words text-xs leading-5", item.ours ? "font-bold text-rose-700" : "text-slate-600")}>{item.why}</p>
      </div>
      <div className="min-w-0">
        <p className="break-words text-base font-bold leading-6 text-slate-900" dir="auto">
          {item.headline}
        </p>
        {item.detail ? (
          <p className="mt-1 break-words text-sm leading-6 text-slate-600" dir="auto">
            {item.detail}
          </p>
        ) : null}
        <Source item={item} />
      </div>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600 @3xl:flex-col @3xl:items-end @3xl:text-right">
        <span className="font-bold tabular-nums text-slate-900">{item.dayLabel}</span>
        <span>{FEED_TOPIC_LABELS[item.topic]}</span>
        {item.isNew ? <Mark tone="orange">New</Mark> : null}
      </p>
    </li>
  );
}

function Periods({ data, basePath }: Props) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
      <span className="text-slate-500">Last</span>
      {PERIODS.map((days) => (
        <Link
          aria-current={data.filters.days === days ? "true" : undefined}
          className={cn("underline-offset-4", data.filters.days === days ? "font-black text-slate-900 underline decoration-orange-600 decoration-2" : "font-bold text-slate-600 hover:text-slate-900 hover:underline")}
          href={`${basePath}?${filterQuery(data.filters, { days })}`}
          key={days}
        >
          {PERIOD_LABELS[days]}
        </Link>
      ))}
    </p>
  );
}

export function ProductFeedView({ data, basePath }: Props) {
  const { filters, list } = data;
  return (
    <section className="space-y-4">
      <Topics basePath={basePath} data={data} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="text-sm font-bold text-slate-700">
          {list.total.toLocaleString("en-US")} {list.total === 1 ? "item" : "items"}
          {filters.topic === "all" ? "" : `, ${FEED_TOPIC_LABELS[filters.topic].toLowerCase()} only`}
        </p>
        <Periods basePath={basePath} data={data} />
      </div>
      {list.items.length === 0 ? (
        <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">Nothing was found for this choice.</p>
      ) : (
        <ul className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
          {list.items.map((item) => (
            <Row item={item} key={`${item.productName} ${item.id}`} />
          ))}
        </ul>
      )}
      <Pages basePath={basePath} filters={filters} label="Pages of items" page={list.page} pages={list.pages} />
    </section>
  );
}
