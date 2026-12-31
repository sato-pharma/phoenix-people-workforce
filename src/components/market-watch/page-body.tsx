import Link from "next/link";

import { NoProducts } from "@/components/clinical-trials/page-body";
import type { AccessContext } from "@/lib/auth/permissions";
import { canAccess } from "@/lib/auth/permissions";
import { cairoDateTime } from "@/lib/format/cairo-datetime";
import { filterQuery, type MarketFilters } from "@/lib/market-watch/rules";
import { loadMarketWatchPage, type MarketWatchPage, type ReadState } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

import { NamesList } from "./names-list";
import { NewsBoard } from "./news-board";
import { NoticesBoard } from "./notices-board";
import { PriceBoard } from "./price-board";
import { ProductFeedView } from "./product-feed";

type Props = { data: MarketWatchPage; basePath: string };

function Tabs({ data, basePath }: Props) {
  const tabs: { view: MarketFilters["view"]; label: string }[] = [
    { label: data.ownOnly ? "My products" : "Our products", view: "feed" },
    { label: "Prices", view: "prices" },
    { label: "Drug Authority notices", view: "notices" },
    // Stories that name no product: nobody who answers for some products only needs them.
    ...(data.ownOnly ? [] : [{ label: "Whole market", view: "market" as const }]),
    { label: "Names we look for", view: "names" },
  ];
  return (
    <nav aria-label="Market Watch" className="flex flex-wrap gap-x-6 gap-y-1 border-b border-slate-300">
      {tabs.map((tab) => {
        const here = data.filters.view === tab.view;
        return (
          <Link
            aria-current={here ? "page" : undefined}
            className={cn("-mb-px border-b-2 py-2 text-sm font-black", here ? "border-orange-600 text-slate-900" : "border-transparent text-slate-600 hover:text-slate-900")}
            href={`${basePath}?${filterQuery(data.filters, { view: tab.view })}`}
            key={tab.view}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** One product or all of them, with how much there is for each on the page that is open. */
function ProductPicker({ data, basePath }: Props) {
  const { filters, products } = data;
  if (products.length < 2) return null;
  const count = (watchId: string): number | null => {
    if (filters.view === "feed") return data.feeds.find((feed) => feed.watchId === watchId)?.items.length ?? 0;
    return filters.view === "prices" ? (data.packs.get(watchId) ?? 0) : null;
  };
  const choices = [{ count: null as number | null, label: data.ownOnly ? "All my products" : "All products", product: "all" }, ...products.map((item) => ({ count: count(item.watchId), label: item.productName, product: item.watchId }))];
  return (
    <nav aria-label="Product" className="flex flex-wrap gap-2">
      {choices.map((choice) => {
        const here = filters.product === choice.product;
        return (
          <Link
            aria-current={here ? "true" : undefined}
            className={cn("border px-3 py-1.5 text-sm font-bold", here ? "border-b-[3px] border-slate-900 border-b-orange-600 bg-slate-900 pb-1 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-500", choice.count === 0 && !here && "text-slate-500")}
            href={`${basePath}?${filterQuery(filters, { product: choice.product })}`}
            key={choice.product}
          >
            {choice.label}
            {choice.count === null ? null : <span className={cn("ml-2 tabular-nums", here ? "text-slate-300" : "text-slate-500")}>{choice.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function readLine(label: string, state: ReadState): string {
  if (state.last_error) return `${label} could not all be read at the last try. Phoenix tries again at the next one.`;
  return state.last_read_at ? `${label} read ${cairoDateTime(state.last_read_at)}.` : `${label} not read yet.`;
}

const SOURCES: Record<MarketFilters["view"], (states: MarketWatchPage["states"]) => string> = {
  feed: (states) =>
    `Notices from the Egyptian Drug Authority, edaegypt.gov.eg. News from The GDELT Project, gdeltproject.org, and each paper's own page. Prices from egyptdwa.com. Abroad from the U.S. FDA, the UK's MHRA and the European Medicines Agency. ${readLine("Notices", states.notices)} ${readLine("News", states.news)} ${readLine("Prices", states.prices)} ${readLine("Abroad", states.abroad)}`,
  market: (states) => `News from The GDELT Project, gdeltproject.org. ${readLine("News", states.news)}`,
  names: () => "",
  notices: (states) => `Notices from the Egyptian Drug Authority, edaegypt.gov.eg. ${readLine("Notices", states.notices)}`,
  prices: (states) => `Prices from egyptdwa.com. ${readLine("Prices", states.prices)}`,
};

// The body both shells share. Each page keeps its own inline permission gate; what it draws comes from here.
export async function MarketWatchBody({ access, params, basePath }: { access: AccessContext; params: Record<string, string | string[] | undefined>; basePath: string }) {
  const [data, canEdit] = await Promise.all([loadMarketWatchPage(access, params), canAccess(access, "marketing_functions", "approve")]);
  if (data.ownOnly && data.products.length === 0) return <NoProducts />;
  const { view } = data.filters;
  const sources = SOURCES[view](data.states);
  return (
    <div className="@container space-y-6">
      <Tabs basePath={basePath} data={data} />
      {view === "feed" || view === "prices" || view === "notices" ? <ProductPicker basePath={basePath} data={data} /> : null}
      {view === "feed" ? <ProductFeedView basePath={basePath} data={data} /> : null}
      {view === "prices" ? <PriceBoard basePath={basePath} data={data} /> : null}
      {view === "market" ? <NewsBoard basePath={basePath} data={data} /> : null}
      {view === "notices" ? <NoticesBoard basePath={basePath} data={data} /> : null}
      {view === "names" ? <NamesList canEdit={canEdit} names={data.names} /> : null}
      {sources ? <p className="break-words text-xs leading-5 text-slate-500">{sources}</p> : null}
    </div>
  );
}
