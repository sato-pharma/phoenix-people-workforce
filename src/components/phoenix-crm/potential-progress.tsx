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
import { Asides, Bars, Figure, Headline, PharmaciesAdded, pharmaciesAddedText, PharmacySourceSplit, PotentialPanel, potentialTableClassName, ProductBars, ProductFigures, RepSquares, RowCard, RowName, Rung, waitingText, type RepState } from "@/components/phoenix-crm/potential-parts";
import { CrmCardsOnPhone, CrmSelect, CrmShowMore, CrmTable, crmTdClassName, crmThClassName } from "@/components/phoenix-crm/ui";
import type { PharmacySource } from "@/lib/phoenix-crm/customer-potential-rules";
import { filledShare, sumPotential, teamsOf, type PotentialChoice, type PotentialTerritory } from "@/lib/phoenix-crm/potential-dashboard-rules";
import {
  dayRows,
  daysWorked,
  hasProgress,
  oneDay,
  orderProgress,
  periodText,
  PROGRESS_ORDERS,
  progressIn,
  type PotentialPeriod,
  type PotentialPeriodChoice,
  type PotentialProgress,
  type ProgressOrder,
} from "@/lib/phoenix-crm/potential-progress-rules";

type ProgressRow = { key: string; name: string; notes: string[]; progress: PotentialProgress; onOpen: () => void };

const NO_PRODUCT = "None";

function stateOf(progress: PotentialProgress): RepState {
  return progress.filled > 0 ? "filled" : hasProgress(progress) ? "pharmacies" : "none";
}

/** The order of the reps, in the dark band beside the title it orders. */
export function OrderSelect<T extends string>({ id, onOrder, options, value }: { id: string; onOrder: (next: T) => void; options: ReadonlyArray<{ value: T; label: string }>; value: T }) {
  return (
    <div className="w-full min-w-0 sm:w-72">
      <label className="sr-only" htmlFor={id}>
        Order
      </label>
      <CrmSelect id={id} onChange={(event) => onOrder(event.target.value as T)} value={value}>
        {options.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </CrmSelect>
    </div>
  );
}

/** One shape for a day, a line, a district and a rep, so the columns read the same down the page. */
function ProgressTable({ first, open, rows }: { first: string; open: string; rows: ProgressRow[] }) {
  const most = Math.max(1, ...rows.map((row) => row.progress.filled));
  const bar = (row: ProgressRow) => (
    <Bars bars={[{ fill: "filled", value: row.progress.filled }]} label={`${plural(row.progress.filled, "customer", "customers")} filled, the most here is ${countText(most)}`} of={most} />
  );
  return (
    <>
      <CrmCardsOnPhone>
        {rows.map((row) => (
          <RowCard
            bar={bar(row)}
            facts={[
              { label: "Filled", value: row.progress.filled },
              { label: "Rx a month", value: row.progress.totalRx },
              { label: "Pharmacies linked", value: row.progress.links },
              { label: "Given pharmacies", value: row.progress.withPharmacies },
            ]}
            key={row.key}
            name={row.name}
            notes={row.notes}
            onOpen={row.onOpen}
            open={open}
            state={stateOf(row.progress)}
          >
            {row.progress.totalRx > 0 || pharmaciesAddedText(row.progress) ? (
              <>
                {row.progress.totalRx > 0 ? <ProductFigures none={NO_PRODUCT} potential={row.progress.potential} /> : null}
                {row.progress.waiting > 0 ? <p className="mt-1 break-words font-semibold text-slate-500">{waitingText(row.progress.waiting)}</p> : null}
                {pharmaciesAddedText(row.progress) ? <p className="mt-1 break-words font-semibold text-slate-500">{pharmaciesAddedText(row.progress)}</p> : null}
              </>
            ) : null}
          </RowCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable className={potentialTableClassName} columns={["22%", "12%", "13.5%", "13.5%", "28%", "11%"]}>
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
            <tr className="transition-colors hover:bg-orange-50/40" key={row.key}>
              <td className={crmTdClassName}>
                <RowName name={row.name} notes={row.notes} onOpen={row.onOpen} open={open} />
              </td>
              <td className={crmTdClassName}>
                <p className="mb-1.5">
                  <Figure value={row.progress.filled} />
                </p>
                {bar(row)}
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={row.progress.withPharmacies} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <PharmaciesAdded progress={row.progress} />
              </td>
              <td className={crmTdClassName}>
                <ProductFigures none={NO_PRODUCT} potential={row.progress.potential} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={row.progress.totalRx} />
              </td>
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
    <PotentialPanel title="Day by day">
      <ProgressTable first="Day" open="Open this day" rows={rows} />
      <CrmShowMore left={days.length - rows.length} onMore={() => setShown(shown + DAYS_A_PAGE)} page={DAYS_A_PAGE} />
    </PotentialPanel>
  );
}

/** The summary of the days picked. The territories are the choice's own, with a rep on each. */
export function PeriodSummary({
  apart,
  choice,
  onChoose,
  onDays,
  onOpenRep,
  onOpenSource,
  period,
  territories,
  today,
}: {
  apart: string | null;
  choice: PotentialChoice;
  onChoose: (next: Partial<PotentialChoice>) => void;
  onDays: (next: PotentialPeriodChoice) => void;
  onOpenRep: (seatId: string) => void;
  onOpenSource: (source: PharmacySource) => void;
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
  // Pharmacies and customers on the one scale, so the three bars can be read against each other.
  const scale = Math.max(added.links, added.withPharmacies, added.filled);

  return (
    <>
      <PotentialPanel note="What was added" title={periodText(period)}>
        <Headline
          apart={apart}
          asides={
            <Asides
              figures={[
                { label: "Filled so far", note: `${percentText(filledShare(total))} of ${plural(total.customers, "customer", "customers")}`, value: countText(total.filled) },
                { label: "With pharmacies so far", note: "at least one linked", value: countText(total.withPharmacies) },
                { label: "Rx a month so far", value: countText(total.totalRx) },
                { label: "Ready to fill now", value: countText(total.ready) },
              ]}
            />
          }
          ladder={
            <>
              <Rung fill="customers" label="Pharmacies linked" note={waitingText(added.waiting) ?? undefined} of={scale} value={added.links} />
              <Rung fill="pharmacies" label="Given pharmacies" note="customers with their first one linked" of={scale} value={added.withPharmacies} />
              <Rung fill="filled" label="Customers filled" of={scale} value={added.filled} />
            </>
          }
          potential={added.potential}
          prescriptions={<ProductBars none="No prescriptions added" potential={added.potential} title="Rx a month added" total={added.totalRx} />}
          reps={
            territories.length > 1 ? (
              <RepSquares
                heading={`${countText(moved(territories))} of ${plural(territories.length, "rep", "reps")} made progress`}
                names={{ filled: "Filled", pharmacies: "Pharmacies only", none: "No progress" }}
                reps={territories.map((row) => ({ key: row.seatId, name: row.repName ?? "", state: stateOf(progressIn(row.days, period)) }))}
              />
            ) : null
          }
          sources={<PharmacySourceSplit onOpen={onOpenSource} progress={added} title="Pharmacies added" />}
        />
      </PotentialPanel>
      {several ? <DailyProgress key={period.join()} onDay={(day) => onDays(oneDay(day, today))} period={period} territories={territories} today={today} /> : null}
      {lines.length > 1 ? (
        <PotentialPanel title="By line">
          <ProgressTable first="Line" open="Open this line" rows={lineRows} />
        </PotentialPanel>
      ) : null}
      {teams.length > 1 ? (
        <PotentialPanel
          actions={<OrderSelect id="customer-potential-progress-district-order" onOrder={setOrder} options={PROGRESS_ORDERS} value={order} />}
          note={plural(teams.length, "district", "districts")}
          title="By district"
        >
          <ProgressTable first="District manager" open="Open this district" rows={orderProgress(teamRows, order, byName)} />
        </PotentialPanel>
      ) : null}
      <PotentialPanel
        actions={repRows.length > 1 ? <OrderSelect id="customer-potential-progress-order" onOrder={setOrder} options={PROGRESS_ORDERS} value={order} /> : null}
        note={repRows.length > 1 ? plural(repRows.length, "rep", "reps") : undefined}
        title={choice.rep ? "The rep" : "By rep"}
      >
        <ProgressTable first="Rep" open="Open the customers" rows={orderProgress(repRows, order, byName)} />
      </PotentialPanel>
    </>
  );
}
