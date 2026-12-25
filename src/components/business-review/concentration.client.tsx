"use client";

import {
  SALES_CHANNELS,
  describeSpread,
  type ConcentrationFacts,
  type SalesChannel,
} from "@/lib/business-review/concentration";
import { cn } from "@/lib/utils";

import { egp } from "./review-parts";

/**
 * WHERE THIS SCOPE'S MONEY CAME FROM — the owner's three questions, 2026-09-26: "is he selling from all his
 * bricks or almost of them or only one", "is the bulk of it one customer", "is his sales from distributors or
 * from wholesalers or direct".
 *
 * Renders NOTHING when the facts were not loaded. Null is not zero: the customer-grain read is a separate
 * round trip, and a panel of zeros would tell a district manager he sold through no bricks at all. Where the
 * read HAPPENED and returned nothing, the panel says so in words.
 *
 * One bar for the three channels, because they add up to the whole, then the largest bricks and customers side
 * by side. Lists rather than tables: a name, its sales and its share is all a row holds.
 */

const CHANNEL_LABEL: Record<SalesChannel, string> = {
  direct: "Direct orders",
  distributor: "Through distributors",
  wholesaler: "Through stores",
};

const CHANNEL_HINT: Record<SalesChannel, string> = {
  direct: "Placed on the direct-order book and booked by Finance.",
  distributor: "A distributor's sheet, to a pharmacy, hospital or account.",
  wholesaler: "A distributor's sheet, to a warehouse that sells it on.",
};

const CHANNEL_FILL: Record<SalesChannel, string> = {
  direct: "bg-orange-500",
  distributor: "bg-slate-700",
  wholesaler: "bg-slate-400",
};

function Largest({ facts, noun, title }: { facts: ConcentrationFacts["bricks"]; noun: string; title: string }) {
  const most = Math.max(1, ...facts.top.map((row) => row.share));
  return (
    <section className="min-w-0">
      <h3 className="text-lg font-black tracking-tight text-slate-900 lg:text-xl">{title}</h3>
      <p className="mt-1 text-sm font-medium text-slate-600">{describeSpread(facts, noun)}</p>
      <ul className="mt-4 space-y-3.5">
        {facts.top.map((row) => (
          <li className="min-w-0" key={row.key}>
            <span className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 break-words text-sm font-bold text-slate-900 lg:text-base">{row.label}</span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-600">
                {egp(row.value)} <b className="ml-1 font-black text-slate-900">{row.share.toFixed(1)}%</b>
              </span>
            </span>
            <span aria-hidden="true" className="mt-1.5 block h-2 bg-slate-100">
              <span className="block h-full bg-orange-500" style={{ width: `${(100 * row.share) / most}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 🔴 THE THREE CHANNELS ARE THE SALES THAT CARRY A CUSTOMER, NOT THE AREAS' WHOLE SALES. The closing spreads a
 * store's sales across its city at AREA level, so an area's total holds pounds no customer row does, and a store
 * can stand in an area with more than that area kept. For Jul – Nov 2026 one CNS area's customers carried
 * EGP 836,435 of its EGP 2,072,266. Until 25 Dec 2026 this said "the three add up to the window's whole sales
 * value"; it now says both figures.
 */
function whatTheyAddUpTo(carried: number, sales: number): string {
  if (Math.abs(sales - carried) < Math.max(1, sales * 0.005)) return `The three add up to ${egp(carried)}.`;
  const why = "the Monthly Closing spreads store sales across a city's areas";
  return carried < sales
    ? `${egp(carried)} of the ${egp(sales)} carries a customer's name. The rest is in no brick, customer or channel, because ${why}.`
    : `The customers in these areas bought ${egp(carried)}. The areas kept ${egp(sales)} of it, because ${why}.`;
}

export function ConcentrationPanels({
  facts,
  sales,
}: {
  /** Null when the customer-grain read was not performed — the panels then render nothing. */
  facts: ConcentrationFacts | null;
  /** The same areas' sales as the page prints them, so the two can be told apart. */
  sales: number;
}) {
  if (!facts) return null;
  const channels = SALES_CHANNELS.map((channel) => ({
    channel,
    share: facts.totalValue > 0 ? (facts.channels[channel] / facts.totalValue) * 100 : null,
    value: facts.channels[channel],
  }));

  return (
    <div className="space-y-10 px-4 py-6 lg:px-8 lg:py-7">
      <section>
        <h3 className="text-lg font-black tracking-tight text-slate-900 lg:text-xl">How it reached the market</h3>
        <p className="mt-1 max-w-[90ch] text-sm font-medium text-slate-600">{whatTheyAddUpTo(facts.totalValue, sales)}</p>
        <div aria-hidden="true" className="mt-4 flex h-4 gap-0.5 bg-slate-100">
          {channels.map((row) =>
            row.share != null && row.share > 0 ? <span className={CHANNEL_FILL[row.channel]} key={row.channel} style={{ width: `${row.share}%` }} /> : null,
          )}
        </div>
        <dl className="mt-4 grid gap-x-10 gap-y-4 sm:grid-cols-3">
          {channels.map((row) => (
            <div className="min-w-0" key={row.channel}>
              <dt className="flex items-center gap-2 text-sm font-bold text-slate-900 lg:text-base">
                <i aria-hidden="true" className={cn("inline-block h-3 w-3 shrink-0", CHANNEL_FILL[row.channel])} />
                {CHANNEL_LABEL[row.channel]}
              </dt>
              <dd className="mt-1 text-lg font-black tabular-nums text-slate-900">
                {egp(row.value)}
                <span className="ml-2 text-sm font-semibold text-slate-600">{row.share == null ? "—" : `${row.share.toFixed(1)}%`}</span>
              </dd>
              <dd className="mt-0.5 text-sm font-medium text-slate-500">{CHANNEL_HINT[row.channel]}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-14">
        <Largest facts={facts.bricks} noun="brick" title="Largest bricks" />
        <Largest facts={facts.customers} noun="customer" title="Largest customers" />
      </div>
    </div>
  );
}
