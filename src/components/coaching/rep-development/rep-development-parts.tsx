// The small parts every Rep Development screen shares: where a form stands, in words and colour;
// a figure tile; a date. Square edges, flat colour, nothing cut with an ellipsis — every cell wraps.
//
// Deliberately NOT "use client": nothing here holds state or handles an event, so the list (a server
// component) and the three client forms can both import it (tests/rsc-client-function-props.test.ts).

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { formatScore } from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentModuleLink } from "@/lib/coaching/rep-development/links";
import type { RepDevelopmentStatusKey } from "@/lib/coaching/rep-development/service";
import { repDevelopmentStatus } from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

const statusTone: Record<RepDevelopmentStatusKey, string> = {
  acknowledged: "text-emerald-700",
  agreed: "text-emerald-700",
  completed: "text-emerald-700",
  notHeld: "text-slate-500",
  waitingForSecondLine: "text-amber-800",
  waitingForTrainingManager: "text-amber-800",
  draft: "text-slate-600",
  notStarted: "text-slate-400",
  readyToMeet: "text-orange-700",
  shared: "text-sky-800",
  waitingForManager: "text-amber-800",
  waitingForRep: "text-amber-800",
};

export function StatusText({ status, className }: { status: RepDevelopmentStatusKey; className?: string }) {
  return <span className={cn("font-bold", statusTone[status], className)}>{repDevelopmentStatus[status]}</span>;
}

/** A score, or a dash when there is none. */
export function Score({ value, digits = 2 }: { value: number | null | undefined; digits?: number }) {
  const text = formatScore(value, digits);
  return text ? <span className="tabular-nums">{text}</span> : <span className="text-slate-400">-</span>;
}

/** "2026-12-09" (or a timestamp) as "9 Dec 2026". */
export function formatFormDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!match) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(match[3])} ${months[Number(match[2]) - 1]} ${match[1]}`;
}

/** A timestamp as its Cairo calendar day, "9 Dec 2026". */
export function formatSignedDay(timestamp: string | null | undefined): string {
  if (!timestamp) return "";
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(parsed);
  return formatFormDate(day);
}

/** A strip of figures under a form's header. */
export function FigureStrip({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-px border border-slate-200 bg-slate-200 sm:grid-cols-4", className)}>{children}</dl>;
}

export function Figure({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3">
      <dt className="break-words text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-xl font-black tabular-nums text-slate-900">{children}</dd>
      {note ? <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-500">{note}</p> : null}
    </div>
  );
}

/** A plain note with a coloured rail, never a tinted box. */
export function RailNote({ tone = "slate", children }: { tone?: "slate" | "orange" | "emerald"; children: ReactNode }) {
  const rail = tone === "orange" ? "border-l-orange-500" : tone === "emerald" ? "border-l-emerald-600" : "border-l-slate-400";
  return (
    <p className={cn("border border-l-4 border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-700", rail)}>{children}</p>
  );
}

/**
 * The doors onto the modules around Rep Development (links.ts decides which this viewer is offered).
 * Nothing is drawn when there is none, so a viewer never sees an empty strip.
 */
export function ModuleLinks({ links, title = "Related modules" }: { links: readonly RepDevelopmentModuleLink[]; title?: string }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label={title} className="min-w-0">
      <p className="mb-1.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{title}</p>
      <ul className="grid grid-cols-1 gap-px border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">
        {links.map((link) => (
          <li className="min-w-0 bg-white" key={link.key}>
            <Link className="flex h-full items-start justify-between gap-3 px-4 py-3 transition hover:bg-orange-50" href={link.href}>
              <span className="min-w-0">
                <span className="block break-words text-sm font-black text-slate-900">{link.label}</span>
                <span className="mt-0.5 block break-words text-xs leading-relaxed text-slate-500">{link.note}</span>
              </span>
              <ArrowUpRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
