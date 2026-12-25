import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AegisStaffRow } from "../src/lib/employees/aegis-staff-feed.ts";
import { handleScimRequest, SCIM_PAGE_MAX } from "../src/lib/employees/scim.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE STAFF LIST IN SCIM 2.0 (25 Dec 2026, item 214 of the free integrations). What it pins:
 *   - the door: unset, missing and wrong tokens answer 401 and never reach the read, and every call is metered first;
 *   - who is in is the AEGIS feed's rule: leavers of the last 12 months are not active, older ones and vacancies are out;
 *   - nothing past the named fields leaves, and a filter Phoenix does not understand is refused, never answered with
 *     everybody;
 *   - it is read only.
 */

const TOKEN = "scim-read-test-token-0123456789";
const NOW = new Date("2026-12-14T08:00:00.000Z");
const ENTERPRISE = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";

const person = (over: Partial<AegisStaffRow> & { hr_id: string }): AegisStaffRow => ({
  department_id: 7,
  departments: { name: "Sales" },
  employment_status: "active",
  full_name: `Person ${over.hr_id}`,
  hire_date: "2025-03-01",
  job_title: "Medical Representative",
  organogram_visible: true,
  payroll_eligible: true,
  work_email: `${over.hr_id.toLowerCase()}@example.com`,
  ...over,
});

const ROWS: AegisStaffRow[] = [
  person({ full_name: "Mona Adel", hr_id: "B-21", manager_hr_id: "dm-7" }),
  person({ hr_id: "DM-7", job_title: "District Manager" }),
  person({ hr_id: "HO-3", work_email: null }),
  person({ employment_status: "resigned", hr_id: "C-90", last_working_date: "2026-10-15", organogram_visible: false }),
  person({ employment_status: "resigned", hr_id: "C-93", last_working_date: "2025-11-10" }),
  person({ full_name: "Vacancy", hr_id: "VAC-1", job_title: "Vacancy" }),
];

type List = { Resources: Array<Record<string, unknown> & { active: boolean; id: string; userName: string }>; itemsPerPage: number; startIndex: number; totalResults: number };

export async function runScimStaffListTests() {
  let reads = 0;
  let meters = 0;
  const deps = {
    loadRows: async () => {
      reads += 1;
      return ROWS;
    },
    meter: async () => {
      meters += 1;
    },
    now: () => NOW,
    token: TOKEN as string | undefined,
  };
  const ask = (address: string, authorization: string | null = `Bearer ${TOKEN}`, over: Partial<typeof deps> = {}) => {
    const url = new URL(`https://phoenix.test/api/scim/v2/${address}`);
    const path = url.pathname.replace("/api/scim/v2/", "").split("/").map(decodeURIComponent);
    return handleScimRequest(new Request(url, { headers: authorization ? { authorization } : {} }), path, { ...deps, ...over });
  };
  const listOf = async (address: string) => (await (await ask(address)).json()) as List;

  // ── The door ──
  for (const [label, authorization, token] of [
    ["no bearer", null, TOKEN],
    ["a wrong bearer", "Bearer nothing-like-it", TOKEN],
    ["the token as Basic", `Basic ${TOKEN}`, TOKEN],
    ["the token unset", `Bearer ${TOKEN}`, undefined],
    ["the token blank", "Bearer ", "  "],
  ] as const) {
    for (const address of ["Users", "ServiceProviderConfig"]) assert.equal((await ask(address, authorization, { token })).status, 401, `${label}: ${address}`);
  }
  assert.equal(reads, 0, "no refused call reaches the read");
  assert.equal(meters, 10, "every call is metered before the token is compared");
  const { ApiRateLimitError } = await import("../src/lib/security/api-rate-limit.ts");
  const spent = await ask("Users", undefined, {
    meter: async () => {
      throw new ApiRateLimitError(60);
    },
  });
  assert.equal(spent.status, 429);
  assert.equal(reads, 0, "a spent limit never reads");

  // ── Who is in, and what leaves ──
  const answered = await ask("Users");
  assert.equal(answered.headers.get("content-type"), "application/scim+json; charset=utf-8");
  assert.equal(answered.headers.get("cache-control"), "no-store, max-age=0");
  const all = (await answered.json()) as List;
  assert.deepEqual(all.Resources.map((user) => [user.id, user.active]), [["B-21", true], ["C-90", false], ["DM-7", true], ["HO-3", true]]);
  assert.deepEqual([all.totalResults, all.startIndex, all.itemsPerPage], [4, 1, 4]);
  const mona = (await (await ask("Users/b-21")).json()) as Record<string, unknown>;
  assert.deepEqual(Object.keys(mona).sort(), ["active", "displayName", "emails", "externalId", "id", "meta", "name", "schemas", "title", ENTERPRISE, "userName"].sort());
  assert.deepEqual(mona[ENTERPRISE], {
    department: "Sales",
    employeeNumber: "B-21",
    manager: { $ref: "https://phoenix-hr.satopharma.com/api/scim/v2/Users/DM-7", value: "DM-7" },
  });
  const noEmail = all.Resources.find((user) => user.id === "HO-3");
  assert.equal(noEmail?.userName, "HO-3", "somebody with no work email is known by their HR id");
  assert.ok(noEmail && !("emails" in noEmail), "and no empty address is sent");
  assert.equal((await ask("Users/C-93")).status, 404, "a leaver of more than 12 months ago is not there");
  assert.equal((await ask("Users/VAC-1")).status, 404, "nor is a vacancy");

  // ── One page, one person ──
  const second = await listOf("Users?startIndex=2&count=2");
  assert.deepEqual([second.Resources.map((user) => user.id), second.totalResults, second.startIndex], [["C-90", "DM-7"], 4, 2]);
  assert.deepEqual([(await listOf("Users?count=0")).Resources.length, (await listOf("Users?count=0")).totalResults], [0, 4]);
  assert.equal((await listOf(`Users?count=${SCIM_PAGE_MAX * 10}&startIndex=-3`)).startIndex, 1);
  assert.equal((await ask("Users?count=ten")).status, 400);
  const found = async (filter: string) => (await listOf(`Users?filter=${encodeURIComponent(filter)}`)).Resources.map((user) => user.id);
  assert.deepEqual(await found('userName eq "B-21@Example.com"'), ["B-21"]);
  assert.deepEqual(await found('externalId eq "b-21"'), ["B-21"]);
  assert.deepEqual(await found('emails[type eq "work"].value eq "dm-7@example.com"'), ["DM-7"]);
  assert.deepEqual(await found(`${ENTERPRISE}:employeeNumber eq "HO-3"`), ["HO-3"]);
  assert.deepEqual(await found("active eq false"), ["C-90"]);
  assert.deepEqual(await found('userName eq "nobody@example.com"'), []);
  for (const filter of ['title eq "Medical Representative"', 'userName co "a"', 'userName eq "a" or active eq true', "active eq maybe", "userName"]) {
    const refused = await ask(`Users?filter=${encodeURIComponent(filter)}`);
    assert.equal(refused.status, 400, `${filter} is refused, never answered with everybody`);
    assert.equal(((await refused.json()) as { scimType: string }).scimType, "invalidFilter");
  }

  // ── What the door says of itself ──
  const about = (await (await ask("ServiceProviderConfig")).json()) as { bulk: { supported: boolean }; patch: { supported: boolean } };
  assert.deepEqual([about.patch.supported, about.bulk.supported], [false, false]);
  assert.equal((await listOf("ResourceTypes")).totalResults, 1);
  assert.equal((await listOf("Schemas")).totalResults, 2);
  assert.equal((await ask(`Schemas/${ENTERPRISE}`)).status, 200);
  for (const address of ["Groups", "Users/B-21/salary", "Schemas/other"]) assert.equal((await ask(address)).status, 404, address);
  const broken = await ask("Users", undefined, {
    loadRows: async () => {
      throw new Error("column employees.salary does not exist");
    },
  });
  assert.equal(broken.status, 500);
  assert.ok(!(await broken.text()).includes("salary"), "a failed read says nothing of its cause");

  // ── Read only, on its own token ──
  const route = stripComments(readFileSync("app/api/scim/v2/[...path]/route.ts", "utf8"));
  assert.deepEqual([...route.matchAll(/export (?:async )?function (\w+)/g)].map((match) => match[1]), ["GET"]);
  assert.match(route, /process\.env\.SCIM_READ_TOKEN/);
  assert.ok(!route.includes("AEGIS"), "one system's token never opens the other's door");
}
