"use client";

import Link, { useLinkStatus } from "next/link";

/** The orange line under a link while the server reads its page: a tap on a slow phone is answered at once. */
function PendingLine() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`absolute inset-x-0 bottom-0 h-[3px] bg-[#F97316] ${pending ? "animate-pulse" : "hidden"}`} />;
}

/** On the dark theme ink on black would hide the choice, so it is drawn in Phoenix orange there. */
const CHOSEN_IN_DARK = "dark:border-[#F97316] dark:bg-[#F97316]! dark:text-[#0D1015]!";

export type VisitsReportChip = { key: string; label: string; href: string; selected: boolean };

/**
 * One row of one-tap choices: the date ranges, or the people of a small team. Plain links: the page reads the address
 * and the server asks the viewer's scope again, so a chip decides nothing. They wrap, never scroll sideways.
 */
export function VisitsReportChips({ chips, label }: { chips: readonly VisitsReportChip[]; label: string }) {
  return (
    <nav aria-label={label} className="grid grid-cols-1 gap-1.5 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:items-start">
      <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500 sm:pt-2">{label}</span>
      <ul className="flex min-w-0 flex-wrap gap-1.5">
        {chips.map((chip) => (
          <li className="min-w-0" key={chip.key}>
            <Link
              aria-current={chip.selected ? "page" : undefined}
              className={`relative inline-flex min-h-10 max-w-full sm:min-h-9 items-center border px-3 py-1.5 text-[13px] font-semibold leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F97316] ${
                chip.selected ? `border-[#0D1015] bg-[#0D1015] text-white ${CHOSEN_IN_DARK}` : "border-slate-300 bg-white text-[#0D1015] hover:border-orange-500 hover:text-orange-700"
              }`}
              href={chip.href}
              prefetch={false}
              scroll={false}
            >
              <bdi className="min-w-0 break-words">{chip.label}</bdi>
              <PendingLine />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type VisitsReportListCard = {
  key: string;
  label: string;
  visits: number;
  customers: number;
  selected: boolean;
  /** Rows of this list on the page, the ones in no figure included. */
  listed: number;
  /** Where a press goes: this list alone, or every list again. Null for a list with nothing to open. */
  href: string | null;
};

/**
 * AM, PM and Pharmacy side by side, three figures and never one total (AM · PM · Pharmacies golden rule). A press shows
 * that list alone; a second press brings the others back.
 */
export function VisitsReportListCards({ cards }: { cards: readonly VisitsReportListCard[] }) {
  const narrowed = cards.some((card) => card.selected);
  return (
    <div className="grid grid-cols-3 divide-x divide-[#F9731638]">
      {cards.map((card) => {
        const quiet = card.visits === 0 || (narrowed && !card.selected);
        const inner = (
          <>
            <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[#475569]">{card.label}</span>
            <span className={`mt-1.5 block text-[26px] font-bold leading-none tabular-nums sm:text-[30px] ${quiet ? "text-[#64748B]" : "text-[#0D1015]"}`}>{card.visits}</span>
            <span className="mt-1.5 block break-words text-[12px] leading-snug text-[#334155]">
              {card.visits === 0 ? (card.listed > 0 ? "None counted" : "No visits") : `${card.customers} ${card.customers === 1 ? "customer" : "customers"}`}
            </span>
          </>
        );
        if (!card.href) {
          return (
            <div className="min-w-0 px-3 py-3 sm:px-5" key={card.key}>
              {inner}
            </div>
          );
        }
        return (
          <Link
            aria-label={`${card.label}: ${card.visits} visits. ${card.selected ? "Show every list" : `Show ${card.label} only`}`}
            className={`group relative block min-w-0 px-3 py-3 transition-[background-color] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#F97316] sm:px-5 ${
              card.selected ? "bg-[#FFF2E8] shadow-[inset_0_3px_0_#F97316]" : "bg-white hover:bg-[#FAFAF9]"
            }`}
            href={card.href}
            key={card.key}
            prefetch={false}
            scroll={false}
          >
            {inner}
            <span className="mt-1.5 block text-[11px] font-bold leading-snug text-[#C2410C] underline decoration-[#F9731666] underline-offset-[3px] group-hover:decoration-[#F97316]">
              {card.selected ? "Show all" : "Show only"}
            </span>
            <PendingLine />
          </Link>
        );
      })}
    </div>
  );
}
