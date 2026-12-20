import Link from "next/link";
import { ClipboardCheck } from "lucide-react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import type { AccessContext } from "@/lib/auth/permissions";
import { homeRepAwaitingCoachingCard } from "@/lib/coaching/rep-development/home-owed";
import { getRepCoachingAwaitingAcknowledgement } from "@/lib/coaching/rep-development/service";
import { timedCard } from "@/lib/employee-portal/home-snapshot";

/**
 * The Field Coaching Reports shared with a Medical Rep that wait for him to read and acknowledge, on his
 * portal home (owner, 20 Dec 2026: "Add the rep card"). The list is `getRepCoachingAwaitingAcknowledgement`,
 * drawn by `homeRepAwaitingCoachingCard`: the oldest five, each opening that report on his own record, and
 * how many more there are.
 *
 * The rep's landing streams it under its own `<Suspense>` and never waits for it. Nothing waiting is no
 * card. The same skin as the District Manager's owed card: square, one orange icon, every line wraps.
 */
export async function RepCoachingAwaitingCard({ access }: { access: AccessContext }) {
  if (!access.hrId) return null;
  const card = homeRepAwaitingCoachingCard({
    repHrId: access.hrId,
    reports: await timedCard("rep_coaching_awaiting", getRepCoachingAwaitingAcknowledgement(access)),
  });
  if (!card) return null;

  return (
    <section
      aria-label="Field Coaching Reports to acknowledge"
      className={`border border-slate-200 bg-white px-4 py-3 sm:px-5 ${adminSoftDepthClassName}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ClipboardCheck aria-hidden className="h-4 w-4 shrink-0 text-[#f47b20]" />
        <h2 className="min-w-0 break-words text-phx-sm font-black uppercase tracking-[0.18em] text-slate-500">
          Field Coaching Reports
        </h2>
        <span className="min-w-0 break-words text-sm font-bold text-slate-900">{card.headline}</span>
      </div>

      <ul className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100">
        {card.rows.map((row) => (
          <li key={row.key}>
            <Link
              className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-slate-800 transition-colors hover:text-[#f47b20]"
              href={row.href}
            >
              <span className="min-w-0 break-words font-semibold">{row.coachName}</span>
              <span className="shrink-0 text-phx-xs font-bold uppercase tracking-widest text-slate-500">{row.dayLabel}</span>
              <span className="min-w-0 break-words text-sm text-slate-600">Read, comment and acknowledge</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
        {card.moreCount > 0 ? (
          <span className="text-phx-xs text-slate-500">
            {card.moreCount} more in your Field Coaching Reports
          </span>
        ) : null}
        <Link className="text-phx-xs font-bold uppercase tracking-widest text-[#f47b20] hover:underline" href={card.listHref}>
          Open your Field Coaching Reports
        </Link>
      </div>
    </section>
  );
}
