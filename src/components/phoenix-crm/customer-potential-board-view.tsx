"use client";

/**
 * Phoenix CRM — the Customer potential dashboard (the board of 13 Dec 2026, made a dashboard on 17 Dec 2026): one
 * choice of line, district and rep over two views, the SUMMARY (`potential-summary.tsx`) and the DETAILED list
 * (`potential-detailed.tsx`). Read only, for the people the owner named (`potentialBoardAudience`); the rep fills
 * each customer's potential on the customer's own page.
 *
 * Over both sits the day, the days or the period whose progress is shown (`potential-period.tsx`).
 *
 * The choice lives in the page's address. On the summary it narrows figures already here, so it answers at once; on
 * the detailed list it asks the server for the page.
 */

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";

import { PotentialDetailedList } from "@/components/phoenix-crm/potential-detailed";
import { PotentialPanel, SmallLabel } from "@/components/phoenix-crm/potential-parts";
import { PotentialPeriodPicker } from "@/components/phoenix-crm/potential-period";
import { PotentialSummary } from "@/components/phoenix-crm/potential-summary";
import { CrmChoice, CrmField, CrmSelect } from "@/components/phoenix-crm/ui";
import {
  choiceInReach,
  chosenTerritories,
  potentialQueryString,
  readPotentialQuery,
  sumPotential,
  teamsOf,
  workingTerritories,
  type PotentialChoice,
  type PotentialDashboard,
  type PotentialQuery,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import { periodOf, type PotentialPeriodChoice } from "@/lib/phoenix-crm/potential-progress-rules";

const EVERY = "";

export function CustomerPotentialBoardView({ dashboard, exportHref }: { dashboard: PotentialDashboard; exportHref: string }) {
  const { detailed, places, query, territories, today } = dashboard;
  const router = useRouter();
  const pathname = usePathname();
  const [loading, startLoading] = useTransition();
  // Read from the address and never kept twice, so Back, a reload and a shared link all show the choice they name.
  const asked = choiceInReach(places, readPotentialQuery(Object.fromEntries(useSearchParams())));
  const choice: PotentialChoice = { line: asked.line, team: asked.team, rep: asked.rep };
  const days: PotentialPeriodChoice = { period: asked.period, from: asked.from, to: asked.to, days: asked.days };

  const open = (next: Partial<PotentialQuery>) => startLoading(() => router.push(`${pathname}${potentialQueryString({ ...query, ...choice, ...days, ...next })}`, { scroll: false }));
  const choose = (next: Partial<PotentialChoice & PotentialPeriodChoice>) => {
    if (detailed) return open({ ...next, page: 1 });
    // The figures are already here, so only the address moves and nothing is read again.
    window.history.replaceState(null, "", `${pathname}${potentialQueryString({ ...choice, ...days, ...next, view: "summary" })}`);
  };

  const lines = [...new Set(places.map((place) => place.lineName))].sort((left, right) => left.localeCompare(right));
  const teams = teamsOf(chosenTerritories(places, { line: choice.line, team: null, rep: null }));
  const reps = chosenTerritories(places, { line: choice.line, team: choice.team, rep: null })
    .map((place) => ({ seatId: place.seatId, label: `${place.repName ?? "Vacant territory"} · ${place.areaName}${choice.line === null && lines.length > 1 ? ` · ${place.lineName}` : ""}`, vacant: place.repName === null }))
    .sort((left, right) => Number(left.vacant) - Number(right.vacant) || left.label.localeCompare(right.label));

  const chosen = territories ? chosenTerritories(territories, choice) : null;
  const daysAdded = detailed ? detailed.days : sumPotential(workingTerritories(chosen ?? [])).days;

  return (
    <div className="grid min-w-0 gap-4">
      <PotentialPanel
        actions={
          <a
            className="inline-flex min-h-11 items-center gap-2 rounded-none border border-white bg-white px-3.5 py-1.5 text-xs font-black text-slate-900 transition-colors hover:border-orange-200 hover:bg-orange-50 md:min-h-9"
            download
            href={`${exportHref}${potentialQueryString({ ...asked, page: 1 })}`}
          >
            <Download aria-hidden className="h-4 w-4" />
            <span>
              <span className="max-sm:sr-only">Download </span>Excel
            </span>
          </a>
        }
        title={dashboard.scopeText}
      >
        <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-5 lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-1.5">
            <SmallLabel>View</SmallLabel>
            <CrmChoice
              columns={2}
              label="View"
              onChange={(view) => open({ view, by: "customer", stage: null, source: null, find: "", page: 1 })}
              options={[
                { value: "summary", label: "Summary" },
                { value: "detailed", label: "Detailed" },
              ]}
              value={query.view}
            />
          </div>
          {lines.length > 1 ? (
            <div className="grid min-w-0 content-start gap-1.5">
              <SmallLabel>Line</SmallLabel>
              <CrmChoice
                columns={4}
                label="Line"
                onChange={(line) => choose({ line: line === EVERY ? null : line, team: null, rep: null })}
                options={[{ value: EVERY, label: "Every line" }, ...lines.map((name) => ({ value: name, label: name }))]}
                value={choice.line ?? EVERY}
              />
            </div>
          ) : null}
          {teams.length > 1 ? (
            <CrmField htmlFor="customer-potential-team" label="District">
              <CrmSelect id="customer-potential-team" onChange={(event) => choose({ team: event.target.value || null, rep: null })} value={choice.team ?? EVERY}>
                <option value={EVERY}>Every district</option>
                {teams.map((team) => (
                  <option key={team.teamId} value={team.teamId}>
                    {`${team.teamName}${choice.line === null && lines.length > 1 ? ` · ${team.lineName}` : ""} · ${team.teamManager ?? "Seat vacant"}`}
                  </option>
                ))}
              </CrmSelect>
            </CrmField>
          ) : null}
          <CrmField htmlFor="customer-potential-rep" label="Rep">
            <CrmSelect id="customer-potential-rep" onChange={(event) => choose({ rep: event.target.value || null })} value={choice.rep ?? EVERY}>
              <option value={EVERY}>Every rep</option>
              {reps.map((rep) => (
                <option key={rep.seatId} value={rep.seatId}>
                  {rep.label}
                </option>
              ))}
            </CrmSelect>
          </CrmField>
        </div>
        <div className="border-t border-slate-200 px-4 py-4 sm:px-5">
          <PotentialPeriodPicker choice={days} days={daysAdded} onPick={choose} today={today} />
        </div>
      </PotentialPanel>
      <div aria-busy={loading} className={`grid min-w-0 gap-4 transition-opacity ${loading ? "opacity-50" : ""}`}>
        {detailed ? (
          <PotentialDetailedList detailed={detailed} key={query.find} onQuery={open} query={query} />
        ) : chosen ? (
          <PotentialSummary
            choice={choice}
            onChoose={choose}
            onDays={choose}
            onOpenRep={(rep) => open({ view: "detailed", rep, by: "customer", stage: null, source: null, find: "", page: 1 })}
            onOpenSource={(source) => open({ view: "detailed", by: "customer", stage: null, source, find: "", page: 1 })}
            period={periodOf(days, today)}
            territories={chosen}
            today={today}
          />
        ) : null}
      </div>
    </div>
  );
}
