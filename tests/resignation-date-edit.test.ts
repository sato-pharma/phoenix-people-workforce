import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { updateResignationDates } from "../src/lib/resignations/service.ts";
import { withPostgrestStandIn, type Row, type RpcAnswer, type Seen } from "./support/postgrest-stand-in.ts";

const SEAT_MOVE = { seat_id: "SEAT-T-1", vacant_from: "2026-12-01", vacant_from_before: "2026-11-29" };

const exitRow = (status: string): Row => ({
  id: "res-1", employee_hr_id: "T-1", employee_name: "Test Leaver", job_title: null, line_name: null,
  created_at: "2026-11-01T08:00:00+00:00", created_by: null, updated_at: "2026-11-01T08:00:00+00:00",
  status, exit_status: status, submitted_date: "2026-11-01", resignation_date: "2026-11-01",
  effective_date: "2026-11-28", last_working_date: "2026-11-28", reason: null, notes: null, workflow_notes: null,
});
const leaver = (): Row => ({
  hr_id: "T-1", full_name: "Test Leaver", nickname: null, job_title: null, employment_status: "resigned",
  resignation_date: "2026-11-01", last_working_date: "2026-11-28", exit_category: null, exit_reason: null, exit_status: "submitted",
  created_at: "2026-01-01T08:00:00+00:00", updated_at: "2026-11-01T08:00:00+00:00", lines: null, positions: null,
});

/** The date change itself, over the shared stand-in: what the seat was asked, and what was written. */
async function changeDates(id: string, status: string, seat: () => RpcAnswer | unknown) {
  const tables = { audit_logs: [] as Row[], employee_resignations: [exitRow(status)], employees: [leaver()] };
  let failure: unknown = null;
  const seen: Seen[] = await withPostgrestStandIn({ rpc: { phx_redate_au_seat_end: seat }, tables }, async () => {
    try {
      await updateResignationDates(id, { effectiveDate: "2026-11-30", submittedDate: "2026-11-01" }, "B-10");
    } catch (error) {
      failure = error;
    }
  });
  const seatCalls = seen.filter((entry) => entry.rpc === "phx_redate_au_seat_end");
  const firstSeat = seen.findIndex((entry) => entry.rpc === "phx_redate_au_seat_end");
  const dateWrites = seen.filter((entry) => entry.kind === "write" && ["employee_resignations", "employees"].includes(entry.table ?? ""));
  const firstWrite = seen.findIndex((entry) => entry.kind === "write" && ["employee_resignations", "employees"].includes(entry.table ?? ""));
  return { dateWrites, failure, firstSeat, firstWrite, seatCalls, tables };
}

/** Correcting the last working day moves the organogram seat with it, and moves the seat FIRST. */
async function seatFollowsTheDate() {
  const moved = () => ({ employee_hr_id: "T-1", seats_moved: [SEAT_MOVE] });

  // An exit filed for 28 Nov and corrected to 30 Nov, from the resignation and from a legacy exit.
  for (const id of ["res-1", "legacy:T-1"]) {
    const run = await changeDates(id, "approved", moved);
    assert.equal(run.failure, null, `${id}: the date change succeeds`);
    assert.deepEqual(
      run.seatCalls.map((entry) => entry.body),
      [{ p_employee_hr_id: "T-1", p_last_working_date: "2026-11-30", p_previous_last_working_date: "2026-11-28" }],
      `HEADLINE ${id}: the seat is moved from the previous last working day to the new one`,
    );
    assert.ok(run.firstSeat < run.firstWrite, `${id}: the seat moves BEFORE any date is written, so a failure after it can be saved again`);
    assert.equal(run.tables.employees[0].last_working_date, "2026-11-30", `${id}: the employee record takes the new day`);
    const audit = run.tables.audit_logs.find((row) => row.summary === "Resignation dates updated.");
    assert.deepEqual((audit?.new_values as { seatsMoved?: unknown })?.seatsMoved, [SEAT_MOVE], `${id}: the audit row says which seat moved`);
  }

  // The seat could not be moved: nothing is written, so the pay date and the seat never part again.
  const refused = await changeDates("res-1", "approved", () => ({ body: { code: "P0001", message: "seat refused" }, status: 400 }));
  assert.ok(refused.failure instanceof Error, "a seat that could not be moved stops the date change");
  assert.equal(refused.dateWrites.length, 0, "and no date is written");
  assert.equal(refused.tables.employees[0].last_working_date, "2026-11-28");

  // A cancelled exit gave the seat back: refused before the seat is asked anything.
  const cancelled = await changeDates("res-1", "cancelled", moved);
  assert.equal((cancelled.failure as { code?: string } | null)?.code, "resignation_dates_closed");
  assert.equal(cancelled.seatCalls.length + cancelled.dateWrites.length, 0, "a cancelled exit moves no seat and writes no date");
}

export async function runResignationDateEditTests() {
  await seatFollowsTheDate();

  const serviceSource = readFileSync("src/lib/resignations/service.ts", "utf8");
  assert.match(serviceSource, /export async function updateResignationDates/);
  assert.match(serviceSource, /submitted_date: dates\.submittedDate/);
  assert.match(serviceSource, /effective_date: dates\.effectiveDate/);
  assert.match(serviceSource, /resignation_date: dates\.submittedDate/);
  assert.match(serviceSource, /last_working_date: dates\.effectiveDate/);
  assert.match(serviceSource, /writeRequiredAuditLog\(\{[\s\S]*summary: "Resignation dates updated\."/);
  assert.match(serviceSource, /invalidateEmployeeDirectoryCache\(\)/);

  const routeSource = readFileSync("app/api/resignations/[id]/dates/route.ts", "utf8");
  assert.match(routeSource, /export async function PATCH/);
  assert.match(routeSource, /assertPermission\(access, "resignations", "update"\)/);
  assert.match(routeSource, /updateResignationDates\(id, dates, actor\)/);
  assert.match(routeSource, /getResignationsDashboardData\(access\)/);

  const dir = "src/components/resignations";
  const reportSource = readdirSync(dir)
    .map((file) => readFileSync(`${dir}/${file}`, "utf8"))
    .join("\n");
  // The variable holding the target record's id and the exact button-label casing are
  // implementation details of the 2026-08-10 ground-up rebuild, not the invariant being guarded —
  // that is the PATCH call shape and the date-only inputs, checked below unchanged.
  assert.match(reportSource, /encodeURIComponent\([a-zA-Z]+\.id\)\}\/dates/);
  assert.match(reportSource, /method: "PATCH"/);
  assert.match(reportSource, /edit dates/i);
  assert.match(reportSource, /type="date"/);
}
