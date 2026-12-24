import Link from "next/link";

import type { AccessContext } from "@/lib/auth/permissions";
import { canAccess } from "@/lib/auth/permissions";
import { cairoDateTime } from "@/lib/format/cairo-datetime";
import { filterQuery, kindLabel, type MarketFilters } from "@/lib/market-watch/rules";
import { loadMarketWatchPage, type MarketWatchPage } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

import { NamesList } from "./names-list";
import { NewsBoard } from "./news-board";
import { NoticesBoard } from "./notices-board";

type Props = { data: MarketWatchPage; basePath: string };

function Figures({ data, basePath }: Props) {
  const { board, filters, stories } = data;
  const notices: Partial<MarketFilters> = { about: "all", kind: "all", search: "", view: "notices" };
  const cells = [
    { change: { view: "news" as const }, label: "News stories in the week shown", value: stories.length },
    { change: { ...notices, kind: "recall" as const }, label: `Recalls in ${filters.year}`, value: board.figures.recalls },
    { change: { ...notices, kind: "fake" as const }, label: `Fake-pack warnings in ${filters.year}`, value: board.figures.fakes },
    { change: { ...notices, about: "competitor" as const }, label: `Name a competitor in ${filters.year}`, value: board.figures.competitors },
    { change: { ...notices, about: "ours" as const }, label: `Name our product in ${filters.year}`, value: board.figures.ours },
  ];
  return (
    <div className="grid grid-cols-2 border-l border-t border-slate-200 bg-white @2xl:grid-cols-5">
      {cells.map((cell) => (
        <Link className="block border-b border-r border-slate-200 p-4 transition first:col-span-2 hover:bg-slate-50 @2xl:first:col-span-1" href={`${basePath}?${filterQuery(filters, cell.change)}`} key={cell.label}>
          <span className="block text-2xl font-black tabular-nums text-slate-900">{cell.value.toLocaleString("en-US")}</span>
          <span className="mt-1 block text-xs font-bold text-slate-600">{cell.label}</span>
        </Link>
      ))}
    </div>
  );
}

/** What nobody should have to look for: a notice of the last two weeks about us or a competitor. */
function Fresh({ data, basePath }: Props) {
  if (data.fresh.length === 0) return null;
  return (
    <ul className="space-y-2">
      {data.fresh.map((notice) => {
        const ours = notice.mentions.some((mention) => mention.kind === "ours");
        return (
          <li className={cn("border border-slate-200 border-l-4 bg-white p-4 text-sm text-slate-700", ours ? "border-l-rose-600" : "border-l-orange-600")} key={notice.id}>
            <span className="font-black text-slate-900">
              {kindLabel(notice.kind)}: {notice.product}
            </span>{" "}
            {ours ? "This is our product." : `A competitor of ${notice.mentions.map((mention) => mention.productName).join(", ")}.`}{" "}
            <Link className="font-black text-orange-700 underline underline-offset-2" href={`${basePath}?${filterQuery(data.filters, { about: "all", kind: "all", search: String(notice.number), view: "notices", year: notice.year })}`}>
              Open the notice
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const TABS: { view: MarketFilters["view"]; label: string }[] = [
  { label: "Medicine news", view: "news" },
  { label: "Drug Authority notices", view: "notices" },
  { label: "Names we look for", view: "names" },
];

function Tabs({ data, basePath }: Props) {
  return (
    <nav aria-label="Market Watch" className="flex flex-wrap gap-x-6 gap-y-1 border-b border-slate-300">
      {TABS.map((tab) => {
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

function readLine(label: string, state: MarketWatchPage["news"]): string {
  if (state.last_error) return `${label} could not be read at the last try. Phoenix tries again at the next one.`;
  return state.last_read_at ? `${label} read ${cairoDateTime(state.last_read_at)}.` : `${label} not read yet.`;
}

// The body both shells share. Each page keeps its own inline permission gate; what it draws comes from here.
export async function MarketWatchBody({ access, params, basePath }: { access: AccessContext; params: Record<string, string | string[] | undefined>; basePath: string }) {
  const [data, canEdit] = await Promise.all([loadMarketWatchPage(params), canAccess(access, "marketing_functions", "approve")]);
  const { view } = data.filters;
  return (
    <div className="@container space-y-6">
      <Fresh basePath={basePath} data={data} />
      <Figures basePath={basePath} data={data} />
      <Tabs basePath={basePath} data={data} />
      {view === "news" ? <NewsBoard basePath={basePath} data={data} /> : null}
      {view === "notices" ? <NoticesBoard basePath={basePath} data={data} /> : null}
      {view === "names" ? <NamesList canEdit={canEdit} names={data.names} /> : null}
      <p className="text-xs text-slate-500">
        News from The GDELT Project, gdeltproject.org. Notices from the Egyptian Drug Authority, edaegypt.gov.eg. {readLine("News", data.news)} {readLine("Notices", data.notices)}
      </p>
    </div>
  );
}
