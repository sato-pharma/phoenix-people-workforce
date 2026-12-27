import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  AEGIS_STAFF_MEMBER_FIELDS,
  aegisLeaverCutoff,
  aegisStaffMembers,
  aegisTokenMatches,
  handleAegisStaffFeedRequest,
  type AegisStaffMember,
  type AegisStaffRow,
} from "../src/lib/employees/aegis-staff-feed.ts";
import { stripComments } from "./support/comment-strip.ts";

// AEGIS, Sato Pharma's separate quality system, pulls GET /api/integrations/aegis/staff each night to
// learn joiners, movers and leavers (EDA found HR did not tell pharmacovigilance of staff changes).
// What this suite pins:
//
//  - the door: unset token, no bearer and a wrong bearer each answer a bare 401 and never reach the
//    read; the right one answers 200. Every call is metered BEFORE the token is compared, and a spent
//    limit answers 429 without ever reading;
//  - the payload carries exactly the nine fields, and nothing from the row beyond them;
//  - who is in: every active employee, a leaver whose exit day is within the last 12 months, a person
//    serving notice as still active; a leaver older than 12 months, an undated departure, a declined
//    offer and a vacancy row are left out;
//  - mixed-case HR ids: a manager_hr_id typed in another case prints as the manager's own HR id;
//  - a failed read is a 500 that echoes nothing of the cause.

const TOKEN = "aegis-staff-feed-test-token-0123456789";
// 14 Dec 2026, 10:00 Cairo.
const NOW = new Date("2026-12-14T08:00:00.000Z");
const TODAY = "2026-12-14";

function request(authorization?: string) {
  return new Request("https://phoenix.test/api/integrations/aegis/staff", {
    headers: authorization ? { authorization } : {},
  });
}

function row(over: Partial<AegisStaffRow> & { hr_id: string }): AegisStaffRow {
  return {
    full_name: `Person ${over.hr_id}`,
    work_email: `${over.hr_id.toLowerCase()}@satopharma.com`,
    job_title: "Medical Representative",
    employment_status: "active",
    payroll_eligible: true,
    organogram_visible: true,
    manager_hr_id: null,
    department_id: 7,
    position_id: null,
    line_id: 3,
    hire_date: "2025-03-01",
    resignation_date: null,
    last_working_date: null,
    departments: { name: "Sales" },
    lines: { name: "CNS" },
    ...over,
  };
}

const ROWS: AegisStaffRow[] = [
  // In: active, managed by "DM-7" typed in lower case.
  row({ hr_id: "B-21", full_name: "Mona Adel", manager_hr_id: "dm-7", hire_date: "2026-11-02T00:00:00+00:00" }),
  // In: the manager, stored as "DM-7"; department returned as a one-element array.
  row({ hr_id: "DM-7", full_name: "Karim Samy", job_title: "District Manager", departments: [{ name: "Sales" }] }),
  // In: on leave is active.
  row({ hr_id: "HO-3", full_name: "Hala Nabil", employment_status: "on_leave", department_id: 2, departments: { name: "Pharmacovigilance" } }),
  // In as left: resigned two months ago.
  row({
    hr_id: "C-90",
    full_name: "Recent Leaver",
    employment_status: "resigned",
    organogram_visible: false,
    resignation_date: "2026-10-01",
    last_working_date: "2026-10-15",
  }),
  // In as left: terminated exactly on the cut-off day.
  row({ hr_id: "C-91", full_name: "Edge Leaver", employment_status: "terminated", last_working_date: "2025-12-14" }),
  // In as ACTIVE: resignation submitted, last working day still ahead (notice period).
  row({ hr_id: "C-92", full_name: "Serving Notice", employment_status: "resigned", organogram_visible: false, last_working_date: "2026-12-31" }),
  // Out: left 13 months ago.
  row({ hr_id: "C-93", full_name: "Old Leaver", employment_status: "resigned", last_working_date: "2025-11-10" }),
  // Out: one day before the cut-off.
  row({ hr_id: "C-94", full_name: "Just Too Old", employment_status: "not_renewed", last_working_date: "2025-12-13" }),
  // Out: departed with no date at all.
  row({ hr_id: "C-95", full_name: "Undated Leaver", employment_status: "resigned" }),
  // Out: never started.
  row({ hr_id: "C-96", full_name: "Declined Offer", employment_status: "declined_offer", last_working_date: "2026-11-01" }),
  // Out: a vacancy row.
  row({ hr_id: "VAC-1", full_name: "Vacancy Alex East", job_title: "Vacancy" }),
  // Out: active but hidden from the directory.
  row({ hr_id: "C-97", full_name: "Hidden", organogram_visible: false }),
];

export async function runAegisStaffFeedTests() {
  let reads = 0;
  let meters = 0;
  const deps = {
    token: TOKEN,
    loadRows: async () => {
      reads += 1;
      return ROWS;
    },
    meter: async () => {
      meters += 1;
    },
    now: () => NOW,
  };

  // ── THE DOOR ─────────────────────────────────────────────────────────────────────────────────
  for (const [label, authorization, token] of [
    ["no bearer", undefined, TOKEN],
    ["a wrong bearer", "Bearer not-the-right-token-0123456789", TOKEN],
    ["a bearer of the right token plus one character", `Bearer ${TOKEN}x`, TOKEN],
    ["the token as a Basic credential", `Basic ${TOKEN}`, TOKEN],
    ["the token env unset", `Bearer ${TOKEN}`, undefined],
    ["the token env blank", `Bearer ${TOKEN}`, "   "],
  ] as const) {
    const answer = await handleAegisStaffFeedRequest(request(authorization), { ...deps, token });
    assert.equal(answer.status, 401, `${label} answers 401`);
    assert.equal(await answer.text(), "", `${label} carries no body detail`);
    assert.equal(answer.headers.get("cache-control"), "no-store, max-age=0");
  }
  assert.equal(reads, 0, "no refused call ever reaches the read");
  assert.equal(meters, 6, "every call is metered, before the token is compared");

  const ok = await handleAegisStaffFeedRequest(request(`Bearer ${TOKEN}`), deps);
  assert.equal(ok.status, 200, "the right token answers 200");
  assert.equal(reads, 1);
  assert.equal(ok.headers.get("cache-control"), "no-store, max-age=0");

  // A spent limit refuses before the token is even looked at.
  const { ApiRateLimitError } = await import("../src/lib/security/api-rate-limit.ts");
  const limited = await handleAegisStaffFeedRequest(request(`Bearer ${TOKEN}`), {
    ...deps,
    meter: async () => {
      throw new ApiRateLimitError(120);
    },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "120");
  assert.equal(reads, 1, "a refused limit never reads");

  // The comparison itself: SHA-256 against SHA-256, so length never short-circuits it.
  assert.equal(aegisTokenMatches(TOKEN, TOKEN), true);
  assert.equal(aegisTokenMatches(TOKEN, `  ${TOKEN}  `), true, "the configured value is trimmed");
  assert.equal(aegisTokenMatches("short", TOKEN), false);
  assert.equal(aegisTokenMatches("", TOKEN), false);
  assert.equal(aegisTokenMatches(TOKEN, undefined), false);

  // ── THE PAYLOAD ──────────────────────────────────────────────────────────────────────────────
  const body = (await ok.json()) as { generatedAt: string; employees: AegisStaffMember[] };
  assert.deepEqual(Object.keys(body).sort(), ["employees", "generatedAt"]);
  assert.equal(body.generatedAt, NOW.toISOString());
  for (const member of body.employees) {
    assert.deepEqual(Object.keys(member).sort(), [...AEGIS_STAFF_MEMBER_FIELDS].sort(), `${member.hrId} carries exactly the nine fields`);
  }
  assert.deepEqual(
    [...AEGIS_STAFF_MEMBER_FIELDS].sort(),
    ["department", "fullName", "hrId", "jobTitle", "joiningDate", "leavingDate", "managerHrId", "status", "workEmail"],
  );
  const raw = JSON.stringify(body);
  for (const forbidden of ["salary", "phone", "mobile", "national", "personal_email", "employment_status"]) {
    assert.ok(!raw.includes(forbidden), `the payload never carries ${forbidden}`);
  }

  const byId = new Map(body.employees.map((member) => [member.hrId, member]));
  assert.deepEqual(
    [...byId.keys()],
    ["B-21", "C-90", "C-91", "C-92", "DM-7", "HO-3"],
    "active staff, the two recent leavers and the person serving notice — nobody else, sorted",
  );

  assert.deepEqual(byId.get("B-21"), {
    hrId: "B-21",
    fullName: "Mona Adel",
    workEmail: "b-21@satopharma.com",
    jobTitle: "Medical Representative",
    department: "Sales",
    managerHrId: "DM-7",
    status: "active",
    joiningDate: "2026-11-02",
    leavingDate: null,
  });
  assert.equal(byId.get("B-21")?.managerHrId, "DM-7", "a lower-cased manager_hr_id prints as the manager's own HR id");
  assert.equal(byId.get("DM-7")?.department, "Sales", "an array embed reads too");
  assert.equal(byId.get("HO-3")?.department, "Pharmacovigilance");
  assert.equal(byId.get("HO-3")?.status, "active", "on leave is active");

  assert.equal(byId.get("C-90")?.status, "left");
  assert.equal(byId.get("C-90")?.leavingDate, "2026-10-15", "the later of the resignation and last working dates");
  assert.equal(byId.get("C-91")?.status, "left");
  assert.equal(byId.get("C-91")?.leavingDate, "2025-12-14", "the cut-off day itself is inside the window");
  assert.equal(byId.get("C-92")?.status, "active", "still at work until the last working day");
  assert.equal(byId.get("C-92")?.leavingDate, "2026-12-31", "and the leaving day is published ahead");

  for (const outside of ["C-93", "C-94", "C-95", "C-96", "VAC-1", "C-97"]) {
    assert.ok(!byId.has(outside), `${outside} is left out`);
  }

  // ── THE 12-MONTH WINDOW ──────────────────────────────────────────────────────────────────────
  assert.equal(aegisLeaverCutoff(TODAY), "2025-12-14");
  assert.equal(aegisLeaverCutoff("2028-02-29"), "2027-02-28", "29 February falls back to the 28th");
  assert.equal(aegisLeaverCutoff("2026-01-31"), "2025-01-31");
  // A leaver drops out the day after their anniversary.
  const oneLeaver = [row({ hr_id: "Z-1", employment_status: "resigned", last_working_date: "2025-12-14" })];
  assert.equal(aegisStaffMembers(oneLeaver, "2026-12-14").length, 1);
  assert.equal(aegisStaffMembers(oneLeaver, "2026-12-15").length, 0, "older than 12 months is left out");

  // The same person under two spellings of one HR id is published once.
  const twice = aegisStaffMembers([row({ hr_id: "AB-1" }), row({ hr_id: "ab-1" })], TODAY);
  assert.equal(twice.length, 1);

  // ── A FAILED READ ────────────────────────────────────────────────────────────────────────────
  const failed = await handleAegisStaffFeedRequest(request(`Bearer ${TOKEN}`), {
    ...deps,
    loadRows: async () => {
      throw new Error('relation "employees" does not exist: secret.person@satopharma.com');
    },
  });
  assert.equal(failed.status, 500);
  const failedText = await failed.text();
  assert.ok(!failedText.includes("@") && !failedText.includes("relation"), "a failure never echoes the cause");

  // ── THE SOURCE ───────────────────────────────────────────────────────────────────────────────
  const route = readFileSync(new URL("../app/api/integrations/aegis/staff/route.ts", import.meta.url), "utf8");
  assert.match(route, /handleAegisStaffFeedRequest\(request, \{ token: process\.env\.AEGIS_STAFF_FEED_TOKEN \}\)/);
  assert.doesNotMatch(stripComments(route), /\bCRON_SECRET\b/, "its own token, never the cron secret");
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/, "GET only");

  const lib = stripComments(readFileSync(new URL("../src/lib/employees/aegis-staff-feed.ts", import.meta.url), "utf8"));
  assert.doesNotMatch(lib, /String\(error\)/, "errors never leave as String(error)");
  assert.match(lib, /toApiError\(error, feed\.failed\)/);
  assert.match(lib, /failed: AEGIS_STAFF_FEED_FAILED,/);
  assert.match(lib, /timingSafeEqual\(sha256\(presented\), sha256\(expected\)\)/, "SHA-256 against SHA-256, in constant time");
  assert.doesNotMatch(lib, /\.eq\(\s*["']hr_id["']/, "never a plain .eq on an HR id");
  for (const column of ["salary", "national_id", "mobile_number", "personal_email", "bank"]) {
    assert.ok(!lib.includes(column), `the read never selects ${column}`);
  }

  const registry = readFileSync(new URL("../src/lib/security/access-registry.ts", import.meta.url), "utf8");
  assert.match(
    registry,
    /tokenApi\(\{ authMode: "machine-token", methods: \["GET"\], pattern: "\/api\/integrations\/aegis\/staff"/,
    "registered as a GET-only machine-token route",
  );
}
