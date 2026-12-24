import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EmployeeManagement } from "@/components/employees/employee-management";
import { AppRouteLoadingState } from "@/components/ui/loading-state";
import { isSalaryBlindRole } from "@/lib/auth/hr-functions";
import { canAccess, filterEmployeeDirectoryForAccess, resolveNavigationMode, type AccessContext } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canDownloadEmployeeCv } from "@/lib/employees/employee-cv";
import {
  employeeDirectoryErrorMessage,
  getEmployeeDirectory,
  isEmployeeDirectoryEnvMissing,
  isEmployeeDirectorySchemaMissing,
  isEmployeeDirectoryTimeout,
} from "@/lib/employees/employee-directory";

export const dynamic = "force-dynamic";

function employeePageError(error: unknown) {
  if (isEmployeeDirectoryTimeout(error)) {
    return "This took too long to load. Refresh the page; if it stays like this, try again in a few minutes.";
  }

  if (isEmployeeDirectoryEnvMissing(error)) {
    return "Phoenix could not reach its data. Try again in a few minutes; if it stays like this, tell the system administrator.";
  }

  if (isEmployeeDirectorySchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }

  return employeeDirectoryErrorMessage(error);
}

export default async function EmployeesPage() {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals");
  }

  if (!await canAccess(access, "employees", "read")) {
    redirect("/employee-portals");
  }

  return (
    <Suspense
      fallback={
        <AppRouteLoadingState
          title="Loading Employees"
          description="Preparing directory, hierarchy, compensation, and lookup data."
        />
      }
    >
      <EmployeesContent access={access} />
    </Suspense>
  );
}

async function EmployeesContent({ access }: { access: AccessContext }) {
  let initialData = null;
  let initialError: string | null = null;

  try {
    initialData = filterEmployeeDirectoryForAccess(await getEmployeeDirectory(), access);
  } catch (error) {
    initialError = employeePageError(error);
  }

  // The page admits anyone with employees:read, but the write controls need employees:update —
  // exactly what POST /api/employees asserts. Passing the real capability is what let the sidebar
  // row move from `update` to `read` (src/config/system-navigation.ts): before this prop existed,
  // offering the page to a reader meant offering her Save buttons the API refuses.
  const canEdit = await canAccess(access, "employees", "update");
  // Adding a person is its own grant since the HR Operations Specialist seat, which edits the
  // master but does not add to it; POST /api/employees asserts it on every create.
  const canCreate = await canAccess(access, "employees", "create");
  // Resign and Declined call routes that also assert resignations:create (and vacancies:create).
  // The HR Operations Specialist edits the master without recording departures — the owner
  // submits a resignation and she follows it up — so canEdit alone would offer her a 403.
  const canStartResignation = await canAccess(access, "resignations", "create");

  return (
    <EmployeeManagement
      canCreate={canCreate}
      canEdit={canEdit}
      // The CV route's own predicate, asked here so the directory never mounts a CV panel the
      // route would refuse (GET /api/employees/:hrId/cv).
      canReadEmployeeCv={canDownloadEmployeeCv(access)}
      canStartResignation={canStartResignation}
      initialData={initialData}
      initialError={initialError}
      salaryBlind={isSalaryBlindRole(access.role)}
    />
  );
}
