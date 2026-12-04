import assert from "node:assert/strict";

import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { leaveDeductionChargesForReportFilters } from "../src/lib/vacation/service.ts";

// Owner, 2026-12-01: the Vacation Report filtered to one employee still listed eight other people's
// "Deductions taken from annual leave" — "HER VACATIONS ONLY". The panel now follows the report's
// person filters; with none set it lists every charge the viewer may see, as before.
function person(hrId: string, fields: Partial<EmployeeDirectoryRow> = {}): EmployeeDirectoryRow {
  return {
    hrId,
    fullName: `Person ${hrId}`,
    displayName: `Person ${hrId}`,
    managerHrId: "B-10",
    departmentName: "Sales",
    lineName: "CNS",
    managerName: "Manager",
    ...fields,
  } as unknown as EmployeeDirectoryRow;
}

export async function runVacationDeductionsPanelFilterTests() {
  const people = [
    person("HR-011", { departmentName: "Human Resources", lineName: "Head Office" }),
    person("CN-0013"),
    person("PD-0010", { managerHrId: "A-3", lineName: "Pedia" }),
  ];
  const charges = [
    { employeeHrId: "HR-011", days: 1 },
    { employeeHrId: "CN-0013", days: 0.5 },
    { employeeHrId: "PD-0010", days: 1.25 },
    { employeeHrId: "ZZ-9999", days: 2 }, // a person outside the viewer's directory
  ];
  const ids = (rows: readonly { employeeHrId: string }[]) => rows.map((row) => row.employeeHrId);

  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, {})), ["HR-011", "CN-0013", "PD-0010", "ZZ-9999"], "no person filter: every charge, as before");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { employee: "HR-011" })), ["HR-011"], "filtered to one employee: her deductions only");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { employee: "hr-011" })), ["HR-011"], "the HR id matches in any casing");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { manager: "A-3" })), ["PD-0010"], "the manager filter applies");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { line: "CNS" })), ["CN-0013"], "the line filter applies");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { department: "Human Resources" })), ["HR-011"], "the department filter applies");
  assert.deepEqual(ids(leaveDeductionChargesForReportFilters(charges, people, { status: "approved" })), ["HR-011", "CN-0013", "PD-0010", "ZZ-9999"], "a request filter is not a person filter and leaves the panel whole");
}
