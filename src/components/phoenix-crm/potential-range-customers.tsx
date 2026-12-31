"use client";

/**
 * Phoenix CRM — the customers behind one figure of the Potential summary (the CEO, 27 Dec 2026): each one's name, brick,
 * speciality and grade, the last visit, how many times he was visited, and how many times since his rep joined. Pressing
 * a count of visits opens every one of them in a new tab.
 *
 * The other ranges of the same rep are one press away, so nobody goes back to the table to read the next one, and so are
 * the ones nobody visited in 30 days. With no product in the address it is every product: each customer once, with each of
 * his products in the range. The Excel file is this list as it stands, search and order included.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";

import { countText, dayLabelWithYear, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel } from "@/components/phoenix-crm/potential-parts";
import { ExcelButton, FakeBeside, ManagerBeside, NewTabLink, NotCountedBeside, RangeMark } from "@/components/phoenix-crm/potential-ranges-parts";
import { CrmCardsOnPhone, CrmChoice, CrmEmpty, CrmPanel, CrmPill, CrmSearchField, CrmShowMore, CrmTable, crmTdClassName, crmThClassName } from "@/components/phoenix-crm/ui";
import {
  agoText,
  listedCustomers,
  NOT_VISITED_TEXT,
  POTENTIAL_RANGES,
  rangeCustomersFileHref,
  rangeCustomersHref,
  rangeText,
  rangeVisitsHref,
  readRangeListChoice,
  VISITS_ON_RECORD_FROM,
  type RangeCustomer,
  type RangeCustomerOrder,
  type RangeCustomersPage,
  type RangeListChoice,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

const PAGE = 50;
/** Fewer than this is read at a glance, so no search box stands over it. */
const SEARCH_FROM = 12;

/** Measured at 920px, where the table begins: "Gastroenterologist" takes 119px and a date 113px, and neither may break. */
type Column = { order: RangeCustomerOrder; label: string; width: string; right?: boolean };
const COLUMNS: ReadonlyArray<Column> = [
  { order: "name", label: "Customer", width: "18%" },
  { order: "brick", label: "Brick", width: "11.5%" },
  { order: "speciality", label: "Speciality", width: "16%" },
  { order: "grade", label: "Grade", width: "7.5%" },
  { order: "potential", label: "Rx a month", width: "10%", right: true },
  { order: "last", label: "Last visit", width: "15.5%" },
  { order: "visits", label: "All visits", width: "10.5%", right: true },
  { order: "since", label: "Since the rep joined", width: "11%", right: true },
];
/** Of every product, his products in the range take the room of the visits since the rep joined. */
const EVERY_PRODUCT_COLUMNS: ReadonlyArray<Column> = COLUMNS.flatMap((column) => (column.order === "since" ? [] : column.order === "potential" ? [{ ...column, width: "21%", right: false }] : [column]));

const VISITS_LINK = "inline-flex min-h-9 items-center border-b-2 border-orange-300 text-lg font-black leading-none text-slate-950 tabular-nums transition-colors hover:border-orange-500 hover:text-orange-700";

function Visits({ basePath, customer, since }: { basePath: string; customer: RangeCustomer; since: "joined" | "all" }) {
  const count = since === "all" ? customer.visits : customer.visitsSinceJoined;
  const fake = since === "all" ? customer.fakeVisits : customer.fakeVisitsSinceJoined;
  const notCounted = since === "all" ? customer.notCounted : customer.notCountedSinceJoined;
  const managers = since === "all" ? customer.managerVisits : customer.managerVisitsSinceJoined;
  const what = since === "all" ? "on record" : `since ${customer.repName} joined`;
  return (
    <>
      {count + managers + fake + notCounted === 0 ? (
        <span className="font-semibold text-slate-400 tabular-nums">0</span>
      ) : (
        <NewTabLink className={VISITS_LINK} href={rangeVisitsHref(basePath, customer.customerId, since)} label={`${customer.name}: ${plural(count, "visit", "visits")} ${what}`}>
          {countText(count)}
        </NewTabLink>
      )}
      <ManagerBeside count={managers} />
      <FakeBeside count={fake} />
      <NotCountedBeside count={notCounted} />
    </>
  );
}

function LastVisit({ customer, today }: { customer: RangeCustomer; today: string }) {
  if (!customer.lastVisit) return <span className="font-semibold text-slate-500">Not visited yet</span>;
  return (
    <>
      <span className="block font-bold text-slate-900">{dayLabelWithYear(customer.lastVisit)}</span>
      <span className="block text-xs font-semibold text-slate-500">{agoText(customer.lastVisit, today)}</span>
      {customer.lastVisitByManager ? <span className="block text-xs font-bold text-sky-700">By a manager</span> : null}
    </>
  );
}

function Grade({ grade }: { grade: string | null }) {
  return grade ? <CrmPill tone={grade === "A" ? "orange" : "neutral"}>{grade}</CrmPill> : <span className="text-slate-500">None</span>;
}

function Products({ products }: { products: RangeCustomer["products"] }) {
  return products.map(({ family, rx }) => (
    <span className="block break-words" key={family}>
      {`${family} `}
      <span className="font-black text-slate-950 tabular-nums">{countText(rx)}</span>
    </span>
  ));
}

export function PotentialRangeCustomers({ basePath, page }: { basePath: string; page: RangeCustomersPage }) {
  const asked = useSearchParams();
  const [choice, setChoice] = useState<RangeListChoice>(() => readRangeListChoice(Object.fromEntries(asked)));
  const [limit, setLimit] = useState(PAGE);
  const oneRep = page.who.kind === "rep";
  const everyProduct = page.product === null;
  const columns = everyProduct ? EVERY_PRODUCT_COLUMNS : COLUMNS;
  const widths = columns.map((column) => column.width);
  const typed = choice.find;
  const here = { product: page.product, range: page.range, line: page.line, rep: page.rep, team: page.team };
  const found = useMemo(() => listedCustomers(page, choice), [choice, page]);
  const notVisited = useMemo(() => listedCustomers(page, { ...choice, find: "", notVisited: true }).length, [choice, page]);
  const total = choice.notVisited ? notVisited : page.customers.length;
  const shown = found.slice(0, limit);
  const press = (order: RangeCustomerOrder) => setChoice((held) => ({ ...held, order, turned: held.order === order && !held.turned }));
  const show = (only: boolean) => {
    setChoice((held) => ({ ...held, notVisited: only }));
    setLimit(PAGE);
    // The customers are all here, so only the address moves: a reload or a link sent on opens the same list.
    window.history.replaceState(null, "", rangeCustomersHref(basePath, here, { notVisited: only }));
  };
  const whose = (customer: RangeCustomer) => [customer.repName, customer.areaName, everyProduct ? customer.lineName : null].filter(Boolean).join(" · ");
  const anyFake = page.customers.some((customer) => customer.fakeVisits > 0);
  const olderThanRecord = page.who.joinedOn !== null && page.who.joinedOn < VISITS_ON_RECORD_FROM;

  return (
    <div className="grid min-w-0 gap-4">
      <CrmPanel>
        <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 className="break-words text-xl font-black leading-7 tracking-tight text-slate-950 sm:text-2xl">{page.who.name}</h2>
            <p className="mt-0.5 break-words text-sm font-semibold text-slate-500">
              {[page.who.note, page.who.joinedOn ? `joined ${dayLabelWithYear(page.who.joinedOn)}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          {everyProduct ? null : (
          <nav aria-label={`${page.product}, prescriptions a month`} className="phx-tiles-5 min-w-0 gap-2">
            {POTENTIAL_RANGES.map(({ label, value }) => {
              const chosen = value === page.range;
              return (
                <Link
                  aria-current={chosen ? "page" : undefined}
                  className={cn("flex min-h-12 min-w-0 items-center justify-between gap-2 border px-3 py-2 text-sm font-black transition-colors", chosen ? "border-orange-500 bg-orange-50 text-orange-800" : "border-slate-200 bg-white text-slate-700 hover:border-orange-300")}
                  href={rangeCustomersHref(basePath, { ...here, range: value }, { notVisited: choice.notVisited })}
                  key={value}
                  prefetch={false}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <RangeMark range={value} />
                    <span className="min-w-0">{`${label} Rx`}</span>
                  </span>
                  <span className="text-lg leading-none tabular-nums">{countText(page.counts[value])}</span>
                </Link>
              );
            })}
          </nav>
          )}
          {notVisited > 0 || choice.notVisited ? (
            <CrmChoice
              className="max-w-xl"
              columns={2}
              label="Which customers"
              onChange={(next) => show(next === "not-visited")}
              options={[
                { value: "all", label: "All", note: countText(page.customers.length) },
                { value: "not-visited", label: NOT_VISITED_TEXT, note: countText(notVisited) },
              ]}
              value={choice.notVisited ? "not-visited" : "all"}
            />
          ) : null}
        </div>
      </CrmPanel>
      <PotentialPanel actions={total > 0 ? <ExcelButton href={rangeCustomersFileHref(here, choice)} /> : undefined} note={[rangeText(page.range), choice.notVisited ? NOT_VISITED_TEXT : null, olderThanRecord ? "Visits are on record from January 2026" : null, anyFake ? "A visit in red has a fake location and is not counted" : null].filter(Boolean).join(". ")} title={`${page.product ?? "Every product"} · ${plural(total, "customer", "customers")}`}>
        {total >= SEARCH_FROM || typed ? (
          <div className="border-b border-slate-200 px-4 py-4 sm:px-5">
            <CrmSearchField
              id="potential-range-find"
              label={oneRep ? "Find by name, brick or speciality" : "Find by name, rep, brick or speciality"}
              onChange={(next) => {
                setChoice((held) => ({ ...held, find: next }));
                setLimit(PAGE);
              }}
              placeholder="Type any part of it"
              value={typed}
            />
          </div>
        ) : null}
        {found.length === 0 ? (
          <CrmEmpty message={typed.trim() ? `Nothing matches "${typed.trim()}" here.` : undefined} title={choice.notVisited && !typed.trim() ? "Every one of them was visited" : "No customer in this range"} />
        ) : (
          <div className="@container min-w-0">
            <CrmCardsOnPhone until="920">
              {shown.map((customer) => (
                <article className="min-w-0 px-4 py-4 sm:px-5" key={customer.customerId}>
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-black leading-6 text-slate-950">
                        <bdi>{customer.name}</bdi>
                      </h3>
                      <p className="break-words text-xs font-semibold leading-5 text-slate-500">
                        {customer.speciality ?? "No speciality"}
                        {customer.brick ? (
                          <>
                            {" · "}
                            <bdi>{customer.brick}</bdi>
                          </>
                        ) : null}
                      </p>
                      {oneRep ? null : <p className="break-words text-xs font-semibold leading-5 text-slate-500">{whose(customer)}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                      {everyProduct ? (
                        <span className="text-sm font-semibold leading-5 text-slate-700">
                          <Products products={customer.products} />
                        </span>
                      ) : (
                        <span className="text-xl font-black leading-6 text-slate-950 tabular-nums">{countText(customer.rx)}</span>
                      )}
                      <span className="text-xs font-semibold text-slate-500">Rx a month</span>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500">Grade</dt>
                      <dd className="mt-1">
                        <Grade grade={customer.grade} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500">Last visit</dt>
                      <dd className="mt-1">
                        <LastVisit customer={customer} today={page.today} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500">All visits</dt>
                      <dd>
                        <Visits basePath={basePath} customer={customer} since="all" />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold text-slate-500">Since the rep joined</dt>
                      <dd>
                        <Visits basePath={basePath} customer={customer} since="joined" />
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </CrmCardsOnPhone>
            <CrmTable className="[&_:is(td,th):first-child]:pl-5 [&_:is(td,th):last-child]:pr-5 [&_tbody_tr:last-child_td]:border-b-0" columns={widths} from="920">
              <thead>
                <tr>
                  {columns.map((column) => {
                    const chosen = choice.order === column.order;
                    const Arrow = choice.turned ? ArrowUp : ArrowDown;
                    return (
                      <th aria-sort={chosen ? (choice.turned ? "ascending" : "descending") : "none"} className={cn(crmThClassName, "tracking-normal")} key={column.order} scope="col">
                        <button className={cn("inline-flex min-h-8 items-end gap-1 font-black uppercase transition-colors hover:text-orange-400", column.right ? "w-full justify-end text-right" : "text-left", chosen && "text-orange-400")} onClick={() => press(column.order)} type="button">
                          <span className="min-w-0">{column.label}</span>
                          {chosen ? <Arrow aria-hidden className="mb-0.5 h-3 w-3 shrink-0" /> : null}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((customer) => (
                  <tr className="transition-colors hover:bg-orange-50/40" key={customer.customerId}>
                    <td className={crmTdClassName}>
                      <bdi className="text-[0.9375rem] font-black text-slate-950">{customer.name}</bdi>
                      {oneRep ? null : <span className="mt-0.5 block text-xs font-semibold text-slate-500">{whose(customer)}</span>}
                    </td>
                    <td className={crmTdClassName}>{customer.brick ? <bdi>{customer.brick}</bdi> : <span className="text-slate-500">Not known</span>}</td>
                    <td className={crmTdClassName}>{customer.speciality ?? <span className="text-slate-500">None</span>}</td>
                    <td className={crmTdClassName}>
                      <Grade grade={customer.grade} />
                    </td>
                    {everyProduct ? (
                      <td className={crmTdClassName}>
                        <Products products={customer.products} />
                      </td>
                    ) : (
                      <td className={cn(crmTdClassName, "text-right text-lg font-black leading-6 text-slate-950 tabular-nums")}>{countText(customer.rx)}</td>
                    )}
                    <td className={crmTdClassName}>
                      <LastVisit customer={customer} today={page.today} />
                    </td>
                    <td className={cn(crmTdClassName, "text-right")}>
                      <Visits basePath={basePath} customer={customer} since="all" />
                    </td>
                    {everyProduct ? null : (
                      <td className={cn(crmTdClassName, "text-right")}>
                        <Visits basePath={basePath} customer={customer} since="joined" />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </CrmTable>
          </div>
        )}
        <CrmShowMore left={found.length - shown.length} onMore={() => setLimit((held) => held + PAGE)} page={PAGE} />
      </PotentialPanel>
    </div>
  );
}
