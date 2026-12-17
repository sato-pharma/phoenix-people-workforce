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
import {
  CrmBlock,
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
  type PillTone,
} from "@/components/phoenix-crm/ui";
import { potentialText, type PotentialBoardPharmacy, type PotentialBoardPharmacyRow } from "@/lib/phoenix-crm/customer-potential-rules";
import {
  POTENTIAL_PAGE_ROWS,
  POTENTIAL_STAGES,
  type PotentialCustomerRow,
  type PotentialDetailed as Detailed,
  type PotentialQuery,
  type PotentialStage,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import { periodText } from "@/lib/phoenix-crm/potential-progress-rules";

const STAGE_TONE: Record<PotentialStage, PillTone> = { filled: "good", ready: "orange", started: "warn", untouched: "neutral" };
const STAGE_LABEL = Object.fromEntries(POTENTIAL_STAGES.map((entry) => [entry.value, entry.label])) as Record<PotentialStage, string>;
const EVERY_STAGE = "all";

function Pharmacies({ pharmacies }: { pharmacies: PotentialBoardPharmacy[] }) {
  if (pharmacies.length === 0) return <>None yet</>;
  return (
    <>
      {pharmacies.map((pharmacy, index) => (
        <span className={index > 0 ? "mt-1 block" : "block"} key={index}>
          <bdi>{pharmacy.name}</bdi>
          {pharmacy.satoCode || pharmacy.waitingForSatoCode ? (
            <span className="block text-xs font-semibold text-slate-500">{pharmacy.satoCode ?? "Not linked yet, waiting for its Sato code"}</span>
          ) : null}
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
        <span className={index > 0 ? "mt-2 block" : "block"} key={rep}>
          <span className="block text-xs font-black text-slate-700">{`${rep} · ${plural(linked.length, "customer", "customers")}`}</span>
          {linked.map((customer, place) => (
            <span key={customer.customerId}>
              {place > 0 ? " · " : null}
              <bdi className="inline-block">{customer.customerName}</bdi>
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

/** When it was done: "Filled Wed 16 Dec", and the days the pharmacies were added. */
function When({ customer }: { customer: PotentialCustomerRow }) {
  const lines = [
    ...(customer.filledOn ? [`Filled ${dayLabel(customer.filledOn)}`] : []),
    ...customer.pharmacyDays.map((entry) => `${plural(entry.count, "pharmacy", "pharmacies")} added ${dayLabel(entry.day)}`),
  ];
  return (
    <>
      {lines.map((line) => (
        <span className="mt-1 block text-xs font-semibold text-slate-500" key={line}>
          {line}
        </span>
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
            key={customer.customerId}
            meta={`${customer.repName ?? "Vacant territory"} · ${customer.areaName} · ${customer.lineName}`}
            status={<CrmPill tone={STAGE_TONE[customer.stage]}>{STAGE_LABEL[customer.stage]}</CrmPill>}
            title={<span dir="auto">{customer.customerName}</span>}
          >
            <p className="break-words text-sm font-semibold text-slate-700">
              {customer.potential.length > 0 ? `${potentialText(customer.potential)} · ${countText(customer.totalRx)} Rx a month` : "No potential filled yet"}
            </p>
            <div className="mt-1 break-words text-xs font-semibold leading-5 text-slate-500">
              {customer.pharmacies.length > 0 ? <Pharmacies pharmacies={customer.pharmacies} /> : "No pharmacy linked yet"}
            </div>
            <When customer={customer} />
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["16%", "19%", "17%", "18%", "8%", "22%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Rep</th>
            <th className={crmThClassName}>Customer</th>
            <th className={crmThClassName}>Stage</th>
            <th className={crmThClassName}>Rx by product</th>
            <th className={`${crmThClassName} text-right`}>Rx a month</th>
            <th className={crmThClassName}>Pharmacies</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.customerId}>
              <td className={crmTdClassName}>
                <span className="block">{customer.repName ?? "Vacant territory"}</span>
                <span className="block text-xs font-semibold text-slate-500">{`${customer.areaName} · ${customer.lineName}`}</span>
              </td>
              <td className={crmTdClassName}>
                <span dir="auto">{customer.customerName}</span>
              </td>
              <td className={crmTdClassName}>
                <CrmPill tone={STAGE_TONE[customer.stage]}>{STAGE_LABEL[customer.stage]}</CrmPill>
                <When customer={customer} />
              </td>
              <td className={crmTdClassName}>{customer.potential.length > 0 ? potentialText(customer.potential) : "Not filled yet"}</td>
              <td className={`${crmTdClassName} text-right`}>{countText(customer.totalRx)}</td>
              <td className={crmTdClassName}>
                <Pharmacies pharmacies={customer.pharmacies} />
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
            meta={pharmacy.satoCode ? `Sato code ${pharmacy.satoCode}` : undefined}
            status={<CrmPill>{plural(pharmacy.customers.length, "customer", "customers")}</CrmPill>}
            title={<span dir="auto">{pharmacy.pharmacyName}</span>}
          >
            <p className="break-words text-sm font-semibold text-slate-700">
              {Object.keys(pharmacy.potential).length > 0 ? `${potentialText(pharmacy.potential)} · ${countText(pharmacy.totalRx)} Rx a month` : "No potential filled yet"}
            </p>
            <div className="mt-2 break-words text-xs font-semibold leading-5 text-slate-500">
              <LinkedCustomers customers={pharmacy.customers} />
            </div>
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["18%", "38%", "18%", "9%", "17%"]}>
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
            <tr key={pharmacy.pharmacyKey}>
              <td className={crmTdClassName}>
                <span dir="auto">{pharmacy.pharmacyName}</span>
              </td>
              <td className={crmTdClassName}>
                <LinkedCustomers customers={pharmacy.customers} />
              </td>
              <td className={crmTdClassName}>{Object.keys(pharmacy.potential).length > 0 ? potentialText(pharmacy.potential) : "Not filled yet"}</td>
              <td className={`${crmTdClassName} text-right`}>{countText(pharmacy.totalRx)}</td>
              <td className={crmTdClassName}>{pharmacy.satoCode ?? "None"}</td>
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

  return (
    <>
      <CrmBlock className="border-t border-slate-100">
        <div className="grid min-w-0 gap-3">
          {when ? <p className="break-words text-sm font-black text-slate-950">{`${byPharmacy ? "Pharmacies linked" : "Customers with progress"} · ${when}`}</p> : null}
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
              className="sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1"
              label="Stage"
              onChange={(stage) => onQuery({ stage: stage === EVERY_STAGE ? null : (stage as PotentialStage), page: 1 })}
              options={[
                { value: EVERY_STAGE, label: when ? "Everyone with progress" : "Everyone", note: plural(every, "customer", "customers") },
                ...POTENTIAL_STAGES.map((entry) => ({ value: entry.value as string, label: `${entry.label} · ${countText(detailed.stages[entry.value])}`, note: entry.note })),
              ]}
              value={query.stage ?? EVERY_STAGE}
            />
          )}
          <form className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end" onSubmit={search}>
            <div className="min-w-0 flex-1">
              <CrmSearchField id="customer-potential-find" label="Find" onChange={setTyped} placeholder="A customer, a rep or a pharmacy" value={typed} />
            </div>
            <div className="flex gap-2">
              <CrmButton type="submit">Find</CrmButton>
              {query.find ? (
                <CrmButton
                  onClick={() => {
                    setTyped("");
                    onQuery({ find: "", page: 1 });
                  }}
                  variant="ghost"
                >
                  Clear
                </CrmButton>
              ) : null}
            </div>
          </form>
        </div>
      </CrmBlock>
      <div className="border-t border-slate-100">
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
    </>
  );
}
