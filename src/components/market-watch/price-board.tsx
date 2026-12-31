import Link from "next/link";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { utcDate } from "@/lib/format/cairo-datetime";
import { egp, egpNumber } from "@/lib/market-watch/packs";
import type { OurPack, PackGroup, PackRow, PriceTable } from "@/lib/market-watch/price-tables";
import { filterQuery } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";
import { cn } from "@/lib/utils";

// Our price beside the competitors', for one tablet and not for one box (owner, 2026-12-27). With every product chosen:
// one line for each pack of ours and where it stands. With one product: every pack of its own kind, the cheapest first.
// A competitor's price is a link to the page it was read from: the site's terms ask for that.

const LINK = "underline decoration-slate-300 underline-offset-2 hover:decoration-orange-600";

function PackPrice({ row }: { row: PackRow }) {
  return (
    <>
      {row.url ? (
        <a className={cn("leading-5 tabular-nums text-slate-900", LINK)} href={row.url} rel="noreferrer" target="_blank">
          {egp(row.price)}
          <span className="sr-only">, open {row.name} at egyptdwa.com</span>
        </a>
      ) : (
        <span className="leading-5 tabular-nums text-slate-900">{egp(row.price)}</span>
      )}
      {row.change ? (
        <span className="block text-xs leading-5 text-slate-600">
          {egp(row.change.from)} until {utcDate(row.change.day)}
        </span>
      ) : null}
    </>
  );
}

/** "9.2 EGP", with what it is for where no heading above says it. */
function Each({ row, withUnit = false }: { row: PackRow; withUnit?: boolean }) {
  if (row.old) return <span className="text-xs leading-5 text-slate-600">Old price on the site</span>;
  if (row.each === null) return <span className="text-xs leading-5 text-slate-600">Size not given</span>;
  return (
    <>
      <span className="font-black leading-5 tabular-nums text-slate-900">{egp(row.each)}</span>
      {withUnit ? <span className="block text-xs leading-5 text-slate-600">per {row.unit}</span> : null}
    </>
  );
}

function cheaperText({ cheaper, others }: OurPack): string {
  if (others === 1) return cheaper === 1 ? "The one competitor costs less" : "The one competitor costs more";
  return cheaper === 0 ? `Ours is the cheapest of ${others + 1}` : `${cheaper} of ${others} competitors cost less`;
}

function Competitors({ pack }: { pack: OurPack }) {
  const { high, low, others, row } = pack;
  if (low === null || high === null) return <span className="text-xs leading-5 text-slate-600">None of the same strength is listed</span>;
  return (
    <>
      <span className="leading-5 tabular-nums text-slate-900">{others === 1 || low === high ? egp(low) : `${egpNumber(low)} to ${egp(high)}`}</span>
      {row.each === null ? null : <span className="block text-xs leading-5 text-slate-600">{cheaperText(pack)}</span>}
    </>
  );
}

type Many = { tables: PriceTable[]; hrefOf: (table: PriceTable) => string };

function AllPacks({ href, table }: { href: string; table: PriceTable }) {
  return (
    <Link className="text-xs font-bold leading-5 text-orange-700 underline underline-offset-2" href={href}>
      {table.packs === 1 ? "1 pack" : `All ${table.packs} packs`}
      <span className="sr-only"> around {table.productName}</span>
    </Link>
  );
}

/** Each pack of ours on one line: its price, the price of one, and the competitors' beside it. */
function EveryProduct({ hrefOf, tables }: Many) {
  return (
    <>
      <div className={cn("hidden bg-white @3xl:block", adminPanelDepthClassName)}>
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">Our prices beside the competitors&apos;</caption>
          <colgroup>
            <col className="w-[38%]" />
            <col className="w-[15%]" />
            <col className="w-[17%]" />
            <col className="w-[30%]" />
          </colgroup>
          <thead>
            <tr>
              <th className="px-4 py-3">Our pack</th>
              <th className="px-4 py-3">Pack price</th>
              <th className="px-4 py-3">Price of one</th>
              <th className="px-4 py-3">Competitors, price of one</th>
            </tr>
          </thead>
          {tables.map((table) => (
            <tbody key={table.productName}>
              <tr className="bg-slate-100">
                <th className="px-4 py-2 text-left font-normal" colSpan={4} scope="rowgroup">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-black text-slate-900">
                      {table.productName}
                      {table.ingredients[0] ? <span className="ml-2 text-xs font-normal text-slate-600">{table.ingredients[0]}</span> : null}
                    </span>
                    <AllPacks href={hrefOf(table)} table={table} />
                  </span>
                </th>
              </tr>
              {table.ours.map((pack) => (
                <tr className="align-top" key={pack.row.key}>
                  <td className="break-words px-4 py-2.5 leading-5 text-slate-900">{pack.row.name}</td>
                  <td className="px-4 py-2.5">
                    <PackPrice row={pack.row} />
                  </td>
                  <td className="px-4 py-2.5">
                    <Each row={pack.row} withUnit />
                  </td>
                  <td className="px-4 py-2.5">
                    <Competitors pack={pack} />
                  </td>
                </tr>
              ))}
              {table.ours.length === 0 ? (
                <tr>
                  <td className="px-4 py-2.5 leading-5 text-slate-600">No price of ours yet</td>
                  <td colSpan={3} />
                </tr>
              ) : null}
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
              <AllPacks href={hrefOf(table)} table={table} />
            </header>
            <ul className={cn("border border-slate-200 bg-white text-sm", adminPanelDepthClassName)}>
              {table.ours.map((pack) => (
                <li className="space-y-3 border-b border-slate-200 px-4 py-3 last:border-b-0" key={pack.row.key}>
                  <p className="break-words font-bold leading-5 text-slate-900">{pack.row.name}</p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <div>
                      <dt className="text-xs leading-5 text-slate-600">Pack price</dt>
                      <dd>
                        <PackPrice row={pack.row} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs leading-5 text-slate-600">Price of one</dt>
                      <dd>
                        <Each row={pack.row} withUnit />
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs leading-5 text-slate-600">Competitors, price of one</dt>
                      <dd>
                        <Competitors pack={pack} />
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
              {table.ours.length === 0 ? <li className="px-4 py-3 text-slate-600">No price of ours yet</li> : null}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function OurMark({ row }: { row: PackRow }) {
  return row.ours ? <span className="ml-2 text-xs font-bold text-rose-700">Ours</span> : null;
}

/** What one price in this group is for, and where ours stands: said once above the rows. */
function GroupHead({ group, ours }: { group: PackGroup; ours: OurPack[] }) {
  const units = [...new Set(group.rows.flatMap((row) => (row.unit ? [row.unit] : [])))];
  const [first, second] = ours.filter((pack) => pack.row.each !== null && pack.others > 0 && group.rows.some((row) => row.key === pack.row.key));
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-4">
      <span className="text-sm font-black text-slate-900">
        {group.label}
        {units.length > 0 ? <span className="ml-2 text-xs font-normal text-slate-600">per {units.join(" or ")}</span> : null}
      </span>
      {first && !second ? <span className="text-xs font-normal text-slate-600">{cheaperText(first)}</span> : null}
    </span>
  );
}

function Groups({ caption, groups, ours }: { caption: string; groups: PackGroup[]; ours: OurPack[] }) {
  return (
    <div className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
      <table className="hidden w-full table-fixed border-collapse text-sm @3xl:table">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          <col className="w-[42%]" />
          <col className="w-[26%]" />
          <col className="w-[16%]" />
          <col className="w-[16%]" />
        </colgroup>
        <thead>
          <tr>
            <th className="px-4 py-3">Medicine</th>
            <th className="px-4 py-3">Maker</th>
            <th className="px-4 py-3">Pack price</th>
            <th className="px-4 py-3">Price of one</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label}>
            <tr className="bg-slate-100">
              <th className="px-4 py-2 text-left font-normal" colSpan={4} scope="rowgroup">
                <GroupHead group={group} ours={ours} />
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr className={cn("align-top", row.ours && "bg-orange-50")} key={row.key}>
                <td className={cn("break-words px-4 py-2.5 leading-5 text-slate-900", row.ours && "font-bold")}>
                  {row.name}
                  <OurMark row={row} />
                </td>
                <td className="break-words px-4 py-2.5 leading-5 text-slate-600">
                  <bdi>{row.maker}</bdi>
                </td>
                <td className="px-4 py-2.5">
                  <PackPrice row={row} />
                </td>
                <td className="px-4 py-2.5">
                  <Each row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="@3xl:hidden">
        {groups.map((group) => (
          <section key={group.label}>
            <h3 className="border-b border-slate-200 bg-slate-100 px-4 py-2">
              <GroupHead group={group} ours={ours} />
            </h3>
            <ul className="text-sm">
              {group.rows.map((row) => (
                <li className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-slate-200 px-4 py-3", row.ours && "bg-orange-50")} key={row.key}>
                  <div className="min-w-0">
                    <p className={cn("break-words leading-5 text-slate-900", row.ours && "font-bold")}>
                      {row.name}
                      <OurMark row={row} />
                    </p>
                    <p className="break-words text-xs leading-5 text-slate-600">
                      <bdi>{row.maker}</bdi>
                    </p>
                  </div>
                  <div className="max-w-32 text-right">
                    <Each row={row} />
                    <span className="block text-xs">
                      <PackPrice row={row} />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** One product: its own strengths open, ours in its place among them; what we do not sell is folded. */
function OneProduct({ table }: { table: PriceTable }) {
  const ours = table.groups.filter((group) => group.ours);
  const rest = table.groups.filter((group) => !group.ours);
  const folded = rest.reduce((sum, group) => sum + group.rows.length, 0);
  if (ours.length === 0) return <Groups caption={`Prices around ${table.productName}`} groups={rest} ours={[]} />;
  return (
    <>
      <Groups caption={`Prices beside ${table.productName}`} groups={ours} ours={table.ours} />
      {folded > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-bold text-orange-700">
            Strengths and forms we do not sell: {folded} {folded === 1 ? "pack" : "packs"}
          </summary>
          <div className="mt-3">
            <Groups caption={`Other strengths and forms around ${table.productName}`} groups={rest} ours={[]} />
          </div>
        </details>
      ) : null}
    </>
  );
}

export function PriceBoard({ data, basePath }: { data: MarketWatchPage; basePath: string }) {
  const priced = data.prices.filter((table) => table.packs > 0);
  const without = data.prices.filter((table) => table.packs === 0).map((table) => table.productName);
  const [only] = priced;
  return (
    <section className="@container space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">
        What the patient pays. Ours come from our own price list where it has them; the rest are as egyptdwa.com lists them, not the Drug Authority. Some are old, and an old price looks cheap, so open a price before you use it.
      </p>
      {!only ? <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">No price was found for this choice.</p> : null}
      {only && data.prices.length === 1 ? <OneProduct table={only} /> : null}
      {only && data.prices.length > 1 ? <EveryProduct hrefOf={(table) => `${basePath}?${filterQuery(data.filters, { product: table.watchId ?? "all" })}`} tables={priced} /> : null}
      {without.length > 0 && only ? <p className="text-sm text-slate-600">The site lists no pack for {without.join(", ")} or the names around them.</p> : null}
    </section>
  );
}
