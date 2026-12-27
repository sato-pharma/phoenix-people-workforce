"use client";

/**
 * Phoenix CRM — the Potential summary (the CEO, 27 Dec 2026): the ranges of prescriptions a month across the top, and in
 * each cell how many customers are there. It opens from the largest to the smallest (owner, the same day): the lines with
 * their products, then a product's regions with their managers, then a region's reps. Pressing a NAME goes one step down
 * in this tab; pressing a FIGURE opens its customers in a new one, at every step.
 *
 * Pressing a range's heading puts the rows by that range, the most first. Every figure of every step is already here, so a
 * step answers at once.
 *
 * Both shells paint a table's heading black, so its buttons take the heading's own pale colour and never a dark one.
 */

import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ChevronRight } from "lucide-react";

import { countText, percentText, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel } from "@/components/phoenix-crm/potential-parts";
import { NewTabLink, RangeBar, RangeMark } from "@/components/phoenix-crm/potential-ranges-parts";
import { CrmCardsOnPhone, CrmEmpty, CrmPanel, CrmTable, crmTdClassName } from "@/components/phoenix-crm/ui";
import {
  byRange,
  EVERY_TEAM,
  filledOf,
  POTENTIAL_RANGES,
  RANGES_NOTE,
  rangeCustomersHref,
  rangeStep,
  rangeSummaryHref,
  rangeText,
  type PotentialRange,
  type PotentialRangesPage,
  type RangeCounts,
  type RangeProduct,
  type RangeRep,
  type RangeTeam,
  type VacantAreas,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

type Whose = { team?: string; rep?: string };
type Go = (event: MouseEvent<HTMLAnchorElement>, href: string) => void;

/** The name, one column a range, the total: a range added to the list brings its own column. Measured at 920px, where "customers" is the longest word. */
const WIDTHS = ["26.5%", ...POTENTIAL_RANGES.map(() => "12.4%"), "11.5%"];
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
  /** Whose customers its figures open. */
  whose: Whose;
  /** The step below, opened by pressing the name. */
  down?: string;
};
type Group = { key: string; name: string; note: string; total?: { counts: RangeCounts; whose: Whose }; product?: string; rows: Array<Row & { product: string }> };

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
  total,
}: {
  basePath: string;
  /** What a row is. */
  first: string;
  foot?: string | null;
  groups: ReadonlyArray<Group>;
  onGo: Go;
  /** Absent where the rows are not one list to put in order. */
  onOrder?: (range: PotentialRange) => void;
  order: PotentialRange | null;
  total?: Row & { product: string };
}) {
  const linkOf = (product: string, range: PotentialRange, whose: Whose) => rangeCustomersHref(basePath, { product, range, ...whose });
  const cells = (product: string, name: string, counts: RangeCounts, whose: Whose, size: "rep" | "team" | "all") =>
    POTENTIAL_RANGES.map(({ value }) => (
      <td className={cn(CELL, size === "team" && "bg-slate-50")} key={value}>
        <RangeCell counts={counts} href={linkOf(product, value, whose)} range={value} size={size} whose={name} />
      </td>
    ));
  return (
    <div className="@container min-w-0">
      <CrmCardsOnPhone until="920">
        {total ? <PhoneRow onGo={onGo} open={(range) => linkOf(total.product, range, total.whose)} row={total} strong /> : null}
        {groups.map((group) => (
          <div className="divide-y divide-slate-100" key={group.key}>
            {group.name ? (
              <div className="bg-slate-50 px-4 py-2.5 sm:px-5">
                <p className={cn("break-words font-black text-slate-800", group.total ? "text-sm" : "text-lg leading-6")}>{group.name}</p>
                <p className="break-words text-xs font-semibold text-slate-500">{group.note}</p>
              </div>
            ) : null}
            {group.rows.map((row) => (
              <PhoneRow key={row.key} onGo={onGo} open={(range) => linkOf(row.product, range, row.whose)} row={row} />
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
            {POTENTIAL_RANGES.map(({ label, value }) => {
              const words = (
                <>
                  <RangeMark className="outline outline-white/50" range={value} />
                  <span className="min-w-0">{`${label} Rx`}</span>
                </>
              );
              return (
                <th aria-sort={onOrder ? (order === value ? "descending" : "none") : undefined} className="border-b border-slate-200 bg-slate-50 p-0 align-middle" key={value} scope="col">
                  {onOrder ? (
                    <button
                      className={cn("flex min-h-12 w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-black transition-colors hover:bg-white/10", order === value && "text-orange-400")}
                      onClick={() => onOrder(value)}
                      title={order === value ? "Back to the order by name" : `Most customers at ${label} Rx first`}
                      type="button"
                    >
                      {words}
                      {order === value ? <ArrowDown aria-hidden className="h-3.5 w-3.5 shrink-0" /> : null}
                    </button>
                  ) : (
                    <span className="flex min-h-12 items-center gap-2 px-3 py-2.5 text-left text-sm font-black">{words}</span>
                  )}
                </th>
              );
            })}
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
              {cells(total.product, total.name, total.counts, total.whose, "all")}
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
                    {cells(group.product, group.name, group.total.counts, group.total.whose, "team")}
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
                  {cells(row.product, row.name, row.counts, row.whose, "rep")}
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

export function PotentialRanges({ basePath, page }: { basePath: string; page: PotentialRangesPage }) {
  // Read from the address and never kept twice, so Back, a reload and a shared link all show the step they name.
  const asked = useSearchParams();
  const productAsked = asked.get("product");
  const teamAsked = asked.get("team");
  const at = useMemo(() => rangeStep(page, { product: productAsked, team: teamAsked }), [page, productAsked, teamAsked]);
  const here = `${productAsked ?? ""}|${teamAsked ?? ""}`;
  const [sorted, setSorted] = useState<{ here: string; range: PotentialRange } | null>(null);
  const order = sorted?.here === here ? sorted.range : null;
  const onOrder = (range: PotentialRange) => setSorted(order === range ? null : { here, range });
  /** Every figure is already on the page, so a step opens at once; the browser's own Back goes up again. */
  const onGo: Go = (event, href) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    window.history.pushState(null, "", href);
    window.scrollTo({ top: 0 });
  };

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
    return (
      <PotentialPanel note={`${RANGES_NOTE} Press a product for its ${next}, or a number to see who they are.`} title={at.lines.length === 1 ? `${at.lines[0].lineName} · ${repsText(at.lines[0].reps)}` : "By line"}>
        <RangeBoard
          basePath={basePath}
          first="Line and product"
          foot={page.rows.some((row) => row.repName === null && Object.keys(row.products).length > 0) ? "Vacant areas are not counted here." : null}
          groups={at.lines.map((line) => ({
            key: line.lineName,
            name: at.lines.length === 1 ? "" : line.lineName,
            note: repsText(line.reps),
            rows: line.products.map(({ counts, product }) => ({ key: product.family, name: product.family, product: product.family, counts, whose: {}, down: rangeSummaryHref(basePath, { product: product.family }) })),
          }))}
          onGo={onGo}
          order={null}
        />
      </PotentialPanel>
    );
  }

  const { product, table } = at;
  const family = product.family;
  const regionsHref = rangeSummaryHref(basePath, { product: family });
  const severalTeams = table.teams.length > 1;
  const team = at.step === "reps" ? at.team : null;
  const everyRep = at.step === "reps" && team === null;
  const repRow = (rep: RangeRep) => ({ key: rep.seatId, name: rep.repName, note: rep.areaName, under: <NotFilled rep={rep} />, counts: rep.counts, whose: { rep: rep.seatId }, product: family });
  const allReps = `All ${repsText(table.reps)}`;
  const vacant = vacantText(team && severalTeams ? team.vacant : table.vacant);

  const total =
    team && severalTeams
      ? { key: "total", name: team.teamName, note: `${managerText(team)} · ${repsText(team.reps.length)}`, counts: team.counts, whose: { team: team.teamId }, product: family }
      : { key: "total", name: allReps, counts: table.counts, whose: {}, product: family, down: at.step === "regions" ? rangeSummaryHref(basePath, { product: family, team: EVERY_TEAM }) : undefined };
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
              whose: { team: entry.teamId },
              product: family,
              down: rangeSummaryHref(basePath, { product: family, team: entry.teamId }),
            })),
          },
        ]
      : everyRep && !order
        ? table.teams.map((entry) => ({ key: entry.teamId, name: entry.teamName, note: managerText(entry), product: family, total: { counts: entry.counts, whose: { team: entry.teamId } }, rows: entry.reps.map(repRow) }))
        : [{ key: "reps", name: "", note: "", rows: ((reps) => (order ? byRange(reps, order, (rep) => rep.repName) : reps))(table.teams.filter((entry) => !team || entry.teamId === team.teamId).flatMap((entry) => entry.reps)).map(repRow) }];

  const linesUp = { href: rangeSummaryHref(basePath), label: "All lines" };
  const lineUp = { href: regionsHref, label: product.lineName };
  const oneLine = new Set(page.products.map((entry) => entry.lineName)).size === 1;
  const top = oneLine ? { ...linesUp, label: "All products" } : linesUp;
  return (
    <div className="grid min-w-0 gap-4">
      <CrmPanel>
        <div className="grid min-w-0 gap-3 px-4 py-4 sm:px-5">
          <Steps here={at.step === "reps" && severalTeams ? (team?.teamName ?? "All reps") : product.lineName} onGo={onGo} up={at.step === "reps" && severalTeams ? [top, lineUp] : [top]} />
          <ProductTabs hrefOf={(entry) => rangeSummaryHref(basePath, { product: entry.family, team: teamAsked })} onGo={onGo} product={product} products={page.products.filter((entry) => entry.lineName === product.lineName)} />
        </div>
      </CrmPanel>
      <PotentialPanel
        note={`${RANGES_NOTE} ${at.step === "regions" ? "Press a region for its reps, or a number to see who they are." : "Press a number to see who they are."}`}
        title={family}
      >
        {table.reps === 0 ? (
          <CrmEmpty message={vacant ?? undefined} title="No rep here" />
        ) : (
          <RangeBoard basePath={basePath} first={at.step === "regions" ? "Region and manager" : "Medical rep"} foot={vacant} groups={groups} onGo={onGo} onOrder={onOrder} order={order} total={total} />
        )}
      </PotentialPanel>
    </div>
  );
}

function rangesSaid(counts: RangeCounts): string {
  return POTENTIAL_RANGES.map(({ label, value }) => `${label}: ${countText(counts[value])}`).join(", ");
}

/** The same row on a phone: the name, the total, and the five ranges side by side, each a full thumb wide. */
function PhoneRow({ onGo, open, row, strong }: { onGo: Go; open: (range: PotentialRange) => string; row: Row; strong?: boolean }) {
  const { counts, name } = row;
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
    </article>
  );
}
