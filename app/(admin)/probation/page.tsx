import { ProbationTracker } from "@/components/probation/probation-tracker";
import { redirect } from "next/navigation";

import { guardSeatPage } from "@/lib/auth/seat-page-guard";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import {
  employeeDirectoryErrorMessage,
  isEmployeeDirectoryEnvMissing,
  isEmployeeDirectorySchemaMissing,
  isEmployeeDirectoryTimeout,
} from "@/lib/employees/employee-directory";
import {
  canReadAllProbation,
  canViewAllProbation,
  getProbationRows,
  isProbationAdministrator,
  isProbationSchemaMissing,
  probationErrorMessage,
} from "@/lib/probation/service";
import type { ProbationRow } from "@/lib/probation/types";

export const dynamic = "force-dynamic";

function probationPageError(error: unknown) {
  if (isEmployeeDirectoryTimeout(error)) {
    return "This took too long to load. Refresh the page; if it stays like this, try again in a few minutes.";
  }

  if (isEmployeeDirectoryEnvMissing(error)) {
    return "Phoenix could not reach its data. Try again in a few minutes; if it stays like this, tell the system administrator.";
  }

  if (isEmployeeDirectorySchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }

  if (isProbationSchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }

  return probationErrorMessage(error) || employeeDirectoryErrorMessage(error);
}

export default async function ProbationPage() {
  const access = await resolveAccessContextFromPage();
  guardSeatPage(access, "/probation");
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/probation");
  }

  if (!canReadAllProbation(access)) {
    redirect("/employee-portals");
  }
  const canAdminister = isProbationAdministrator(access);

  let initialData: ProbationRow[] | null = null;
  let initialError: string | null = null;

  try {
    initialData = await getProbationRows(access);
  } catch (error) {
    initialError = probationPageError(error);
  }

  return (
    <ProbationTracker
      capabilities={{
        canExport: canViewAllProbation(access),
        canManageWorkflow: canAdminister,
        viewerMode: access.role === "CEO" ? "executive" : "hr",
      }}
      initialData={initialData}
      initialError={initialError}
    />
  );
}
