import Link from "next/link";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { utcDate } from "@/lib/format/cairo-datetime";
import { egp, type PackRow, type PriceTable } from "@/lib/market-watch/feed";
import { filterQuery } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

// What our packs and the competitors' cost in a pharmacy, product by product. Every price is a link to the page it was
// read from: the site's terms ask for that, and the reader can check it there.

/** With every product on the page each shows its first few; one product shows all. */
const ROWS_OF_MANY = 6;

function Price({ row }: { row: PackRow }) {
  return (
    <>
      <a className="font-bold leading-5 tabular-nums text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-orange-600" href={row.url} rel="noreferrer" target="_blank">
        {egp(row.price)}
        <span className="sr-only">, open {row.name} at egyptdwa.com</span>
      </a>
      {row.change ? (
        <span className="block text-xs leading-5 text-slate-600">
          {egp(row.change.from)} until {utcDate(row.change.day)}
        </span>
      ) : null}
    </>
  );
}

/** Ours, then the competitors: said once above the rows. */
function groupsOf(rows: PackRow[]): { label: string; rows: PackRow[] }[] {
  return [
    { label: "Ours", rows: rows.filter((row) => row.ours) },
    { label: "Competitors", rows: rows.filter((row) => !row.ours) },
  ].filter((group) => group.rows.length > 0);
}

/** One pack on a phone. `marked`: say which are ours, where no heading above them does. */
function PackCard({ marked = false, row }: { marked?: boolean; row: PackRow }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-slate-200 px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="break-words leading-5 text-slate-900">
          {row.name}
          {marked ? <OurMark row={row} /> : null}
        </p>
        <p className="break-words text-xs leading-5 text-slate-600">
          <bdi>{row.maker}</bdi>
        </p>
      </div>
      <div className="max-w-32 text-right">
        <Price row={row} />
      </div>
    </li>
  );
}

function OneProduct({ table }: { table: PriceTable }) {
  const groups = groupsOf(table.rows);
  return (
    <div className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
      <table className="hidden w-full table-fixed border-collapse text-sm @3xl:table">
        <caption className="sr-only">Prices around {table.productName}</caption>
        <colgroup>
          <col className="w-[50%]" />
          <col className="w-[28%]" />
          <col className="w-[22%]" />
        </colgroup>
        <thead>
          <tr>
            <th className="px-4 py-3">Medicine</th>
            <th className="px-4 py-3">Maker</th>
            <th className="px-4 py-3">Price</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label}>
            <tr className="bg-slate-100">
              <th className="px-4 py-2 text-left text-xs font-black text-slate-700" colSpan={3} scope="rowgroup">
                {group.label}
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr className="align-top" key={row.id}>
                <td className="break-words px-4 py-2.5 leading-5 text-slate-900">{row.name}</td>
                <td className="break-words px-4 py-2.5 leading-5 text-slate-600">
                  <bdi>{row.maker}</bdi>
                </td>
                <td className="px-4 py-2.5">
                  <Price row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="@3xl:hidden">
        {groups.map((group) => (
          <section key={group.label}>
            <h3 className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs font-black text-slate-700">{group.label}</h3>
            <ul className="text-sm">
              {group.rows.map((row) => (
                <PackCard key={row.id} row={row} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

type Tables = { tables: PriceTable[]; showAll: (table: PriceTable) => string };

function ShowAll({ href, table }: { href: string; table: PriceTable }) {
  if (table.rows.length <= ROWS_OF_MANY) return null;
  return (
    <Link className="text-xs font-bold text-orange-700 underline underline-offset-2" href={href}>
      All {table.rows.length}
      <span className="sr-only"> packs around {table.productName}</span>
    </Link>
  );
}

function OurMark({ row }: { row: PackRow }) {
  return row.ours ? <span className="ml-2 text-xs font-bold text-rose-700">Ours</span> : null;
}

/** Every product in one table under one heading: its first few packs, ours before the others. */
function EveryProduct({ showAll, tables }: Tables) {
  return (
    <>
      <div className={cn("hidden bg-white @3xl:block", adminPanelDepthClassName)}>
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">Prices around each product</caption>
          <colgroup>
            <col className="w-[50%]" />
            <col className="w-[28%]" />
            <col className="w-[22%]" />
          </colgroup>
          <thead>
            <tr>
              <th className="px-4 py-3">Medicine</th>
              <th className="px-4 py-3">Maker</th>
              <th className="px-4 py-3">Price</th>
            </tr>
          </thead>
          {tables.map((table) => (
            <tbody key={table.productName}>
              <tr className="bg-slate-100">
                <th className="px-4 py-2 text-left font-normal" colSpan={3} scope="rowgroup">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-black text-slate-900">
                      {table.productName}
                      {table.ingredients[0] ? <span className="ml-2 text-xs font-normal text-slate-600">{table.ingredients[0]}</span> : null}
                    </span>
                    <ShowAll href={showAll(table)} table={table} />
                  </span>
                </th>
              </tr>
              {table.rows.slice(0, ROWS_OF_MANY).map((row) => (
                <tr className="align-top" key={row.id}>
                  <td className="break-words px-4 py-2.5 leading-5 text-slate-900">
                    {row.name}
                    <OurMark row={row} />
                  </td>
                  <td className="break-words px-4 py-2.5 leading-5 text-slate-600">
                    <bdi>{row.maker}</bdi>
                  </td>
                  <td className="px-4 py-2.5">
                    <Price row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <div className="space-y-6 @3xl:hidden">
        {tables.map((table) => (
          <section key={table.productName}>
            <header className="mb-2 flex items-baseline justify-between gap-4">
              <h2 className="text-sm font-black text-slate-900">
                {table.productName}
                {table.ingredients[0] ? <span className="ml-2 text-xs font-normal text-slate-600">{table.ingredients[0]}</span> : null}
              </h2>
              <ShowAll href={showAll(table)} table={table} />
            </header>
            <ul className={cn("border border-slate-200 bg-white text-sm", adminPanelDepthClassName)}>
              {table.rows.slice(0, ROWS_OF_MANY).map((row) => (
                <PackCard key={row.id} marked row={row} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

export function PriceBoard({ data, basePath }: { data: MarketWatchPage; basePath: string }) {
  const priced = data.prices.filter((table) => table.rows.length > 0);
  const without = data.prices.filter((table) => table.rows.length === 0).map((table) => table.productName);
  const [only] = priced;
  return (
    <section className="@container space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">
        What a pack costs the patient, as egyptdwa.com lists it. It is not the Drug Authority&apos;s list, and a few old prices are still on it, so open the price before you use it.
      </p>
      {!only ? <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">No price was found for this choice.</p> : null}
      {only && data.prices.length === 1 ? <OneProduct table={only} /> : null}
      {only && data.prices.length > 1 ? <EveryProduct showAll={(table) => `${basePath}?${filterQuery(data.filters, { product: table.watchId ?? "all" })}`} tables={priced} /> : null}
      {without.length > 0 && only ? <p className="text-sm text-slate-600">The site lists no pack for {without.join(", ")} or the names around them.</p> : null}
    </section>
  );
}
