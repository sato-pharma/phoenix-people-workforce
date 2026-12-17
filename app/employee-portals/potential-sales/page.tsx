import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { PotentialSalesView } from "@/components/phoenix-crm/potential-sales-view";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { readPotentialSalesQuery } from "@/lib/phoenix-crm/potential-sales-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialSales, loadPotentialSales } from "@/lib/phoenix-crm/server/potential-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Potential vs sales in the portal (owner, 17 Dec 2026): each customer's prescriptions a month as a target in boxes
 * against what the pharmacies his rep linked bought in the published closing, month by month from July 2026. The
 * Customer potential board's readers read their own scope, and every rep reads his own customers.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): anybody else is redirected rather than
 * told the page exists.
 */
export default async function PotentialSalesPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialSales(viewer)) redirect("/employee-portals");

  const page = await loadPotentialSales(viewer, readPotentialSalesQuery(await searchParams));

  return (
    <EmployeePortalPageShell
      badge="CRM"
      description="Each customer's prescriptions a month are the target in boxes. Here they stand against what the linked pharmacies bought in the published closing, month by month from July 2026, with the customer's share of the rep's sales. In CNS a switch adds each pharmacy's share of the area's Office; off, it is the pharmacy's own invoiced sales."
      title="Potential vs sales"
    >
      <PotentialSalesView page={page} />
    </EmployeePortalPageShell>
  );
}
