"use client";

/**
 * Phoenix CRM — the Potential summary (the CEO, 27 Dec 2026): the ranges of prescriptions a month across the top, and in
 * each cell how many customers are there. It opens from the largest to the smallest (owner, the same day): the lines with
 * their products, then a product's regions with their managers, then a region's reps. Pressing a NAME goes one step down
 * in this tab; pressing a FIGURE opens its customers in a new one, at every step.
 *
 * A line, a region and a rep are filtered over every step (`potential-ranges-filter.tsx`), and the figures, their links and
 * the Excel file are all the filtered page, never the whole one.
 *
 * Pressing a heading puts the rows by it, the most first. Every figure of every step is already here, so a step answers at
 * once. The customers above 15 whom nobody visited in 30 days (owner, the same evening: "build 1 and 2") are the one
 * figure that arrives after: the table never waits for the visits.
 *
 * Both shells paint a table's heading black, so its buttons take the heading's own pale colour and never a dark one.
 */

import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ChevronRight } from "lucide-react";

import { countText, percentText, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel } from "@/components/phoenix-crm/potential-parts";
import { RangeFilters } from "@/components/phoenix-crm/potential-ranges-filter";
import { ExcelButton, NewTabLink, RangeBar, RangeMark } from "@/components/phoenix-crm/potential-ranges-parts";
import { CrmCardsOnPhone, CrmEmpty, CrmPanel, CrmTable, crmTdClassName } from "@/components/phoenix-crm/ui";
import {
  byRange,
  customersNotVisited,
  EVERY_TEAM,
  filledOf,
  NOT_VISITED_DAYS,
  NOT_VISITED_TEXT,
  POTENTIAL_RANGES,
  RANGES_NOTE,
  rangeCustomersHref,
  rangeSummaryFileHref,
  rangeSummaryHref,
  rangeText,
  rangeView,
  readRangeAsked,
  TOP_RANGE,
  type NotVisited,
  type PotentialRange,
  type PotentialRangesPage,
  type RangeCounts,
  type RangeOrder,
  type RangeProduct,
  type RangeRep,
  type RangeTeam,
  type VacantAreas,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

type Whose = { team?: string; rep?: string };
type Go = (event: MouseEvent<HTMLAnchorElement>, href: string) => void;

/** The name, one column a range, the ones not visited, the total: a range added to the list brings its own column. Measured at 920px, where "customers" is the longest word. */
const WIDTHS = ["23%", ...POTENTIAL_RANGES.map(() => "10.8%"), "11.5%", "11.5%"];
const CELL = "border-b border-slate-100 p-0 align-middle";
const HEAD = "border-b border-slate-200 bg-slate-50 px-3 py-2.5 align-middle font-black text-slate-800";
const PRESSED = "transition-colors hover:bg-orange-50 focus-visible:bg-orange-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-500";

function shareText(count: number, filled: number): string {
  return filled > 0 ? percentText((count / filled) * 100) : "—";
}

/** One figure: the count, and under it its share of the row, so a row is read as a shape before it is read as numbers. */
function RangeCell({ counts, href, range, size = "rep", whose }: { counts: RangeCounts; href: string; range: PotentialRange; size?: "rep" | "team" | "all"; whose: string }) {
  const count = counts[range];
  const filled = filledOf(counts);
  const figure = (
    <span className="grid min-w-0 gap-1.5">
      <span className={cn("leading-none tabular-nums", size === "all" ? "text-2xl" : size === "team" ? "text-sm" : "text-lg", count === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(count)}</span>
      {size === "team" ? null : (
        <span aria-hidden className="block h-1.5 bg-slate-100">
          {count > 0 ? <RangeMark className="block h-1.5 w-auto min-w-0.5" range={range} style={{ width: `${(count / filled) * 100}%` }} /> : null}
        </span>
      )}
    </span>
  );
  const box = cn("block min-w-0 px-3", size === "all" ? "py-4" : size === "team" ? "py-2.5" : "py-3");
  if (count === 0) return <span className={box}>{figure}</span>;
  return (
    <NewTabLink className={cn(box, PRESSED)} href={href} label={`${whose}: ${plural(count, "customer", "customers")} at ${rangeText(range)}, ${shareText(count, filled)}`}>
      {figure}
    </NewTabLink>
  );
}

/** Of the ones above 15, how many nobody visited lately, and under it what part of them that is. It arrives after the table: until then its place is kept, and a failed read is never a zero. */
function NotVisitedCell({ above, count, href, reading, size, whose }: { above: number; count: number | null; href: string; reading: boolean; size: "rep" | "team" | "all"; whose: string }) {
  const box = cn("block min-w-0 px-3", size === "all" ? "py-4" : size === "team" ? "py-2.5" : "py-3");
  const type = cn("leading-none tabular-nums", size === "all" ? "text-2xl" : size === "team" ? "text-sm" : "text-lg");
  if (count === null) return <span className={cn(box, "text-xs font-semibold text-slate-500")}>{reading ? <span className="sr-only">Reading the visits</span> : "Not read"}</span>;
  const figure = (
    <span className="grid min-w-0 gap-1.5">
      <span className={cn(type, count === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(count)}</span>
      {size === "team" ? null : (
        <span aria-hidden className="block h-1.5 bg-slate-100">
          {count > 0 ? <RangeMark className="block h-1.5 w-auto min-w-0.5" range={TOP_RANGE} style={{ width: `${(count / above) * 100}%` }} /> : null}
        </span>
      )}
    </span>
  );
  if (count === 0) return <span className={box}>{figure}</span>;
  return (
    <NewTabLink className={cn(box, PRESSED)} href={href} label={`${whose}: ${plural(count, "customer", "customers")} above 15 Rx not visited in ${NOT_VISITED_DAYS} days, ${shareText(count, above)} of them`}>
      {figure}
    </NewTabLink>
  );
}

function NotFilled({ rep }: { rep: RangeRep }) {
  const left = rep.customers - rep.filled;
  if (rep.filled === 0) return <span className="block text-xs font-semibold text-slate-500">Nothing filled yet</span>;
  return left > 0 ? <span className="block text-xs font-semibold text-slate-500">{`${countText(left)} of ${countText(rep.customers)} not filled yet`}</span> : null;
}

/** The other products of the line, on the same step. */
function ProductTabs({ hrefOf, onGo, product, products }: { hrefOf: (product: RangeProduct) => string; onGo: Go; product: RangeProduct; products: ReadonlyArray<RangeProduct> }) {
  return (
    <nav aria-label="Product" className="flex min-w-0 flex-wrap gap-1.5">
      {products.map((entry) => {
        const chosen = entry.family === product.family;
        return (
          <a
            aria-current={chosen ? "true" : undefined}
            className={cn("inline-flex min-h-11 items-center border px-3 py-2 text-sm font-black transition-colors sm:px-4", chosen ? "border-orange-500 bg-orange-500 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50")}
            href={hrefOf(entry)}
            key={entry.family}
            onClick={(event) => onGo(event, hrefOf(entry))}
          >
            {entry.family}
          </a>
        );
      })}
    </nav>
  );
}

/** The way back up, from the largest to the smallest: the lines, the line, the region. Each part above this one is pressed. */
function Steps({ here, onGo, up }: { here: string; onGo: Go; up: ReadonlyArray<{ href: string; label: string }> }) {
  return (
    <nav aria-label="Where you are" className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-black">
      {up.map(({ href, label }) => (
        <span className="flex min-w-0 items-center gap-1.5" key={href}>
          <a className="inline-flex min-h-9 items-center border-b-2 border-orange-300 text-slate-700 transition-colors hover:border-orange-500 hover:text-orange-700" href={href} onClick={(event) => onGo(event, href)}>
            {label}
          </a>
          <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
        </span>
      ))}
      <span aria-current="page" className="min-w-0 break-words text-slate-950">
        {here}
      </span>
    </nav>
  );
}

type Row = {
  key: string;
  name: string;
  note?: string;
  under?: ReactNode;
  counts: RangeCounts;
  notVisited: number | null;
  /** Whose customers its figures open. */
  whose: Whose;
  /** The step below, opened by pressing the name. */
  down?: string;
};
type Group = { key: string; name: string; note: string; total?: { counts: RangeCounts; notVisited: number | null; whose: Whose }; product?: string; rows: Array<Row & { product: string }> };

/** The name of a row; where there is a step below it, the whole of it is pressed to go there. */
function RowName({ name, note, onGo, row, strong }: { name: string; note?: string; onGo: Go; row: Pick<Row, "down" | "under">; strong?: boolean }) {
  const words = (
    <span className="min-w-0">
      <span className={cn("block break-words font-black text-slate-950", strong ? "text-base leading-6" : "text-[0.9375rem] leading-5")}>{name}</span>
      {note ? <span className="block break-words text-xs font-semibold text-slate-500">{note}</span> : null}
      {row.under}
    </span>
  );
  if (!row.down) return words;
  const { down } = row;
  return (
    <a className="group flex min-w-0 items-center justify-between gap-2" href={down} onClick={(event) => onGo(event, down)}>
      <span className="min-w-0 group-hover:underline group-hover:decoration-orange-500 group-hover:decoration-2 group-hover:underline-offset-4">{words}</span>
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-orange-500 transition-transform group-hover:translate-x-0.5" />
    </a>
  );
}

/** One step's table: a total where the step has one, then its rows, under a heading of their own where they come in groups. */
function RangeBoard({
  basePath,
  first,
  foot,
  groups,
  onGo,
  onOrder,
  order,
  reading,
  total,
}: {
  basePath: string;
  /** What a row is. */
  first: string;
  foot?: string | null;
  groups: ReadonlyArray<Group>;
  onGo: Go;
  /** Absent where the rows are not one list to put in order. */
  onOrder?: (order: RangeOrder) => void;
  order: RangeOrder | null;
  /** The visits are still on their way. */
  reading: boolean;
  total?: Row & { product: string };
}) {
  const linkOf = (product: string, range: PotentialRange, whose: Whose) => rangeCustomersHref(basePath, { product, range, ...whose });
  const notVisitedOf = (product: string, whose: Whose) => rangeCustomersHref(basePath, { product, range: TOP_RANGE, ...whose }, { notVisited: true });
  const cells = (product: string, name: string, { counts, notVisited, whose }: Pick<Row, "counts" | "notVisited" | "whose">, size: "rep" | "team" | "all") => [
    ...POTENTIAL_RANGES.map(({ value }) => (
      <td className={cn(CELL, size === "team" && "bg-slate-50")} key={value}>
        <RangeCell counts={counts} href={linkOf(product, value, whose)} range={value} size={size} whose={name} />
      </td>
    )),
    <td className={cn(CELL, "border-l", size === "team" && "bg-slate-50")} key="not-visited">
      <NotVisitedCell above={counts[TOP_RANGE]} count={counts[TOP_RANGE] === 0 ? 0 : notVisited} href={notVisitedOf(product, whose)} reading={reading} size={size} whose={name} />
    </td>,
  ];
  const heading = (value: RangeOrder, words: ReactNode, most: string, box: string) => (
    <th aria-sort={onOrder ? (order === value ? "descending" : "none") : undefined} className="border-b border-slate-200 bg-slate-50 p-0 align-middle" key={value} scope="col">
      {onOrder ? (
        <button
          className={cn("w-full px-3 py-2.5 text-left font-black transition-colors hover:bg-white/10", box, order === value && "text-orange-400")}
          onClick={() => onOrder(value)}
          title={order === value ? "Back to the order by name" : most}
          type="button"
        >
          {words}
          {order === value ? <ArrowDown aria-hidden className="inline h-3.5 w-3.5 shrink-0" /> : null}
        </button>
      ) : (
        <span className={cn("px-3 py-2.5 text-left font-black", box)}>{words}</span>
      )}
    </th>
  );
  return (
    <div className="@container min-w-0">
      <CrmCardsOnPhone until="920">
        {total ? <PhoneRow notVisitedHref={notVisitedOf(total.product, total.whose)} onGo={onGo} open={(range) => linkOf(total.product, range, total.whose)} row={total} strong /> : null}
        {groups.map((group) => (
          <div className="divide-y divide-slate-100" key={group.key}>
            {group.name ? (
              <div className="bg-slate-50 px-4 py-2.5 sm:px-5">
                <p className={cn("break-words font-black text-slate-800", group.total ? "text-sm" : "text-lg leading-6")}>{group.name}</p>
                <p className="break-words text-xs font-semibold text-slate-500">{group.note}</p>
              </div>
            ) : null}
            {group.rows.map((row) => (
              <PhoneRow key={row.key} notVisitedHref={notVisitedOf(row.product, row.whose)} onGo={onGo} open={(range) => linkOf(row.product, range, row.whose)} row={row} />
            ))}
          </div>
        ))}
      </CrmCardsOnPhone>
      <CrmTable className="[&_:is(td,th):first-child]:pl-5 [&_tbody_tr:last-child_td]:border-b-0" columns={WIDTHS} from="920">
        <thead>
          <tr>
            <th className={HEAD} scope="col">
              <span className="text-sm">{first}</span>
            </th>
            {POTENTIAL_RANGES.map(({ label, value }) =>
              heading(
                value,
                <>
                  <RangeMark className="outline outline-white/50" range={value} />
                  <span className="min-w-0">{`${label} Rx`}</span>
                </>,
                `Most customers at ${label} Rx first`,
                "flex min-h-12 items-center gap-2 text-sm",
              ),
            )}
            {heading("not-visited", `Above 15, ${NOT_VISITED_TEXT.toLowerCase()} `, "The most not visited first", "block min-h-12 text-xs leading-4")}
            <th className={HEAD} scope="col">
              <span className="text-sm">Filled customers</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {total ? (
            <tr>
              <td className={cn(CELL, "px-3 py-4")}>
                <RowName name={total.name} note={total.note} onGo={onGo} row={total} strong />
                <RangeBar className="mt-2 mr-4" counts={total.counts} label={`${total.product}: ${rangesSaid(total.counts)}`} />
              </td>
              {cells(total.product, total.name, total, "all")}
              <td className={cn(CELL, "px-3 pr-5 text-right text-2xl font-black text-slate-950 tabular-nums")}>{countText(filledOf(total.counts))}</td>
            </tr>
          ) : null}
          {groups.map((group) => [
            group.name ? (
              <tr key={group.key}>
                {group.total && group.product ? (
                  <>
                    <td className={cn(CELL, "bg-slate-50 px-3 py-2.5")}>
                      <span className="block break-words text-sm font-black text-slate-800">{group.name}</span>
                      <span className="block break-words text-xs font-semibold text-slate-500">{group.note}</span>
                    </td>
                    {cells(group.product, group.name, group.total, "team")}
                    <td className={cn(CELL, "bg-slate-50 px-3 pr-5 text-right text-sm font-black text-slate-950 tabular-nums")}>{countText(filledOf(group.total.counts))}</td>
                  </>
                ) : (
                  <th className={cn(CELL, "bg-slate-50 px-3 py-2.5 text-left")} colSpan={WIDTHS.length} scope="rowgroup">
                    <span className="block break-words text-lg font-black leading-6 text-slate-800">{group.name}</span>
                    <span className="block break-words text-xs font-semibold text-slate-500">{group.note}</span>
                  </th>
                )}
              </tr>
            ) : null,
            ...group.rows.map((row) => {
              const filled = filledOf(row.counts);
              return (
                <tr className={cn(row.down && "transition-colors hover:bg-orange-50/40")} key={row.key}>
                  <td className={cn(crmTdClassName, "align-middle")}>
                    <RowName name={row.name} note={row.note} onGo={onGo} row={row} />
                  </td>
                  {cells(row.product, row.name, row, "rep")}
                  <td className={cn(CELL, "px-3 pr-5 text-right text-lg tabular-nums", filled === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(filled)}</td>
                </tr>
              );
            }),
          ])}
        </tbody>
      </CrmTable>
      {foot ? <p className="break-words border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600 sm:px-5">{foot}</p> : null}
    </div>
  );
}

function vacantText(vacant: VacantAreas): string | null {
  if (vacant.filled === 0) return null;
  return `${plural(vacant.areas, "vacant area", "vacant areas")} with ${plural(vacant.filled, "filled customer", "filled customers")} ${vacant.areas === 1 ? "is" : "are"} not counted here.`;
}

const managerText = (team: Pick<RangeTeam, "teamManager">) => team.teamManager ?? "District manager seat vacant";
const repsText = (count: number) => plural(count, "rep", "reps");

const NOT_READ = "Who was not visited could not be read just now. Open the page again.";

/** The one figure of the whole page (owner, 27 Dec 2026): the big customers nobody went to, of every product, each once. */
function NotVisitedStrip({ customers, href }: { /** Undefined while it is read, null when it could not be. */ customers: number | null | undefined; href: string }) {
  const box = "flex min-h-18 min-w-0 items-center justify-between gap-4 border-b border-slate-200 px-4 py-3.5 sm:px-5";
  if (!customers) {
    return <p className={cn(box, "text-sm font-semibold text-slate-600")}>{customers === undefined ? "Reading the visits" : customers === null ? NOT_READ : `Every customer above 15 Rx was visited in the last ${NOT_VISITED_DAYS} days.`}</p>;
  }
  const said = `${customers === 1 ? "customer" : "customers"} above 15 Rx ${customers === 1 ? "was" : "were"} not visited in the last ${NOT_VISITED_DAYS} days`;
  return (
    <NewTabLink className={cn(box, PRESSED)} href={href} label={`${countText(customers)} ${said}`}>
      <span className="flex min-w-0 items-center gap-4">
        <span className="shrink-0 text-3xl font-black leading-none text-slate-950 tabular-nums">{countText(customers)}</span>
        <span className="min-w-0 text-sm font-bold leading-5 text-slate-700">{said}</span>
      </span>
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-orange-500" />
    </NewTabLink>
  );
}

/** What a read that is still running gave, once it has: undefined until then. */
function useWhenRead<T>(read: Promise<T>): T | undefined {
  const [given, setGiven] = useState<{ read: Promise<T>; value: T } | null>(null);
  useEffect(() => {
    let here = true;
    read.then((value) => {
      if (here) setGiven({ read, value });
    });
    return () => {
      here = false;
    };
  }, [read]);
  return given?.read === read ? given.value : undefined;
}

/** `notVisited` is still being read when the page is drawn; it never fails, it gives null (`loadPotentialRangeNotVisited`). */
export function PotentialRanges({ basePath, notVisited: read, page: drawn }: { basePath: string; notVisited: Promise<NotVisited | null>; page: PotentialRangesPage }) {
  const notVisited = useWhenRead(read);
  const reading = notVisited === undefined;
  // Read from the address and never kept twice, so Back, a reload and a shared link all show the step they name.
  const asked = useSearchParams();
  const { at, page, pick } = useMemo(() => rangeView({ ...drawn, notVisited }, readRangeAsked(Object.fromEntries(asked))), [asked, drawn, notVisited]);
  const here = asked.toString();
  const [sorted, setSorted] = useState<{ here: string; by: RangeOrder } | null>(null);
  const order = sorted?.here === here ? sorted.by : null;
  const onOrder = (by: RangeOrder) => setSorted(order === by ? null : { here, by });
  /** Every figure is already on the page, so a step opens at once; the browser's own Back goes up again. */
  const onGo: Go = (event, href) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    window.history.pushState(null, "", href);
    window.scrollTo({ top: 0 });
  };

  const filters = <RangeFilters onPick={(next) => window.history.pushState(null, "", rangeSummaryHref(basePath, next))} page={drawn} pick={pick} product={at.step === "lines" ? null : at.product} />;
  const oneRep = pick.rep === null ? undefined : page.rows.find((row) => row.seatId === pick.rep);

  if (page.products.length === 0) {
    return (
      <CrmPanel>
        <CrmEmpty title="No product here" />
      </CrmPanel>
    );
  }

  if (at.step === "lines") {
    // A district manager has one region, so his products open straight on his reps.
    const next = at.lines.some((line) => line.products.some((entry) => entry.regions > 1)) ? "regions" : "reps";
    const press = oneRep ? "Press a number to see who they are." : `Press a product for its ${next}, or a number to see who they are.`;
    const region = pick.team === null ? undefined : page.rows.find((row) => row.teamId === pick.team);
    const whose: Whose = pick.rep !== null ? { rep: pick.rep } : pick.team !== null ? { team: pick.team } : {};
    const title = oneRep ? `${oneRep.repName} · ${oneRep.areaName}` : region ? `${region.teamName} · ${managerText(region)} · ${repsText(at.lines[0].reps)}` : at.lines.length === 1 ? `${at.lines[0].lineName} · ${repsText(at.lines[0].reps)}` : "By line";
    return (
      <div className="grid min-w-0 gap-4">
        {filters}
        <PotentialPanel actions={<ExcelButton href={rangeSummaryFileHref({ product: null, ...pick, order: null })} />} note={`${RANGES_NOTE} ${press}`} title={title}>
          <NotVisitedStrip customers={notVisited ? customersNotVisited(notVisited, page.rows) : notVisited} href={rangeCustomersHref(basePath, { range: TOP_RANGE, line: pick.line, ...whose }, { notVisited: true })} />
          <RangeBoard
            basePath={basePath}
            first="Line and product"
            foot={page.rows.some((row) => row.repName === null && Object.keys(row.products).length > 0) ? "Vacant areas are not counted here." : null}
            groups={at.lines.map((line) => ({
              key: line.lineName,
              name: at.lines.length === 1 ? "" : line.lineName,
              note: repsText(line.reps),
              rows: line.products.map(({ counts, notVisited: missed, product }) => ({ key: product.family, name: product.family, product: product.family, counts, notVisited: missed, whose, down: rangeSummaryHref(basePath, { product: product.family, team: pick.team, rep: pick.rep }) })),
            }))}
            onGo={onGo}
            order={null}
            reading={reading}
          />
        </PotentialPanel>
      </div>
    );
  }

  const { product, table } = at;
  const family = product.family;
  const regionsHref = rangeSummaryHref(basePath, { product: family });
  const severalTeams = table.teams.length > 1;
  const team = at.step === "reps" ? at.team : null;
  const everyRep = at.step === "reps" && team === null;
  const repRow = (rep: RangeRep) => ({ key: rep.seatId, name: rep.repName, note: rep.areaName, under: <NotFilled rep={rep} />, counts: rep.counts, notVisited: rep.notVisited, whose: { rep: rep.seatId }, product: family });
  const allReps = `All ${repsText(table.reps)}`;
  const vacant = vacantText(team && severalTeams ? team.vacant : table.vacant);

  // Of one rep the total would say his own row twice.
  const total = oneRep
    ? undefined
    : team && severalTeams
      ? { key: "total", name: team.teamName, note: `${managerText(team)} · ${repsText(team.reps.length)}`, counts: team.counts, notVisited: team.notVisited, whose: { team: team.teamId }, product: family }
      : { key: "total", name: allReps, counts: table.counts, notVisited: table.notVisited, whose: {}, product: family, down: at.step === "regions" ? rangeSummaryHref(basePath, { product: family, team: EVERY_TEAM }) : undefined };
  const groups: Group[] =
    at.step === "regions"
      ? [
          {
            key: "regions",
            name: "",
            note: "",
            rows: (order ? byRange(table.teams, order, (entry) => entry.teamName) : table.teams).map((entry) => ({
              key: entry.teamId,
              name: entry.teamName,
              note: `${managerText(entry)} · ${repsText(entry.reps.length)}`,
              counts: entry.counts,
              notVisited: entry.notVisited,
              whose: { team: entry.teamId },
              product: family,
              down: rangeSummaryHref(basePath, { product: family, team: entry.teamId }),
            })),
          },
        ]
      : everyRep && !order
        ? table.teams.map((entry) => ({ key: entry.teamId, name: entry.teamName, note: managerText(entry), product: family, total: { counts: entry.counts, notVisited: entry.notVisited, whose: { team: entry.teamId } }, rows: entry.reps.map(repRow) }))
        : [{ key: "reps", name: "", note: "", rows: ((reps) => (order ? byRange(reps, order, (rep) => rep.repName) : reps))(table.teams.filter((entry) => !team || entry.teamId === team.teamId).flatMap((entry) => entry.reps)).map(repRow) }];

  const linesUp = { href: rangeSummaryHref(basePath), label: "All lines" };
  const lineUp = { href: regionsHref, label: product.lineName };
  const oneLine = new Set(drawn.products.map((entry) => entry.lineName)).size === 1;
  const top = oneRep ? { href: rangeSummaryHref(basePath, { rep: pick.rep }), label: "All products" } : oneLine ? { ...linesUp, label: "All products" } : linesUp;
  return (
    <div className="grid min-w-0 gap-4">
      {filters}
      <CrmPanel>
        <div className="grid min-w-0 gap-3 px-4 py-4 sm:px-5">
          <Steps here={oneRep?.repName ?? (at.step === "reps" && severalTeams ? (team?.teamName ?? "All reps") : product.lineName)} onGo={onGo} up={at.step === "reps" && severalTeams ? [top, lineUp] : [top]} />
          <ProductTabs hrefOf={(entry) => rangeSummaryHref(basePath, { product: entry.family, team: asked.get("team"), rep: pick.rep })} onGo={onGo} product={product} products={page.products.filter((entry) => entry.lineName === product.lineName)} />
        </div>
      </CrmPanel>
      <PotentialPanel
        actions={table.reps > 0 ? <ExcelButton href={rangeSummaryFileHref({ product: family, line: pick.line, team: at.step === "reps" ? (team?.teamId ?? EVERY_TEAM) : null, rep: pick.rep, order })} /> : undefined}
        note={`${RANGES_NOTE} ${at.step === "regions" ? "Press a region for its reps, or a number to see who they are." : "Press a number to see who they are."}`}
        title={family}
      >
        {table.reps === 0 ? (
          <CrmEmpty message={vacant ?? undefined} title="No rep here" />
        ) : (
          <RangeBoard basePath={basePath} first={at.step === "regions" ? "Region and manager" : "Medical rep"} foot={[vacant, notVisited === null ? NOT_READ : null].filter(Boolean).join(" ") || null} groups={groups} onGo={onGo} onOrder={onOrder} order={order} reading={reading} total={total} />
        )}
      </PotentialPanel>
    </div>
  );
}

function rangesSaid(counts: RangeCounts): string {
  return POTENTIAL_RANGES.map(({ label, value }) => `${label}: ${countText(counts[value])}`).join(", ");
}

/** The same row on a phone: the name, the total, and the five ranges side by side, each a full thumb wide. */
function PhoneRow({ notVisitedHref, onGo, open, row, strong }: { notVisitedHref: string; onGo: Go; open: (range: PotentialRange) => string; row: Row; strong?: boolean }) {
  const { counts, name, notVisited } = row;
  return (
    <article className={cn("min-w-0 px-4 py-4 sm:px-5", strong && "border-b border-slate-200")}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <h3 className="min-w-0 flex-1">
          <RowName name={name} note={row.note} onGo={onGo} row={row} strong />
        </h3>
        <p className="shrink-0 text-right">
          <span className="block text-xl font-black leading-6 text-slate-950 tabular-nums">{countText(filledOf(counts))}</span>
          <span className="block text-xs font-semibold text-slate-500">filled customers</span>
        </p>
      </div>
      <RangeBar className="mt-3" counts={counts} label={`${name}: ${rangesSaid(counts)}`} />
      <ul className="mt-2 grid grid-cols-5 gap-1">
        {POTENTIAL_RANGES.map(({ label, value }) => {
          const count = counts[value];
          const body = (
            <>
              <span className={cn("text-lg leading-6 tabular-nums", count === 0 ? "font-semibold text-slate-400" : "font-black text-slate-950")}>{countText(count)}</span>
              <RangeMark className="mt-1 h-1.5 w-4" range={value} />
              <span className="mt-1 text-center text-xs font-semibold leading-4 text-slate-500">
                <span className="block">{label}</span>
                <span className="block">Rx</span>
              </span>
            </>
          );
          const box = "flex h-full min-h-16 min-w-0 flex-col items-center px-0.5 py-1.5";
          return (
            <li className="min-w-0" key={value}>
              {count === 0 ? (
                <span className={box}>{body}</span>
              ) : (
                <NewTabLink className={cn(box, "border border-slate-200", PRESSED)} href={open(value)} label={`${name}: ${plural(count, "customer", "customers")} at ${rangeText(value)}`}>
                  {body}
                </NewTabLink>
              )}
            </li>
          );
        })}
      </ul>
      {notVisited ? (
        <NewTabLink className={cn("mt-1 flex min-h-11 min-w-0 items-center justify-between gap-3 border border-slate-200 px-3 py-2", PRESSED)} href={notVisitedHref} label={`${name}: ${plural(notVisited, "customer", "customers")} above 15 Rx not visited in ${NOT_VISITED_DAYS} days`}>
          <span className="min-w-0 text-xs font-semibold leading-4 text-slate-600">
            <span className="mr-1.5 text-base font-black text-slate-950 tabular-nums">{countText(notVisited)}</span>
            {`above 15 Rx, ${NOT_VISITED_TEXT.toLowerCase()}`}
          </span>
          <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-orange-500" />
        </NewTabLink>
      ) : null}
    </article>
  );
}
