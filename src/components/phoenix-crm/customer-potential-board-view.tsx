"use client";

/**
 * Phoenix CRM — the Customer potential board (owner, 13 Dec 2026): every PM customer's prescriptions a month per
 * product as his rep set them, and the pharmacies linked to him; then the same pharmacies with every customer
 * linked to each and their potentials added up. Read only, for the people the owner named
 * (`potentialBoardAudience`); the rep fills it on the customer's own page.
 *
 * Cards on a phone, the table from `md` up, never a sideways scroll. The figures come from the server already
 * scoped to the reader; this screen only narrows them by line and by the name typed.
 */

import { useMemo, useState } from "react";
import { Download } from "lucide-react";

import { countText, plural } from "@/components/phoenix-crm/format";
import {
  CrmBlock,
  CrmCard,
  CrmCardsOnPhone,
  CrmChoice,
  CrmEmpty,
  CrmPanel,
  CrmPill,
  CrmSearchField,
  CrmStat,
  CrmStatGrid,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import { potentialText } from "@/lib/phoenix-crm/customer-potential-rules";
import type { PotentialBoardCustomer, PotentialBoardPharmacyRow, PotentialBoardView } from "@/lib/phoenix-crm/customer-potential-rules";

type Tab = "customers" | "pharmacies";
const ALL_LINES = "all";

function pharmacyLabel(pharmacy: PotentialBoardCustomer["pharmacies"][number]): string {
  if (pharmacy.satoCode) return `${pharmacy.name} · ${pharmacy.satoCode}`;
  if (pharmacy.waitingForSatoCode) return `${pharmacy.name} · not linked yet, waiting for its Sato code`;
  return pharmacy.name;
}

function matches(text: string, typed: string): boolean {
  return typed.length === 0 || text.toLowerCase().includes(typed);
}

function CustomerRows({ customers }: { customers: PotentialBoardCustomer[] }) {
  if (customers.length === 0) return <CrmEmpty message="Once a rep fills a customer's potential or links a pharmacy, the customer shows here." title="Nothing filled yet" />;
  return (
    <>
      <CrmCardsOnPhone>
        {customers.map((customer) => (
          <CrmCard
            key={customer.customerId}
            meta={`${customer.repName ?? "Seat vacant"} · ${customer.territoryName}`}
            status={<CrmPill>{`${customer.totalRx} Rx a month`}</CrmPill>}
            title={<span dir="auto">{customer.customerName}</span>}
          >
            <p className="break-words text-sm font-semibold text-slate-700">{customer.potential.length > 0 ? potentialText(customer.potential) : "No potential filled yet"}</p>
            <p className="mt-1 break-words text-xs font-semibold text-slate-500">
              {customer.pharmacies.length > 0 ? customer.pharmacies.map(pharmacyLabel).join(" · ") : "No pharmacy linked yet"}
            </p>
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["18%", "22%", "26%", "8%", "26%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Rep</th>
            <th className={crmThClassName}>Customer</th>
            <th className={crmThClassName}>Prescriptions a month</th>
            <th className={`${crmThClassName} text-right`}>Total</th>
            <th className={crmThClassName}>Pharmacies</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.customerId}>
              <td className={crmTdClassName}>
                <span className="block">{customer.repName ?? "Seat vacant"}</span>
                <span className="block text-xs font-semibold text-slate-500">{customer.territoryName}</span>
              </td>
              <td className={crmTdClassName}>
                <span dir="auto">{customer.customerName}</span>
              </td>
              <td className={crmTdClassName}>{customer.potential.length > 0 ? potentialText(customer.potential) : "Not filled yet"}</td>
              <td className={`${crmTdClassName} text-right`}>{customer.totalRx}</td>
              <td className={crmTdClassName}>{customer.pharmacies.length > 0 ? customer.pharmacies.map(pharmacyLabel).join(" · ") : "None linked yet"}</td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

function PharmacyRows({ pharmacies }: { pharmacies: PotentialBoardPharmacyRow[] }) {
  if (pharmacies.length === 0) return <CrmEmpty message="Once a rep links a pharmacy to a customer, it shows here with every customer linked to it." title="No pharmacy linked yet" />;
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
            <p className="break-words text-sm font-semibold text-slate-700">{Object.keys(pharmacy.potential).length > 0 ? `${potentialText(pharmacy.potential)} · ${pharmacy.totalRx} Rx a month` : "No potential filled yet"}</p>
            <p className="mt-1 break-words text-xs font-semibold text-slate-500" dir="auto">
              {pharmacy.customers.map((customer) => customer.customerName).join(" · ")}
            </p>
          </CrmCard>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["24%", "28%", "30%", "8%", "10%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Pharmacy</th>
            <th className={crmThClassName}>Customers linked</th>
            <th className={crmThClassName}>Prescriptions a month</th>
            <th className={`${crmThClassName} text-right`}>Total</th>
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
                {pharmacy.customers.map((customer) => (
                  <span className="block" key={customer.customerId}>
                    <span dir="auto">{customer.customerName}</span>
                    {customer.repName ? <span className="text-xs font-semibold text-slate-500">{` · ${customer.repName}`}</span> : null}
                  </span>
                ))}
              </td>
              <td className={crmTdClassName}>{Object.keys(pharmacy.potential).length > 0 ? potentialText(pharmacy.potential) : "Not filled yet"}</td>
              <td className={`${crmTdClassName} text-right`}>{pharmacy.totalRx}</td>
              <td className={crmTdClassName}>{pharmacy.satoCode ?? "None"}</td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </>
  );
}

export function CustomerPotentialBoardView({ exportHref, view }: { exportHref: string; view: PotentialBoardView }) {
  const [tab, setTab] = useState<Tab>("customers");
  const [line, setLine] = useState<string>(ALL_LINES);
  const [typed, setTyped] = useState("");
  const query = typed.trim().toLowerCase();

  const customers = useMemo(
    () =>
      view.customers.filter(
        (customer) =>
          (line === ALL_LINES || customer.lineName === line) &&
          matches(`${customer.customerName} ${customer.repName ?? ""} ${customer.territoryName} ${customer.pharmacies.map((pharmacy) => pharmacy.name).join(" ")}`, query),
      ),
    [view.customers, line, query],
  );
  const pharmacies = useMemo(
    () =>
      view.pharmacies.filter(
        (pharmacy) =>
          (line === ALL_LINES || pharmacy.lineNames.includes(line)) &&
          matches(`${pharmacy.pharmacyName} ${pharmacy.satoCode ?? ""} ${pharmacy.customers.map((customer) => `${customer.customerName} ${customer.repName ?? ""}`).join(" ")}`, query),
      ),
    [view.pharmacies, line, query],
  );

  const pick = (counts: Record<string, number>) => (line === ALL_LINES ? Object.values(counts).reduce((sum, count) => sum + count, 0) : counts[line] ?? 0);
  const validated = pick(view.validatedByLine);
  const empty = pick(view.emptyByLine);

  return (
    <CrmPanel>
      <CrmBlock
        actions={
          <a
            className="inline-flex min-h-10 items-center gap-2 rounded-none border border-slate-300 bg-white px-3 py-1.5 text-xs font-black text-slate-800 hover:bg-slate-50 md:min-h-9"
            download
            href={exportHref}
          >
            <Download aria-hidden className="h-4 w-4" />
            Download Excel
          </a>
        }
        title={view.scopeText}
      >
        <CrmStatGrid>
          <CrmStat label="Validated PM customers" value={countText(validated)} />
          <CrmStat label="With a potential or a pharmacy" tone="good" value={countText(validated - empty)} />
          <CrmStat label="Nothing filled yet" tone={empty > 0 ? "warn" : "neutral"} value={countText(empty)} />
          <CrmStat label="Pharmacies linked" value={countText(pharmacies.length)} />
        </CrmStatGrid>
      </CrmBlock>
      <CrmBlock className="border-t border-slate-100">
        <div className="grid min-w-0 gap-3">
          {view.lines.length > 1 ? (
            <CrmChoice
              columns={4}
              label="Line"
              onChange={setLine}
              options={[{ value: ALL_LINES, label: "Every line" }, ...view.lines.map((name) => ({ value: name, label: name }))]}
              value={line}
            />
          ) : null}
          <CrmChoice
            columns={2}
            label="Show"
            onChange={(next) => setTab(next as Tab)}
            options={[
              { value: "customers", label: "By customer", note: plural(customers.length, "customer", "customers") },
              { value: "pharmacies", label: "By pharmacy", note: plural(pharmacies.length, "pharmacy", "pharmacies") },
            ]}
            value={tab}
          />
          <CrmSearchField id="customer-potential-find" label="Find" onChange={setTyped} placeholder="A customer, a rep or a pharmacy" value={typed} />
        </div>
      </CrmBlock>
      <div className="border-t border-slate-100">{tab === "customers" ? <CustomerRows customers={customers} /> : <PharmacyRows pharmacies={pharmacies} />}</div>
    </CrmPanel>
  );
}
