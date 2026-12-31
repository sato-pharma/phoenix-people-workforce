"use client";

/**
 * Phoenix CRM — Potential vs sales (owner, 17 Dec 2026): each customer's prescriptions a month as a target in boxes,
 * month by month from July 2026, the pharmacies the rep linked that bought and the ones that did not, and the
 * customer's share of his rep's sales. The rules are `potential-sales-rules.ts`; this file only draws them.
 *
 * ONE COLOUR SAYS ONE THING: emerald a pharmacy that bought the customer's products (and a product at its target or
 * above), rose a pharmacy with a code that bought none of them, slate a pharmacy with no code on file — never "did not
 * buy", because nobody can tell. A month not published yet for the line reads "Not closed yet", never a zero.
 *
 * The choice lives in the address and the server sends one page of customers, so Back and a shared link both work.
 * Desktop: a fixed table per customer that fits the panel. Phone: the same rows as cards, three months a row.
 *
 * Two views (owner, 17 Dec 2026): customer by customer, and brick by brick — the navigator further down.
 */

import { Fragment, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { countText, percentText, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel, SmallLabel } from "@/components/phoenix-crm/potential-parts";
import { CrmButton, CrmCardsOnPhone, CrmChoice, CrmEmpty, CrmField, CrmSearchField, CrmSelect, CrmTable, crmTdClassName, crmThClassName } from "@/components/phoenix-crm/ui";
import { chosenTerritories, teamsOf } from "@/lib/phoenix-crm/potential-dashboard-rules";
import {
  halfName,
  monthName,
  potentialSalesQueryString,
  shortMonthName,
  type BrickCustomer,
  type BrickGroup,
  type BrickPharmacy,
  type BrickProduct,
  type BrickStanding,
  type ContributionMonth,
  type PharmacyMonth,
  type PotentialSalesCustomer,
  type PotentialSalesPage,
  type PotentialSalesQuery,
  type ProductMonth,
} from "@/lib/phoenix-crm/potential-sales-rules";
import { TableRowDetail, rowDetailToggleProps } from "@/components/ui/table-row-detail";
import { cn } from "@/lib/utils";

const EVERY = "";

/** Boxes, with one decimal only where a shared pharmacy's split leaves one. */
export function boxesText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? countText(rounded) : rounded.toFixed(1);
}

const MONEY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function moneyText(value: number): string {
  return `EGP ${MONEY.format(Math.round(value))}`;
}

function percentTone(percent: number | null): string {
  if (percent === null) return "text-slate-400";
  return percent >= 100 ? "text-emerald-700" : "text-slate-950";
}

function Meter({ percent }: { percent: number | null }) {
  const width = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <span aria-hidden className="mt-1.5 block h-1 w-full bg-slate-100">
      <span className={cn("block h-1", (percent ?? 0) >= 100 ? "bg-emerald-500" : "bg-orange-500")} style={{ width: `${width}%` }} />
    </span>
  );
}

function NotClosed() {
  return <span className="text-xs font-semibold text-slate-400">Not closed yet</span>;
}

/** One product in one month: the percent, the boxes against the target and a thin meter. */
function ProductCell({ month, rx }: { month: ProductMonth | undefined; rx: number }) {
  if (!month) return <NotClosed />;
  return (
    <span className="block min-w-0">
      <span className={cn("block text-base font-black tabular-nums leading-5", percentTone(month.percent))}>{percentText(month.percent)}</span>
      <span className="block text-xs font-semibold text-slate-500 tabular-nums">{`${boxesText(month.boxes)} of ${countText(rx)}`}</span>
      <Meter percent={month.percent} />
    </span>
  );
}

function ContributionCell({ month }: { month: ContributionMonth | undefined }) {
  if (!month) return <NotClosed />;
  return (
    <span className="block min-w-0">
      <span className="block text-sm font-black tabular-nums text-slate-950">{percentText(month.share)}</span>
      <span className="block break-words text-xs font-semibold text-slate-500 tabular-nums">{month.value > 0 ? moneyText(month.value) : "No sales"}</span>
    </span>
  );
}

const PHARMACY_LOOK: Record<PharmacyMonth["state"], string> = {
  bought: "border-l-emerald-500 bg-emerald-50 text-emerald-900",
  other: "border-l-rose-400 bg-rose-50 text-rose-900",
  none: "border-l-rose-400 bg-rose-50 text-rose-900",
  "no-code": "border-l-slate-300 bg-slate-50 text-slate-500",
  waiting: "border-l-slate-300 bg-slate-50 text-slate-500",
};

function PharmacyCell({ month }: { month: PharmacyMonth | undefined }) {
  if (!month) return <NotClosed />;
  const bought = Object.entries(month.boxes).filter(([, units]) => units !== 0);
  return (
    <span className={cn("block min-w-0 border-l-[3px] px-1.5 py-1.5 text-xs font-bold leading-4", PHARMACY_LOOK[month.state])}>
      {month.state === "bought"
        ? bought.map(([family, units]) => (
            <span className="block break-words" key={family}>
              <span className="tabular-nums">{boxesText(units)}</span> {family}
            </span>
          ))
        : month.state === "no-code"
          ? "No code on file"
          : month.state === "waiting"
            ? "Sato code not on it yet"
            : (
                <>
                  <span className="block">Did not buy</span>
                  {month.state === "other" ? <span className="block font-semibold">other products only</span> : null}
                </>
              )}
    </span>
  );
}

function pharmacyNote(pharmacy: PotentialSalesCustomer["pharmacies"][number]): string | null {
  if (!pharmacy.hasCode) return pharmacy.waiting ? "Waiting for its Sato code" : "No code on file";
  if (pharmacy.sharedWith > 0) return `Shared with ${plural(pharmacy.sharedWith, "other customer", "other customers")}, split by prescriptions`;
  return null;
}

function RowHead({ note, title }: { note?: ReactNode; title: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block break-words text-sm font-black text-slate-900">{title}</span>
      {note ? <span className="mt-0.5 block break-words text-xs font-semibold text-slate-500">{note}</span> : null}
    </span>
  );
}

/** A section of rows on the phone: each row's name, then its months, two or three to a row, a product's name whole. */
function PhoneRows({ months, rows }: { months: ReadonlyArray<{ period: string }>; rows: ReadonlyArray<{ key: string; head: ReactNode; cell: (period: string) => ReactNode }> }) {
  return (
    <div className="grid gap-3">
      {rows.map((row) => (
        <div className="min-w-0" key={row.key}>
          {row.head}
          <div className="phx-tiles-3up mt-1.5 gap-2 [--tile-min:6.75rem]">
            {months.map((month) => (
              <div className="min-w-0" key={month.period}>
                <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-400">{shortMonthName(month.period)}</p>
                <div className="mt-0.5">{row.cell(month.period)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

type Row = { key: string; head: ReactNode; cell: (period: string) => ReactNode; tone?: "section" };

function MonthTable({ months, rows }: { months: ReadonlyArray<{ period: string; closed: boolean }>; rows: ReadonlyArray<Row> }) {
  return (
    // Six months need 800px of the block's OWN width before a product's name fits its column ("Royafloxacin").
    <div className="@container min-w-0">
      <div className="px-4 py-3 @[50rem]:hidden">
        {rows.some((row) => row.tone === "section") ? (
          <div className="grid gap-4">
            {sectionsOf(rows).map((section) => (
              <div className="min-w-0" key={section.key}>
                <SmallLabel className="mb-2">{section.head}</SmallLabel>
                <PhoneRows months={months} rows={section.rows} />
              </div>
            ))}
          </div>
        ) : (
          <PhoneRows months={months} rows={rows} />
        )}
      </div>
      <div className="hidden min-w-0 @[50rem]:block">
        <CrmTable className="[&_:is(td,th)]:px-2 [&_:is(td,th):first-child]:pl-4" columns={["18%", ...months.map(() => null)]} desktopOnly={false}>
          <thead>
            <tr>
              <th className={crmThClassName} scope="col">
                <span className="sr-only">Row</span>
              </th>
              {months.map((month) => (
                <th className={crmThClassName} key={month.period} scope="col">
                  {shortMonthName(month.period)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) =>
              row.tone === "section" ? (
                <tr key={row.key}>
                  <th className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-left text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500" colSpan={months.length + 1} scope="colgroup">
                    {row.head}
                  </th>
                </tr>
              ) : (
                <tr key={row.key}>
                  <th className={cn(crmTdClassName, "text-left")} scope="row">
                    {row.head}
                  </th>
                  {months.map((month) => (
                    <td className={crmTdClassName} key={month.period}>
                      {row.cell(month.period)}
                    </td>
                  ))}
                </tr>
              ),
            )}
          </tbody>
        </CrmTable>
      </div>
    </div>
  );
}

function sectionsOf(rows: ReadonlyArray<Row>): Array<{ key: string; head: ReactNode; rows: Row[] }> {
  const sections: Array<{ key: string; head: ReactNode; rows: Row[] }> = [];
  for (const row of rows) {
    if (row.tone === "section") sections.push({ key: row.key, head: row.head, rows: [] });
    else sections[sections.length - 1]?.rows.push(row);
  }
  return sections;
}

/**
 * One customer, month by month. Also drawn on the marketing and direct-order approval windows (owner, 18 Dec 2026), where
 * `pharmacyBadge` names the pharmacy the request is for and `why` says why this customer is shown.
 */
export function CustomerBlock({
  customer,
  pharmacyBadge,
  showLine,
  why,
}: {
  customer: PotentialSalesCustomer;
  pharmacyBadge?: (pharmacyKey: string) => string | null;
  showLine: boolean;
  why?: string | null;
}) {
  const closed = new Set(customer.months.filter((month) => month.closed).map((month) => month.period));
  const at = <T,>(record: Record<string, T>, period: string): T | undefined => (closed.has(period) ? record[period] : undefined);
  const rows: Row[] = [
    { key: "s-products", head: "Prescriptions a month against boxes bought", cell: () => null, tone: "section" },
    ...customer.products.map((product) => ({
      key: `p-${product.family}`,
      head: <RowHead note={`${plural(product.rx, "box", "boxes")} a month`} title={product.family} />,
      cell: (period: string) => <ProductCell month={at(product.months, period)} rx={product.rx} />,
    })),
    {
      key: "contribution",
      head: <RowHead note="the customer's split value in the rep's own areas" title={`Share of ${customer.repName ?? "the territory"}'s sales`} />,
      cell: (period: string) => <ContributionCell month={at(customer.contribution, period)} />,
    },
    { key: "s-pharmacies", head: `The ${plural(customer.pharmacies.length, "pharmacy", "pharmacies")} linked`, cell: () => null, tone: "section" },
    ...customer.pharmacies.map((pharmacy) => ({
      key: `ph-${pharmacy.key}`,
      head: (
        <RowHead
          note={pharmacyNote(pharmacy)}
          title={
            <>
              {pharmacy.name}
              {pharmacyBadge?.(pharmacy.key) ? (
                <span className="ml-1.5 inline-block border border-orange-300 bg-orange-50 px-1.5 py-px align-middle text-phx-xs font-black uppercase tracking-[0.08em] text-orange-800">{pharmacyBadge(pharmacy.key)}</span>
              ) : null}
            </>
          }
        />
      ),
      cell: (period: string) => <PharmacyCell month={at(pharmacy.months, period)} />,
    })),
  ];
  return (
    <article className="min-w-0 border-t-4 border-slate-900 bg-white">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 pb-2 pt-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-black text-slate-950">{customer.customerName}</h3>
          <p className="mt-0.5 break-words text-xs font-semibold text-slate-500">
            {[customer.repName ?? "Vacant territory", customer.areaName, showLine ? customer.lineName : null].filter(Boolean).join(" · ")}
          </p>
          {why ? <p className="mt-0.5 break-words text-xs font-bold text-orange-800">{why}</p> : null}
        </div>
      </div>
      <MonthTable months={customer.months} rows={customer.pharmacies.length > 0 ? rows : rows.slice(0, -1)} />
    </article>
  );
}

function SummaryBlock({ page }: { page: PotentialSalesPage }) {
  const months = page.months.map((month) => ({ period: month.period, closed: month.closedLines.length > 0 }));
  const { summary } = page;
  const rows: Row[] = [
    { key: "s-products", head: "Every customer's prescriptions a month against the boxes bought", cell: () => null, tone: "section" },
    ...summary.products.map((product) => ({
      key: `p-${product.family}`,
      head: <RowHead note={`${plural(product.target, "box", "boxes")} a month · ${plural(product.customers, "customer", "customers")}`} title={product.family} />,
      cell: (period: string) => <ProductCell month={product.months[period]} rx={product.target} />,
    })),
    { key: "s-more", head: "The pharmacies and the share of the reps' sales", cell: () => null, tone: "section" },
    {
      key: "pharmacies",
      head: <RowHead note="each pharmacy once, whoever it is linked to" title="Pharmacies" />,
      cell: (period: string) => {
        const counts = summary.pharmacies[period];
        if (!counts) return <NotClosed />;
        return (
          <span className="grid gap-0.5 text-xs font-bold tabular-nums">
            <span className="text-emerald-800">{`${countText(counts.bought)} bought`}</span>
            <span className="text-rose-800">{`${countText(counts.notBought)} did not`}</span>
            <span className="text-slate-500">{`${countText(counts.noCode)} no code`}</span>
          </span>
        );
      },
    },
    {
      key: "contribution",
      head: <RowHead note="their split value in the reps' own areas, over those reps' whole sales" title="Share of the reps' sales" />,
      cell: (period: string) => <ContributionCell month={summary.contribution[period]} />,
    },
  ];
  return (
    <PotentialPanel note={`${plural(summary.customers, "customer", "customers")} with a potential · ${halfName(page.query.half)}`} title="All of them together">
      {summary.customers === 0 ? <CrmEmpty title="No customer with a potential here" /> : <MonthTable months={months} rows={rows} />}
    </PotentialPanel>
  );
}

// ── Brick by brick (owner, 17 Dec 2026) ────────────────────────────────────────────────────────
//
// A navigator, as he drew it from the EQMS Document Navigator: the area and its bricks down the left, and the brick he
// opens on the right — its products against their target, the customers that bring sales and the ones to work on, and the
// pharmacies that bought and the ones that did not. Every brick in the list carries one mark (his pick, "Navigator +
// marks"): emerald every product at its target, orange some, rose none, slate not closed yet. One month at a time.
// Phone: the list first; a brick opens on its own with Back to the list.

const STANDING_MARK: Record<BrickStanding, string> = {
  "at-target": "bg-emerald-500",
  part: "bg-orange-500",
  below: "bg-rose-500",
  "not-closed": "bg-slate-300",
};

function standingText(brick: BrickGroup): string {
  if (brick.standing === "not-closed") return "Not closed yet";
  if (brick.standing === "at-target") return brick.products.length === 1 ? "At its target" : "Every product at its target";
  if (brick.standing === "below") return "No product at its target";
  return `${countText(brick.productsAtTarget)} of ${plural(brick.products.length, "product", "products")} at target`;
}

function Mark({ standing }: { standing: BrickStanding }) {
  return <span aria-hidden className={cn("inline-block h-2.5 w-2.5 shrink-0", STANDING_MARK[standing])} />;
}

/** A name as written — Arabic reads right to left inside a line that stays left-aligned. */
function Name({ children }: { children: string }) {
  return <bdi>{children}</bdi>;
}

function BrickList({ bricks, onOpen, open }: { bricks: ReadonlyArray<BrickGroup>; onOpen: (key: string) => void; open: string | null }) {
  const areas: Array<{ area: string; bricks: BrickGroup[] }> = [];
  for (const brick of [...bricks].sort((left, right) => left.areaName.localeCompare(right.areaName))) {
    const area = `${brick.areaName}${brick.repName ? ` · ${brick.repName}` : ""}`;
    const at = areas.find((entry) => entry.area === area);
    if (at) at.bricks.push(brick);
    else areas.push({ area, bricks: [brick] });
  }
  const top = Math.max(0, ...bricks.map((brick) => brick.share ?? 0));
  return (
    <nav aria-label="Bricks" className="min-w-0 border border-slate-200 bg-white">
      {areas.map((entry) => (
        <div className="min-w-0" key={entry.area}>
          <p className="flex min-w-0 items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-phx-sm font-black uppercase tracking-[0.12em] text-white">
            <span className="min-w-0 break-words">{entry.area}</span>
            <span className="shrink-0 tabular-nums text-slate-400">{countText(entry.bricks.length)}</span>
          </p>
          <ul className="divide-y divide-slate-100">
            {entry.bricks.map((brick) => {
              const selected = brick.key === open;
              return (
                <li key={brick.key}>
                  <button
                    aria-current={selected ? "true" : undefined}
                    className={cn("grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 border-l-[3px] px-3 py-2.5 text-left transition-colors", selected ? "border-l-orange-500 bg-orange-50" : "border-l-transparent hover:bg-slate-50")}
                    onClick={() => onOpen(brick.key)}
                    type="button"
                  >
                    <Mark standing={brick.standing} />
                    <span className="min-w-0">
                      <span className={cn("block break-words text-sm font-black", selected ? "text-orange-900" : "text-slate-900")}>
                        <Name>{brick.brickName}</Name>
                      </span>
                      <span className="block break-words text-xs font-semibold text-slate-500">{standingText(brick)}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-black tabular-nums text-slate-950">{percentText(brick.share)}</span>
                    <span aria-hidden className="col-start-2 col-end-4 mt-1.5 block h-0.5 bg-slate-100">
                      <span className={cn("block h-0.5", selected ? "bg-orange-500" : "bg-slate-400")} style={{ width: `${top > 0 ? ((brick.share ?? 0) / top) * 100 : 0}%` }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="grid gap-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-600">
        {(
          [
            ["at-target", "Every product at its target"],
            ["part", "Some products at their target"],
            ["below", "No product at its target"],
          ] as const
        ).map(([standing, text]) => (
          <span className="flex items-center gap-2" key={standing}>
            <Mark standing={standing} />
            {text}
          </span>
        ))}
        <span className="mt-0.5 text-slate-500">The figure is the brick&apos;s share of the month&apos;s sales.</span>
      </div>
    </nav>
  );
}

/** A product inside a row: name and percent on one line, the boxes against the target, a thin meter. */
function ProductLine({ product }: { product: BrickProduct }) {
  return (
    <span className="block min-w-0">
      <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
        <span className="break-words text-sm font-black text-slate-900">{product.family}</span>
        <span className={cn("text-sm font-black tabular-nums", percentTone(product.percent))}>{percentText(product.percent)}</span>
      </span>
      <span className="block text-xs font-semibold tabular-nums text-slate-500">{`${boxesText(product.boxes)} of ${plural(product.target, "box", "boxes")}`}</span>
      <Meter percent={product.percent} />
    </span>
  );
}

/** The brick's own product: a tile with the percent large. */
function ProductTile({ product }: { product: BrickProduct }) {
  const at = (product.percent ?? 0) >= 100;
  return (
    <div className={cn("min-w-0 border-t-2 bg-white px-3 pb-2.5 pt-2", at ? "border-t-emerald-500" : "border-t-slate-900")}>
      <p className="break-words text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">{product.family}</p>
      <p className={cn("mt-1 text-2xl font-black leading-none tabular-nums", percentTone(product.percent))}>{percentText(product.percent)}</p>
      <p className="mt-1 text-xs font-semibold tabular-nums text-slate-500">{`${boxesText(product.boxes)} of ${plural(product.target, "box", "boxes")}`}</p>
      <Meter percent={product.percent} />
    </div>
  );
}

function SectionHead({ count, note, title, tone }: { count: number; note?: string; title: string; tone: "good" | "work" | "plain" }) {
  return (
    <div className={cn("flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-y px-4 py-2", tone === "good" ? "border-emerald-200 bg-emerald-50" : tone === "work" ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-slate-50")}>
      <p className={cn("text-phx-sm font-black uppercase tracking-[0.12em]", tone === "good" ? "text-emerald-800" : tone === "work" ? "text-rose-800" : "text-slate-600")}>
        {title} <span className="tabular-nums">· {countText(count)}</span>
      </p>
      {note ? <p className="text-xs font-semibold text-slate-500">{note}</p> : null}
    </div>
  );
}

const BRICK_PHARMACY_TEXT: Record<BrickPharmacy["state"], string> = {
  bought: "Bought",
  none: "Did not buy",
  "no-code": "No code on file",
  waiting: "Sato code not on it yet",
};

function boughtText(boxes: Readonly<Record<string, number>>): string {
  return Object.entries(boxes)
    .filter(([, count]) => count > 0)
    .map(([family, count]) => `${boxesText(count)} ${family}`)
    .join(" · ");
}

function PharmacyState({ boxes, state }: { boxes: Readonly<Record<string, number>>; state: BrickPharmacy["state"] | null }) {
  if (state === null) return <NotClosed />;
  return <span className={cn("block border-l-[3px] px-2 py-1 text-xs font-bold leading-4", PHARMACY_LOOK[state])}>{state === "bought" ? boughtText(boxes) : BRICK_PHARMACY_TEXT[state]}</span>;
}

function linkedText(customer: BrickCustomer): string {
  const count = customer.pharmacies.length;
  if (count === 0) return "No pharmacy linked";
  const bought = customer.pharmacies.filter((pharmacy) => pharmacy.state === "bought").length;
  return `${plural(count, "pharmacy", "pharmacies")}${bought > 0 ? ` · ${countText(bought)} bought` : ""}`;
}

/** Owner, 17 Dec 2026: press the customer's name and the pharmacies linked to it open under it. */
function LinkedPharmacies({ customer }: { customer: BrickCustomer }) {
  if (customer.pharmacies.length === 0) return <p className="text-xs font-semibold text-slate-500">No pharmacy is linked to this customer yet.</p>;
  return (
    <ul className="grid min-w-0 gap-px bg-slate-200">
      {customer.pharmacies.map((pharmacy) => (
        <li className="grid min-w-0 gap-1.5 bg-white px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-3" key={pharmacy.key}>
          <span className="block min-w-0">
            <span className="block break-words text-sm font-black text-slate-900">
              <Name>{pharmacy.name}</Name>
            </span>
            {pharmacy.sharedWith > 0 ? <span className="block break-words text-xs font-semibold text-slate-500">{`Shared with ${plural(pharmacy.sharedWith, "other customer", "other customers")} · this customer's share shown`}</span> : null}
          </span>
          <PharmacyState boxes={pharmacy.boxes} state={pharmacy.state} />
        </li>
      ))}
    </ul>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden className={cn("mt-1 h-3 w-3 shrink-0 text-slate-500 transition-transform", open && "rotate-90 text-orange-600")} fill="none" viewBox="0 0 12 12">
      <path d="M4 2l4 4-4 4" stroke="currentColor" strokeLinecap="square" strokeWidth="2" />
    </svg>
  );
}

function CustomerName({ customer, onToggle, open, panel }: { customer: BrickCustomer; onToggle: () => void; open: boolean; panel: string }) {
  return (
    <button {...rowDetailToggleProps(panel, open)} className="group flex w-full min-w-0 items-start gap-2 text-left" onClick={onToggle} type="button">
      <Chevron open={open} />
      <span className="block min-w-0">
        <span className={cn("block break-words text-sm font-black group-hover:text-orange-700", open ? "text-orange-800" : "text-slate-900")}>
          <Name>{customer.customerName}</Name>
        </span>
        <span className="block break-words text-xs font-semibold text-slate-500">{customer.hasCode ? linkedText(customer) : "No pharmacy with a code on file"}</span>
      </span>
    </button>
  );
}

function CustomerRows({ closed, customers }: { closed: boolean; customers: ReadonlyArray<BrickCustomer> }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpened((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const panelId = (customer: BrickCustomer) => `brick-customer-${customer.customerId}`;
  const products = (customer: BrickCustomer) =>
    closed ? (
      <span className="grid min-w-0 gap-x-4 gap-y-2.5 sm:grid-cols-2">
        {customer.products.map((product) => (
          <ProductLine key={product.family} product={product} />
        ))}
      </span>
    ) : (
      <NotClosed />
    );
  return (
    <>
      <CrmCardsOnPhone>
        {customers.map((customer) => {
          const open = opened.has(customer.customerId);
          return (
            <div className={cn("grid min-w-0 gap-2.5 px-4 py-3", open && "bg-orange-50/40")} key={customer.customerId}>
              <div className="flex min-w-0 items-start justify-between gap-3">
                <CustomerName customer={customer} onToggle={() => toggle(customer.customerId)} open={open} panel={`${panelId(customer)}-card`} />
                {closed ? <span className="shrink-0 text-xs font-black tabular-nums text-slate-900">{moneyText(customer.value)}</span> : null}
              </div>
              {products(customer)}
              {open ? (
                <div className="border-l-2 border-orange-500 pl-2" id={`${panelId(customer)}-card`}>
                  <LinkedPharmacies customer={customer} />
                </div>
              ) : null}
            </div>
          );
        })}
      </CrmCardsOnPhone>
      <CrmTable columns={["32%", null, "16%"]}>
        <thead>
          <tr>
            <th className={crmThClassName} scope="col">Customer · press for the pharmacies</th>
            <th className={crmThClassName} scope="col">Target and bought</th>
            <th className={cn(crmThClassName, "text-right")} scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => {
            const open = opened.has(customer.customerId);
            return (
              <Fragment key={customer.customerId}>
                <tr>
                  <th className={cn(crmTdClassName, "text-left font-normal")} scope="row">
                    <CustomerName customer={customer} onToggle={() => toggle(customer.customerId)} open={open} panel={panelId(customer)} />
                  </th>
                  <td className={crmTdClassName}>{products(customer)}</td>
                  <td className={cn(crmTdClassName, "text-right font-black tabular-nums text-slate-900")}>{closed ? moneyText(customer.value) : ""}</td>
                </tr>
                {open ? (
                  <TableRowDetail colSpan={3} id={panelId(customer)}>
                    <div className="ml-5 border-l-2 border-orange-500 pl-3">
                      <LinkedPharmacies customer={customer} />
                    </div>
                  </TableRowDetail>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </CrmTable>
    </>
  );
}

function PharmacyRows({ pharmacies }: { pharmacies: ReadonlyArray<BrickPharmacy> }) {
  const note = (pharmacy: BrickPharmacy) => `Linked to ${plural(pharmacy.customers, "customer", "customers")} of this brick`;
  return (
    <>
      <CrmCardsOnPhone>
        {pharmacies.map((pharmacy) => (
          <div className="grid min-w-0 gap-1.5 px-4 py-3" key={pharmacy.key}>
            <RowHead note={note(pharmacy)} title={<Name>{pharmacy.name}</Name>} />
            <PharmacyState boxes={pharmacy.boxes} state={pharmacy.state} />
          </div>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["40%", null]}>
        <thead>
          <tr>
            <th className={crmThClassName} scope="col">Pharmacy</th>
            <th className={crmThClassName} scope="col">Boxes for these customers</th>
          </tr>
        </thead>
        <tbody>
          {pharmacies.map((pharmacy) => (
            <tr className="hover:bg-slate-50/70" key={pharmacy.key}>
              <th className={cn(crmTdClassName, "text-left font-normal")} scope="row">
                <RowHead note={note(pharmacy)} title={<Name>{pharmacy.name}</Name>} />
              </th>
              <td className={crmTdClassName}>
                <PharmacyState boxes={pharmacy.boxes} state={pharmacy.state} />
              </td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

/** One figure of the brick's strip: a small label over a large number. */
function Stat({ label, sub, value }: { label: string; sub?: string; value: string }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3">
      <p className="break-words text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className="mt-1 break-words text-xl font-black leading-tight tabular-nums text-slate-950">{value}</p>
      {sub ? <p className="mt-0.5 break-words text-xs font-semibold text-slate-500">{sub}</p> : null}
    </div>
  );
}

function BrickDetail({ brick, month }: { brick: BrickGroup; month: string }) {
  const helping = brick.customers.filter((customer) => customer.helping);
  const toWork = brick.customers.filter((customer) => !customer.helping);
  const bought = brick.pharmacies.filter((pharmacy) => pharmacy.state === "bought");
  const notBought = brick.pharmacies.filter((pharmacy) => pharmacy.state === "none");
  const noCode = brick.pharmacies.filter((pharmacy) => pharmacy.state === "no-code" || pharmacy.state === "waiting");
  const withCode = bought.length + notBought.length;
  return (
    <article className="min-w-0 border border-slate-200 bg-white">
      <header className="border-t-4 border-slate-900 px-4 pb-3.5 pt-3.5">
        <p className="break-words text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">{[brick.areaName, brick.repName, monthName(month)].filter(Boolean).join(" · ")}</p>
        <h3 className="mt-1 break-words text-xl font-black leading-tight text-slate-950">
          <Name>{brick.brickName}</Name>
        </h3>
        <p className="mt-2 flex items-center gap-2 text-sm font-black text-slate-800">
          <Mark standing={brick.standing} />
          {standingText(brick)}
        </p>
      </header>
      {brick.closed ? (
        <>
          <div className="grid min-w-0 grid-cols-2 gap-px border-y border-slate-200 bg-slate-200 xl:grid-cols-4">
            <Stat label="Value" sub={`${percentText(brick.share)} of ${brick.repName ?? "the territory"}'s sales`} value={moneyText(brick.value)} />
            <Stat label="Products at target" value={`${countText(brick.productsAtTarget)} of ${countText(brick.products.length)}`} />
            <Stat label="Customers bringing sales" value={`${countText(helping.length)} of ${countText(brick.customers.length)}`} />
            <Stat label="Pharmacies that bought" sub={noCode.length > 0 ? `${countText(noCode.length)} with no code` : undefined} value={`${countText(bought.length)} of ${countText(withCode)}`} />
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-px bg-slate-200 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            {brick.products.map((product) => (
              <ProductTile key={product.family} product={product} />
            ))}
          </div>
        </>
      ) : null}
      {helping.length > 0 ? (
        <>
          <SectionHead count={helping.length} note="Press a name to see the pharmacies linked to it" title="Customers bringing sales" tone="good" />
          <CustomerRows closed={brick.closed} customers={helping} />
        </>
      ) : null}
      {toWork.length > 0 ? (
        <>
          <SectionHead count={toWork.length} note={helping.length > 0 ? undefined : "Press a name to see the pharmacies linked to it"} title={brick.closed ? "Customers to work on" : "Customers"} tone={brick.closed ? "work" : "plain"} />
          <CustomerRows closed={brick.closed} customers={toWork} />
        </>
      ) : null}
      {bought.length > 0 ? (
        <>
          <SectionHead count={bought.length} title="Pharmacies that bought" tone="good" />
          <PharmacyRows pharmacies={bought} />
        </>
      ) : null}
      {notBought.length > 0 ? (
        <>
          <SectionHead count={notBought.length} title="Pharmacies that did not buy" tone="work" />
          <PharmacyRows pharmacies={notBought} />
        </>
      ) : null}
      {noCode.length > 0 ? (
        <>
          <SectionHead count={noCode.length} title="Pharmacies with no code on file" tone="plain" />
          <PharmacyRows pharmacies={noCode} />
        </>
      ) : null}
    </article>
  );
}

function BrickNavigator({ bricks, onPick, query }: { bricks: NonNullable<PotentialSalesPage["bricks"]>; onPick: (next: Partial<PotentialSalesQuery>) => void; query: PotentialSalesQuery }) {
  if (bricks.state === "choose-rep") {
    return (
      <PotentialPanel title="Brick by brick">
        <CrmEmpty message="Bricks are one rep's area. Pick a rep above and that rep's bricks open here." title="Choose a rep" />
      </PotentialPanel>
    );
  }
  if (bricks.state === "not-closed") {
    return (
      <PotentialPanel title="Brick by brick">
        <CrmEmpty message="No month of these is closed yet for these customers. Pick other months above." title="Not closed yet" />
      </PotentialPanel>
    );
  }
  const open = bricks.bricks.find((brick) => brick.key === query.brick) ?? null;
  const shown = open ?? bricks.bricks[0] ?? null;
  return (
    <PotentialPanel note={`${plural(bricks.bricks.length, "brick", "bricks")} · ${monthName(bricks.month)}`} title="Brick by brick">
      <div className="grid min-w-0 gap-3 bg-slate-50 p-3 sm:p-4">
        {bricks.months.length > 1 ? (
          <div className="grid min-w-0 gap-1.5">
            <SmallLabel>Month</SmallLabel>
            <CrmChoice columns={bricks.months.length >= 4 ? 4 : bricks.months.length === 3 ? 3 : 2} label="Month" onChange={(month) => onPick({ month })} options={bricks.months.map((period) => ({ value: period, label: monthName(period) }))} value={bricks.month} />
          </div>
        ) : null}
        {bricks.bricks.length === 0 ? (
          <CrmEmpty message={query.find ? `Nothing matches "${query.find}" here.` : "A brick shows here once a customer in it has a potential."} title="No brick here" />
        ) : (
          <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <div className={cn("min-w-0", open && "max-lg:hidden")}>
              <BrickList bricks={bricks.bricks} onOpen={(brick) => onPick({ brick })} open={shown?.key ?? null} />
            </div>
            {shown ? (
              <div className={cn("grid min-w-0 gap-2", !open && "max-lg:hidden")}>
                <div className="lg:hidden">
                  <CrmButton onClick={() => onPick({ brick: null })} size="sm">
                    Back to the bricks
                  </CrmButton>
                </div>
                <BrickDetail brick={shown} month={bricks.month} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </PotentialPanel>
  );
}

export function PotentialSalesView({ page }: { page: PotentialSalesPage }) {
  const { places, query } = page;
  const router = useRouter();
  const pathname = usePathname();
  const [loading, startLoading] = useTransition();
  const [typed, setTyped] = useState(query.find);
  const open = (next: Partial<PotentialSalesQuery>) => startLoading(() => router.push(`${pathname}${potentialSalesQueryString({ ...query, ...next })}`, { scroll: false }));

  const lines = [...new Set(places.map((place) => place.lineName))].sort((left, right) => left.localeCompare(right));
  const teams = teamsOf(chosenTerritories(places, { line: query.line, team: null, rep: null }));
  const reps = chosenTerritories(places, { line: query.line, team: query.team, rep: null })
    .filter((place) => place.repName !== null || place.seatId === query.rep)
    .map((place) => ({ seatId: place.seatId, label: `${place.repName ?? "Vacant territory"} · ${place.areaName}${query.line === null && lines.length > 1 ? ` · ${place.lineName}` : ""}` }))
    .sort((left, right) => left.label.localeCompare(right.label));
  const search = (event: FormEvent) => {
    event.preventDefault();
    open({ find: typed.trim(), page: 1 });
  };
  const first = (page.page - 1) * 25 + 1;
  const last = first + page.customers.length - 1;

  return (
    <div className="grid min-w-0 gap-4">
      <PotentialPanel title={page.scopeText}>
        <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-5 lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-1.5">
            <SmallLabel>View</SmallLabel>
            <CrmChoice
              columns={2}
              label="View"
              onChange={(view) => open({ view: view === "bricks" ? "bricks" : "customers", month: null, brick: null, page: 1 })}
              options={[
                { value: "customers", label: "Customer by customer" },
                { value: "bricks", label: "Brick by brick" },
              ]}
              value={query.view}
            />
          </div>
          {page.halves.length > 1 ? (
            <div className="grid min-w-0 content-start gap-1.5">
              <SmallLabel>Months</SmallLabel>
              <CrmChoice columns={2} label="Months" onChange={(half) => open({ half, month: null, brick: null, page: 1 })} options={page.halves.map((half) => ({ value: half, label: halfName(half) }))} value={query.half} />
            </div>
          ) : null}
          {lines.length > 1 ? (
            <div className="grid min-w-0 content-start gap-1.5">
              <SmallLabel>Line</SmallLabel>
              <CrmChoice
                columns={4}
                label="Line"
                onChange={(line) => open({ line: line === EVERY ? null : line, team: null, rep: null, brick: null, page: 1 })}
                options={[{ value: EVERY, label: "Every line" }, ...lines.map((name) => ({ value: name, label: name }))]}
                value={query.line ?? EVERY}
              />
            </div>
          ) : null}
          {page.officeApplies ? (
            <div className="grid min-w-0 content-start gap-1.5">
              <SmallLabel>CNS sales</SmallLabel>
              <CrmChoice
                columns={2}
                label="CNS sales"
                onChange={(choice) => open({ office: choice === "office", page: 1 })}
                options={[
                  { value: "invoiced", label: "Invoiced only" },
                  { value: "office", label: "With the Office share" },
                ]}
                value={query.office ? "office" : "invoiced"}
              />
            </div>
          ) : null}
          {teams.length > 1 ? (
            <CrmField htmlFor="potential-sales-team" label="District">
              <CrmSelect id="potential-sales-team" onChange={(event) => open({ team: event.target.value || null, rep: null, brick: null, page: 1 })} value={query.team ?? EVERY}>
                <option value={EVERY}>Every district</option>
                {teams.map((team) => (
                  <option key={team.teamId} value={team.teamId}>
                    {`${team.teamName}${query.line === null && lines.length > 1 ? ` · ${team.lineName}` : ""} · ${team.teamManager ?? "Seat vacant"}`}
                  </option>
                ))}
              </CrmSelect>
            </CrmField>
          ) : null}
          {reps.length > 1 ? (
            <CrmField htmlFor="potential-sales-rep" label="Rep">
              <CrmSelect id="potential-sales-rep" onChange={(event) => open({ rep: event.target.value || null, brick: null, page: 1 })} value={query.rep ?? EVERY}>
                <option value={EVERY}>Every rep</option>
                {reps.map((rep) => (
                  <option key={rep.seatId} value={rep.seatId}>
                    {rep.label}
                  </option>
                ))}
              </CrmSelect>
            </CrmField>
          ) : null}
          <form className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end lg:col-span-2" onSubmit={search}>
            <div className="min-w-0 flex-1">
              <CrmSearchField id="potential-sales-find" label="Find" onChange={setTyped} placeholder={reps.length > 1 ? "Customer, rep, area or pharmacy" : "Customer or pharmacy"} value={typed} />
            </div>
            <div className="flex gap-2">
              <CrmButton className="min-w-28 flex-1 sm:flex-none" size="field" type="submit" variant="primary">
                Find
              </CrmButton>
              {query.find ? (
                <CrmButton
                  onClick={() => {
                    setTyped("");
                    open({ find: "", page: 1 });
                  }}
                  size="field"
                  variant="ghost"
                >
                  Clear
                </CrmButton>
              ) : null}
            </div>
          </form>
        </div>
      </PotentialPanel>
      {page.bricks ? (
        <div aria-busy={loading} className={cn("grid min-w-0 gap-4 transition-opacity", loading && "opacity-50")}>
          <BrickNavigator bricks={page.bricks} onPick={open} query={query} />
        </div>
      ) : (
      <div aria-busy={loading} className={cn("grid min-w-0 gap-4 transition-opacity", loading && "opacity-50")}>
        <SummaryBlock page={page} />
        <PotentialPanel note={page.total > 0 ? `${countText(first)} to ${countText(last)} of ${plural(page.total, "customer", "customers")} · the highest sales of ${monthName(newestClosed(page) ?? query.half.slice(0, 4) + "-07")} first` : undefined} title="Customer by customer">
          {page.customers.length === 0 ? (
            <CrmEmpty message={query.find ? `Nothing matches "${query.find}" here.` : "A customer shows here once the rep saves a potential."} title="No customer here" />
          ) : (
            <div className="grid min-w-0 gap-5 bg-slate-50 p-3 sm:p-4">
              {page.customers.map((customer) => (
                <CustomerBlock customer={customer} key={customer.customerId} showLine={lines.length > 1 && query.line === null} />
              ))}
            </div>
          )}
          {page.pages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
              <p className="text-xs font-semibold text-slate-500">{`Page ${countText(page.page)} of ${countText(page.pages)}`}</p>
              <div className="flex gap-2">
                <CrmButton disabled={page.page <= 1} onClick={() => open({ page: page.page - 1 })} size="sm">
                  Previous
                </CrmButton>
                <CrmButton disabled={page.page >= page.pages} onClick={() => open({ page: page.page + 1 })} size="sm">
                  Next
                </CrmButton>
              </div>
            </div>
          ) : null}
        </PotentialPanel>
      </div>
      )}
    </div>
  );
}

function newestClosed(page: PotentialSalesPage): string | null {
  return [...page.months].reverse().find((month) => month.closedLines.length > 0)?.period ?? null;
}
