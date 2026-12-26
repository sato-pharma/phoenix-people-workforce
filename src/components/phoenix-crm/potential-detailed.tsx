"use client";

/**
 * Phoenix CRM — the Customer potential dashboard's DETAILED view (owner, 17 Dec 2026): every customer of the choice
 * with his potential per product and his pharmacies, the ones with nothing yet included, or the pharmacies with every
 * customer linked to each. The server sends one page at a time; a filter here only changes the page's address.
 *
 * Cards on a phone, the table from `md` up, never a sideways scroll. Read only.
 */

import { useState, type FormEvent } from "react";

import { countText, dayLabel, plural } from "@/components/phoenix-crm/format";
import { Figure, PotentialPanel, potentialTableClassName, ProductFigures } from "@/components/phoenix-crm/potential-parts";
import {
  CrmButton,
  CrmCard,
  CrmCardsOnPhone,
  CrmChoice,
  CrmEmpty,
  CrmPill,
  CrmSearchField,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import { PHARMACY_SOURCES, type PharmacySource, type PotentialBoardPharmacy, type PotentialBoardPharmacyRow } from "@/lib/phoenix-crm/customer-potential-rules";
import {
  POTENTIAL_PAGE_ROWS,
  POTENTIAL_STAGES,
  type PotentialCustomerRow,
  type PotentialDetailed as Detailed,
  type PotentialQuery,
  type PotentialStage,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import { periodText } from "@/lib/phoenix-crm/potential-progress-rules";

const STAGE_LABEL = Object.fromEntries(POTENTIAL_STAGES.map((entry) => [entry.value, entry.label])) as Record<PotentialStage, string>;
// The summary's own colours (`potential-parts.tsx`), so a stage looks the same on both views.
const STAGE_MARK: Record<PotentialStage, string> = { filled: "bg-orange-500", ready: "bg-orange-300", started: "bg-orange-100", untouched: "bg-white" };
const STAGE_EDGE: Record<PotentialStage, string> = { filled: "border-l-orange-500", ready: "border-l-orange-300", started: "border-l-orange-100", untouched: "border-l-slate-200" };
const EVERY_STAGE = "all";
const EITHER_WAY = "all";
const NOT_FILLED = "Not filled yet";

function StageMark({ stage }: { stage: PotentialStage }) {
  return <span aria-hidden className={`h-3 w-3 shrink-0 border ${stage === "untouched" ? "border-slate-300" : stage === "filled" ? "border-orange-600" : "border-orange-300"} ${STAGE_MARK[stage]}`} />;
}

/** The stage a customer stands at: its square, its name, and the day he was filled. */
function Stage({ customer }: { customer: PotentialCustomerRow }) {
  return (
    <span className="flex min-w-0 items-start gap-2 text-[0.8125rem] font-bold leading-5 text-slate-800">
      <span className="mt-1 flex">
        <StageMark stage={customer.stage} />
      </span>
      <span className="min-w-0 break-words">
        {STAGE_LABEL[customer.stage]}
        {customer.filledOn ? <span className="ml-1.5 text-xs font-semibold text-slate-500 md:ml-0 md:block">{dayLabel(customer.filledOn)}</span> : null}
      </span>
    </span>
  );
}

/** A stage on its button: its colour, its name and how many stand at it. */
function StageLabel({ count, label, stage }: { count: number; label: string; stage?: PotentialStage }) {
  return (
    <span className="flex min-w-0 items-start justify-between gap-2">
      <span className="flex min-w-0 items-start gap-2">
        {stage ? (
          <span className="mt-1 flex">
            <StageMark stage={stage} />
          </span>
        ) : null}
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <span className="shrink-0 tabular-nums">{countText(count)}</span>
    </span>
  );
}

function familiesOf(potential: PotentialCustomerRow["potential"]): Record<string, number> {
  return Object.fromEntries(potential.map((entry) => [entry.family, entry.rxPerMonth]));
}

/** A row's prescriptions on a phone: the total, then every product across the whole card. */
function CardPotential({ potential, totalRx }: { potential: Readonly<Record<string, number>>; totalRx: number }) {
  return (
    <div className="min-w-0 text-sm">
      {totalRx > 0 ? (
        <p className="mb-1.5 flex items-baseline gap-1.5 font-semibold text-slate-500">
          <span className="text-xl font-black leading-none tracking-tight text-slate-950 tabular-nums">{countText(totalRx)}</span> Rx a month
        </p>
      ) : null}
      <ProductFigures none={NOT_FILLED} potential={potential} />
    </div>
  );
}

function Pharmacies({ pharmacies }: { pharmacies: PotentialBoardPharmacy[] }) {
  if (pharmacies.length === 0) return <span className="text-slate-500">None yet</span>;
  return (
    <>
      {pharmacies.map((pharmacy, index) => (
        <span className={index > 0 ? "mt-1 block" : "block"} key={index}>
          <bdi>{pharmacy.name}</bdi>
          <span className="block text-xs font-semibold text-slate-500">
            {pharmacy.byHand ? <span className="font-black text-orange-700">Added by hand</span> : "From the system"}
            {pharmacy.satoCode ? (
              <>
                {" · "}
                <span className="inline-block">{pharmacy.satoCode}</span>
              </>
            ) : null}
          </span>
          {pharmacy.waitingForSatoCode ? <span className="block text-xs font-semibold text-slate-500">Not linked yet, waiting for its Sato code</span> : null}
        </span>
      ))}
    </>
  );
}

/** A pharmacy's customers under the rep who linked them: one shop can hold forty, so the rep is said once. */
function LinkedCustomers({ customers }: { customers: PotentialBoardPharmacyRow["customers"] }) {
  const byRep = new Map<string, typeof customers>();
  for (const customer of customers) byRep.set(customer.repName ?? "Vacant territory", [...(byRep.get(customer.repName ?? "Vacant territory") ?? []), customer]);
  return (
    <>
      {[...byRep].map(([rep, linked], index) => (
        <span className={index > 0 ? "mt-3 block" : "block"} key={rep}>
          <span className="block text-xs font-black text-slate-950">{`${rep} · ${plural(linked.length, "customer", "customers")}`}</span>
          <span className="mt-1.5 flex flex-wrap gap-1">
            {linked.map((customer) => (
              <span className={`border px-1.5 py-0.5 text-[0.8125rem] leading-5 text-slate-700 ${customer.byHand ? "border-orange-300 bg-orange-50" : "border-slate-200 bg-slate-50"}`} key={customer.customerId}>
                <bdi>{customer.customerName}</bdi>
                {customer.byHand ? <span className="font-black text-orange-700"> · by hand</span> : null}
              </span>
            ))}
          </span>
        </span>
      ))}
    </>
  );
}

/** How a pharmacy reached its customers: often one rep added it by hand and others then chose it from the list. */
function sourceText(customers: PotentialBoardPharmacyRow["customers"]): string {
  const hand = customers.filter((customer) => customer.byHand).length;
  if (hand === 0) return "From the system";
  return hand === customers.length ? "Added by hand" : `Added by hand for ${countText(hand)}, from the system for ${countText(customers.length - hand)}`;
}

/** The small line under a fact that says the day it was done. */
function On({ children }: { children: string }) {
  return <span className="mt-1 block text-xs font-semibold text-slate-500">{children}</span>;
}

/** Said with the number of pharmacies only where they were added on different days. */
function PharmaciesOn({ customer }: { customer: PotentialCustomerRow }) {
  const several = customer.pharmacyDays.length > 1;
  return (
    <>
      {customer.pharmacyDays.map((entry) => (
        <On key={entry.day}>{`${several ? `${countText(entry.count)} added` : "Added"} ${dayLabel(entry.day)}`}</On>
      ))}
    </>
  );
}

function CustomerRows({ customers }: { customers: PotentialCustomerRow[] }) {
  return (
    <>
      <CrmCardsOnPhone>
        {customers.map((customer) => (
          <CrmCard
            accent={STAGE_EDGE[customer.stage]}
            key={customer.customerId}
            meta={`${customer.repName ?? "Vacant territory"} · ${customer.areaName} · ${customer.lineName}`}
            status={<Stage customer={customer} />}
            title={<bdi className="text-base font-bold">{customer.customerName}</bdi>}
          >
            <CardPotential potential={familiesOf(customer.potential)} totalRx={customer.totalRx} />
            <div className="mt-3 break-words border-t border-slate-100 pt-2.5 text-sm font-semibold leading-5 text-slate-700">
              {customer.pharmacies.length > 0 ? <Pharmacies pharmacies={customer.pharmacies} /> : "No pharmacy linked yet"}
            </div>
            <PharmaciesOn customer={customer} />
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable className={potentialTableClassName} columns={["18%", "17%", "14%", "20%", "9%", "22%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Customer</th>
            <th className={crmThClassName}>Rep</th>
            <th className={crmThClassName}>Stage</th>
            <th className={crmThClassName}>Rx by product</th>
            <th className={`${crmThClassName} text-right`}>Rx a month</th>
            <th className={crmThClassName}>Pharmacies</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr className="transition-colors hover:bg-orange-50/40" key={customer.customerId}>
              <td className={crmTdClassName}>
                <bdi className="text-[0.9375rem] font-bold text-slate-950">{customer.customerName}</bdi>
              </td>
              <td className={crmTdClassName}>
                <span className="block">{customer.repName ?? "Vacant territory"}</span>
                <span className="mt-0.5 block text-xs font-semibold text-slate-500">{`${customer.areaName} · ${customer.lineName}`}</span>
              </td>
              <td className={crmTdClassName}>
                <Stage customer={customer} />
              </td>
              <td className={crmTdClassName}>
                <ProductFigures none={NOT_FILLED} potential={familiesOf(customer.potential)} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={customer.totalRx} />
              </td>
              <td className={crmTdClassName}>
                <Pharmacies pharmacies={customer.pharmacies} />
                <PharmaciesOn customer={customer} />
              </td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

function PharmacyRows({ pharmacies }: { pharmacies: PotentialBoardPharmacyRow[] }) {
  return (
    <>
      <CrmCardsOnPhone>
        {pharmacies.map((pharmacy) => (
          <CrmCard
            key={pharmacy.pharmacyKey}
            meta={`${sourceText(pharmacy.customers)}${pharmacy.satoCode ? ` · Sato code ${pharmacy.satoCode}` : ""}`}
            status={<CrmPill>{plural(pharmacy.customers.length, "customer", "customers")}</CrmPill>}
            title={<bdi className="text-base font-bold">{pharmacy.pharmacyName}</bdi>}
          >
            <CardPotential potential={pharmacy.potential} totalRx={pharmacy.totalRx} />
            <div className="mt-2 break-words text-xs font-semibold leading-5 text-slate-500">
              <LinkedCustomers customers={pharmacy.customers} />
            </div>
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable className={potentialTableClassName} columns={["17%", "36%", "21%", "9%", "17%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Pharmacy</th>
            <th className={crmThClassName}>Customers linked</th>
            <th className={crmThClassName}>Rx by product</th>
            <th className={`${crmThClassName} text-right`}>Rx a month</th>
            <th className={crmThClassName}>Sato code</th>
          </tr>
        </thead>
        <tbody>
          {pharmacies.map((pharmacy) => (
            <tr className="transition-colors hover:bg-orange-50/40" key={pharmacy.pharmacyKey}>
              <td className={crmTdClassName}>
                <bdi className="text-[0.9375rem] font-bold text-slate-950">{pharmacy.pharmacyName}</bdi>
                <On>{sourceText(pharmacy.customers)}</On>
              </td>
              <td className={crmTdClassName}>
                <LinkedCustomers customers={pharmacy.customers} />
              </td>
              <td className={crmTdClassName}>
                <ProductFigures none={NOT_FILLED} potential={pharmacy.potential} />
              </td>
              <td className={`${crmTdClassName} text-right`}>
                <Figure value={pharmacy.totalRx} />
              </td>
              <td className={crmTdClassName}>{pharmacy.satoCode ?? <span className="text-slate-500">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

export function PotentialDetailedList({ detailed, onQuery, query }: { detailed: Detailed; onQuery: (next: Partial<PotentialQuery>) => void; query: PotentialQuery }) {
  const [typed, setTyped] = useState(query.find);
  const every = Object.values(detailed.stages).reduce((sum, count) => sum + count, 0);
  const when = detailed.period ? periodText(detailed.period) : null;
  const byPharmacy = query.by === "pharmacy";
  const first = (detailed.page - 1) * POTENTIAL_PAGE_ROWS + 1;
  const last = Math.min(detailed.total, detailed.page * POTENTIAL_PAGE_ROWS);

  const search = (event: FormEvent) => {
    event.preventDefault();
    onQuery({ find: typed.trim(), page: 1 });
  };

  const heading = byPharmacy ? (when ? "Pharmacies linked" : "Every pharmacy") : when ? "Customers with progress" : "Every customer";

  return (
    <PotentialPanel note={when} title={heading}>
      <div className="px-4 py-4 sm:px-5">
        <div className="grid min-w-0 gap-3">
          <CrmChoice
            columns={2}
            label="List"
            onChange={(by) => onQuery({ by, page: 1 })}
            options={[
              { value: "customer", label: "By customer", note: "each customer's potential and pharmacies" },
              { value: "pharmacy", label: "By pharmacy", note: "each pharmacy with its customers added up" },
            ]}
            value={query.by}
          />
          {byPharmacy ? null : (
            <CrmChoice
              className="sm:grid-cols-3 xl:grid-cols-5 [&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1"
              label="Stage"
              onChange={(stage) => onQuery({ stage: stage === EVERY_STAGE ? null : (stage as PotentialStage), page: 1 })}
              options={[
                { value: EVERY_STAGE, label: <StageLabel count={every} label="Everyone" />, note: when ? "with progress in these days" : "every stage together" },
                ...POTENTIAL_STAGES.map((entry) => ({ value: entry.value as string, label: <StageLabel count={detailed.stages[entry.value]} label={entry.label} stage={entry.value} />, note: entry.note })),
              ]}
              value={query.stage ?? EVERY_STAGE}
            />
          )}
          <CrmChoice
            className="sm:grid-cols-3 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1"
            label="How the pharmacy was added"
            onChange={(source) => onQuery({ source: source === EITHER_WAY ? null : (source as PharmacySource), page: 1 })}
            options={[
              { value: EITHER_WAY, label: "Either way", note: byPharmacy ? "every linked pharmacy" : "with or without a pharmacy" },
              ...PHARMACY_SOURCES.map((entry) => ({ value: entry.value as string, label: entry.label, note: entry.value === "system" ? "chosen from the list it offered" : byPharmacy ? "typed in by the rep, linked ones only" : "typed in by the rep" })),
            ]}
            value={query.source ?? EITHER_WAY}
          />
          <form className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end" onSubmit={search}>
            <div className="min-w-0 flex-1">
              <CrmSearchField id="customer-potential-find" label="Find" onChange={setTyped} placeholder="A customer, a rep or a pharmacy" value={typed} />
            </div>
            <div className="flex gap-2">
              <CrmButton className="min-w-28 flex-1 sm:flex-none" size="field" type="submit" variant="primary">
                Find
              </CrmButton>
              {query.find ? (
                <CrmButton
                  onClick={() => {
                    setTyped("");
                    onQuery({ find: "", page: 1 });
                  }}
                  size="field"
                  variant="ghost"
                >
                  Clear
                </CrmButton>
              ) : null}
            </div>
          </form>
        </div>
      </div>
      <div className="border-t border-slate-200">
        {detailed.total === 0 ? (
          <CrmEmpty message={query.find ? `Nothing matches "${query.find}" here.` : undefined} title={when ? `${byPharmacy ? "No pharmacy linked" : "No progress"} · ${when}` : byPharmacy ? "No pharmacy here" : "No customer here"} />
        ) : byPharmacy ? (
          <PharmacyRows pharmacies={detailed.pharmacies} />
        ) : (
          <CustomerRows customers={detailed.customers} />
        )}
      </div>
      {detailed.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
          <p className="text-xs font-semibold text-slate-500">{`${countText(first)} to ${countText(last)} of ${byPharmacy ? plural(detailed.total, "pharmacy", "pharmacies") : plural(detailed.total, "customer", "customers")}`}</p>
          {detailed.pages > 1 ? (
            <div className="flex gap-2">
              <CrmButton disabled={detailed.page <= 1} onClick={() => onQuery({ page: detailed.page - 1 })} size="sm">
                Previous
              </CrmButton>
              <CrmButton disabled={detailed.page >= detailed.pages} onClick={() => onQuery({ page: detailed.page + 1 })} size="sm">
                Next
              </CrmButton>
            </div>
          ) : null}
        </div>
      ) : null}
    </PotentialPanel>
  );
}
