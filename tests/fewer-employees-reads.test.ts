import assert from "node:assert/strict";

import { DELETE, GET } from "../app/api/employees/[hrId]/photo/route.ts";
import { resolveSessionState } from "../src/lib/auth/server.ts";
import { createSessionToken } from "../src/lib/auth/session-token.ts";
import { clearEmployeePhoto } from "../src/lib/employees/employee-photo.ts";
import { loadProductManagerRoster, loadTrainingManagerRoster } from "../src/lib/phoenix-crm/server/manager-plan-writers.ts";
import { DEV_AUTH_ENV, withPostgrestStandIn, writesTo, type Row, type Seen } from "./support/postgrest-stand-in.ts";

/**
 * Three reads of `employees` that were made far more often than the answer changed (owner, 15 Dec 2026:
 * "find why employees table reads doubled today and cut them"). A page of 61 faces read the table 61
 * times to learn a manager the viewer's seat never depended on, and the Phoenix CRM planner roster was
 * read once per request when its five minutes ran out, 28 times in ten seconds. The third is the login
 * check of a TEST ACCOUNT, which read the employee it mirrors in a second call on every request.
 */

const person = (hrId: string, manager: string | null, jobTitle: string): Row => ({
  hr_id: hrId, employment_status: "active", job_title: jobTitle, last_working_date: null, manager_hr_id: manager,
  photo_path: `photos/${hrId}.jpg`, photo_updated_at: "2026-12-01T10:00:00+00:00",
});

/** The read the photo route makes to learn who manages the person in the picture. */
const managerReads = (seen: Seen[]) =>
  seen.filter((entry) => entry.kind === "read" && entry.table === "employees" && entry.params.get("select")?.replaceAll(" ", "") === "hr_id,manager_hr_id");
const rosterReads = (seen: Seen[]) =>
  seen.filter((entry) => entry.kind === "read" && entry.table === "employees" && entry.params.get("select")?.includes("job_title"));

async function photoChecks() {
  const tables = { audit_logs: [], employees: [person("DM-1", null, "District Manager"), person("REP-1", "DM-1", "Medical Rep"), person("REP-2", "DM-2", "Medical Rep")] };
  const storage = (seen: Seen) => ({ body: { Key: seen.target }, status: 200 });
  await withPostgrestStandIn({ storage, tables }, async (seen) => {
    // Any other name: only drops the photo list an earlier test may have left in memory.
    await clearEmployeePhoto("NOBODY-1");
    const ask = async (role: string, viewer: string, target: string, handler: typeof GET = GET) => {
      const before = managerReads(seen).length;
      const request = new Request(`http://localhost:3000/api/employees/${target}/photo`, {
        headers: { host: "localhost:3000", origin: "http://localhost:3000", "x-phoenix-hr-id": viewer, "x-phoenix-role": role },
        method: handler === GET ? "GET" : "DELETE",
      });
      const response = await handler(request, { params: Promise.resolve({ hrId: target }) });
      return [response.status, managerReads(seen).length - before];
    };

    for (const role of ["Super Admin", "HR Operations", "HR Administration", "Training Manager"]) {
      assert.deepEqual(await ask(role, "HR-9", "REP-1"), [200, 0], `${role} sees the whole company, so the picture costs no manager read`);
    }
    assert.deepEqual(await ask("Medical Rep", "REP-1", "REP-1"), [200, 0], "a person's own picture needs no manager either");
    assert.deepEqual(await ask("District Manager", "DM-1", "REP-1"), [200, 1], "a district manager's answer depends on the manager, so the record is still read");
    assert.deepEqual(await ask("District Manager", "DM-1", "REP-2"), [403, 1], "and another manager's rep is still refused");
    assert.deepEqual(await ask("Medical Rep", "REP-1", "REP-2"), [403, 1], "a rep still cannot open a colleague's picture");
    assert.deepEqual(await ask("Medical Rep", "REP-1", "NOBODY-1"), [404, 1], "a person who does not exist is not found");
    assert.deepEqual(await ask("Super Admin", "HR-9", "NOBODY-1"), [404, 0], "for the whole-company seats too");

    const written = writesTo(seen, "employees").length;
    assert.deepEqual(await ask("Super Admin", "HR-9", "NOBODY-1", DELETE as typeof GET), [404, 1], "CHANGING a photo always reads the record first, whoever asks");
    assert.equal(writesTo(seen, "employees").length, written, "so nothing is written for a person who does not exist");
    await clearEmployeePhoto("NOBODY-1");
  }, { env: DEV_AUTH_ENV });
}

async function rosterChecks() {
  const login = (hrId: string, role: string): Row => ({ hr_id: hrId, is_active: true, login_id: hrId, role });
  await withPostgrestStandIn({
    tables: {
      app_auth_users: [login("PM-1", "Product Manager"), login("PM-2", "Group Product Manager"), login("TM-1", "Training Manager")],
      employees: [person("PM-1", "PM-2", "Product Manager"), person("PM-2", null, "Group Product Manager"), person("TM-1", null, "Training Manager")],
    },
  }, async (seen) => {
    const [planners, trainers] = await Promise.all([
      Promise.all(Array.from({ length: 30 }, () => loadProductManagerRoster())),
      Promise.all(Array.from({ length: 30 }, () => loadTrainingManagerRoster())),
    ]);
    for (const roster of planners) assert.deepEqual(roster.map((entry) => entry.hrId), ["PM-1", "PM-2"], "everybody who waited has the whole roster");
    for (const roster of trainers) assert.deepEqual(roster.map((entry) => entry.hrId), ["TM-1"], "and never the other role's");
    assert.equal(rosterReads(seen).length, 2, "thirty requests at once read each roster once, not thirty times");

    await loadProductManagerRoster();
    assert.equal(rosterReads(seen).length, 3, "a finished read is not kept here: the five-minute copy alone decides how old the roster may be");
  });
}

/**
 * The login check of a test account, against the real `resolveSessionState`. What the DATABASE answers is
 * pinned in tests/auth-session-bundle.test.ts (the key is the mirrored employee); this is what the app
 * does with that answer: no second read, and not one check fewer.
 */
async function testAccountLoginChecks() {
  const live = () => new Date(Date.now() + 3_600_000).toISOString();
  const account = (over: Row = {}): Row => ({
    hr_id: null, is_active: true, is_test_persona: true, login_id: "TEST-dm", role: "District Manager", session_version: 1, test_persona_of_hr_id: "DM-1", ...over,
  });
  const check = async (sessionId: string, over: { account?: Row; allowRecentCopy?: boolean; callFails?: boolean; employee?: Row | null; failed?: boolean; key?: string | null; onRecord?: Row } = {}) => {
    let answer: string | null = null;
    const seen = await withPostgrestStandIn({
      rpc: {
        phx_auth_session_bundle: () => over.callFails ? { body: { message: "upstream request timeout" }, status: 504 } : ({
          app_session: {
            absolute_expires_at: live(), created_at: new Date().toISOString(), hr_id: null, id: sessionId, idle_expires_at: live(), last_seen_at: new Date().toISOString(),
            login_id: "TEST-dm", revoked_at: null, revoked_reason: null, role: "District Manager", session_version: 1,
          },
          auth_user: over.account ?? account(),
          employee: over.employee === undefined ? { employment_status: "active", last_working_date: null } : over.employee,
          employee_key: over.key === undefined ? "DM-1" : over.key,
          employee_lookup_failed: over.failed ?? false,
        }),
      },
      tables: { app_error_events: [], audit_logs: [], employees: [{ ...person("DM-1", null, "District Manager"), ...over.onRecord }] },
    }, async () => {
      const token = createSessionToken({ hrId: null, loginId: "TEST-dm", maxAgeSeconds: 600, role: "District Manager", sessionId, sessionVersion: 1 });
      try {
        const state = await resolveSessionState(token, { allowRecentCopy: over.allowRecentCopy ?? false });
        answer = state ? String(state.access.hrId).toUpperCase() : "refused";
      } catch {
        answer = "try again";
      }
    }, { env: { PHOENIX_AUTH_SECRET: "fewer-employees-reads-test-only-secret" } });
    return [answer, seen.filter((entry) => entry.kind === "read" && entry.table === "employees").length];
  };
  assert.deepEqual(await check("persona-1"), ["DM-1", 0], "the employee she mirrors came with the login call, so nothing is read again");
  assert.deepEqual(await check("persona-2", { employee: { employment_status: "resigned", last_working_date: "2026-01-01" } }), ["refused", 0], "a test account still stops the day that person leaves");
  assert.deepEqual(await check("persona-3", { employee: null, failed: true }), ["try again", 0], "an employee who could not be read never lets the test account in");
  assert.deepEqual(await check("persona-4", { employee: null, key: null }), ["DM-1", 1], "a database that did not read the mirrored person is never trusted: she is read here");
  assert.deepEqual(await check("persona-5", { key: "DM-9" }), ["DM-1", 1], "nor is an answer about somebody else");
  assert.deepEqual(await check("persona-6", { account: account({ hr_id: "DM-1" }) }), ["refused", 0], "a test account with an HR id of its own is still refused");
  assert.deepEqual(await check("persona-7", { account: account({ test_persona_of_hr_id: null }), employee: null, key: null }), ["refused", 0], "and one that mirrors nobody");

  // The login call is down: the answer accepted a moment ago may stand in for it, but not for the mirrored person.
  assert.deepEqual(await check("persona-8", { allowRecentCopy: true }), ["DM-1", 0], "accepted live, and remembered");
  assert.deepEqual(await check("persona-8", { allowRecentCopy: true, callFails: true }), ["DM-1", 1], "on the remembered answer she is still asked for live");
  assert.deepEqual(await check("persona-8", { allowRecentCopy: true, callFails: true, onRecord: { employment_status: "resigned", last_working_date: "2026-01-01" } }), ["refused", 1], "so a test account stops at once when that person leaves, outage or not");
}

export async function runFewerEmployeesReadsTests() {
  await photoChecks();
  await rosterChecks();
  await testAccountLoginChecks();
}
