import { redirect } from "next/navigation";

import { ClinicalTrialsBody } from "@/components/clinical-trials/page-body";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Clinical Trials (owner, 2026-12-22): competitor trials in our fields, from ClinicalTrials.gov. It opens for
 * the seats that hold Marketing Functions; a Product and a Group Product Manager see their own products only.
 */
export default async function EmployeePortalClinicalTrialsPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/admin/clinical-trials");
  }
  if (!(await canAccess(access, "marketing_functions", "read"))) {
    redirect("/employee-portals");
  }
  const params = await searchParams;

  return (
    <EmployeePortalPageShell
      badge="Marketing"
      description="Trials around the world that test our active ingredients, or other treatments for the diseases our products are sold for."
      title="Clinical Trials"
    >
      <ClinicalTrialsBody access={access} basePath="/employee-portals/clinical-trials" params={params} />
    </EmployeePortalPageShell>
  );
}
