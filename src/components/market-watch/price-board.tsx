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

function Change({ row }: { row: PackRow }) {
  if (!row.change) return <span className="text-slate-400">None recorded</span>;
  return (
    <>
      <span className="block font-bold text-slate-900">Was {egp(row.change.from)}</span>
      <span className="block text-xs text-slate-600">{utcDate(row.change.day)}</span>
    </>
  );
}

function Price({ row }: { row: PackRow }) {
  return (
    <a className="font-black tabular-nums text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-orange-600" href={row.url} rel="noreferrer" target="_blank">
      {egp(row.price)}
      <span className="sr-only">, open {row.name} at egyptdwa.com</span>
    </a>
  );
}

function Name({ row }: { row: PackRow }) {
  return (
    <>
      <span className="block break-words font-bold text-slate-900">{row.name}</span>
      {row.ours ? <span className="block text-xs font-bold text-rose-700">Our product</span> : null}
    </>
  );
}

function Table({ table, rows }: { table: PriceTable; rows: PackRow[] }) {
  return (
    <>
      <table className="hidden w-full table-fixed border-collapse text-sm @3xl:table">
        <caption className="sr-only">Prices around {table.productName}</caption>
        <colgroup>
          <col className="w-[42%]" />
          <col className="w-[26%]" />
          <col className="w-[15%]" />
          <col className="w-[17%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 text-left text-phx-xs font-black uppercase tracking-wide text-slate-500">
            <th className="px-5 py-2">Medicine</th>
            <th className="px-3 py-2">Maker</th>
            <th className="px-3 py-2">Price</th>
            <th className="px-3 py-2">Last change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className={cn("border-b border-slate-200 align-top last:border-b-0", row.ours && "bg-slate-50")} key={row.id}>
              <td className="px-5 py-3">
                <Name row={row} />
              </td>
              <td className="break-words px-3 py-3 text-slate-700">
                <bdi>{row.maker}</bdi>
              </td>
              <td className="px-3 py-3">
                <Price row={row} />
              </td>
              <td className="px-3 py-3">
                <Change row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="@3xl:hidden">
        {rows.map((row) => (
          <li className={cn("space-y-1 border-b border-slate-200 px-4 py-3 text-sm last:border-b-0", row.ours && "bg-slate-50")} key={row.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="min-w-0 flex-1 basis-40">
                <Name row={row} />
              </div>
              <Price row={row} />
            </div>
            <p className="break-words text-xs text-slate-600">
              <bdi>{row.maker}</bdi>
            </p>
            {row.change ? (
              <p className="text-xs font-bold text-slate-700">
                Was {egp(row.change.from)} until {utcDate(row.change.day)}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

export function PriceBoard({ data, basePath }: { data: MarketWatchPage; basePath: string }) {
  const one = data.prices.length === 1;
  const priced = data.prices.filter((table) => table.rows.length > 0);
  const without = data.prices.filter((table) => table.rows.length === 0).map((table) => table.productName);
  return (
    <section className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">
        What a pack costs the patient, as egyptdwa.com lists it. It is not the Drug Authority&apos;s list, and a few old prices are still on it, so open the price before you use it.
      </p>
      {priced.length === 0 ? <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">No price was found for this choice.</p> : null}
      {priced.map((table) => {
        const rows = one ? table.rows : table.rows.slice(0, ROWS_OF_MANY);
        return (
          <section className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)} key={table.productName}>
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-300 px-4 py-3 @3xl:px-5">
              <h2 className="break-words text-base font-black text-slate-900">
                {table.productName}
                {table.ingredients[0] ? <span className="ml-2 text-sm font-normal text-slate-500">{table.ingredients[0]}</span> : null}
              </h2>
              {rows.length < table.rows.length ? (
                <Link className="text-sm font-black text-orange-700 underline underline-offset-2" href={`${basePath}?${filterQuery(data.filters, { product: table.watchId ?? "all" })}`}>
                  Show all {table.rows.length}
                </Link>
              ) : (
                <span className="text-sm tabular-nums text-slate-500">
                  {table.rows.length} {table.rows.length === 1 ? "pack" : "packs"}
                </span>
              )}
            </header>
            <Table rows={rows} table={table} />
          </section>
        );
      })}
      {without.length > 0 && priced.length > 0 ? <p className="text-sm text-slate-600">The site lists no pack for {without.join(", ")} or the names around them.</p> : null}
    </section>
  );
}
