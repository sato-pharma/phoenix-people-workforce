import { Users } from "lucide-react";

import { teamTelegramTitle, type TeamTelegram } from "@/lib/phoenix-crm/team-telegram";

/**
 * Phoenix CRM — a manager's own reps Telegram does not reach (owner, 24 Dec 2026). The rules are in
 * src/lib/phoenix-crm/team-telegram.ts; the server decides who gets it, and it goes when all are connected.
 */
export function TeamTelegramList({ team }: { team: TeamTelegram }) {
  return (
    <section className="flex min-w-0 items-start gap-3 rounded-none border border-l-[3px] border-slate-200 border-l-orange-500 bg-white px-4 py-3 sm:px-5">
      <Users aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-sm font-black text-slate-950">{teamTelegramTitle(team)}</h2>
        <ul className="mt-2 grid min-w-0 gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {team.missing.map((rep) => (
            <li className="min-w-0 break-words text-sm font-bold leading-5 text-slate-900" key={`${rep.name}|${rep.area ?? ""}`}>
              {rep.name}
              {rep.area ? <span className="block text-xs font-semibold text-slate-500">{rep.area}</span> : null}
            </li>
          ))}
        </ul>
        <p className="mt-2 break-words text-xs font-semibold leading-5 text-slate-600">
          Ask them to open Phoenix CRM, press Connect Telegram, press START in the Phoenix bot, then come back and press I pressed START.
        </p>
      </div>
    </section>
  );
}
