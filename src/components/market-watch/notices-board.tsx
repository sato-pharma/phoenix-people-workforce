import Link from "next/link";

import { Mark } from "@/components/clinical-trials/trials-board";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { classMeaning, filterQuery, kindLabel, noticeDate, type NoticeRow } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";

import { Mentions } from "./mentions";

type Props = { data: MarketWatchPage; basePath: string };

function Filters({ data, basePath }: Props) {
  const { filters, years } = data;
  return (
    <form action={basePath} className="grid grid-cols-1 gap-3 border border-slate-200 bg-white p-4 @lg:grid-cols-2 @4xl:grid-cols-4" method="get">
      <input name="view" type="hidden" value="notices" />
      <label className="block">
        <span className={phxLabelClassName}>About</span>
        <select className={phxSelectClassName} defaultValue={filters.about} name="about">
          <option value="all">Every product</option>
          <option value="named">Our products and competitors</option>
          <option value="ours">Our products</option>
          <option value="competitor">Competitors</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Notice</span>
        <select className={phxSelectClassName} defaultValue={filters.kind} name="kind">
          <option value="all">Recalls and fake packs</option>
          <option value="recall">Recalls</option>
          <option value="fake">Fake packs</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Year</span>
        <select className={phxSelectClassName} defaultValue={filters.year} name="year">
          {(years.length > 0 ? years : [filters.year]).map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Search</span>
        <input className={phxFieldClassName} defaultValue={filters.search} maxLength={80} name="q" placeholder="Product, maker or number" type="search" />
      </label>
      <div className="flex flex-wrap gap-2 @lg:col-span-2 @4xl:col-span-4">
        <button className={phxButtonPrimaryClassName} type="submit">
          Show
        </button>
        <Link className={phxButtonGhostClassName} href={`${basePath}?view=notices`}>
          Clear
        </Link>
      </div>
    </form>
  );
}

function KindCell({ row }: { row: NoticeRow }) {
  const meaning = classMeaning(row.recallClass);
  return (
    <>
      <Mark tone={row.kind === "recall" ? "dark" : "slate"}>{kindLabel(row.kind)}</Mark>
      {meaning ? <span className="mt-1 block text-xs text-slate-600">{meaning}</span> : null}
    </>
  );
}

function WhyCell({ row }: { row: NoticeRow }) {
  return (
    <>
      {row.reason ? <span className="block break-words text-slate-700">{row.reason}</span> : null}
      {row.batches ? <span className="mt-0.5 block break-words text-xs text-slate-600">Batches: {row.batches}</span> : null}
      {row.expiry ? <span className="mt-0.5 block break-words text-xs text-slate-600">Expiry: {row.expiry}</span> : null}
      {row.maker ? <span className="mt-0.5 block break-words text-xs text-slate-600">Maker: {row.maker}</span> : null}
      <a className="mt-0.5 inline-block text-xs font-black text-orange-700 underline underline-offset-2" href={row.letterUrl} rel="noreferrer" target="_blank">
        Open the letter
        <span className="sr-only"> of notice {row.number}</span>
      </a>
    </>
  );
}

function NoticesTable({ rows }: { rows: NoticeRow[] }) {
  return (
    <div className="hidden border border-slate-200 bg-white @3xl:block">
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-[15%]" />
          <col className="w-[17%]" />
          <col className="w-[36%]" />
          <col className="w-[32%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-300 text-left text-phx-xs font-black uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2">Notice</th>
            <th className="px-3 py-2">Kind</th>
            <th className="px-3 py-2">Product</th>
            <th className="px-3 py-2">What the letter says</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="border-b border-slate-200 align-top last:border-b-0 hover:bg-slate-50" key={row.id}>
              <td className="px-3 py-3 tabular-nums">
                <span className="block font-black text-slate-900">No. {row.number}</span>
                <span className="block text-xs text-slate-600">{noticeDate(row)}</span>
              </td>
              <td className="px-3 py-3">
                <KindCell row={row} />
              </td>
              <td className="px-3 py-3">
                <span className="block break-words font-bold text-slate-900">{row.product}</span>
                <Mentions mentions={row.mentions} />
              </td>
              <td className="px-3 py-3">
                <WhyCell row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NoticesCards({ rows }: { rows: NoticeRow[] }) {
  return (
    <ul className="space-y-2 @3xl:hidden">
      {rows.map((row) => (
        <li className="space-y-2 border border-slate-200 bg-white p-3 text-sm" key={row.id}>
          <p className="text-xs tabular-nums text-slate-600">
            <span className="font-black text-slate-900">No. {row.number}</span> · {noticeDate(row)}
          </p>
          <div>
            <span className="block break-words font-bold text-slate-900">{row.product}</span>
            <Mentions mentions={row.mentions} />
          </div>
          <div>
            <KindCell row={row} />
          </div>
          <div>
            <WhyCell row={row} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function NoticesBoard({ data, basePath }: Props) {
  const { board, filters } = data;
  return (
    <section className="space-y-4">
      {/* Keyed by the view, so a link that changes the filters also changes what the boxes show. */}
      <Filters basePath={basePath} data={data} key={filterQuery(filters, {})} />
      <p className="text-sm text-slate-600">
        <span className="font-bold text-slate-700">
          {board.total.toLocaleString("en-US")} {board.total === 1 ? "notice" : "notices"}
        </span>
        {board.total > 1 ? ", the latest first." : null}
      </p>
      {board.rows.length === 0 ? (
        <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">{data.years.length > 0 ? "No notice matches these filters." : "The notices have not been read yet."}</p>
      ) : (
        <>
          <NoticesTable rows={board.rows} />
          <NoticesCards rows={board.rows} />
        </>
      )}
      {board.pages > 1 ? (
        <nav aria-label="Pages of notices" className="flex flex-wrap items-center gap-3">
          {board.page > 1 ? (
            <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: board.page - 1 })}`}>
              Previous
            </Link>
          ) : null}
          <span className="text-sm font-bold text-slate-700">
            Page {board.page} of {board.pages}
          </span>
          {board.page < board.pages ? (
            <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: board.page + 1 })}`}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
