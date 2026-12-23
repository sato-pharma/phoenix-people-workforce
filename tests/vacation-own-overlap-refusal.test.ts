import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ApiError } from "../src/lib/http/api-errors.ts";
import { approvedHalfDayParts } from "../src/lib/attendance/fingerprint-report.ts";
import { spreadApprovedLeave } from "../src/lib/vacation/approved-leave-days.ts";
import { adminVacationWriteError, findOwnLeaveOverlap, ownLeaveOverlapMessage, type OwnLeaveOverlapCandidate } from "../src/lib/vacation/service.ts";

/**
 * ONE PERSON, ONE LIVE REQUEST PER DAY (owner, 2026-11-17, from the Ragaa audit). VAC-0647
 * (3 Oct to 7 Nov) and VAC-0729 (1 to 15 Nov) were both live for the same person; approval priced
 * each on its own, so 1 to 7 Nov was counted twice and the first approval took the whole paid sick
 * allowance. A new or resubmitted request that touches the same person's own in-flight or approved
 * request is refused.
 */

function row(overrides: Partial<OwnLeaveOverlapCandidate> & Pick<OwnLeaveOverlapCandidate, "id" | "startDate" | "endDate">): OwnLeaveOverlapCandidate {
  return { dayPart: "full_day", requestCode: null, status: "pending_manager", ...overrides };
}

function serviceFunctionBody(source: string, signature: string) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `${signature} must exist in service.ts`);
  const next = source.slice(start + signature.length).search(/\n(export )?async function /);
  return next < 0 ? source.slice(start) : source.slice(start, start + signature.length + next);
}

export function runVacationOwnOverlapRefusalTests() {
  // 1. The Ragaa case: a sick request 1 to 15 Nov against her own pending 3 Oct to 7 Nov.
  {
    const existing = [row({ id: "vac-0647", requestCode: "VAC-0647", startDate: "2026-10-03", endDate: "2026-11-07" })];
    const hit = findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-11-01", endDate: "2026-11-15" }, existing });
    assert.equal(hit?.id, "vac-0647", "a request overlapping the person's own pending leave must be refused");
    const message = ownLeaveOverlapMessage(hit!);
    assert.match(message, /VAC-0647/, "the refusal names the request it collides with");
    assert.match(message, /2026-10-03 to 2026-11-07/, "the refusal names that request's dates");
    assert.match(ownLeaveOverlapMessage(hit!, "admin"), /^This employee already has leave VAC-0647/, "an admin reads about the employee, not 'you'");
  }

  // 2. Every live status blocks: the three in-flight ones and approved.
  for (const status of ["needs_assignment", "pending_manager", "pending_hr", "approved"]) {
    const existing = [row({ id: `live-${status}`, startDate: "2026-12-01", endDate: "2026-12-03", status })];
    const hit = findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-12-03", endDate: "2026-12-05" }, existing });
    assert.equal(hit?.id, `live-${status}`, `${status} is live, so touching its last day is an overlap`);
  }

  // 3. Dead statuses never block: returned, rejected and cancelled.
  for (const status of ["returned", "rejected", "cancelled"]) {
    const existing = [row({ id: `dead-${status}`, startDate: "2026-12-01", endDate: "2026-12-03", status })];
    const hit = findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-12-02", endDate: "2026-12-02" }, existing });
    assert.equal(hit, null, `${status} is not live and must not block`);
  }

  // 4. Back-to-back is not an overlap: the day after the existing one ends is free.
  {
    const existing = [row({ id: "before", startDate: "2026-10-03", endDate: "2026-11-07" })];
    const hit = findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-11-08", endDate: "2026-11-15" }, existing });
    assert.equal(hit, null, "a request starting the day after the existing one ends must pass");
  }

  // 5. A resubmitted request never collides with itself.
  {
    const existing = [row({ id: "self", startDate: "2026-12-01", endDate: "2026-12-03", status: "approved" })];
    const hit = findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-12-01", endDate: "2026-12-03" }, excludeRequestId: "self", existing });
    assert.equal(hit, null, "the request being resubmitted or edited is excluded from its own check");
  }

  // 6. AM-only and PM-only on the same single day are two halves of one day, not an overlap;
  //    the same half twice, or a half against a full day, is.
  {
    const am = [row({ id: "am", dayPart: "am_only", startDate: "2026-12-10", endDate: "2026-12-10" })];
    assert.equal(findOwnLeaveOverlap({ candidate: { dayPart: "pm_only", startDate: "2026-12-10", endDate: "2026-12-10" }, existing: am }), null, "PM beside AM on one day passes");
    assert.equal(findOwnLeaveOverlap({ candidate: { dayPart: "am_only", startDate: "2026-12-10", endDate: "2026-12-10" }, existing: am })?.id, "am", "AM twice on one day is refused");
    assert.equal(findOwnLeaveOverlap({ candidate: { dayPart: "full_day", startDate: "2026-12-10", endDate: "2026-12-10" }, existing: am })?.id, "am", "a full day over a half day is refused");
  }

  // 6b. Both halves can be filed: the unique index keys on the day part, and a day with both halves
  //     approved is a whole day off, so nobody is judged on a half that is on leave too.
  {
    const migration = readFileSync(path.join(process.cwd(), "supabase/migrations/20261223221625_vacation_two_halves_of_one_day.sql"), "utf8");
    assert.match(migration, /create unique index v2_vacation_requests_no_duplicate_active[^;]*\(employee_hr_id, start_date, end_date, day_part\)/);
    const half = (day_part: string, day: string) => ({ day_part, employee_hr_id: "B-155", end_date: day, start_date: day, vacation_type: "annual" });
    const rows = [half("am_only", "2026-12-10"), half("pm_only", "2026-12-10"), half("am_only", "2026-12-13")];
    const parts = approvedHalfDayParts(rows, "2026-12-01", "2026-12-31");
    assert.deepEqual([...parts.entries()].map(([key, part]) => [key.slice(-10), part]), [["2026-12-13", "am_only"]], "only the day with one half on leave is judged on the other half");
    assert.deepEqual(
      spreadApprovedLeave(rows, { from: "2026-12-01", to: "2026-12-31" }).map((row) => [row.day, row.fullDay]),
      [["2026-12-10", true], ["2026-12-10", true], ["2026-12-13", false]],
      "morning off and afternoon off is the day off",
    );
  }

  // 7. Wiring: every path that writes a live request runs the refusal before it writes.
  {
    const source = readFileSync(path.join(process.cwd(), "src/lib/vacation/service.ts"), "utf8");
    for (const signature of [
      "export async function createVacationRequest(",
      "export async function resubmitVacationRequest(",
      "async function buildAdminVacationMutationPayload(",
    ]) {
      assert.match(serviceFunctionBody(source, signature), /await assertNoOwnLeaveOverlap\(\{/, `${signature} must call assertNoOwnLeaveOverlap`);
    }
    const create = serviceFunctionBody(source, "export async function createVacationRequest(");
    assert.ok(
      create.indexOf("await assertNoOwnLeaveOverlap({") < create.indexOf(".insert({"),
      "the employee's request is checked before it is inserted",
    );
    for (const signature of ["export async function createVacationRequestAsAdmin(", "export async function updateVacationRequestAsAdmin("]) {
      assert.match(serviceFunctionBody(source, signature), /if \(error\) throw adminVacationWriteError\(error\);/, `${signature} must answer a refused write in words`);
    }
  }

  // 8. The unique index still holds a RETURNED request for exactly the same dates, which the refusal
  //    above lets through: the admin gets a 409 in words, never the database's own sentence.
  {
    const refused = adminVacationWriteError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "v2_vacation_requests_no_duplicate_active"',
    });
    assert.ok(refused instanceof ApiError && refused.status === 409 && refused.code === "already_covered", "a request for the same dates is a conflict, not a server error");
    assert.doesNotMatch(refused.message, /duplicate key|v2_vacation_requests/, "no database text reaches the admin");
    assert.match(refused.message, /exactly these dates/);
    assert.equal(adminVacationWriteError({ message: "Some other failure." }).message, "Some other failure.");
  }

  // 9. The CRM signal approval keeps no copy of the rule: it reads no leave rows of its own.
  {
    const approve = readFileSync(path.join(process.cwd(), "app/api/vacation/company-report/approve/route.ts"), "utf8");
    assert.doesNotMatch(approve, /v2_vacation_requests|"pending_manager"/, "the approval route leaves the overlap rule to createVacationRequestAsAdmin");
  }
}
