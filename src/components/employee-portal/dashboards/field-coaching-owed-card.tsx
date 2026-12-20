import Link from "next/link";
import { ClipboardCheck } from "lucide-react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import type { AccessContext } from "@/lib/auth/permissions";
import { canOpenRepDevelopment } from "@/lib/coaching/rep-development/access";
import {
  REP_DEVELOPMENT_PORTAL_PATH,
  fieldCoachingStartNotice,
  homeOwedCoachingCard,
} from "@/lib/coaching/rep-development/home-owed";
import { getDistrictManagerOwedCoaching } from "@/lib/coaching/rep-development/service";
import { todayInCairo } from "@/lib/date-only";
import { timedCard } from "@/lib/employee-portal/home-snapshot";

/**
 * The Field Coaching Reports a District Manager still owes, at the top of his portal home (owner, 20 Dec
 * 2026). The list is Rep Development's own (`getDistrictManagerOwedCoaching`), drawn by
 * `homeOwedCoachingCard`: the oldest five, each opening that rep's report, and how many more there are.
 *
 * For the first week that owes reports (2 to 8 January 2027) the card also carries the notice that they now
 * count (`fieldCoachingStartNotice`), even before anything is owed. Outside that week a manager who owes
 * nothing gets no card, so it reads as a to-do and never as an empty heading.
 *
 * The landing streams it under its own `<Suspense>` and never waits for it. It sits beside the CV folders
 * row and wears the same skin: square, one orange icon, every line wraps rather than clips.
 */
export async function FieldCoachingOwedCard({ access }: { access: AccessContext }) {
  const card = homeOwedCoachingCard(await timedCard("field_coaching_owed", getDistrictManagerOwedCoaching(access)));
  const notice = fieldCoachingStartNotice({
    isDistrictManager: access.role === "District Manager" && canOpenRepDevelopment(access),
    today: todayInCairo(),
  });
  if (!card && !notice) return null;

  return (
    <section
      aria-label={card ? "Field Coaching Reports you owe" : "Field Coaching Reports"}
      className={`border border-slate-200 bg-white px-4 py-3 sm:px-5 ${adminSoftDepthClassName}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ClipboardCheck aria-hidden className="h-4 w-4 shrink-0 text-[#f47b20]" />
        <h2 className="min-w-0 break-words text-phx-sm font-black uppercase tracking-[0.18em] text-slate-500">
          Field Coaching Reports
        </h2>
        {card ? <span className="min-w-0 break-words text-sm font-bold text-slate-900">{card.headline}</span> : null}
      </div>

      {notice ? (
        <div className="mt-2.5 border-l-2 border-[#f47b20] pl-3">
          <p className="break-words text-sm font-bold text-slate-900">{notice.title}</p>
          <ul className="mt-1 space-y-0.5">
            {notice.lines.map((line) => (
              <li className="break-words text-sm text-slate-600" key={line}>
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {card ? (
        <ul className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100">
          {card.rows.map((row) => (
            <li key={row.key}>
              <Link
                className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-slate-800 transition-colors hover:text-[#f47b20]"
                href={row.href}
              >
                <span className="min-w-0 break-words font-semibold">{row.repName}</span>
                <span className="shrink-0 text-phx-xs font-bold uppercase tracking-widest text-slate-500">{row.dayLabel}</span>
                <span className="min-w-0 break-words text-sm text-slate-600">{row.kindLabel}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 ${card ? "border-t border-slate-100" : "mt-2.5"}`}>
        {card && card.moreCount > 0 ? (
          <span className="text-phx-xs text-slate-500">
            {card.moreCount} more in Rep Development
          </span>
        ) : null}
        <Link
          className="text-phx-xs font-bold uppercase tracking-widest text-[#f47b20] hover:underline"
          href={card?.listHref ?? REP_DEVELOPMENT_PORTAL_PATH}
        >
          Open Rep Development
        </Link>
      </div>
    </section>
  );
}
