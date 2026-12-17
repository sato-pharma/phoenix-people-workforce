"use client";

/**
 * Phoenix CRM — the parts the Customer potential dashboard is drawn with (owner, 17 Dec 2026: "BIG PREMIUM POLISH").
 *
 * ONE COLOUR SAYS ONE THING on every part of the page, so nothing needs a second look: deep orange is a customer
 * FILLED, pale orange a customer with PHARMACIES, slate nothing yet, and emerald only when everything is full.
 * A zero is written small and grey, so the figures that moved stand out; it is never hidden.
 */

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import { countText, percentText } from "@/components/phoenix-crm/format";
import { CrmPanel } from "@/components/phoenix-crm/ui";
import { cn } from "@/lib/utils";

/** A section of the dashboard: the dark band with its orange mark, then whatever it holds. */
export function PotentialPanel({ actions, children, note, title }: { actions?: ReactNode; children: ReactNode; note?: ReactNode; title: ReactNode }) {
  return (
    <CrmPanel>
      <div className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-2.5 px-4 py-3 sm:px-5", adminPanelHeaderClassName)}>
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
          <span aria-hidden className="h-5 w-1 shrink-0 bg-orange-500" />
          <div className="min-w-0">
            <h2 className="break-words text-sm font-black uppercase tracking-[0.1em] text-white">{title}</h2>
            {note ? <p className="mt-0.5 break-words text-xs font-semibold text-slate-300">{note}</p> : null}
          </div>
        </div>
        {actions}
      </div>
      {children}
    </CrmPanel>
  );
}

export function SmallLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("break-words text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500", className)}>{children}</p>;
}

export function Figure({ value }: { value: number }) {
  return <span className={cn("tabular-nums", value === 0 ? "font-semibold text-slate-500" : "font-black text-slate-950")}>{countText(value)}</span>;
}

function byName(potential: Readonly<Record<string, number>>): Array<[string, number]> {
  return Object.entries(potential).sort(([left], [right]) => left.localeCompare(right));
}

/** A row's products, each with its own figure, in two columns wherever they fit so the figures line up down the page. */
export function ProductFigures({ className, none, potential }: { className?: string; none: string; potential: Readonly<Record<string, number>> }) {
  const products = byName(potential);
  if (products.length === 0) return <span className={cn("font-semibold text-slate-500", className)}>{none}</span>;
  return (
    <span className={cn("@container block min-w-0", className)}>
      <span className="grid grid-cols-1 gap-x-5 gap-y-0.5 @[15rem]:grid-cols-2">
        {products.map(([family, rx]) => (
          <span className="flex min-w-0 items-baseline justify-between gap-2 font-semibold text-slate-600" key={family}>
            <span className="min-w-0 break-words">{family}</span>
            <Figure value={rx} />
          </span>
        ))}
      </span>
    </span>
  );
}

const BAR_FILLS = { customers: "bg-slate-300", pharmacies: "bg-orange-200", ready: "bg-orange-300", filled: "bg-orange-500", rx: "bg-slate-800", full: "bg-emerald-600" } as const;

export type BarFill = keyof typeof BAR_FILLS;

/** Square bars on one track, each from the left edge, the last one on top. Anything above zero shows. */
export function Bars({ bars, className, label, of }: { bars: ReadonlyArray<{ fill: BarFill; value: number }>; className?: string; label: string; of: number }) {
  return (
    <div aria-label={label} className={cn("relative h-2 min-w-0 bg-slate-100", className)} role="img">
      {bars.map(({ fill, value }) =>
        value > 0 && of > 0 ? (
          <div className={cn("absolute inset-y-0 left-0 min-w-0.5 transition-[width] duration-500 ease-out motion-reduce:transition-none", BAR_FILLS[fill])} key={fill} style={{ width: `${Math.min(100, (value / of) * 100)}%` }} />
        ) : null,
      )}
    </div>
  );
}

/** One figure against the whole: its name, its count, its share and its bar, all on the one scale. */
export function Rung({ fill, label, note, of, share, value }: { fill: BarFill; label: string; note?: string; of: number; share?: boolean; value: number }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <div className="flex min-w-0 items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-black text-slate-800">{label}</p>
          {note ? <p className="break-words text-xs font-semibold text-slate-500">{note}</p> : null}
        </div>
        <p className="shrink-0 whitespace-nowrap text-right text-2xl font-black leading-none tracking-tight text-slate-950 tabular-nums">
          {share && of > 0 ? <span className="mr-2 text-xs font-bold tracking-normal text-slate-500">{percentText((value / of) * 100)}</span> : null}
          {countText(value)}
        </p>
      </div>
      <Bars bars={[{ fill, value }]} className="h-3" label={`${label}: ${countText(value)} of ${countText(of)}`} of={of} />
    </div>
  );
}

/** The prescriptions, the biggest product first, every bar against the biggest. */
export function ProductBars({ none, potential, title, total }: { none: string; potential: Readonly<Record<string, number>>; title: string; total: number }) {
  const products = byName(potential).sort(([, left], [, right]) => right - left);
  const most = products[0]?.[1] ?? 0;
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-end justify-between gap-3">
        <p className="break-words text-sm font-black text-slate-800">{title}</p>
        <p className="shrink-0 text-4xl font-black leading-none tracking-tight text-slate-950 tabular-nums">{countText(total)}</p>
      </div>
      {products.length === 0 ? (
        <p className="mt-3 border-t border-slate-200 pt-3 text-sm font-semibold text-slate-500">{none}</p>
      ) : (
        <dl className="mt-3 grid gap-2 border-t border-slate-200 pt-3">
          {products.map(([family, rx]) => (
            <div className="grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)_3rem] items-center gap-3 text-sm" key={family}>
              <dt className="min-w-0 break-words font-semibold text-slate-700">{family}</dt>
              <dd className="min-w-0">
                <Bars bars={[{ fill: "rx", value: rx }]} label={`${family}: ${countText(rx)}`} of={most} />
              </dd>
              <dd className="text-right">
                <Figure value={rx} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export type RepState = "filled" | "pharmacies" | "none";

const REP_SQUARES: Record<RepState, string> = { filled: "border-orange-600 bg-orange-500", pharmacies: "border-orange-300 bg-orange-200", none: "border-slate-300 bg-white" };

/** Every rep as one square, so a whole company is read in a glance and nobody is left out of it. */
export function RepSquares({ heading, names, reps }: { heading: string; names: Record<RepState, string>; reps: ReadonlyArray<{ key: string; name: string; state: RepState }> }) {
  const states = Object.keys(REP_SQUARES) as RepState[];
  return (
    <div className="min-w-0">
      <p className="break-words text-sm font-black text-slate-800">{heading}</p>
      <div aria-hidden className="mt-3 flex flex-wrap gap-1">
        {states.flatMap((state) => reps.filter((rep) => rep.state === state).map((rep) => <span className={cn("h-4 w-4 border", REP_SQUARES[state])} key={rep.key} title={`${rep.name} · ${names[state]}`} />))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {states.map((state) => (
          <li className="flex items-center gap-2 text-xs font-semibold text-slate-600" key={state}>
            <span aria-hidden className={cn("h-3 w-3 shrink-0 border", REP_SQUARES[state])} />
            <span>
              {names[state]} <Figure value={reps.filter((rep) => rep.state === state).length} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A few more figures in one quiet row. */
export function Asides({ figures }: { figures: ReadonlyArray<{ label: string; note?: string; value: string }> }) {
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
      {figures.map((figure) => (
        <div className="min-w-0" key={figure.label}>
          <dt className="break-words text-xs font-semibold text-slate-500">{figure.label}</dt>
          <dd className="mt-1 text-xl font-black leading-none tracking-tight text-slate-950 tabular-nums">{figure.value}</dd>
          {figure.note ? <dd className="mt-1 break-words text-xs font-semibold text-slate-500">{figure.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** The rep squares go under whichever side is shorter, so neither side ends in a blank block. */
const FEW_PRODUCTS = 5;

/** The opening of a view: the ladder, the prescriptions, the reps (null for one rep alone), a few more figures, and what is left out. */
export function Headline({ apart, asides, ladder, potential, prescriptions, reps }: { apart: string | null; asides: ReactNode; ladder: ReactNode; potential: Readonly<Record<string, number>>; prescriptions: ReactNode; reps: ReactNode }) {
  const block = "min-w-0 px-4 py-5 sm:px-5";
  const squares = reps ? <div className={cn(block, "border-t border-slate-200")}>{reps}</div> : null;
  const beside = Object.keys(potential).length <= FEW_PRODUCTS;
  return (
    <>
      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className={cn(block, "grid content-start gap-5")}>{ladder}</div>
          {beside ? null : squares}
        </div>
        <div className="min-w-0 border-t border-slate-200 lg:border-l lg:border-t-0">
          <div className={block}>{prescriptions}</div>
          {beside ? squares : null}
        </div>
      </div>
      <div className="border-t border-slate-200 px-4 py-4 sm:px-5">{asides}</div>
      {apart ? <p className="break-words border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600 sm:px-5">{apart}</p> : null}
    </>
  );
}

/** The name of a row; pressing it opens what is behind the row. */
export function RowName({ name, notes, onOpen, open }: { name: string; notes: ReadonlyArray<string>; onOpen: () => void; open: string }) {
  return (
    <>
      <button className="group flex w-full min-w-0 items-start gap-1 text-left font-black text-slate-950 hover:text-orange-700" onClick={onOpen} title={open} type="button">
        <span className="min-w-0 break-words">{name}</span>
        <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 group-hover:text-orange-600" />
      </button>
      {notes.map((note) => (
        <span className="mt-0.5 block text-xs font-semibold text-slate-500" key={note}>
          {note}
        </span>
      ))}
    </>
  );
}

/** A table whose first and last columns stand under the band's own edges. */
export const potentialTableClassName = "[&_:is(td,th):first-child]:pl-5 [&_:is(td,th):last-child]:pr-5 [&_tbody_tr:last-child_td]:border-b-0";

const CARD_EDGES: Record<RepState, string> = { filled: "border-l-orange-500", pharmacies: "border-l-orange-200", none: "border-l-slate-200" };

/** The same row on a phone: the whole top of the card opens it, then its bar and its four figures side by side. */
export function RowCard({
  bar,
  children,
  facts,
  name,
  notes,
  onOpen,
  open,
  state,
}: {
  bar: ReactNode;
  children?: ReactNode;
  facts: ReadonlyArray<{ label: string; value: number }>;
  name: string;
  notes: ReadonlyArray<string>;
  onOpen: () => void;
  open: string;
  state: RepState;
}) {
  return (
    <article className={cn("min-w-0 border-l-4 bg-white px-4 pb-4 pt-2", CARD_EDGES[state])}>
      <button aria-label={`${name}. ${open}`} className="flex min-h-11 w-full min-w-0 items-center justify-between gap-3 py-1.5 text-left" onClick={onOpen} type="button">
        <span className="min-w-0">
          <span className="block break-words text-base font-black leading-5 text-slate-950">{name}</span>
          {notes.map((note) => (
            <span className="mt-0.5 block break-words text-xs font-semibold text-slate-500" key={note}>
              {note}
            </span>
          ))}
        </span>
        <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-slate-400" />
      </button>
      <div className="mt-2">{bar}</div>
      <dl className="mt-3 grid grid-cols-4 gap-2">
        {facts.map((fact) => (
          <div className="flex min-w-0 flex-col" key={fact.label}>
            <dt className="order-2 mt-0.5 break-words text-xs font-semibold leading-4 text-slate-500">{fact.label}</dt>
            <dd className="order-1 text-lg leading-6">
              <Figure value={fact.value} />
            </dd>
          </div>
        ))}
      </dl>
      {children ? <div className="mt-2.5 text-xs">{children}</div> : null}
    </article>
  );
}
