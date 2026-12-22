import { redirect } from "next/navigation";

import {
  pageHeaderDescriptionClassName,
  pageHeaderKickerClassName,
  pageHeaderRailClassName,
  pageHeaderRuleClassName,
  pageHeaderTitleClassName,
} from "@/components/admin/admin-design-tokens";
import { ClinicalTrialsBody } from "@/components/clinical-trials/page-body";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The admin-shell twin of Clinical Trials (owner, 2026-12-22), for the CEO and the Super Admin. */
export default async function AdminClinicalTrialsPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/clinical-trials");
  }
  if (!(await canAccess(access, "marketing_functions", "read"))) {
    redirect("/overview");
  }
  const params = await searchParams;

  return (
    <div className="space-y-6 p-6 sm:p-8">
      <div className="relative pb-4">
        <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 ${pageHeaderRuleClassName}`} />
        <div className="relative min-w-0 space-y-1.5 pl-3.5">
          <span aria-hidden="true" className={pageHeaderRailClassName} />
          <p className={pageHeaderKickerClassName}>Marketing</p>
          <h1 className={pageHeaderTitleClassName}>Clinical Trials</h1>
          <p className={pageHeaderDescriptionClassName}>
            Trials around the world that test our active ingredients, or other treatments for the diseases our products are sold for.
          </p>
        </div>
      </div>

      <ClinicalTrialsBody access={access} basePath="/admin/clinical-trials" params={params} />
    </div>
  );
}
