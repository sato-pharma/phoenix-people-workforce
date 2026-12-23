/**
 * Visits Report — who the picker offers. Pure: the directory rows, the scope question and the day are
 * handed in, so a test can hold it.
 *
 * PEOPLE WHO LEFT ARE OFFERED TOO (owner, 23 Dec 2026: "add leavers to the report"). A visit stays in the
 * history after the person goes, and until then a report on a leaver answered "That person is not in your
 * team". They come after everybody still working, each marked "Resigned on <date>" (departure-rules.ts);
 * someone serving notice is still at work, so carries no mark and stays among the others.
 *
 * It widens no scope: `canOpen` is Field Activity's own answer, asked about every row alike.
 */

import { hasDepartedEmployment } from "@/lib/auth/session-lifecycle";
import { employeeExitDay, isActiveDirectoryEmployee, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { leftLabel } from "@/lib/phoenix-crm/departure-rules";

export type VisitsReportPerson = {
  hrId: string;
  name: string;
  jobTitle: string | null;
  areaName: string | null;
  lineName: string | null;
  /** "Resigned on 20 Oct 2026" once the person has gone; null while they work, their notice included. */
  left: string | null;
};

export function visitsReportPeople(
  directory: readonly EmployeeDirectoryRow[],
  canOpen: (hrId: string) => boolean,
  todayIso: string,
): VisitsReportPerson[] {
  return directory
    .filter((row) => isActiveDirectoryEmployee(row) || hasDepartedEmployment(row.employmentStatus))
    .filter((row) => canOpen(row.hrId))
    .map((row) => ({
      areaName: row.areaName ?? null,
      hrId: row.hrId,
      jobTitle: row.jobTitle ?? null,
      left: hasDepartedEmployment(row.employmentStatus)
        ? leftLabel({ employmentStatus: row.employmentStatus, lastWorkingDate: employeeExitDay(row), statusEnded: true }, todayIso)
        : null,
      lineName: row.lineName ?? null,
      name: row.displayName || row.fullName,
    }))
    .sort((a, b) => Number(Boolean(a.left)) - Number(Boolean(b.left)) || a.name.localeCompare(b.name));
}

/** "Product Manager · Pedia · Resigned on 20 Oct 2026" — the line under the name, on screen, in the picker and in Excel. */
export function visitsReportPersonLine(person: Omit<VisitsReportPerson, "hrId" | "name">): string {
  return [person.jobTitle, person.lineName, person.areaName, person.left].filter(Boolean).join(" · ");
}
