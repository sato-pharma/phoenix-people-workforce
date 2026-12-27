import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { Choice, FilterBar, SearchBox } from "@/components/clinical-trials/filter-bar";
import { classMeaning, filterQuery, kindLabel, noticeDate, type NoticeRow } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

import { Mentions } from "./mentions";
import { Pages } from "./pages";

type Props = { data: MarketWatchPage; basePath: string };

function Filters({ data, basePath }: Props) {
  const { filters, ownOnly, years } = data;
  return (
    <FilterBar
      basePath={basePath}
      clearHref={`${basePath}?view=notices`}
      more={
        <>
          <Choice label="About" name="about" value={filters.about}>
            <option value="named">{ownOnly ? "My products and competitors" : "Our products and competitors"}</option>
            <option value="ours">{ownOnly ? "My products" : "Our products"}</option>
            <option value="competitor">Competitors</option>
            {ownOnly ? null : <option value="all">Every medicine in Egypt</option>}
          </Choice>
          <Choice label="Notice" name="kind" value={filters.kind === "alert" ? "fake" : filters.kind}>
            <option value="all">Recalls and fake packs</option>
            <option value="recall">Recalls</option>
            <option value="fake">Fake packs and warning letters</option>
          </Choice>
        </>
      }
      moreIsUsed={filters.about !== "named" || filters.kind !== "all"}
    >
      <input name="view" type="hidden" value="notices" />
      {filters.product === "all" ? null : <input name="product" type="hidden" value={filters.product} />}
      <Choice label="Year" name="year" value={filters.year}>
        {(years.length > 0 ? years : [filters.year]).map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </Choice>
      <SearchBox placeholder="Product, maker or number" value={filters.search} />
    </FilterBar>
  );
}

function Medicine({ row }: { row: NoticeRow }) {
  return (
    <>
      <span className="block break-words font-bold leading-5 text-slate-900">{row.product}</span>
      <Mentions mentions={row.mentions} />
    </>
  );
}

function Letter({ row }: { row: NoticeRow }) {
  const facts = [classMeaning(row.recallClass), row.batches && `Batch ${row.batches}`, row.expiry && `Expiry ${row.expiry}`, row.maker && `Maker ${row.maker}`].filter(Boolean);
  return (
    <>
      <span className="block leading-5 text-slate-900">{row.reason ?? kindLabel(row.kind)}</span>
      {facts.length > 0 ? <span className="mt-1 block break-words text-xs leading-5 text-slate-600">{facts.join(". ")}</span> : null}
    </>
  );
}

function When({ row }: { row: NoticeRow }) {
  return (
    <>
      <span className="block leading-5 tabular-nums text-slate-900">{noticeDate(row)}</span>
      <a className="block text-xs leading-5 text-slate-600 underline decoration-slate-300 underline-offset-2 hover:decoration-orange-600" href={row.letterUrl} rel="noreferrer" target="_blank">
        {row.kind === "alert" ? "Letter" : "Notice"} {row.number}
      </a>
    </>
  );
}

/** A warning letter is about fake packs too, so the two stand under one heading. */
function groupsOf(rows: readonly NoticeRow[]): { label: string; rows: NoticeRow[] }[] {
  return [
    { label: "Recalls", rows: rows.filter((row) => row.kind === "recall") },
    { label: "Fake packs", rows: rows.filter((row) => row.kind !== "recall") },
  ].filter((group) => group.rows.length > 0);
}

function NoticesTable({ rows }: { rows: NoticeRow[] }) {
  return (
    <div className={cn("hidden bg-white @3xl:block", adminPanelDepthClassName)}>
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-[42%]" />
          <col className="w-[42%]" />
          <col className="w-[16%]" />
        </colgroup>
        <thead>
          <tr>
            <th className="px-4 py-3">Medicine</th>
            <th className="px-4 py-3">What the letter says</th>
            <th className="px-4 py-3">Date</th>
          </tr>
        </thead>
        {groupsOf(rows).map((group) => (
          <tbody key={group.label}>
            <tr className="bg-slate-100">
              <th className="px-4 py-2 text-left text-xs font-black text-slate-700" colSpan={3} scope="rowgroup">
                {group.label}
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr className="align-top" key={row.id}>
                <td className="px-4 py-3">
                  <Medicine row={row} />
                </td>
                <td className="px-4 py-3">
                  <Letter row={row} />
                </td>
                <td className="px-4 py-3">
                  <When row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function NoticesCards({ rows }: { rows: NoticeRow[] }) {
  return (
    <div className="space-y-6 @3xl:hidden">
      {groupsOf(rows).map((group) => (
        <section key={group.label}>
          <h2 className="mb-2 text-sm font-black text-slate-900">{group.label}</h2>
          <ul className={cn("border border-slate-200 bg-white text-sm", adminPanelDepthClassName)}>
            {group.rows.map((row) => (
              <li className="space-y-3 border-b border-slate-200 p-4 last:border-b-0" key={row.id}>
                <div>
                  <Medicine row={row} />
                </div>
                <div>
                  <Letter row={row} />
                </div>
                <div>
                  <When row={row} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function NoticesBoard({ data, basePath }: Props) {
  const { board, filters } = data;
  return (
    <section className="@container space-y-4">
      {/* Keyed by the view, so a link that changes the filters also changes what the boxes show. */}
      <Filters basePath={basePath} data={data} key={filterQuery(filters, {})} />
      <p className="text-sm font-bold text-slate-700">
        {board.total.toLocaleString("en-US")} {board.total === 1 ? "notice" : "notices"}
      </p>
      {board.rows.length === 0 ? (
        <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">{data.years.length > 0 ? "No notice matches these filters." : "The notices have not been read yet."}</p>
      ) : (
        <>
          <NoticesTable rows={board.rows} />
          <NoticesCards rows={board.rows} />
        </>
      )}
      <Pages basePath={basePath} filters={filters} label="Pages of notices" page={board.page} pages={board.pages} />
    </section>
  );
}
