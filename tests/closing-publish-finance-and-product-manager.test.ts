import assert from "node:assert/strict";
import { fakeSupabaseClient } from "./fixtures/fake-supabase-table.ts";
import { resolveClosingPublishRecipients } from "../src/lib/sales/closing-publish-recipients.ts";
import { resolveTargetLineCode } from "../src/lib/sales/monthly-targets.ts";

/**
 * THE CLOSING-PUBLISHED NOTICE REACHES THE FINANCE MANAGER AND THE LINE'S PRODUCT MANAGER BY TITLE.
 *
 * Owner, 2026-12-04, before publishing November Anti Infective: "make sure all anti infective district
 * managers, national sales manager and product managers are informed when I publish the closing", then
 * naming Khaled Bedair, Dr Anwar Gaweesh, Ahmed El Maraghy, Hossam Reda and himself. Two of the people he
 * meant were not on the notice:
 *
 *  1. AHMED EL MARAGHY, the Finance Manager. He is NAMED on the Cc (NAMED_CC_HR_IDS), not added to
 *     FIXED_CC_ROLES: that list is pinned to roles whose email link opens a closing page, and his does not.
 *  2. ANTI INFECTIVE'S SENIOR PRODUCT MANAGER signs in with the role "Employee", so a lookup by the
 *     Product/Group Product Manager ROLE alone never found her. The line's product manager is now also
 *     any active login on the line whose employee job title says "product manager" — the whole phrase,
 *     so a "Production Manager" on the line is never Cc'd.
 *
 * Driven through the real resolver against an in-memory client: the suite runs with production
 * credentials, so the resolver is never pointed at a real database from here.
 */

const LINE = "Anti Infective";

function employee(hrId: string, name: string, jobTitle: string, status = "active") {
  return {
    hr_id: hrId,
    full_name: name,
    nickname: null,
    work_email: `${hrId.toLowerCase()}@example.test`,
    employment_status: status,
    job_title: jobTitle,
  };
}

function login(hrId: string, role: string, line: string | null, isActive = true) {
  return { hr_id: hrId, role, line, is_active: isActive };
}

export async function runClosingPublishFinanceAndProductManagerTests() {
  const lineCode = resolveTargetLineCode(LINE);
  assert.ok(lineCode, "Anti Infective must resolve to an organogram line code");

  const client = fakeSupabaseClient({
    au_v_org_tree: [
      { seat_tier: "NSM", line_code: lineCode, occupant_hr_id: "T-NSM" },
      { seat_tier: "DM", line_code: lineCode, occupant_hr_id: "T-DM" },
      { seat_tier: "REP", line_code: lineCode, occupant_hr_id: "T-REP" },
      { seat_tier: "REP", line_code: "pedia", occupant_hr_id: "T-PEDIA-REP" },
    ],
    app_auth_users: [
      login("T-CEO", "CEO", null),
      login("T-MM", "Marketing Manager", null),
      login("T-SFE", "SFE Manager", null),
      login("B-185", "Finance Manager", "Office"),
      login("T-DM", "District Manager", LINE),
      login("T-REP", "Medical Rep", LINE),
      // The case the owner hit: a product manager by TITLE whose login role is "Employee".
      login("T-SPM", "Employee", LINE),
      // A product manager by ROLE, the line spelled in another case — still found.
      login("T-GPM", "Group Product Manager", "anti infective"),
      // Never Cc'd: a title that only starts the same, another line's PM, and a closed login.
      login("T-PROD", "Employee", LINE),
      login("T-PEDIA-PM", "Employee", "Pedia"),
      login("T-GONE-PM", "Employee", LINE, false),
    ],
    employees: [
      employee("T-NSM", "National Manager", "National Sales Manager"),
      employee("T-DM", "District Manager", "District Manager"),
      employee("T-REP", "Medical Rep", "Medical Representative"),
      employee("T-PEDIA-REP", "Pedia Rep", "Medical Representative"),
      employee("T-CEO", "Chief Executive", "CEO"),
      employee("T-MM", "Marketing Head", "Marketing Manager"),
      employee("T-SFE", "SFE Head", "SFE Manager"),
      employee("B-155", "Ahmed Sharaf", "Product Manager"),
      employee("B-185", "Finance Head", "Finance and Admin Manager"),
      employee("B-10", "Owner", "HR Manager"),
      employee("T-SPM", "Senior Product Lead", "Senior Product Manager"),
      employee("T-GPM", "Group Product Lead", "Group Product Manager"),
      employee("T-PROD", "Production Lead", "Production Manager"),
      employee("T-PEDIA-PM", "Pedia Product Lead", "Product Manager"),
      employee("T-GONE-PM", "Former Product Lead", "Product Manager"),
    ],
  });

  const result = await resolveClosingPublishRecipients(
    LINE,
    client as unknown as Parameters<typeof resolveClosingPublishRecipients>[1],
  );
  const cc = result.cc.map((person) => person.hrId);
  const team = result.team.map((person) => person.hrId);
  const to = result.to.map((person) => person.hrId);

  assert.deepEqual(result.warnings, [], "a clean line resolves with no warnings");

  // ── 1. The Finance Manager is on the Cc, once, by name ─────────────────────────────────────────
  assert.ok(cc.includes("B-185"), "the Finance Manager (Ahmed El Maraghy) is Cc'd on every line's publish");
  assert.equal(cc.filter((hrId) => hrId === "B-185").length, 1, "and only once");
  assert.ok(cc.includes("B-155"), "Ahmed Sharaf stays a named Cc");

  // ── 2. The line's product manager by title reaches the Cc AND the in-app/Telegram team ─────────
  assert.ok(cc.includes("T-SPM"), 'a "Senior Product Manager" on the line who signs in as "Employee" is Cc\'d');
  assert.ok(team.includes("T-SPM"), "and told in the app and on Telegram");
  assert.ok(cc.includes("T-GPM"), "a Group Product Manager by role is still Cc'd, whatever the line's casing");
  assert.ok(team.includes("T-GPM"), "and told in the app and on Telegram");

  // ── 3. Nobody else rides in on the title match ──────────────────────────────────────────────────
  for (const [hrId, why] of [
    ["T-PROD", 'a "Production Manager" is not a product manager'],
    ["T-PEDIA-PM", "another line's product manager is not told about this line"],
    ["T-GONE-PM", "a closed login is not told"],
  ] as const) {
    assert.ok(!cc.includes(hrId), `${why} (Cc)`);
    assert.ok(!team.includes(hrId), `${why} (team)`);
  }

  // ── 4. The rest of the notice is exactly as before ──────────────────────────────────────────────
  assert.deepEqual(to, ["T-DM", "T-REP"], "To is the line below its NSM — a product manager is Cc'd, never To");
  for (const hrId of ["T-CEO", "T-MM", "T-SFE", "T-NSM"]) {
    assert.ok(cc.includes(hrId), `${hrId} stays on the Cc`);
  }
  assert.deepEqual(result.bcc.map((person) => person.hrId), ["B-10"], "the owner stays the one Bcc");
}
