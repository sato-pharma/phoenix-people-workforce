import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  approvedAttendanceExceptionItems,
  derivePrivateCalendarExceptions,
  type PrivateCalendarAttendanceExceptionRow,
  type PrivateCalendarEmployeeOption,
  type PrivateCalendarItem,
} from "../src/lib/private-calendar/logic.ts";

// ─────────────────────────────────────────────────────────────────────────────
// APPROVED ATTENDANCE EXCEPTIONS ON THE PRIVATE CALENDAR.
//
// Owner, 2026-12-17: "make approved attendance exceptions appear on the private calendar". A Senior
// Product Manager was in the office 6–15 Dec 2026 before her fingerprint ID was linked; all eight days
// were approved as attendance exceptions, and her calendar still read "No activity recorded" on every
// one. The calendar's attendance is the fingerprint report's rows, and a day with no punch has no row.
//
// What this pins:
//   1. An APPROVED exception on a day with no punch becomes one attendance entry; pending and rejected
//      add nothing; a day the report already has a row for gets no second entry.
//   2. Only the asked people's exceptions, whatever case the hr id is stored in.
//   3. That entry clears No Activity Recorded — the engine getCompanyNoActivityDays (the No Records
//      deduction) also runs, so the calendar and the deduction agree.
//   4. loadAttendanceItems — the one attendance loader all four calendar passes call — reads them.
// ─────────────────────────────────────────────────────────────────────────────

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

const nourhan: PrivateCalendarEmployeeOption = {
  departmentName: "Marketing",
  fullName: "Nourhan Abdelmoniem",
  hrId: "AI-0037",
  jobTitle: "Senior Product Manager",
  lineName: "Anti Infective",
  managerHrId: "B-1",
  managerName: "Manager",
};

const REASON = "In the office 09:00 to 17:00";

function exception(date: string, overrides: Partial<PrivateCalendarAttendanceExceptionRow> = {}): PrivateCalendarAttendanceExceptionRow {
  return { employeeHrId: "AI-0037", exceptionDate: date, reason: REASON, status: "approved", ...overrides };
}

function noActivityDays(items: PrivateCalendarItem[]) {
  return derivePrivateCalendarExceptions({
    employees: [nourhan],
    end: "2026-12-08",
    isExpectedWorkday: () => true,
    items,
    start: "2026-12-06",
    today: "2026-12-17",
  })
    .filter((finding) => finding.code === "no_activity_recorded")
    .map((finding) => finding.date);
}

export function runPrivateCalendarAttendanceExceptionsTests() {
  const items = approvedAttendanceExceptionItems({
    employeeHrIds: ["AI-0037"],
    exceptions: [
      exception("2026-12-06", { employeeHrId: "ai-0037" }),
      exception("2026-12-07"),
      exception("2026-12-08", { status: "pending" }),
      exception("2026-12-09", { status: "rejected" }),
      exception("2026-12-10"),
      exception("2026-12-06", { employeeHrId: "B-10" }),
    ],
    // 10 Dec had punches: the report's own row already carries its exception (hasException).
    reportRows: [{ dateIso: "2026-12-10", employeeHrId: "AI-0037" }],
  });

  // ── 1 · Approved, punchless, once ──────────────────────────────────────────────────────────────
  assert.deepEqual(
    items.map((item) => item.startDate),
    ["2026-12-06", "2026-12-07"],
    "an approved exception on a punchless day is an entry; pending, rejected and a day with a report row are not",
  );
  const first = items[0] as PrivateCalendarItem;
  assert.equal(first.source, "attendance", "it is attendance, so it covers the day like a punch");
  assert.equal(first.severity, "success");
  assert.equal(first.status, "Exception");
  assert.equal(first.sourceTable, "attendance_exceptions");
  assert.deepEqual(first.chipLines, ["Office · Approved exception"]);
  assert.ok(first.detailLines.some((line) => line.includes(REASON)), "the day's details carry the approved reason");
  assert.ok(!first.detailLines.join(" ").match(/\bB-10\b|AI-0037/), "no HR id is printed on the day");

  // ── 2 · Only the asked people ──────────────────────────────────────────────────────────────────
  assert.ok(items.every((item) => item.employeeHrId?.toUpperCase() === "AI-0037"), "another employee's exception never reaches this calendar");

  // ── 3 · It clears No Activity Recorded ─────────────────────────────────────────────────────────
  assert.deepEqual(noActivityDays([]), ["2026-12-06", "2026-12-07", "2026-12-08"], "without the exceptions every day reads No Activity Recorded");
  assert.deepEqual(noActivityDays(items), ["2026-12-08"], "an approved exception clears its day; the pending one does not");

  // ── 4 · Read by the one attendance loader every calendar pass calls ────────────────────────────
  const service = read("src/lib/private-calendar/service.ts");
  const loader = service.slice(service.indexOf("async function loadAttendanceItems("), service.indexOf("async function loadAttendancePolicyScheduleRows("));
  assert.match(loader, /getAttendanceExceptionMap\(employeeHrIds, start, end\)/, "the attendance loader reads the exceptions");
  assert.match(loader, /approvedAttendanceExceptionItems\(/, "and puts the approved punchless ones on the day");
  assert.equal(service.match(/loadAttendanceItems\(/g)?.length, 5, "the workspace, the no-activity engine, the day evidence and Phoenix CRM's calendar share the one loader");
}
