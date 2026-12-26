import { ExternalLink } from "lucide-react";

import { BadgeSeal } from "@/components/badges/badge-seal";
import { Card } from "@/components/ui/card";
import type { MyBadge } from "@/lib/badges/my-badges";

/**
 * A person's own badges on their own profile page, portal and admin alike. `null` is a read that failed and
 * says so; nobody without a badge sees the card at all.
 */
export function MyBadgesCard({ badges, className = "" }: { badges: MyBadge[] | null; className?: string }) {
  if (badges?.length === 0) return null;
  return (
    <Card className={`rounded border border-slate-200 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06)] sm:p-6 ${className}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex rounded border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-phx-xs font-semibold uppercase tracking-wider text-orange-600">
          Badges
        </span>
        <span className="text-phx-xs font-medium text-slate-500">Earned by you, signed by Sato Pharma</span>
      </div>
      {badges ? (
        <>
          <ul className="divide-y divide-slate-100">
            {badges.map((badge) => (
              <li className="flex flex-col gap-3 py-4 md:flex-row md:items-center" key={badge.pageHref}>
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <BadgeSeal className="h-11 w-11" seed={badge.seal} small />
                  <div className="min-w-0">
                  {/* The training's own name leads: two badges of one kind read apart at a glance. */}
                  <p className="break-words text-sm font-semibold text-slate-900">{badge.title}</p>
                  <p className="mt-1 break-words text-xs text-slate-600">{badge.day ? `${badge.name}, ${badge.day.replaceAll(" ", "\u00a0")}` : badge.name}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <a
                    className="inline-flex min-h-10 items-center text-xs font-semibold text-slate-700 underline underline-offset-2 hover:text-orange-700"
                    href={badge.pageHref}
                    rel="noopener"
                    target="_blank"
                  >
                    See the badge
                  </a>
                  <a
                    className="inline-flex min-h-10 items-center gap-2 rounded border border-orange-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-orange-700 transition-colors hover:border-orange-400 hover:bg-orange-50"
                    href={badge.linkedInHref}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    Add to LinkedIn
                  </a>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-600">
            Adding a badge is your choice. On LinkedIn, anyone can open it and see your name, the training or coaching, and its date.
          </p>
        </>
      ) : (
        <p className="text-sm text-slate-600">Your badges could not be loaded just now. Open this page again in a minute.</p>
      )}
    </Card>
  );
}
