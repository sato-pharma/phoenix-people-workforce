import assert from "node:assert/strict";
import { handleAegisStaffRequest, projectAegisStaff, type AegisStaffSourceRow } from "../src/lib/employees/aegis-staff-feed.ts";

const TOKEN = "fixture-token-not-a-real-secret-0123456789";
const req = (authorization?: string) => new Request("https://phoenix.test/api/integrations/aegis/staff", { headers: authorization ? { authorization } : {} });
const fixture: AegisStaffSourceRow = {
  hr_id: "TEST-1", full_name: "Fixture Employee", work_email: "fixture@example.test",
  job_title: "Reviewer", employment_status: "active", manager_hr_id: null,
  hire_date: "2026-01-01", last_working_date: null, resignation_date: null,
  departments: { name: "Quality" }
};
export async function runAegisStaffFeedTests() {
  let reads = 0, meters = 0;
  const deps = { token: TOKEN, meter: async () => { meters++; }, loadRows: async () => { reads++; return [fixture]; } };
  for (const authorization of [undefined, "Basic " + TOKEN, "Bearer wrong-token"]) {
    const res = await handleAegisStaffRequest(req(authorization), deps);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  assert.equal((await handleAegisStaffRequest(req("Bearer " + TOKEN), { ...deps, token: undefined })).status, 503);
  assert.equal(reads, 0);
  assert.equal(meters, 0);
  const res = await handleAegisStaffRequest(req("Bearer " + TOKEN), deps);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.count, 1);
  assert.equal(body.schemaVersion, 1);
  assert.deepEqual(Object.keys(body.staff[0]).sort(), ["hrId","name","workEmail","jobTitle","department","managerHrId","status","joiningDate","leavingDate"].sort());
  assert.equal(body.staff[0].name, "Fixture Employee");
  assert.equal(reads, 1);
  assert.equal(meters, 1);
  const leaver = { ...fixture, hr_id: "TEST-2", employment_status: "resigned", last_working_date: "2026-11-30" };
  const projected = projectAegisStaff([fixture, leaver, { ...fixture, hr_id: "TEST-V", job_title: "Vacancy" }]);
  assert.equal(projected.length, 2);
  assert.equal(projected[1].leavingDate, "2026-11-30");
  assert.throws(() => projectAegisStaff([fixture, { ...fixture, hr_id: "test-1" }]), /duplicate/);
  assert.throws(() => projectAegisStaff([]), /Empty/);
  const failed = await handleAegisStaffRequest(req("Bearer " + TOKEN), { ...deps, loadRows: async () => { throw Error("secret fixture@example.test"); } });
  assert.equal(failed.status, 500);
  assert.equal((await failed.json()).error, "staff_feed_unavailable");
}
