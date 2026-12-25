"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { REP_FIELD_LABEL, REP_FIELD_VALUE } from "@/components/employee-portal/rep-identity-field";
import { phxSelectClassName } from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

/**
 * The month picker over a Medical Rep's landing keycards.
 *
 * WHY IT EXISTS (owner, 2026-10-01, his own words): *"in medical rep emp portal I want to be able in
 * overview landing page to choose the month of the KPIs showing data — example now I /10 no any KPIs,
 * I chose Sep I got full view in keycards of Sep KPIs."* On the 1st of a month every one of his four
 * keycards is empty by construction and every one of them is empty for a different, correct reason:
 * no closing is published for a month still running (the closing golden rule), no plan has been
 * scored, and no visit has been logged. Four honest blanks still read as a broken page, and the one
 * thing that fixes it is letting him name the month he wants to look at.
 *
 * ## It drives ALL FOUR keycards, not three
 *
 * Achievement follows the picked month too. Coverage, frequency and the call rate came off the CRM
 * KPI board for one month while achievement came off Monthly Closing for another (it falls back to
 * the newest PUBLISHED month), so before this the four cards could legitimately describe two
 * different windows with nothing on screen saying so. One month, one label, four cards.
 *
 * ## Why the options arrive as plain data
 *
 * Exactly the reason `KpisPeriodPicker` gives for the same decision: the list is built on the server
 * by `kpiMonthOptions`, and importing that module here would pull its dependency chain — which
 * reaches the Supabase admin client — into the browser bundle. That 500s at runtime while `tsc`
 * stays perfectly happy, which is how it shipped once before (2026-09-01, the Reps Weekly Plans
 * filter).
 *
 * ## The control
 *
 * It reads as the last line of his own details (owner, 25 Dec 2026: "make it classy … take care of the
 * distances"): the month in the same words as the rows above it and one small chevron, no box. The native
 * `<select>` lies over that line, invisible, with a press area taller than the line itself. It keeps
 * `text-base`: iOS zooms the whole page when a focused select is under 16px, seen or not, which the
 * fits-the-screen rule forbids. A keyboard's focus is drawn round the line.
 *
 * The month rides in the URL, so picking one re-runs the page's access gates server-side and the back
 * button works. The param is always written, including for the running month: a picker that silently
 * dropped it for one value would make "October" and "no choice at all" two different URLs that look
 * the same to read.
 */
export function RepKpiMonthPicker({
  className,
  month,
  options,
}: {
  /** The line or cell it sits in, from rep-identity-field.ts, so it lines up with the details beside it. */
  className: string;
  /** The month in force — always one of `options`, validated server-side in the home snapshot. */
  month: string;
  /** Newest first, stopping at the CRM data floor. Never empty in practice; renders nothing if it is. */
  options: ReadonlyArray<{ label: string; value: string }>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (options.length === 0) return null;

  const shown = options.find((option) => option.value === month)?.label ?? month;
  return (
    <label className={cn("relative has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-orange-500", className)}>
      <span className={cn(REP_FIELD_LABEL, "whitespace-nowrap")}>KPI month</span>
      <span aria-hidden="true" className={cn(REP_FIELD_VALUE, "flex w-full items-center justify-between gap-1 @[40rem]:justify-start @[40rem]:gap-2", pending && "opacity-50")}>
        <span className="min-w-0">{shown}</span>
        {/* Pulled out by the glyph's own empty side, so its ink ends where the rows' lines end. */}
        <ChevronDown className="-mr-[3px] h-3.5 w-3.5 shrink-0 @[78rem]:h-4 @[78rem]:w-4" strokeWidth={2.5} />
      </span>
      <select
        className={cn(phxSelectClassName, "absolute inset-x-0 top-1/2 h-12 w-full -translate-y-1/2 text-base opacity-0")}
        disabled={pending}
        onChange={(event) =>
          startTransition(() =>
            router.push(`/employee-portals?kpiMonth=${encodeURIComponent(event.target.value)}`),
          )
        }
        value={month}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
