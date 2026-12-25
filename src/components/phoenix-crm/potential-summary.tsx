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
import { Asides, Bars, Figure, Headline, PharmaciesAdded, pharmaciesAddedText, PharmacySourceSplit, PotentialPanel, potentialTableClassName, ProductBars, ProductFigures, RepSquares, RowCard, RowName, Rung, type RepState } from "@/components/phoenix-crm/potential-parts";
import { DailyProgress, OrderSelect, PeriodSummary } from "@/components/phoenix-crm/potential-progress";
import { CrmCardsOnPhone, CrmEmpty, CrmPanel, CrmTable, crmTdClassName, crmThClassName } from "@/components/phoenix-crm/ui";
import { PHARMACY_LINKS_MIN, type PharmacySource } from "@/lib/phoenix-crm/customer-potential-rules";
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
import { daysBetween, everyDay, oneDay, progressIn, shiftDay, type PotentialPeriod, type PotentialPeriodChoice } from "@/lib/phoenix-crm/potential-progress-rules";

type SummaryRow = PotentialCounts & { key: string; name: string; notes: string[]; onOpen: () => void };

const NO_PRODUCT = "None yet";

function stateOf(counts: PotentialCounts): RepState {
  return counts.filled > 0 ? "filled" : hasStarted(counts) ? "pharmacies" : "none";
}

/** Out of the customers: the pale bar has pharmacies, the deep one is filled. */
function Coverage({ counts }: { counts: PotentialCounts }) {
  const full = counts.customers > 0 && counts.filled >= counts.customers;
  return (
    <Bars
      bars={[
        { fill: "pharmacies", value: counts.withPharmacies },
        { fill: full ? "full" : "filled", value: counts.filled },
      ]}
      label={`Of ${plural(counts.customers, "customer", "customers")}, ${countText(counts.withPharmacies)} with pharmacies and ${countText(counts.filled)} filled`}
      of={counts.customers}
    />
  );
}

function RowsTable({ first, open, rows }: { first: string; open: string; rows: SummaryRow[] }) {
  return (
    <>
      <CrmCardsOnPhone>
        {rows.map((row) => (
          <RowCard
            bar={<Coverage counts={row} />}
            facts={[
              { label: "Customers", value: row.customers },
              { label: "With pharmacies", value: row.withPharmacies },
              { label: "Filled", value: row.filled },
              { label: "Rx a month", value: row.totalRx },
            ]}
            key={row.key}
            name={row.name}
            notes={[...row.notes, row.ready > 0 ? `${countText(row.ready)} ready to fill` : null, pharmaciesAddedText(everyDay(row.days))].filter((note) => note !== null)}
            onOpen={row.onOpen}
            open={open}
            state={stateOf(row)}
          >
            {row.totalRx > 0 ? <ProductFigures none={NO_PRODUCT} potential={row.potential} /> : null}
          </RowCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable className={potentialTableClassName} columns={["18%", "12.6%", "13.5%", "13.5%", "13.4%", "18%", "11%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>{first}</th>
            <th className={`${crmThClassName} text-right`}>Customers</th>
            <th className={`${crmThClassName} text-right`}>With pharmacies</th>
            <th className={`${crmThClassName} text-right`}>Pharmacies linked</th>
            <th className={crmThClassName}>Filled</th>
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
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={row.customers} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={row.withPharmacies} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <PharmaciesAdded progress={everyDay(row.days)} />
              </td>
              <td className={crmTdClassName}>
                <p className="mb-1.5 flex items-baseline justify-between gap-2">
                  <Figure value={row.filled} />
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">{percentText(filledShare(row))}</span>
                </p>
                <Coverage counts={row} />
                {row.ready > 0 ? <p className="mt-1.5 text-xs font-semibold text-slate-500">{`${countText(row.ready)} ready to fill`}</p> : null}
              </td>
              <td className={crmTdClassName}>
                <ProductFigures none={NO_PRODUCT} potential={row.potential} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={row.totalRx} />
              </td>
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
  onOpenSource,
  period,
  territories,
  today,
}: {
  /** The territories are already the choice's; this only says which tables still add something. */
  choice: PotentialChoice;
  onChoose: (next: Partial<PotentialChoice>) => void;
  onDays: (next: PotentialPeriodChoice) => void;
  onOpenRep: (seatId: string) => void;
  /** The customers of the choice given a pharmacy that way. */
  onOpenSource: (source: PharmacySource) => void;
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
    return { counts, reps: `${countText(counts.repsStarted)} of ${plural(counts.reps, "rep", "reps")} started` };
  };
  const byName = (row: SummaryRow) => row.name;
  const lineRows = lines.map((line): SummaryRow => {
    const { counts, reps } = group(working.filter((row) => row.lineName === line));
    return { ...counts, key: line, name: line, notes: [reps], onOpen: () => onChoose({ line, team: null, rep: null }) };
  });
  const teamRows = teams.map((team): SummaryRow => {
    const { counts, reps } = group(working.filter((row) => row.teamId === team.teamId));
    return {
      ...counts,
      key: team.teamId,
      name: team.teamManager ?? "District manager seat vacant",
      notes: [lines.length > 1 ? `${team.teamName} · ${team.lineName}` : team.teamName, reps],
      onOpen: () => onChoose({ line: team.lineName, team: team.teamId, rep: null }),
    };
  });
  const repRows = working.map(
    (row): SummaryRow => ({
      ...row,
      key: row.seatId,
      name: row.repName ?? "",
      notes: [lines.length > 1 ? `${row.areaName} · ${row.lineName}` : row.areaName],
      onOpen: () => onOpenRep(row.seatId),
    }),
  );

  const apart =
    vacantCount > 0
      ? `${plural(vacantCount, "vacant territory", "vacant territories")} with ${plural(vacant.customers, "customer", "customers")}${vacant.totalRx > 0 ? ` and ${countText(vacant.totalRx)} Rx` : ""} ${vacantCount === 1 ? "is" : "are"} not counted here.`
      : null;

  if (working.length === 0) {
    return (
      <CrmPanel>
        <CrmEmpty message={apart ?? undefined} title="No rep here" />
      </CrmPanel>
    );
  }
  if (period) {
    return <PeriodSummary apart={apart} choice={choice} onChoose={onChoose} onDays={onDays} onOpenRep={onOpenRep} onOpenSource={onOpenSource} period={period} territories={working} today={today} />;
  }
  return (
    <>
      <PotentialPanel note={`${plural(total.customers, "customer", "customers")} of ${plural(total.reps, "rep", "reps")}`} title="Where it stands">
        <Headline
          apart={apart}
          asides={
            <Asides
              figures={[
                { label: "Filled today", value: countText(progressIn(total.days, [today]).filled) },
                { label: "Filled in 7 days", value: countText(progressIn(total.days, daysBetween(shiftDay(today, -6), today)).filled) },
                { label: "Needs pharmacies", note: `fewer than ${PHARMACY_LINKS_MIN} linked`, value: countText(total.started) },
                { label: "Nothing yet", note: "no pharmacy, no potential", value: countText(total.untouched) },
              ]}
            />
          }
          ladder={
            <>
              <Rung fill="customers" label="Customers" of={total.customers} value={total.customers} />
              <Rung fill="pharmacies" label="With pharmacies" note="at least one linked" of={total.customers} share value={total.withPharmacies} />
              <Rung fill="ready" label="Ready to fill" note={`${PHARMACY_LINKS_MIN} or more pharmacies, no potential yet`} of={total.customers} share value={total.ready} />
              <Rung fill={total.customers > 0 && total.filled >= total.customers ? "full" : "filled"} label="Potential filled" of={total.customers} share value={total.filled} />
            </>
          }
          potential={total.potential}
          prescriptions={<ProductBars none="No prescriptions yet" potential={total.potential} title="Rx a month" total={total.totalRx} />}
          reps={
            working.length > 1 ? (
              <RepSquares
                heading={`${countText(total.repsStarted)} of ${plural(total.reps, "rep", "reps")} started`}
                names={{ filled: "Filling", pharmacies: "Pharmacies only", none: "Not started" }}
                reps={working.map((row) => ({ key: row.seatId, name: row.repName ?? "", state: stateOf(row) }))}
              />
            ) : null
          }
          sources={<PharmacySourceSplit onOpen={onOpenSource} progress={everyDay(total.days)} title="Pharmacies added so far" />}
        />
      </PotentialPanel>
      <DailyProgress onDay={(day) => onDays(oneDay(day, today))} period={null} territories={working} today={today} />
      {lines.length > 1 ? (
        <PotentialPanel title="By line">
          <RowsTable first="Line" open="Open this line" rows={lineRows} />
        </PotentialPanel>
      ) : null}
      {teams.length > 1 ? (
        <PotentialPanel
          actions={<OrderSelect id="customer-potential-district-order" onOrder={setOrder} options={POTENTIAL_ORDERS} value={order} />}
          note={plural(teams.length, "district", "districts")}
          title="By district"
        >
          <RowsTable first="District manager" open="Open this district" rows={orderPotential(teamRows, order, byName)} />
        </PotentialPanel>
      ) : null}
      <PotentialPanel
        actions={repRows.length > 1 ? <OrderSelect id="customer-potential-order" onOrder={setOrder} options={POTENTIAL_ORDERS} value={order} /> : null}
        note={repRows.length > 1 ? plural(repRows.length, "rep", "reps") : undefined}
        title={choice.rep ? "The rep" : "By rep"}
      >
        <RowsTable first="Rep" open="Open the customers" rows={orderPotential(repRows, order, byName)} />
      </PotentialPanel>
    </>
  );
}
