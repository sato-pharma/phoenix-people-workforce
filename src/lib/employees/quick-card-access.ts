// WHO THE TOPBAR'S EMPLOYEE QUICK CARD MAY FIND, for the card and its "Save contact" file alike.
//
// Every seat finds exactly the people its employee directory shows it (`filterEmployeeDirectoryForAccess`),
// with one exception, below. That filter answers "whose RECORD may this seat open or edit", so a seat
// with no personnel records gets one row back: its own.
//
// THE TALENT ACQUISITION SEAT (`HR Resourcing`) SEARCHES EVERYONE WHO WORKS HERE (owner, 15 Dec 2026:
// "whatever she puts in the search only her name appears"). It is done here and NEVER in
// `canSeeEmployee`, which also decides the employee master, the employee photo and the overview: she was
// given no personnel records and still has none. Nothing new is shown to her either — the full
// organogram, Head Office included, already carries the same people with their contacts
// (`canAccessHeadOffice`, src/lib/reports/organogram.ts). The organogram shows nobody who has left, so
// neither does her search; a leaver is found only by a seat whose directory holds them.

import { filterEmployeeDirectoryForAccess, type AccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import { buildEmployee360Scope, canViewEmployee360Subject, isEmployee360Subject } from "@/lib/employee-360/access";
import type { EmployeeDirectoryData, EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { isCurrentQuickCardStatus, type EmployeeQuickCardSource } from "@/lib/employees/quick-card";
import { hrIdsMatch } from "@/lib/hr-id";

/** Seats that look up every current colleague although their directory holds only themselves. */
const COMPANY_LOOKUP_ROLES: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["HR Resourcing"]);

export type QuickCardPeople = {
  /** May this viewer open that person's Employee 360? A card whose page would refuse carries no link to it. */
  opensProfile: (row: Pick<EmployeeQuickCardSource, "hrId">) => boolean;
  /** Typed as the card's own fields: the rows behind it hold pay, and only `toQuickCard` may copy from them. */
  rows: readonly EmployeeQuickCardSource[];
};

export async function quickCardPeopleForAccess(directory: EmployeeDirectoryData, access: AccessContext): Promise<QuickCardPeople> {
  const own = filterEmployeeDirectoryForAccess(directory, access).employees;
  const signedIn = access.source !== "guest" && access.scope !== "none";
  if (!signedIn || !COMPANY_LOOKUP_ROLES.has(access.role)) return { opensProfile: () => true, rows: own };

  const rows = directory.employees.filter(
    (row) => isCurrentQuickCardStatus(row.employmentStatus) || hrIdsMatch(row.hrId, access.hrId),
  );
  // The Employee 360 page's own two gates, in its own order.
  const scope = await buildEmployee360Scope(directory.employees, access);
  const openable = new Set(
    rows
      .filter((row: EmployeeDirectoryRow) => canViewEmployee360Subject(access, row, scope) && isEmployee360Subject(row))
      .map((row) => row.hrId),
  );
  return { opensProfile: (row) => openable.has(row.hrId), rows };
}
