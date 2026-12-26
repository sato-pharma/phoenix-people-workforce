import assert from "node:assert/strict";

import { permissionMatrix, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { ALL_LINES, buildLeavingData, completedMonths, LEAVER_RECORDS_START, serviceWords, type LeavingSourceRow } from "../src/lib/retention/leaving.ts";
import { peopleManagementPageItems } from "../src/config/system-navigation.ts";

const TODAY = "2026-12-26";

function row(hrId: string, over: Partial<LeavingSourceRow> = {}): LeavingSourceRow {
  return {
    displayName: `Person ${hrId}`,
    employmentStatus: over.lastWorkingDate ? "resigned" : "active",
    hireDate: "2026-06-10",
    hrId,
    jobTitle: "Medical Representative",
    lastWorkingDate: null,
    lineName: "Pedia",
    managerHrId: "T-900",
    ...over,
  };
}

/**
 * When People Leave (owner, 26 Dec 2026). The first figures given to him came from "everyone with a last working
 * day": 110 people, where 7 had declined the offer, one had only moved line and one record was never worked.
 */
export async function runWhenPeopleLeaveTests() {
  // ── Months of service ──────────────────────────────────────────────────────
  assert.equal(completedMonths("2026-09-01", "2026-10-01"), 1);
  assert.equal(completedMonths("2026-09-15", "2026-10-14"), 0);
  assert.equal(completedMonths("2026-08-31", "2026-09-30"), 1, "the 31st to the last day of a shorter month is a whole month");
  assert.equal(serviceWords(1), "1 day");
  assert.equal(serviceWords(146), "4.8 months");
  assert.equal(serviceWords(800), "2.2 years");

  // ── Who is a leaver ────────────────────────────────────────────────────────
  const data = buildLeavingData(
    [
      row("T-900", { displayName: "The Manager", hireDate: "2024-01-01", managerHrId: null }),
      row("T-1"),
      row("T-2", { hireDate: "2026-09-01", lastWorkingDate: "2026-09-01" }),
      row("T-3", { hireDate: "2026-09-01", lastWorkingDate: "2026-11-30" }),
      row("T-4", { employmentStatus: "terminated", hireDate: "2025-01-01", lastWorkingDate: "2026-07-31", lineName: "CNS" }),
      // Not leavers, each for its own reason.
      row("T-5", { employmentStatus: "declined_offer", hireDate: "2026-10-01", lastWorkingDate: "2026-10-01" }),
      row("T-6", { hireDate: "2026-11-07", lastWorkingDate: "2026-10-31" }),
      row("T-7", { hireDate: "2027-01-03" }),
      row("T-8", { employmentStatus: "historical_payroll_record", lastWorkingDate: "2026-08-01" }),
      row("T-9", { hireDate: "2025-01-01", lastWorkingDate: "2026-04-01" }),
      row("T-10", { employmentStatus: "resigned", lastWorkingDate: null }),
      // Serving notice: here today, gone on the 31st.
      row("T-11", { lastWorkingDate: "2026-12-31" }),
      // Left with no first day on record: counted as gone, in no length of service.
      row("T-12", { hireDate: null, lastWorkingDate: "2026-08-15" }),
    ],
    TODAY,
  );
  const all = data.views[ALL_LINES];
  assert.equal(data.from, LEAVER_RECORDS_START, "nothing before the first leaver Phoenix holds");
  assert.deepEqual(
    all.managers.flatMap((manager) => manager.leavers.map((leaver) => leaver.hrId)).sort(),
    ["T-12", "T-2", "T-3", "T-4"],
    "a declined offer, a record never worked, a future joiner, a ledger row and somebody serving notice are not leavers",
  );
  assert.equal(all.left, 4);
  const served = new Map(all.managers.flatMap((manager) => manager.leavers.map((leaver) => [leaver.hrId, leaver.served] as const)));
  assert.deepEqual([served.get("T-2"), served.get("T-3"), served.get("T-4"), served.get("T-12")], ["1 day", "3 months", "19 months", null]);
  assert.equal(all.here, 3, "the manager, T-1, and T-11 until the 31st");
  assert.equal(data.withoutLastDay, 1);
  assert.equal(all.withStart, 3);
  assert.equal(all.onFirstDay, 1);
  assert.equal(all.withinOneMonth, 1);
  assert.equal(all.withinThreeMonths, 1, "1 September to 30 November is three whole months, not less than three");
  assert.equal(all.medianDays, 91);
  assert.equal(all.service.reduce((sum, bar) => sum + bar.count, 0), all.withStart, "every leaver with a first day is in exactly one bar");
  assert.equal(all.service.find((bar) => bar.label === "4th month")?.count, 1);
  assert.equal(all.calendar.reduce((sum, bar) => sum + bar.count, 0), all.left);
  assert.equal(all.calendar[0].month, "2026-04");
  assert.equal(all.calendar.at(-1)?.month, "2026-12");

  // ── By line and by manager ─────────────────────────────────────────────────
  assert.deepEqual(data.lines.map((line) => [line.line, line.left, line.here]), [["Pedia", 3, 3], ["CNS", 1, 0]]);
  assert.equal(data.lines.reduce((sum, line) => sum + line.left, 0), all.left, "the lines add up to the company");
  assert.equal(all.managers.reduce((sum, manager) => sum + manager.left, 0), all.left, "and so do the managers");
  assert.equal(all.managers[0].name, "The Manager");
  assert.equal(all.managers[0].managerLeftOn, null);

  // ── Joined month by month ──────────────────────────────────────────────────
  const september = all.joiningMonths.find((month) => month.month === "2026-09");
  assert.deepEqual(september, { joined: 2, left: 2, month: "2026-09", within: { 1: 1, 3: null, 6: null } }, "three months have not passed since 30 September: too early, never a number");
  assert.equal(all.joiningMonths[0].month, "2026-05", "April is not whole, so it is no joining month");
  assert.equal(all.joiningMonths.find((month) => month.month === "2026-08")?.within[3], 0);

  // ── One person, two records ────────────────────────────────────────────────
  // CN-0013 worked as B-3 first: the owner's own list says so (continuous-service.ts).
  const moved = buildLeavingData(
    [
      row("B-3", { hireDate: "2023-03-04", lastWorkingDate: "2026-08-09" }),
      row("CN-0013", { hireDate: "2026-11-01", lineName: "CNS" }),
      // PD-0039 was opened for a second start that never happened, so AI-0009 did leave.
      row("AI-0009", { hireDate: "2026-08-17", lastWorkingDate: "2026-10-31" }),
      row("PD-0039", { hireDate: "2026-11-07", lastWorkingDate: "2026-10-31" }),
    ],
    TODAY,
  ).views[ALL_LINES];
  assert.deepEqual(moved.managers.flatMap((manager) => manager.leavers.map((leaver) => leaver.hrId)), ["AI-0009"]);
  assert.equal(moved.here, 1);
  assert.equal(moved.joiningMonths.find((month) => month.month === "2026-11")?.joined, 0, "a move to another line is not a joiner either");

  // ── A year on, the window is the last twelve months ────────────────────────
  assert.equal(buildLeavingData([], "2027-12-26").from, "2026-12-26");
  assert.equal(buildLeavingData([], TODAY).views[ALL_LINES].medianDays, null, "nobody left is not a zero");

  // ── Who may open it: the Retention Register's own readers ──────────────────
  const card = peopleManagementPageItems.find((item) => item.href === "/retention/leaving");
  assert.deepEqual(card?.permissions, [{ resource: "retention" }], "the menu offers it on the permission the page asks for");
  const readers = (Object.keys(permissionMatrix) as PhoenixRole[]).filter((role) => permissionMatrix[role].retention?.includes("read"));
  assert.deepEqual(readers.sort(), ["CEO", "Super Admin"], "nobody else may see who left which manager");
}
