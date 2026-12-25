import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  canManageExcuseRecordsFor,
  excuseAdminDecisionColumns,
  excuseAdminEditRefusal,
  parseExcuseAdminStatus,
  type ExcuseAdminCurrent,
} from "../src/lib/excuses/admin-edit.ts";
import { accessRegistry } from "../src/lib/security/access-registry.ts";
import { PATCH as adminEditRoutePatch } from "../app/api/excuses/[id]/route.ts";
import { DEV_AUTH_ENV, RATE_LIMIT_ALLOWS, devAuthRequest, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The Super Admin's Admin controls on one excuse request (owner, 2026-11-24: "in excuse approvals
// add admin tools"): who may, what an edit writes, what it refuses, and that the routes and panel
// are wired the way the rule in .claude/rules/time-off.md says.
/** An edit form opened before the manager decided never undoes the decision (the leave form did: VAC-0930). */
async function runEditKeepsDecisionCases() {
  const ID = "66666666-6666-4666-8666-666666666666";
  const DECIDED = { manager_decision: "approved", manager_decision_at: "2026-11-10T09:00:00+00:00", manager_decision_by_hr_id: "DM-7", manager_decision_comment: "Fine, go", status: "approved" };
  const WAITING = { manager_decision: null, manager_decision_at: null, manager_decision_by_hr_id: null, manager_decision_comment: null, status: "pending_manager" };
  const decisionOf = (row: Row) => Object.fromEntries(Object.keys(DECIDED).map((key) => [key, row[key] ?? null]));

  /** The admin moves the excuse to the afternoon and presses Save, on a form opened on `opened`. */
  async function save(held: Row, form: Row) {
    const request: Row = { created_at: "2026-11-09T08:00:00+00:00", duration_hours: 2, employee_hr_id: "MR-41", employee_name: "Stand-in Rep", excuse_date: "2026-11-10", excuse_type: "morning", id: ID, manager_hr_id: "DM-7", manager_name: "Stand-in Manager", request_code: "EXC-9001", updated_at: "2026-11-09T08:00:00+00:00", ...held };
    const standIn: StandIn = { rpc: { ...RATE_LIMIT_ALLOWS }, tables: { employees: [{ employment_status: "active", full_name: "Stand-in Rep", hr_id: "MR-41", id: "55555555-5555-4555-8555-555555555555" }], v2_excuse_requests: [request] } };
    let answer = { body: {} as { message?: string }, status: 0 };
    let writes = 0;
    await withPostgrestStandIn(standIn, async (seen) => {
      const response = await adminEditRoutePatch(
        devAuthRequest("PATCH", `/api/excuses/${ID}`, { hrId: "B-10", role: "Super Admin" }, { excuseDate: "2026-11-10", excuseType: "afternoon", ...form }),
        { params: Promise.resolve({ id: ID }) },
      );
      answer = { body: (await response.json()) as { message?: string }, status: response.status };
      writes = writesTo(seen, "v2_excuse_requests").length;
    }, { env: DEV_AUTH_ENV });
    return { answer, row: standIn.tables.v2_excuse_requests[0], writes };
  }

  const late = await save(DECIDED, { openedReply: "", openedStatus: "pending_manager", reply: "", status: "pending_manager" });
  assert.equal(late.answer.status, 200, `the half is corrected — got ${late.answer.status} ${JSON.stringify(late.answer.body)}`);
  assert.equal(late.row.excuse_type, "afternoon", "what the admin did change is saved");
  assert.deepEqual(decisionOf(late.row), DECIDED, "HEADLINE: a form opened before the manager approved never undoes the approval, its reply or who gave it");

  const clash = await save(DECIDED, { openedReply: "", openedStatus: "pending_manager", reply: "No", status: "rejected" });
  assert.equal(clash.answer.status, 409, "a status chosen over one the admin never saw is refused");
  assert.match(String(clash.answer.body.message), /it is now "Approved"\. Nothing was saved/, "in words that name what the request is now");
  assert.equal(clash.writes, 0);
  assert.deepEqual(decisionOf(clash.row), DECIDED);

  // The same choice as the manager's, on a form that never saw his: his reply is not wiped.
  const agreed = await save(DECIDED, { openedReply: "", openedStatus: "pending_manager", reply: "", status: "approved" });
  assert.deepEqual(decisionOf(agreed.row), DECIDED);

  // What the admin does choose is saved as before: from the form, and from a caller that shows none.
  for (const opened of [{ openedReply: "", openedStatus: "pending_manager" }, {}]) {
    const chosen = await save(WAITING, { ...opened, reply: "", status: "approved" });
    assert.equal(chosen.row.status, "approved", `a chosen status is saved: ${JSON.stringify(chosen.answer)}`);
    assert.equal(chosen.row.manager_decision_by_hr_id, "B-10");
  }
  const undone = await save(DECIDED, { openedReply: "Fine, go", openedStatus: "approved", reply: "Fine, go", status: "pending_manager" });
  assert.deepEqual(decisionOf(undone.row), WAITING, "he can still take an approval back on purpose");
  const reworded = await save(DECIDED, { openedReply: "Fine, go", openedStatus: "approved", reply: "", status: "approved" });
  assert.equal(reworded.row.manager_decision_comment, null, "and still clear or reword the reply");
}

export async function runExcuseAdminControlsTests() {
  await runEditKeepsDecisionCases();

  // --- Who may: the Super Admin or a system actor, nobody else -----------------------------
  assert.equal(canManageExcuseRecordsFor({ role: "Super Admin" }), true);
  assert.equal(canManageExcuseRecordsFor({ role: "Employee", scope: "system" }), true);
  for (const role of ["CEO", "HR Operations", "Manager", "National Sales Manager", "Employee", null]) {
    assert.equal(canManageExcuseRecordsFor({ role }), false, `${String(role)} must not edit or delete an excuse`);
  }

  // --- Status parsing ---------------------------------------------------------------------
  assert.equal(parseExcuseAdminStatus("approved"), "approved");
  assert.equal(parseExcuseAdminStatus(" Returned_To_Employee "), "returned_to_employee");
  assert.equal(parseExcuseAdminStatus("cancelled"), null, "only the four statuses the table allows");

  const current: ExcuseAdminCurrent = {
    excuseDate: "2026-11-10",
    excuseType: "morning",
    managerDecisionComment: null,
    status: "pending_manager",
  };
  const now = "2026-11-24T10:00:00.000Z";

  // --- A status moved to a decision is recorded as the ADMIN's, now ------------------------
  assert.deepEqual(
    excuseAdminDecisionColumns({
      adminHrId: "B-10",
      current,
      next: { excuseDate: current.excuseDate, excuseType: "morning", reply: null, status: "approved" },
      now,
    }),
    {
      manager_decision: "approved",
      manager_decision_at: now,
      manager_decision_by_hr_id: "B-10",
      manager_decision_comment: null,
      status: "approved",
    },
    "the record must never say the manager decided what the admin decided",
  );

  // --- Back to pending clears the decision, as a resubmission does -------------------------
  const decided: ExcuseAdminCurrent = { ...current, managerDecisionComment: "ok", status: "approved" };
  assert.deepEqual(
    excuseAdminDecisionColumns({
      adminHrId: "B-10",
      current: decided,
      next: { excuseDate: current.excuseDate, excuseType: "morning", reply: "ok", status: "pending_manager" },
      now,
    }),
    {
      manager_decision: null,
      manager_decision_at: null,
      manager_decision_by_hr_id: null,
      manager_decision_comment: null,
      status: "pending_manager",
    },
  );

  // --- Status unchanged: the decision columns stay as they were, the reply excepted -------
  assert.deepEqual(
    excuseAdminDecisionColumns({
      adminHrId: "B-10",
      current: decided,
      next: { excuseDate: "2026-11-11", excuseType: "afternoon", reply: "ok", status: "approved" },
      now,
    }),
    { manager_decision_comment: "ok", status: "approved" },
    "a date or half correction must not re-stamp who decided it",
  );

  // --- Refusals ----------------------------------------------------------------------------
  assert.equal(
    excuseAdminEditRefusal({ current, next: { ...current, reply: null }, ownRequest: false }),
    "Nothing was changed.",
  );
  assert.match(
    excuseAdminEditRefusal({ current, next: { ...current, reply: null, status: "approved" }, ownRequest: true }) ?? "",
    /^Forbidden: you cannot change the status of your own excuse request/,
    "the Super Admin must never decide his own excuse through the admin tools",
  );
  assert.equal(
    excuseAdminEditRefusal({ current, next: { ...current, excuseDate: "2026-11-12", reply: null }, ownRequest: true }),
    null,
    "his own request's date may still be corrected",
  );
  assert.match(
    excuseAdminEditRefusal({ current, next: { ...current, reply: null, status: "returned_to_employee" }, ownRequest: false }) ?? "",
    /reply to the employee is required/,
  );
  assert.equal(
    excuseAdminEditRefusal({ current, next: { ...current, reply: "Wrong date", status: "returned_to_employee" }, ownRequest: false }),
    null,
  );

  // --- Wiring: the service asks the gate before reading, writes a REQUIRED audit row, and
  //     tells nobody; the manager's decision path is untouched --------------------------------
  const service = readFileSync("src/lib/excuses/service.ts", "utf8");
  for (const fn of ["updateExcuseRequestAsAdmin", "deleteExcuseRequestAsAdmin"]) {
    const start = service.indexOf(`export async function ${fn}(`);
    assert.ok(start >= 0, `${fn} must exist`);
    const end = service.indexOf("\nexport ", start + 10);
    const body = service.slice(start, end);
    assert.ok(
      body.indexOf("assertExcuseAdmin(access)") >= 0 && body.indexOf("assertExcuseAdmin(access)") < body.indexOf("fetchRequestById("),
      `${fn} must refuse a non-admin before it reads the request`,
    );
    assert.match(body, /writeRequiredAuditLog\(/, `${fn} must write a required audit row`);
    assert.doesNotMatch(body, /notify|raiseApproval/, `${fn} must tell nobody, as a leave request's admin edit tells nobody`);
  }
  assert.match(
    service,
    /export function canManageExcuseRecords\(access: AccessContext\): boolean \{\s*return canManageExcuseRecordsFor\(access\);/,
  );
  const decide = service.slice(service.indexOf("export async function decideExcuseRequestAsManager("));
  assert.doesNotMatch(
    decide.slice(0, decide.indexOf("\nexport ", 10)),
    /canManageExcuseRecords|Super Admin"/,
    "the manager's decision keeps no Super Admin stand-in",
  );

  const route = readFileSync("app/api/excuses/[id]/route.ts", "utf8");
  for (const method of ["PATCH", "DELETE"]) {
    assert.match(
      route,
      new RegExp(`export async function ${method}[\\s\\S]*?assertSameOriginMutation\\(request\\)[\\s\\S]*?assertSignedIn\\(access\\)`),
      `${method} must be same-origin and signed in`,
    );
  }
  assert.doesNotMatch(route, /export (async )?function (GET|POST)\b/, "the admin route edits and deletes only");
  const entries = accessRegistry.filter((entry) => entry.pattern === "/api/excuses/:id");
  assert.equal(entries.length, 1, "the admin route has one registry entry");
  assert.deepEqual([...(entries[0]?.methods ?? [])].sort(), ["DELETE", "PATCH"]);
  assert.equal(entries[0]?.csrf.required, true);
  assert.equal(entries[0]?.audit.classification, "mutation");

  // --- The panel shows only where the server said so --------------------------------------
  const hub = readFileSync("src/lib/approvals-hub/service.ts", "utf8");
  assert.match(hub, /const canAdminManage = canManageExcuseRecords\(access\);/);
  const detail = readFileSync("src/components/approvals-hub/excuse-request-detail.tsx", "utf8");
  assert.match(detail, /\{detail\.canAdminManage \? <ExcuseAdminControls backHref=\{backHref\} row=\{req\} \/> : null\}/);
  const panel = readFileSync("src/components/approvals-hub/excuse-admin-controls.tsx", "utf8");
  assert.match(panel, /method: "PATCH"/);
  assert.match(panel, /method: "DELETE"/);
  assert.match(panel, /openedReply: row\.managerDecisionComment \?\? "",\s*openedStatus: row\.status,/, "the form names the decision it was opened on, or an old form undoes it");
  assert.doesNotMatch(panel, /rounded/, "the square-edge rule: no round corners");
}
