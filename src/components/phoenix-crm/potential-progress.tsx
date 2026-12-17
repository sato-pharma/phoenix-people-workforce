"use client";

/**
 * Phoenix CRM — the DAILY PROGRESS on the Customer potential dashboard's summary (owner, 17 Dec 2026): what was added
 * on each day, and, with days picked, what every line, district and rep added in them. `potential-progress-rules.ts`
 * says which day a piece of work counts on. A rep who added nothing stays on the list, with zeros.
 *
 * Cards on a phone, tables from `md` up, never a sideways scroll.
 */

import { useMemo, useState } from "react";

import { countText, dayLabel, percentText, plural } from "@/components/phoenix-crm/format";
import {
  CrmBlock,
  CrmButton,
  CrmCard,
  CrmCardsOnPhone,
  CrmFacts,
  CrmField,
  CrmFillBar,
  CrmSelect,
  CrmShowMore,
  CrmStat,
  CrmStatGrid,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import { potentialText } from "@/lib/phoenix-crm/customer-potential-rules";
import { filledShare, sumPotential, teamsOf, type PotentialChoice, type PotentialTerritory } from "@/lib/phoenix-crm/potential-dashboard-rules";
import {
  dayRows,
  daysWorked,
  hasProgress,
  oneDay,
  orderProgress,
  PROGRESS_ORDERS,
  progressIn,
  type PotentialPeriod,
  type PotentialPeriodChoice,
  type PotentialProgress,
  type ProgressOrder,
} from "@/lib/phoenix-crm/potential-progress-rules";

type ProgressRow = { key: string; name: string; notes: string[]; progress: PotentialProgress; onOpen: () => void };

function waitingText(waiting: number): string | null {
  return waiting > 0 ? `${countText(waiting)} more waiting for a Sato code` : null;
}

function products(progress: PotentialProgress): string {
  return Object.keys(progress.potential).length > 0 ? potentialText(progress.potential) : "None";
}

/** One shape for a day, a line, a district and a rep, so the columns read the same down the page. */
function ProgressTable({ first, open, rows }: { first: string; open: string; rows: ProgressRow[] }) {
  const most = Math.max(1, ...rows.map((row) => row.progress.filled));
  const bar = (row: ProgressRow) => (
    <CrmFillBar full label={`${plural(row.progress.filled, "customer", "customers")} filled, the most here is ${countText(most)}`} of={most} value={row.progress.filled} />
  );
  return (
    <>
      <CrmCardsOnPhone>
        {rows.map((row) => (
          <CrmCard
            accent={row.progress.filled > 0 ? "border-l-emerald-500" : hasProgress(row.progress) ? "border-l-orange-400" : "border-l-slate-300"}
            actions={
              <CrmButton onClick={row.onOpen} size="sm">
                {open}
              </CrmButton>
            }
            key={row.key}
            meta={row.notes.join(" · ")}
            title={row.name}
          >
            {bar(row)}
            <div className="mt-3">
              <CrmFacts
                facts={[
                  { label: "Filled", value: countText(row.progress.filled) },
                  { label: "Rx a month", value: countText(row.progress.totalRx) },
                  { label: "Pharmacies linked", value: countText(row.progress.links) },
                  { label: "Given pharmacies", value: countText(row.progress.withPharmacies) },
                ]}
              />
            </div>
            {row.progress.totalRx > 0 ? <p className="mt-2 break-words text-xs font-semibold text-slate-500">{products(row.progress)}</p> : null}
            {row.progress.waiting > 0 ? <p className="mt-2 break-words text-xs font-semibold text-slate-500">{waitingText(row.progress.waiting)}</p> : null}
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["25%", "14%", "14%", "14%", "21%", "12%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>{first}</th>
            <th className={crmThClassName}>Filled</th>
            <th className={`${crmThClassName} text-right`}>Given pharmacies</th>
            <th className={`${crmThClassName} text-right`}>Pharmacies linked</th>
            <th className={crmThClassName}>Rx by product</th>
            <th className={`${crmThClassName} text-right`}>Rx a month</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="hover:bg-slate-50" key={row.key}>
              <td className={crmTdClassName}>
                <button
                  className="block w-full min-w-0 break-words text-left font-black text-slate-950 underline decoration-slate-300 underline-offset-4 hover:decoration-orange-500"
                  onClick={row.onOpen}
                  title={open}
                  type="button"
                >
                  {row.name}
                </button>
                {row.notes.map((note) => (
                  <span className="mt-0.5 block text-xs font-semibold text-slate-500" key={note}>
                    {note}
                  </span>
                ))}
              </td>
              <td className={crmTdClassName}>
                <span className="mb-1.5 block">{countText(row.progress.filled)}</span>
                {bar(row)}
              </td>
              <td className={`${crmTdClassName} text-right`}>{countText(row.progress.withPharmacies)}</td>
              <td className={`${crmTdClassName} text-right`}>
                {countText(row.progress.links)}
                {row.progress.waiting > 0 ? <span className="block text-xs font-semibold text-slate-500">{waitingText(row.progress.waiting)}</span> : null}
              </td>
              <td className={crmTdClassName}>{products(row.progress)}</td>
              <td className={`${crmTdClassName} text-right font-black text-slate-950`}>{countText(row.progress.totalRx)}</td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

const DAYS_A_PAGE = 7;

/** Day by day, the latest first; a day opens its own progress. */
export function DailyProgress({
  onDay,
  period,
  territories,
  today,
}: {
  onDay: (day: string) => void;
  period: PotentialPeriod | null;
  territories: ReadonlyArray<PotentialTerritory>;
  today: string;
}) {
  const [shown, setShown] = useState(DAYS_A_PAGE);
  const days = dayRows(sumPotential(territories).days, period, today);
  if (days.length === 0) return null;
  const rows = days.slice(0, shown).map(({ day, progress }): ProgressRow => {
    const reps = territories.filter((row) => daysWorked(row.days, [day]) > 0).length;
    return {
      key: day,
      name: day === today ? `${dayLabel(day)}, so far` : dayLabel(day),
      notes: [`${countText(reps)} of ${plural(territories.length, "rep", "reps")} made progress`],
      progress,
      onOpen: () => onDay(day),
    };
  });
  return (
    <div className="border-t border-slate-100">
      <CrmBlock title="Day by day">{null}</CrmBlock>
      <ProgressTable first="Day" open="Open this day" rows={rows} />
      <CrmShowMore left={days.length - rows.length} onMore={() => setShown(shown + DAYS_A_PAGE)} page={DAYS_A_PAGE} />
    </div>
  );
}

/** The summary of the days picked. The territories are the choice's own, with a rep on each. */
export function PeriodSummary({
  apart,
  choice,
  onChoose,
  onDays,
  onOpenRep,
  period,
  territories,
  today,
}: {
  apart: string | null;
  choice: PotentialChoice;
  onChoose: (next: Partial<PotentialChoice>) => void;
  onDays: (next: PotentialPeriodChoice) => void;
  onOpenRep: (seatId: string) => void;
  period: PotentialPeriod;
  territories: ReadonlyArray<PotentialTerritory>;
  today: string;
}) {
  const [order, setOrder] = useState<ProgressOrder>("filled");
  const total = useMemo(() => sumPotential(territories), [territories]);
  const added = progressIn(total.days, period);
  const several = period.length > 1;
  const moved = (rows: ReadonlyArray<PotentialTerritory>) => rows.filter((row) => daysWorked(row.days, period) > 0).length;
  const group = (rows: ReadonlyArray<PotentialTerritory>) => ({
    progress: progressIn(sumPotential(rows).days, period),
    reps: `${countText(moved(rows))} of ${plural(rows.length, "rep", "reps")} made progress`,
  });
  const lines = [...new Set(territories.map((row) => row.lineName))].sort((left, right) => left.localeCompare(right));
  const teams = teamsOf(territories);
  const lineRows = lines.map((line): ProgressRow => {
    const { progress, reps } = group(territories.filter((row) => row.lineName === line));
    return { key: line, name: line, notes: [reps], progress, onOpen: () => onChoose({ line, team: null, rep: null }) };
  });
  const teamRows = teams.map((team): ProgressRow => {
    const { progress, reps } = group(territories.filter((row) => row.teamId === team.teamId));
    return {
      key: team.teamId,
      name: team.teamManager ?? "District manager seat vacant",
      notes: [lines.length > 1 ? `${team.teamName} · ${team.lineName}` : team.teamName, reps],
      progress,
      onOpen: () => onChoose({ line: team.lineName, team: team.teamId, rep: null }),
    };
  });
  const repRows = territories.map(
    (row): ProgressRow => ({
      key: row.seatId,
      name: row.repName ?? "",
      notes: [
        lines.length > 1 ? `${row.areaName} · ${row.lineName}` : row.areaName,
        ...(several ? [`Progress on ${countText(daysWorked(row.days, period))} of ${countText(period.length)} days`] : []),
        `${countText(row.filled)} of ${plural(row.customers, "customer", "customers")} filled so far`,
      ],
      progress: progressIn(row.days, period),
      onOpen: () => onOpenRep(row.seatId),
    }),
  );
  const byName = (row: ProgressRow) => row.name;
  const working = moved(territories);

  return (
    <>
      <CrmBlock className="border-t border-slate-100">
        <CrmStatGrid>
          <CrmStat label="Customers filled" tone={added.filled > 0 ? "good" : "neutral"} value={countText(added.filled)} />
          <CrmStat label="Rx a month added" note={added.totalRx > 0 ? products(added) : undefined} value={countText(added.totalRx)} />
          <CrmStat label="Given pharmacies" note="customers with their first one linked" value={countText(added.withPharmacies)} />
          <CrmStat label="Pharmacies linked" note={waitingText(added.waiting) ?? undefined} value={countText(added.links)} />
          <CrmStat
            label="Reps with progress"
            note={working < territories.length ? `${countText(territories.length - working)} with none` : "every rep"}
            tone={working < territories.length ? "warn" : "good"}
            value={`${countText(working)} of ${countText(territories.length)}`}
          />
          <CrmStat label="Filled so far" note={`${percentText(filledShare(total))} of ${plural(total.customers, "customer", "customers")}`} value={countText(total.filled)} />
          <CrmStat label="Rx a month so far" value={countText(total.totalRx)} />
          <CrmStat label="Ready to fill now" tone={total.ready > 0 ? "warn" : "neutral"} value={countText(total.ready)} />
        </CrmStatGrid>
        {apart ? <p className="mt-3 break-words text-xs font-semibold text-slate-500">{apart}</p> : null}
      </CrmBlock>
      {several ? <DailyProgress key={period.join()} onDay={(day) => onDays(oneDay(day, today))} period={period} territories={territories} today={today} /> : null}
      {lines.length > 1 ? (
        <div className="border-t border-slate-100">
          <CrmBlock title="By line">{null}</CrmBlock>
          <ProgressTable first="Line" open="Open this line" rows={lineRows} />
        </div>
      ) : null}
      {teams.length > 1 ? (
        <div className="border-t border-slate-100">
          <CrmBlock title="By district">{null}</CrmBlock>
          <ProgressTable first="District manager" open="Open this district" rows={orderProgress(teamRows, order, byName)} />
        </div>
      ) : null}
      <div className="border-t border-slate-100">
        <CrmBlock title={choice.rep ? "The rep" : "By rep"}>
          {repRows.length > 1 ? (
            <CrmField className="max-w-sm" htmlFor="customer-potential-progress-order" label="Order">
              <CrmSelect id="customer-potential-progress-order" onChange={(event) => setOrder(event.target.value as ProgressOrder)} value={order}>
                {PROGRESS_ORDERS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </CrmSelect>
            </CrmField>
          ) : null}
        </CrmBlock>
        <ProgressTable first="Rep" open="Open the customers" rows={orderProgress(repRows, order, byName)} />
      </div>
    </>
  );
}
