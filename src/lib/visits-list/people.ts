/**
 * Visits Report — who the picker offers. Pure: the directory rows, the scope question and the day are
 * handed in, so a test can hold it.
 *
 * PEOPLE WHO LEFT ARE OFFERED TOO (owner, 23 Dec 2026: "add leavers to the report"). A visit stays in the
 * history after the person goes, and until then a report on a leaver answered "That person is not in your
 * team". They come after everybody still working, each marked "Resigned on <date>" (departure-rules.ts);
 * someone serving notice is still at work, so carries no mark and stays among the others.
 *
 * WHO MAY OPEN A LEAVER. The company-wide seats open every one of them. A manager opens the people who
 * left HIS OWN team (owner, 23 Dec 2026: "managers too"): `leaversInScope` asks the same scope function
 * that answers for current staff, with the leavers kept in, so line, region, rank and "never upward" are
 * decided in one place. It is this report's alone; Field Activity, Younis and the boards still list
 * current people only.
 *
 * A MEDICAL REP READS HIS OWN VISITS AND NOBODY ELSE'S (owner, 24 Dec 2026: "show it to reps and dsms based on their
 * scopes"). His scope is `self`, so the list below holds him alone, the screen opens on him, and there is no picker.
 */

import { hasDepartedEmployment } from "@/lib/auth/session-lifecycle";
import type { DoctorCoverageLineOverrides } from "@/lib/crm/doctor-coverage-config";
import { isAgentInScope } from "@/lib/crm/doctor-coverage-roles";
import { resolveDoctorCoverageScope, type DoctorCoverageScopeEmployee } from "@/lib/crm/doctor-coverage-scope";
import { employeeExitDay, isActiveDirectoryEmployee, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import { canonicalHrIdKey } from "@/lib/hr-id";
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

/**
 * Which people who LEFT stood in this viewer's team or line. Answers false for anybody still employed:
 * `canOpenSubject` decides those, so this can only ever add a leaver.
 */
export function leaversInScope(input: {
  role: string;
  viewerHrId: string | null;
  employees: readonly DoctorCoverageScopeEmployee[];
  lineOverrides?: DoctorCoverageLineOverrides;
}): (hrId: string) => boolean {
  const departed = input.employees.filter((employee) => hasDepartedEmployment(employee.employmentStatus));
  const departedKeys = new Set(departed.map((employee) => canonicalHrIdKey(employee.hrId)));
  const scope = resolveDoctorCoverageScope({
    ...input,
    employees: input.employees.map((employee) =>
      hasDepartedEmployment(employee.employmentStatus) ? { ...employee, employmentStatus: "active" } : employee,
    ),
  });
  return (hrId) => departedKeys.has(canonicalHrIdKey(hrId)) && isAgentInScope(scope, hrId);
}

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

/** A Medical Rep reading his own visits: there is nobody to choose. */
export function readsOwnVisits(access: Pick<FieldActivityAccess, "role">): boolean {
  return access.role === "Medical Rep";
}

/** The most people shown as one-tap names. A district fits; a line or the company is found by typing. */
export const VISITS_REPORT_TAB_MAX = 14;

export type VisitsReportTab = { hrId: string; label: string };

/**
 * The people still working, one tap each, the viewer himself first. Empty when there is nobody to choose between, or
 * too many to read at a glance. Somebody who left stays in the picker, which carries his leaving day.
 */
export function visitsReportTabs(people: readonly VisitsReportPerson[], viewerHrId: string | null): VisitsReportTab[] {
  const working = people.filter((person) => !person.left);
  if (working.length < 2 || working.length > VISITS_REPORT_TAB_MAX) return [];
  const viewer = canonicalHrIdKey(viewerHrId);
  const isViewer = (person: VisitsReportPerson) => Boolean(viewer) && canonicalHrIdKey(person.hrId) === viewer;
  return [...working]
    .sort((left, right) => Number(isViewer(right)) - Number(isViewer(left)))
    .map((person) => ({ hrId: person.hrId, label: isViewer(person) ? `${person.name} (you)` : person.name }));
}

/** "Product Manager · Pedia · Resigned on 20 Oct 2026" — the line under the name, on screen, in the picker and in Excel. */
export function visitsReportPersonLine(person: Omit<VisitsReportPerson, "hrId" | "name">): string {
  return [person.jobTitle, person.lineName, person.areaName, person.left].filter(Boolean).join(" · ");
}
