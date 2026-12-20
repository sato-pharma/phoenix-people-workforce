import Link from "next/link";
import { ClipboardCheck } from "lucide-react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import type { AccessContext } from "@/lib/auth/permissions";
import { homeRegionOwedCard } from "@/lib/coaching/rep-development/home-owed";
import { getRegionOwedCoachingByManager } from "@/lib/coaching/rep-development/service";
import { timedCard } from "@/lib/employee-portal/home-snapshot";

/**
 * Which of a Regional Manager's District Managers still owe Field Coaching Reports, on his portal home (owner,
 * 20 Dec 2026). Each District Manager's list is the one his own home shows him (`getRegionOwedCoachingByManager`),
 * drawn by `homeRegionOwedCard`: the most owed first, how many reports and reasons, and since when. Every row
 * opens the Field coaching board.
 *
 * Streamed under its own `<Suspense>`; the landing never waits for it. Nobody owing is no card. It wears the
 * District Manager's owed card's skin (field-coaching-owed-card.tsx): square, one orange icon, every line wraps.
 */
export async function RegionCoachingOwedCard({ access }: { access: AccessContext }) {
  const card = homeRegionOwedCard(await timedCard("region_coaching_owed", getRegionOwedCoachingByManager(access)));
  if (!card) return null;

  return (
    <section
      aria-label="District Managers who owe Field Coaching Reports"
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
              href={card.boardHref}
            >
              <span className="min-w-0 break-words font-semibold">{row.managerName}</span>
              <span className="min-w-0 break-words text-sm text-slate-600">{row.detail}</span>
              <span className="shrink-0 text-phx-xs font-bold uppercase tracking-widest text-slate-500">{row.since}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
        <Link className="text-phx-xs font-bold uppercase tracking-widest text-[#f47b20] hover:underline" href={card.boardHref}>
          Open the Field coaching board
        </Link>
      </div>
    </section>
  );
}
