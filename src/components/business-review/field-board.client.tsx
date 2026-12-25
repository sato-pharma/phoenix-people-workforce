"use client";

// Business Review on the portal — field work: who was reached, by whom, and what the list is made of.
//
// TWO COUNTING RULES, BOTH LOAD-BEARING:
//
//  1. CUSTOMERS ARE UNIONED, NEVER SUMMED. A doctor seen in July and again in August is one customer in each
//     month and ONE in the window, so the months add up to more than the total. The page says so, because a
//     reader who adds the row across and finds another number will assume one of them is wrong.
//  2. 🔴 THE ACHIEVEMENT BESIDE A PERSON IS HIS AREA'S, NOT HIS. An area can carry more than one rep and
//     targets are set per area, never per rep, so the column says "Area achievement" and never the bare word.

import { Fragment, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";

import { PortalDesktopTable, PortalResponsiveDataList } from "@/components/employee-portal/portal-primitives";
import { phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { periodColumnLabel } from "@/lib/business-review/period-format";
import { KINDS_NOTE, namedCustomers, NO_NAME_NOTE } from "@/lib/business-review/portal-tallies";
import type { ReviewPersonRow } from "@/lib/business-review/sources/roles";
import { describeSpecialtyMix, SPECIALTY_KIND_LABELS } from "@/lib/business-review/specialty-mix";
import { columnPercents } from "@/lib/business-review/table-columns";
import type { CompanyLineRow } from "@/lib/business-review/types";
import { formatVisitCountSplit } from "@/lib/crm/visit-count-buckets";
import { cn } from "@/lib/utils";

import {
  AchFigure,
  achTone,
  CustomerMonths,
  num,
  numOrNA,
  Split,
  splitOrNA,
  Tag,
  TD,
  TDR,
  TH,
  type ReviewAreaRow,
  type ReviewDmRow,
} from "./review-parts";

/** Beyond this a month's column is too narrow for "1,204", so the months stand under the name instead. */
const MONTH_COLUMNS = 6;

const Block = ({ children, note, title }: { children: React.ReactNode; note?: string; title: string }) => (
  <section className="border-t border-slate-200 first:border-t-0">
    <div className="px-4 pb-4 pt-6 lg:px-8">
      <h3 className="text-lg font-black tracking-tight text-slate-900 lg:text-xl">{title}</h3>
      {note ? <p className="mt-1 max-w-[110ch] text-sm font-medium text-slate-600">{note}</p> : null}
    </div>
    {children}
  </section>
);

/** From the first month to the last. */
function Change({ value }: { value: number | null }) {
  if (value == null) return <span className="text-slate-500">—</span>;
  return (
    <span className={cn("tabular-nums", value > 0 ? "text-emerald-700" : value < 0 ? "text-rose-700" : "text-slate-500")}>
      {value > 0 ? "+" : ""}
      {num(value)}
    </span>
  );
}

const byMonthOf = (months: readonly string[], customers: Record<string, number>, visits: (month: string) => number | undefined) =>
  Object.fromEntries(months.map((month) => [month, namedCustomers(customers[month], visits(month))]));

type Reached = {
  key: string;
  kind: "line" | "district" | "area";
  name: string;
  note: string;
  nested: boolean;
  vacant: boolean;
  available: boolean;
  visits: number;
  customers: number;
  split: string;
  /** The customers of each month; null for a month whose visits name nobody. A line carries none. */
  byMonth: Record<string, number | null> | null;
  opens: number;
};

function CustomersReached({ areas, customersOk, dms, lineRows, months, visitsOf }: Omit<Props, "people" | "shows">) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const wide = months.length > 1 && months.length <= MONTH_COLUMNS;
  const first = months[0];
  const last = months[months.length - 1];
  const change = (row: Reached) => {
    if (!row.byMonth || !row.available || months.length <= 1) return null;
    const [from, to] = [row.byMonth[first], row.byMonth[last]];
    return from == null || to == null ? null : to - from;
  };

  const rows = useMemo<Reached[]>(() => {
    const byCustomers = <T extends { customersTotal: number }>(list: readonly T[]) => [...list].sort((a, b) => b.customersTotal - a.customersTotal);
    const ofArea = (area: ReviewAreaRow, nested: boolean): Reached => ({
      available: customersOk,
      byMonth: byMonthOf(months, area.customersByMonth, (month) => area.visitsByMonth[month]),
      customers: area.customersTotal,
      key: `a:${area.line ?? ""}:${area.areaCode ?? area.area}`,
      kind: "area",
      name: area.area,
      nested,
      note: nested ? "" : dms.length > 1 ? area.dm : area.region,
      opens: 0,
      split: splitOrNA(area, customersOk),
      vacant: area.vacant,
      visits: area.visits,
    });
    const ofDistrict = (dm: ReviewDmRow): Reached[] => {
      const key = `d:${dm.line ?? ""}:${dm.dmSeatId ?? dm.dm}`;
      const own = areas.filter((area) => (area.line ?? "") === (dm.line ?? "") && (area.dmSeatId ?? "") === (dm.dmSeatId ?? ""));
      return [
        {
          available: visitsOf(dm),
          byMonth: byMonthOf(months, dm.customersByMonth, (month) => dm.visitsByMonth[month]),
          customers: dm.customersTotal,
          key,
          kind: "district",
          name: dm.dm,
          nested: false,
          note: own.length === 0 ? "no area now" : `${num(own.length)} area${own.length === 1 ? "" : "s"}`,
          opens: own.length,
          split: splitOrNA(dm, visitsOf(dm)),
          vacant: dm.vacant,
          visits: dm.visits,
        },
        ...(opened.has(key) ? byCustomers(own).map((area) => ofArea(area, true)) : []),
      ];
    };
    if (dms.length <= 1) return byCustomers(areas).map((area) => ofArea(area, false));
    if (lineRows.length <= 1) return byCustomers(dms).flatMap(ofDistrict);
    return lineRows.flatMap((line) => [
      {
        available: line.visitsAvailable,
        byMonth: null,
        customers: line.customersTotal,
        key: `l:${line.id}`,
        kind: "line" as const,
        name: line.label,
        nested: false,
        note: "",
        opens: 0,
        split: splitOrNA(line, line.visitsAvailable),
        vacant: false,
        visits: line.visits,
      },
      ...byCustomers(dms.filter((dm) => dm.line === line.label)).flatMap(ofDistrict),
    ]);
  }, [areas, customersOk, dms, lineRows, months, opened, visitsOf]);

  const toggle = (key: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const nameOf = (row: Reached, stretch: boolean) => {
    const words = (
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("min-w-0 break-words", row.kind === "area" ? "font-bold" : "font-black")}>{row.name}</span>
          {row.vacant ? <Tag>Vacant</Tag> : null}
        </span>
        {row.note ? <span className="mt-0.5 block text-sm font-medium text-slate-500">{row.note}</span> : null}
      </span>
    );
    if (row.opens === 0) return words;
    const open = opened.has(row.key);
    return (
      <button
        aria-expanded={open}
        className={cn(
          "flex w-full min-w-0 items-start gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600",
          stretch && "after:absolute after:inset-0",
        )}
        onClick={() => toggle(row.key)}
        type="button"
      >
        <ChevronRight aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0 text-slate-500 transition-transform", open && "rotate-90")} />
        {words}
      </button>
    );
  };

  if (!customersOk) {
    return (
      <p className="px-4 pb-6 text-base font-semibold text-slate-600 lg:px-8">
        No visit was recorded in these months, so no customer can be counted. This is not zero customers.
      </p>
    );
  }

  // The months stand between the split and the change; columnPercents puts the filled ones last.
  const filled = wide ? columnPercents([24, 8, 9, 18, 8], months.length) : [];
  const ordered = wide ? [...filled.slice(0, 4), ...filled.slice(5), filled[4]] : months.length > 1 ? [40, 10, 12, 28, 10] : [36, 14, 16, 34];

  return (
    <PortalResponsiveDataList
      breakpoint="lg"
      empty={<p className="px-4 pb-6 text-base font-semibold text-slate-600 lg:px-8">No area in scope reached a customer in these months.</p>}
      getKey={(row) => row.key}
      items={rows}
      renderCard={(row) => (
        <div className={cn("px-4 py-3.5", row.kind === "line" && "bg-slate-100", row.nested && "bg-slate-50 pl-8")}>
          <div className="flex items-start justify-between gap-3">
            {nameOf(row, false)}
            <span className="shrink-0 text-right">
              <span className="block text-base font-black tabular-nums text-slate-900">{numOrNA(row.customers, row.available)}</span>
              <span className="block text-xs font-medium text-slate-500">customers</span>
            </span>
          </div>
          <p className="mt-1.5 text-sm font-medium text-slate-600">
            <Split text={row.split} />
            {row.available ? ` · ${num(row.visits)} visits` : ""}
          </p>
          {months.length > 1 && row.byMonth && row.available ? <CustomerMonths label={(month) => periodColumnLabel(month, months)} months={months} of={(month) => row.byMonth?.[month] ?? null} /> : null}
        </div>
      )}
      renderTable={() => (
        <PortalDesktopTable
          breakpoint="lg"
          cols={
            <colgroup>
              {ordered.map((width, index) => (
                <col key={index} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
          }
        >
          <thead>
            <tr>
              <th className={TH}>{dms.length > 1 ? "District and area" : "Area"}</th>
              <th className={TH}>Visits</th>
              <th className={TH}>Customers</th>
              <th className={TH}>AM · PM · Pharmacies</th>
              {wide ? months.map((month) => (
                <th className={cn(TH, "px-2")} key={month}>
                  {periodColumnLabel(month, months)}
                </th>
              )) : null}
              {months.length > 1 ? (
                <th className={TH}>
                  {periodColumnLabel(first, months)} to {periodColumnLabel(last, months)}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.key}>
                <tr className={cn("relative", row.kind === "line" && "bg-slate-100", row.nested && "bg-slate-50")}>
                  <td className={cn(TD, row.nested && "pl-9")}>
                    {nameOf(row, true)}
                    {!wide && months.length > 1 && row.byMonth && row.available ? <CustomerMonths label={(month) => periodColumnLabel(month, months)} months={months} of={(month) => row.byMonth?.[month] ?? null} /> : null}
                  </td>
                  <td className={cn(TDR, "text-slate-600")}>{numOrNA(row.visits, row.available)}</td>
                  <td className={cn(TDR, "font-black")}>{numOrNA(row.customers, row.available)}</td>
                  <td className={cn(TDR, "text-sm lg:text-sm")}>
                    <Split text={row.split} />
                  </td>
                  {wide ? months.map((month) => (
                    <td className={cn(TDR, "px-2")} key={month}>
                      {/* A line carries no months of its own; a dash there would say its visits named nobody. */}
                      {!row.byMonth ? null : !row.available || row.byMonth[month] != null ? numOrNA(row.byMonth[month], row.available) : "—"}
                    </td>
                  )) : null}
                  {months.length > 1 ? (
                    <td className={TDR}>
                      {row.byMonth ? <Change value={change(row)} /> : null}
                    </td>
                  ) : null}
                </tr>
              </Fragment>
            ))}
          </tbody>
        </PortalDesktopTable>
      )}
    />
  );
}

/** The people one by one: where each stands, what he did, and whom he reached each month. */
function PeopleOneByOne({ areas, customersOk, months, people, severalDistricts, showCustomers, showWork }: {
  areas: readonly ReviewAreaRow[];
  customersOk: boolean;
  months: readonly string[];
  people: readonly ReviewPersonRow[];
  severalDistricts: boolean;
  showCustomers: boolean;
  showWork: boolean;
}) {
  const areaByCode = useMemo(() => new Map(areas.filter((a) => a.areaCode).map((a) => [a.areaCode as string, a])), [areas]);
  // Somebody with no area and nobody reached has nothing to report here.
  const shown = useMemo(
    () =>
      people
        .filter((p) => (showWork && p.areaCode != null && p.fieldVisits > 0) || (showCustomers && p.customers > 0))
        .sort((a, b) => b.fieldVisits - a.fieldVisits || b.customers - a.customers),
    [people, showCustomers, showWork],
  );
  const wide = months.length > 1 && months.length <= MONTH_COLUMNS && showCustomers;
  if (shown.length === 0) return null;
  const widths = wide ? columnPercents([17, 14, 10, 9, 17, 9], months.length) : [28, 22, 10, 12, 16, 12];

  return (
    <Block
      note="The percentage is the area's, shared by everyone standing in it: targets are set for an area, never for a person."
      title="One by one"
    >
      <PortalResponsiveDataList
        breakpoint="lg"
        empty={null}
        getKey={(person) => person.hrId}
        items={shown}
        renderCard={(person) => {
          const area = person.areaCode ? areaByCode.get(person.areaCode) : undefined;
          return (
            <div className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block break-words text-base font-black text-slate-900">{person.name}</span>
                  <span className="block text-sm font-medium text-slate-500">{person.jobTitle || person.role}</span>
                </span>
                {area ? (
                  <span className="shrink-0 text-right">
                    <AchFigure ach={area.allProducts.ach} className="text-base" tone={achTone(area.allProducts.ach)} />
                    <span className="block text-xs font-medium text-slate-500">area achievement</span>
                  </span>
                ) : null}
              </div>
              {area ? <p className="mt-1 break-words text-sm font-semibold text-slate-700">{area.area}</p> : null}
              <p className="mt-1.5 text-sm font-medium text-slate-600">
                {customersOk
                  ? `${num(person.fieldVisits)} visits, ${person.avgPerActiveMonth.toFixed(1)} a month · ${num(person.customers)} customers`
                  : "no visit recorded in these months"}
              </p>
              {customersOk ? <p className="mt-0.5 text-sm font-medium text-slate-600"><Split text={formatVisitCountSplit(person.visitSplit)} /></p> : null}
              {months.length > 1 && customersOk && showCustomers ? <CustomerMonths label={(month) => periodColumnLabel(month, months)} months={months} of={(month) => namedCustomers(person.customersByMonth[month], person.visitsByMonth?.[month])} /> : null}
            </div>
          );
        }}
        renderTable={() => (
          <PortalDesktopTable
            breakpoint="lg"
            cols={
              <colgroup>
                {widths.map((width, index) => (
                  <col key={index} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
            }
          >
            <thead>
              <tr>
                <th className={TH}>Name</th>
                <th className={TH}>Area they stand in</th>
                <th className={TH}>Area achievement</th>
                <th className={TH}>Visits</th>
                <th className={TH}>AM · PM · Pharmacies</th>
                <th className={TH}>Customers</th>
                {wide ? months.map((month) => (
                  <th className={cn(TH, "px-2")} key={month}>
                    {periodColumnLabel(month, months)}
                  </th>
                )) : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((person) => {
                const area = person.areaCode ? areaByCode.get(person.areaCode) : undefined;
                return (
                  <tr key={person.hrId}>
                    <td className={TD}>
                      <span className="block font-black">{person.name}</span>
                      <span className="block text-sm font-medium text-slate-500">{person.jobTitle || person.role}</span>
                      {!wide && months.length > 1 && showCustomers && customersOk ? <CustomerMonths label={(month) => periodColumnLabel(month, months)} months={months} of={(month) => namedCustomers(person.customersByMonth[month], person.visitsByMonth?.[month])} /> : null}
                    </td>
                    <td className={TD}>
                      {area ? (
                        <>
                          <span className="block">{area.area}</span>
                          <span className="block text-sm font-medium text-slate-500">{severalDistricts ? area.dm : area.region}</span>
                        </>
                      ) : (
                        <span className="text-sm font-medium text-slate-500">No area of their own</span>
                      )}
                    </td>
                    <td className={TDR}>
                      {area ? <AchFigure ach={area.allProducts.ach} tone={achTone(area.allProducts.ach)} /> : <span className="text-slate-500">—</span>}
                    </td>
                    <td className={TDR}>
                      {customersOk ? num(person.fieldVisits) : "no data"}
                      {customersOk && person.fieldVisits > 0 ? (
                        <span className="block text-sm font-medium text-slate-500">{person.avgPerActiveMonth.toFixed(1)} a month</span>
                      ) : null}
                    </td>
                    <td className={cn(TDR, "text-sm lg:text-sm")}>
                      <Split text={customersOk ? formatVisitCountSplit(person.visitSplit) : "no data"} />
                    </td>
                    <td className={cn(TDR, "font-black")}>{numOrNA(person.customers, customersOk)}</td>
                    {wide ? months.map((month) => (
                      <td className={cn(TDR, "px-2")} key={month}>
                        {customersOk && namedCustomers(person.customersByMonth[month], person.visitsByMonth?.[month]) == null
                          ? "—"
                          : numOrNA(person.customersByMonth[month] ?? 0, customersOk)}
                      </td>
                    )) : null}
                  </tr>
                );
              })}
            </tbody>
          </PortalDesktopTable>
        )}
      />
    </Block>
  );
}

/**
 * What a district's visited list is made of — the owner's "how many specialties per the district manager
 * list". ONE DISTRICT AT A TIME, never merged: a doctor two districts visited is one doctor in each, so
 * there is no honest single figure for both. It states the doctors' share and passes no verdict, and a value
 * the taxonomy has not seen is shown as it is, never folded into a bucket.
 */
function ListMadeOf({ dms }: { dms: readonly ReviewDmRow[] }) {
  const withList = dms.filter((dm) => dm.specialityMix.customersTotal > 0 || dm.specialityMix.visitsTotal > 0);
  const keyOf = (dm: ReviewDmRow) => `${dm.line ?? ""}:${dm.dmSeatId ?? dm.dm}`;
  const [picked, setPicked] = useState("");
  const current = withList.find((dm) => keyOf(dm) === picked) ?? withList[0];
  if (!current) return null;
  const mix = current.specialityMix;
  const most = Math.max(1, ...mix.specialities.map((row) => row.customers));
  return (
    <Block note={describeSpecialtyMix(mix)} title="What the list is made of">
      <div className="px-4 pb-6 lg:px-8">
        {withList.length > 1 ? (
          <label className="mb-5 block max-w-sm">
            <span className={phxLabelClassName}>District</span>
            <select className={cn(phxSelectClassName, "font-semibold")} onChange={(event) => setPicked(event.target.value)} value={keyOf(current)}>
              {withList.map((dm) => (
                <option key={keyOf(dm)} value={keyOf(dm)}>
                  {dm.line ? `${dm.dm}, ${dm.line}` : dm.dm}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <ul className="grid gap-x-12 gap-y-3 lg:grid-cols-2">
          {mix.specialities.map((row) => (
            <li className="min-w-0" key={row.speciality}>
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words text-sm font-bold text-slate-900 lg:text-base">
                  {row.label}
                  <span className="ml-2 text-sm font-medium text-slate-500">{SPECIALTY_KIND_LABELS[row.kind]}</span>
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums text-slate-600">
                  <b className="text-base font-black text-slate-900">{num(row.customers)}</b> · {num(row.visits)} visits
                </span>
              </span>
              <span aria-hidden="true" className="mt-1.5 block h-1.5 bg-slate-100">
                <span className="block h-full bg-slate-500" style={{ width: `${(100 * row.customers) / most}%` }} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Block>
  );
}

type Props = {
  areas: readonly ReviewAreaRow[];
  customersOk: boolean;
  dms: readonly ReviewDmRow[];
  lineRows: readonly CompanyLineRow[];
  months: readonly string[];
  people: readonly ReviewPersonRow[];
  /** Which of the optional blocks the viewer kept. */
  shows: (id: "rep-rows" | "customers-per-month" | "specialty-mix") => boolean;
  visitsOf: (row: ReviewDmRow) => boolean;
};

export function FieldBoard({ people, shows, ...rest }: Props) {
  return (
    <div>
      <Block
        note={
          rest.months.length > 1
            ? `A customer seen in two months counts once in the total, so the months add up to more than it. ${KINDS_NOTE} ${NO_NAME_NOTE}`
            : KINDS_NOTE
        }
        title="Customers reached"
      >
        <CustomersReached {...rest} />
      </Block>
      {shows("rep-rows") || shows("customers-per-month") ? (
        <PeopleOneByOne
          areas={rest.areas}
          customersOk={rest.customersOk}
          months={rest.months}
          people={people}
          severalDistricts={rest.dms.length > 1}
          showCustomers={shows("customers-per-month")}
          showWork={shows("rep-rows")}
        />
      ) : null}
      {shows("specialty-mix") ? <ListMadeOf dms={rest.dms} /> : null}
    </div>
  );
}
