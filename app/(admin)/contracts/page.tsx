import { ContractRenewal } from "@/components/contracts/contract-renewal";
import { redirect } from "next/navigation";

import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import {
  contractRenewalErrorMessage,
  getContractRenewalDashboardData,
  isContractRenewalSchemaMissing,
} from "@/lib/contracts/service";
import {
  employeeDirectoryErrorMessage,
  isEmployeeDirectoryEnvMissing,
  isEmployeeDirectorySchemaMissing,
  isEmployeeDirectoryTimeout,
} from "@/lib/employees/employee-directory";
import type { ContractRenewalDashboardData } from "@/lib/contracts/types";

export const dynamic = "force-dynamic";

function contractsPageError(error: unknown) {
  if (isEmployeeDirectoryTimeout(error)) {
    return "This took too long to load. Refresh the page; if it stays like this, try again in a few minutes.";
  }

  if (isEmployeeDirectoryEnvMissing(error)) {
    return "Phoenix could not reach its data. Try again in a few minutes; if it stays like this, tell the system administrator.";
  }

  if (isEmployeeDirectorySchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }

  if (isContractRenewalSchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }

  return contractRenewalErrorMessage(error) || employeeDirectoryErrorMessage(error);
}

export default async function ContractsPage() {
  const access = await resolveAccessContextFromPage();
  // A portal-shell viewer belongs on the portal's Contract Renewal page — which shows a manager
  // without the board his own team's renewals to recommend on. Before 2026-11-11 the layout sent
  // them to the portal home, which is where every renewal reminder's old /contracts button landed.
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/contracts");
  }
  if (!await canAccess(access, "contracts", "read")) {
    redirect("/employee-portals");
  }
  let initialData: ContractRenewalDashboardData | null = null;
  let initialError: string | null = null;

  try {
    initialData = await getContractRenewalDashboardData(access);
  } catch (error) {
    initialError = contractsPageError(error);
  }

  return (
    <ContractRenewal
      initialData={initialData}
      initialError={initialError}
    />
  );
}
