"use client";

/**
 * Phoenix CRM — the Customer potential dashboard's SUMMARY (owner, 17 Dec 2026): the headline figures of the choice,
 * the progress day by day, then the lines, the districts and the reps, each row opening the one below it and a
 * rep opening his customers. Every figure is a sum of the same territory rows, so no two tables can disagree.
 *
 * With a day, several days or a period picked it shows what was ADDED in them instead (`potential-progress.tsx`).
 *
 * Cards on a phone, tables from `md` up, never a sideways scroll: the products of a row share one column.
 */

import { useMemo, useState } from "react";

import { countText, percentText, plural } from "@/components/phoenix-crm/format";
import { DailyProgress, PeriodSummary } from "@/components/phoenix-crm/potential-progress";
import {
  CrmBlock,
  CrmButton,
  CrmCard,
  CrmCardsOnPhone,
  CrmEmpty,
  CrmFacts,
  CrmField,
  CrmFillBar,
  CrmSelect,
  CrmStat,
  CrmStatGrid,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import { PHARMACY_LINKS_MIN, potentialText } from "@/lib/phoenix-crm/customer-potential-rules";
import {
  filledShare,
  hasStarted,
  orderPotential,
  POTENTIAL_ORDERS,
  sumPotential,
  teamsOf,
  vacantTerritories,
  workingTerritories,
  type PotentialChoice,
  type PotentialCounts,
  type PotentialOrder,
  type PotentialTerritory,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import { daysBetween, oneDay, progressIn, shiftDay, type PotentialPeriod, type PotentialPeriodChoice } from "@/lib/phoenix-crm/potential-progress-rules";

type SummaryRow = PotentialCounts & { key: string; name: string; note: string; reps: string | null; onOpen: () => void };

function products(counts: PotentialCounts): string {
  return Object.keys(counts.potential).length > 0 ? potentialText(counts.potential) : "None yet";
}

function Filled({ counts }: { counts: PotentialCounts }) {
  const share = filledShare(counts);
  return (
    <div className="min-w-0">
      <p>
        {countText(counts.filled)}
        <span className="text-xs font-semibold text-slate-500">{` · ${percentText(share)}`}</span>
      </p>
      <div className="mt-1.5">
        <CrmFillBar full={counts.customers > 0 && counts.filled >= counts.customers} label={`${countText(counts.filled)} of ${countText(counts.customers)} customers filled`} of={counts.customers} value={counts.filled} />
      </div>
    </div>
  );
}

function RowsTable({ first, open, rows }: { first: string; open: string; rows: SummaryRow[] }) {
  return (
    <>
      <CrmCardsOnPhone>
        {rows.map((row) => (
          <CrmCard
            accent={row.filled > 0 ? "border-l-emerald-500" : hasStarted(row) ? "border-l-orange-400" : "border-l-slate-300"}
            actions={
              <CrmButton onClick={row.onOpen} size="sm">
                {open}
              </CrmButton>
            }
            key={row.key}
            meta={[row.note, row.reps].filter(Boolean).join(" · ")}
            title={row.name}
          >
            <Filled counts={row} />
            <div className="mt-3">
              <CrmFacts
                facts={[
                  { label: "Customers", value: countText(row.customers) },
                  { label: "With pharmacies", value: countText(row.withPharmacies) },
                  { label: "Ready to fill", value: countText(row.ready) },
                  { label: "Rx a month", value: countText(row.totalRx) },
                ]}
              />
            </div>
            {row.totalRx > 0 ? <p className="mt-2 break-words text-xs font-semibold text-slate-500">{products(row)}</p> : null}
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["23%", "11%", "12%", "9%", "14%", "20%", "11%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>{first}</th>
            <th className={`${crmThClassName} text-right`}>Customers</th>
            <th className={`${crmThClassName} text-right`}>With pharmacies</th>
            <th className={`${crmThClassName} text-right`}>Ready to fill</th>
            <th className={crmThClassName}>Filled</th>
            <th className={crmThClassName}>Rx by product</th>
            <th className={`${crmThClassName} text-right`}>Rx a month</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="hover:bg-slate-50" key={row.key}>
              <td className={crmTdClassName}>
                <button className="block w-full min-w-0 break-words text-left font-black text-slate-950 underline decoration-slate-300 underline-offset-4 hover:decoration-orange-500" onClick={row.onOpen} title={open} type="button">
                  {row.name}
                </button>
                <span className="mt-0.5 block text-xs font-semibold text-slate-500">{row.note}</span>
                {row.reps ? <span className="block text-xs font-semibold text-slate-500">{row.reps}</span> : null}
              </td>
              <td className={`${crmTdClassName} text-right`}>{countText(row.customers)}</td>
              <td className={`${crmTdClassName} text-right`}>{countText(row.withPharmacies)}</td>
              <td className={`${crmTdClassName} text-right`}>{countText(row.ready)}</td>
              <td className={crmTdClassName}>
                <Filled counts={row} />
              </td>
              <td className={crmTdClassName}>{products(row)}</td>
              <td className={`${crmTdClassName} text-right font-black text-slate-950`}>{countText(row.totalRx)}</td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

export function PotentialSummary({
  choice,
  onChoose,
  onDays,
  onOpenRep,
  period,
  territories,
  today,
}: {
  /** The territories are already the choice's; this only says which tables still add something. */
  choice: PotentialChoice;
  onChoose: (next: Partial<PotentialChoice>) => void;
  onDays: (next: PotentialPeriodChoice) => void;
  onOpenRep: (seatId: string) => void;
  /** The days picked; null shows where everything stands. */
  period: PotentialPeriod | null;
  territories: ReadonlyArray<PotentialTerritory>;
  today: string;
}) {
  const [order, setOrder] = useState<PotentialOrder>("filled");
  const working = useMemo(() => workingTerritories(territories), [territories]);
  const vacant = useMemo(() => sumPotential(vacantTerritories(territories)), [territories]);
  const vacantCount = territories.length - working.length;
  const total = useMemo(() => sumPotential(working), [working]);
  const lines = useMemo(() => [...new Set(working.map((row) => row.lineName))].sort((left, right) => left.localeCompare(right)), [working]);
  const teams = useMemo(() => teamsOf(working), [working]);

  const group = (rows: ReadonlyArray<PotentialTerritory>) => {
    const counts = sumPotential(rows);
    return { ...counts, reps: `${countText(counts.repsStarted)} of ${plural(counts.reps, "rep", "reps")} started` };
  };
  const byName = (row: SummaryRow) => row.name;
  const lineRows: SummaryRow[] = lines.map((line) => ({
    ...group(working.filter((row) => row.lineName === line)),
    key: line,
    name: line,
    note: "",
    onOpen: () => onChoose({ line, team: null, rep: null }),
  }));
  const teamRows: SummaryRow[] = teams.map((team) => ({
    ...group(working.filter((row) => row.teamId === team.teamId)),
    key: team.teamId,
    name: team.teamManager ?? "District manager seat vacant",
    note: lines.length > 1 ? `${team.teamName} · ${team.lineName}` : team.teamName,
    onOpen: () => onChoose({ line: team.lineName, team: team.teamId, rep: null }),
  }));
  const repRows: SummaryRow[] = working.map((row) => ({
    ...row,
    key: row.seatId,
    name: row.repName ?? "",
    note: lines.length > 1 ? `${row.areaName} · ${row.lineName}` : row.areaName,
    reps: null,
    onOpen: () => onOpenRep(row.seatId),
  }));

  const apart =
    vacantCount > 0
      ? `${plural(vacantCount, "vacant territory", "vacant territories")} with ${plural(vacant.customers, "customer", "customers")}${vacant.totalRx > 0 ? ` and ${countText(vacant.totalRx)} Rx` : ""} ${vacantCount === 1 ? "is" : "are"} not counted here.`
      : null;

  if (working.length === 0) return <CrmEmpty message={apart ?? undefined} title="No rep here" />;
  if (period) {
    return <PeriodSummary apart={apart} choice={choice} onChoose={onChoose} onDays={onDays} onOpenRep={onOpenRep} period={period} territories={working} today={today} />;
  }
  return (
    <>
      <CrmBlock className="border-t border-slate-100">
        <CrmStatGrid>
          <CrmStat label="Customers" note={plural(total.reps, "rep", "reps")} value={countText(total.customers)} />
          <CrmStat label="With pharmacies" note="at least one linked" value={countText(total.withPharmacies)} />
          <CrmStat label="Potential filled" note={`${percentText(filledShare(total))} of customers`} tone={total.filled > 0 ? "good" : "neutral"} value={countText(total.filled)} />
          <CrmStat label="Total Rx a month" note={products(total)} value={countText(total.totalRx)} />
          <CrmStat label="Reps started" note={total.repsStarted < total.reps ? `${countText(total.reps - total.repsStarted)} not yet` : "every rep"} tone={total.repsStarted < total.reps ? "warn" : "good"} value={`${countText(total.repsStarted)} of ${countText(total.reps)}`} />
          <CrmStat label="Ready to fill" note={`${PHARMACY_LINKS_MIN} or more pharmacies, no potential yet`} tone={total.ready > 0 ? "warn" : "neutral"} value={countText(total.ready)} />
          <CrmStat label="Filled today" value={countText(progressIn(total.days, [today]).filled)} />
          <CrmStat label="Filled in 7 days" value={countText(progressIn(total.days, daysBetween(shiftDay(today, -6), today)).filled)} />
        </CrmStatGrid>
        {apart ? <p className="mt-3 break-words text-xs font-semibold text-slate-500">{apart}</p> : null}
      </CrmBlock>
      <DailyProgress onDay={(day) => onDays(oneDay(day, today))} period={null} territories={working} today={today} />
      {lines.length > 1 ? (
        <div className="border-t border-slate-100">
          <CrmBlock title="By line">{null}</CrmBlock>
          <RowsTable first="Line" open="Open this line" rows={lineRows} />
        </div>
      ) : null}
      {teams.length > 1 ? (
        <div className="border-t border-slate-100">
          <CrmBlock title="By district">{null}</CrmBlock>
          <RowsTable first="District manager" open="Open this district" rows={orderPotential(teamRows, order, byName)} />
        </div>
      ) : null}
      <div className="border-t border-slate-100">
        <CrmBlock title={choice.rep ? "The rep" : "By rep"}>
          {repRows.length > 1 ? (
            <CrmField className="max-w-sm" htmlFor="customer-potential-order" label="Order">
              <CrmSelect id="customer-potential-order" onChange={(event) => setOrder(event.target.value as PotentialOrder)} value={order}>
                {POTENTIAL_ORDERS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </CrmSelect>
            </CrmField>
          ) : null}
        </CrmBlock>
        <RowsTable first="Rep" open="Open the customers" rows={orderPotential(repRows, order, byName)} />
      </div>
    </>
  );
}
