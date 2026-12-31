import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { phoenixRoles, scopeForRole } from "../src/lib/auth/permissions.ts";
import { buildLeaveYearsEndingRows, LEAVE_YEAR_ENDING_WINDOW_DAYS } from "../src/lib/vacation/leave-years-ending.ts";
import { leaveYearEndingNotes, leaveYearLastDayLabel } from "../src/lib/vacation/report-display.ts";
import { buildEmployeeEligibilityRows } from "../src/lib/vacation/service.ts";
import type { VacationRequestRecord } from "../src/lib/vacation/types.ts";
import { seesLeaveYearsEnding } from "../src/lib/vacation/visibility-scope.ts";

/**
 * THE VACATION REPORT'S "LEAVE YEARS ENDING SOON" LIST (owner, 2026-12-31: "Show HR the list").
 *
 * At most three unused annual days move into the next leave year, so HR is shown who still holds more
 * while there is time to take them. The list is worked out from the Entitlements rows themselves, built
 * here by the real builder, so the two can never tell HR different balances for one person.
 */

const TODAY = "2026-12-31";

function employee(overrides: Partial<EmployeeDirectoryRow> & Pick<EmployeeDirectoryRow, "hireDate" | "hrId">): EmployeeDirectoryRow {
  return {
    departmentName: "Sales",
    displayName: `Person ${overrides.hrId}`,
    employmentStatus: "active",
    fullName: `Person ${overrides.hrId}`,
    lineName: "CNS",
    managerHrId: "A-1",
    managerName: "Manager One",
    ...overrides,
  } as unknown as EmployeeDirectoryRow;
}

function request(overrides: Partial<VacationRequestRecord> & Pick<VacationRequestRecord, "employeeHrId" | "startDate" | "status">): VacationRequestRecord {
  const days = overrides.durationDays ?? 1;
  return {
    durationDays: days,
    endDate: overrides.startDate,
    id: `${overrides.employeeHrId}-${overrides.startDate}-${overrides.status}`,
    paidDurationDays: days,
    paymentStatus: "paid",
    vacationType: "annual",
    ...overrides,
  } as unknown as VacationRequestRecord;
}

function listFor(employees: EmployeeDirectoryRow[], requests: VacationRequestRecord[] = [], today = TODAY) {
  return buildLeaveYearsEndingRows({
    requests,
    rows: buildEmployeeEligibilityRows({ allScopedRows: requests, employees, filters: {}, today }),
    today,
  });
}

/** Hired 10 January 2023: the open leave year is 10 Jan 2026 to 9 Jan 2027, 21 days. */
const B1 = employee({ hireDate: "2023-01-10", hrId: "B-1" });
const taken = (days: number, employeeHrId = "B-1") => request({ durationDays: days, employeeHrId, startDate: "2026-06-01", status: "approved" });

function runLeaveYearsEndingFigureTests() {
  // 1. Who is on it, and what the row says.
  {
    const [row, ...others] = listFor([B1], [taken(12)]);
    assert.equal(others.length, 0);
    assert.ok(row, "9 days left ten days before the leave year ends must be on the list");
    assert.equal(row.lastDay, "2027-01-09", "the last day of the open year, not the day the next one opens");
    assert.equal(row.daysUntilLastDay, 9);
    assert.equal(row.leftDays, 9);
    assert.equal(row.daysAboveMoving, 6, "9 left, 3 move, 6 above them");
    assert.equal(row.managerName, "Manager One");
  }

  // 2. Exactly three left is nobody's problem: they all move. Half a day more is.
  assert.equal(listFor([B1], [taken(18)]).length, 0, "3 left all move, so the person is not on the list");
  assert.equal(listFor([B1], [taken(17.5)])[0]?.daysAboveMoving, 0.5);
  assert.equal(listFor([B1], [taken(25)]).length, 0, "a balance below zero is never on the list");

  // 3. The window, on both of its edges, and the last day itself.
  {
    assert.equal(LEAVE_YEAR_ENDING_WINDOW_DAYS, 60);
    // 60 days after 31 Dec 2026 is 1 March 2027: a year whose last day that is opened 2 March.
    assert.equal(listFor([employee({ hireDate: "2023-03-02", hrId: "B-2" })])[0]?.daysUntilLastDay, 60);
    assert.equal(listFor([employee({ hireDate: "2023-03-03", hrId: "B-2" })]).length, 0, "61 days away is too early");
    const lastDay = listFor([employee({ hireDate: "2023-01-01", hrId: "B-2" })])[0];
    assert.equal(lastDay?.lastDay, TODAY);
    assert.equal(lastDay?.daysUntilLastDay, 0, "the last day can still be taken, so the person is still listed on it");
    assert.equal(
      listFor([employee({ hireDate: "2023-01-01", hrId: "B-2" })], [], "2027-01-01").length,
      0,
      "the day the new year opens, the old one is no longer HR's to act on",
    );
  }

  // 4. A first leave year is still earning: the figure that counts at its end is the full 15.
  {
    const row = listFor([employee({ hireDate: "2026-02-10", hrId: "B-3" })], [taken(5, "B-3")])[0];
    assert.equal(row?.leftDays, 7.5, "ten whole months earn 12.5, less 5 taken");
    assert.equal(row?.stillBuildingDays, 2.5);
    assert.equal(row?.daysAboveMoving, 7, "7.5 now, 2.5 more to come, 3 of them move");
    assert.equal(listFor([B1])[0]?.stillBuildingDays, 0, "a later year holds all its days from the first one");
  }
}

function runLeaveYearsEndingWaitingTests() {
  const waiting = (overrides: Partial<VacationRequestRecord> = {}) =>
    request({ durationDays: 4, employeeHrId: "B-1", startDate: "2027-01-04", status: "pending_hr", ...overrides });

  // 5. Days already asked for are taken off, whichever desk they are waiting at.
  for (const status of ["needs_assignment", "pending_manager", "pending_hr"] as const) {
    const row = listFor([B1], [taken(12), waiting({ status })])[0];
    assert.equal(row?.leftDays, 9, "a waiting request has not been taken yet, so the balance still holds it");
    assert.equal(row?.waitingDays, 4);
    assert.equal(row?.daysAboveMoving, 2, `${status}: 9 left, 4 asked for, 3 move`);
  }
  assert.equal(
    listFor([B1], [taken(12), waiting({ durationDays: 6 })]).length,
    0,
    "somebody who has asked for all of it is not named",
  );

  // 6. What is not a waiting day of this leave year.
  const notCounted: Array<[string, Partial<VacationRequestRecord>]> = [
    ["a sick leave draws on another balance", { vacationType: "sick" }],
    ["a day off in return for work draws on none", { vacationType: "compensatory" }],
    ["a request sent back to its owner is not waiting", { status: "returned" }],
    ["a refused request is not waiting", { status: "rejected" }],
    ["the next leave year's days are the next year's", { startDate: "2027-01-10" }],
    ["another person's request", { employeeHrId: "B-10" }],
  ];
  for (const [why, overrides] of notCounted) {
    assert.equal(listFor([B1], [taken(12), waiting(overrides)])[0]?.waitingDays, 0, why);
  }
  assert.equal(listFor([B1], [taken(12), waiting({ vacationType: "emergency" })])[0]?.waitingDays, 4, "emergency days come out of the annual balance");

  // 7. A request filed on the person's earlier HR record counts, as it does in the balance itself.
  {
    const rehired = employee({ hireDate: "2026-11-01", hrId: "CN-0013" });
    const today = "2027-02-20";
    const row = listFor([rehired], [request({ durationDays: 2, employeeHrId: "B-3", startDate: "2027-02-25", status: "pending_manager" })], today)[0];
    assert.equal(row?.lastDay, "2027-03-03", "the year runs from the first record's hire date, 4 March");
    assert.equal(row?.waitingDays, 2);
  }
}

function runLeaveYearsEndingListTests() {
  // 8. A leaver kept on the Entitlements tab for a charge is settled, not asked to take leave.
  assert.equal(listFor([employee({ employmentStatus: "resigned", hireDate: "2023-01-10", hrId: "B-4" })]).length, 0);
  assert.equal(listFor([employee({ hireDate: null, hrId: "B-4" } as never)]).length, 0, "no hire date, no leave year to end");

  // 9. The soonest first; on one day, whoever holds the most.
  assert.deepEqual(
    listFor(
      [
        employee({ hireDate: "2023-02-01", hrId: "B-5" }),
        employee({ hireDate: "2023-01-10", hrId: "B-6" }),
        employee({ hireDate: "2023-01-10", hrId: "B-7" }),
      ],
      [taken(10, "B-6")],
    ).map((row) => row.hrId),
    ["B-7", "B-6", "B-5"],
  );

  // 10. The words.
  assert.equal(leaveYearLastDayLabel(0), "Last day is today");
  assert.equal(leaveYearLastDayLabel(1), "1 day to go");
  assert.equal(leaveYearLastDayLabel(12), "12 days to go");
  assert.deepEqual(leaveYearEndingNotes({ stillBuildingDays: 0, waitingDays: 0 }), []);
  assert.deepEqual(leaveYearEndingNotes({ stillBuildingDays: 1.25, waitingDays: 1 }), [
    "+ 1.25 days still building up",
    "− 1 day waiting for approval",
  ]);
}

function runLeaveYearsEndingAccessTests() {
  // 11. Who sees it: every role the app has, asked one by one, so a new seat is a decision and not a leak.
  assert.deepEqual(
    phoenixRoles.filter((role) => seesLeaveYearsEnding({ role, scope: scopeForRole(role) })).sort(),
    ["HR Operations", "Super Admin"],
  );

  // 12. The call site, which needs the database: the server decides, the list is worked out from every
  // request and not the filtered ones, and a ledger that could not be read names nobody.
  const source = readFileSync(new URL("../src/lib/vacation/service.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("leaveYearsEnding: seesLeaveYearsEnding(access)\n");
  assert.ok(start > 0, "the report must hand the list only to a viewer seesLeaveYearsEnding admits");
  const block = source.slice(start, source.indexOf(": undefined,", start));
  assert.match(block, /failed: annualLedgerRead\.failed,/);
  assert.match(block, /rows: annualLedgerRead\.failed\s*\?\s*\[\]\s*:\s*buildLeaveYearsEndingRows\(\{/);
  assert.match(block, /requests: allScopedRows,/);
  assert.match(block, /rows: employeeEligibility,/);

  // 13. The screen: never in an employee's own view, and never a word that calls the days lost
  // (Law 14/2025 Art 125: what does not move is still owed).
  const screen = readFileSync(new URL("../src/components/vacation/vacation-report.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(
    screen.indexOf("<LeaveYearsEndingPanel data=") > screen.indexOf("{showEntitlementsTab && !isSelfView ? ("),
    "the panel must stand inside the team half of the Entitlements tab",
  );
  const panelStart = screen.indexOf("function LeaveYearsEndingPanel(");
  const panel = screen.slice(panelStart, screen.indexOf("\nfunction ", panelStart + 1));
  assert.ok(panelStart > 0 && panel.length > 1000, "the panel must be readable here");
  assert.doesNotMatch(panel.toLowerCase(), /\b(lost|lose|loses|expire|expires|expired|forfeit|forfeited)\b/);
}

export function runLeaveYearsEndingTests() {
  runLeaveYearsEndingFigureTests();
  runLeaveYearsEndingWaitingTests();
  runLeaveYearsEndingListTests();
  runLeaveYearsEndingAccessTests();
}
