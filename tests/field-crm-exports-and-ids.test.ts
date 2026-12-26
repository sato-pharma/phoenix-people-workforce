import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";
import { NextRequest } from "next/server";

import { GET as activityExport } from "../app/api/admin/activity/export/route.ts";
import { POST as customerImport } from "../app/api/admin/crm/customer-mapping/import/route.ts";
import { GET as customerTemplate } from "../app/api/admin/crm/customer-mapping/template/route.ts";
import { GET as adminMasterExport } from "../app/api/admin/crm/master-export/route.ts";
import { POST as regionImport } from "../app/api/admin/crm/region-mapping/import/route.ts";
import { GET as regionTemplate } from "../app/api/admin/crm/region-mapping/template/route.ts";
import { POST as resolveCustomer } from "../app/api/admin/crm/resolve-customer/route.ts";
import { POST as resolveRegion } from "../app/api/admin/crm/resolve-region/route.ts";
import { GET as fieldActivityPdf } from "../app/api/admin/field-activity/pdf/route.ts";
import { POST as resolveIdentity } from "../app/api/admin/visits-report/resolve-identity/route.ts";
import { GET as portalMasterExport } from "../app/api/employee-portals/crm/master-export/route.ts";
import { GET as calendarExport } from "../app/api/weekly-plans/calendar/export/route.ts";
import { downloadRefusalMessage } from "../src/lib/http/download-refusal.ts";
import { readUncountedFlaggedSaves } from "../src/lib/rep-ranks/server/compute.ts";
import { stripComments } from "./support/comment-strip.ts";
import {
  DEV_AUTH_ENV,
  devAuthRequest,
  RATE_LIMIT_ALLOWS,
  rpcCalls,
  withPostgrestStandIn,
  writesTo,
  writtenRow,
  type StandIn,
} from "./support/postgrest-stand-in.ts";

// The review of pull request 1474 (23 Dec 2026). Each case runs the REAL route handler, signed in through
// the dev headers, against the shared in-memory database: what is asserted is the answer and what was written.

const ADMIN = { hrId: "B-10", role: "Super Admin" };

function getRequest(path: string, who: { role: string; hrId: string }): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: { host: "localhost:3000", "x-phoenix-hr-id": who.hrId, "x-phoenix-role": who.role },
  });
}

const EXPORTS: Array<{ name: string; path: string; scope: string; who: { role: string; hrId: string }; run: (request: NextRequest) => Promise<Response> }> = [
  { name: "admin CRM Master", path: "/api/admin/crm/master-export", run: adminMasterExport, scope: "export:admin:crm-master", who: ADMIN },
  { name: "portal CRM Master", path: "/api/employee-portals/crm/master-export", run: portalMasterExport, scope: "export:portal:crm-master", who: { hrId: "B-500", role: "Medical Rep" } },
  { name: "Planning Calendar", path: "/api/weekly-plans/calendar/export", run: calendarExport, scope: "export:weekly-plans:calendar", who: ADMIN },
  { name: "Field Activity PDF", path: "/api/admin/field-activity/pdf", run: fieldActivityPdf, scope: "export:admin:field-activity-pdf", who: ADMIN },
];

async function exportLimitTests() {
  for (const item of EXPORTS) {
    await withPostgrestStandIn(
      { rpc: { api_rate_limit_consume: () => [{ allowed: false, retry_after_seconds: 30 }] }, tables: {} },
      async (seen) => {
        const response = await item.run(getRequest(item.path, item.who));
        assert.equal(response.status, 429, `${item.name}: refused`);
        assert.equal(response.headers.get("Retry-After"), "30", `${item.name}: and says when to come back`);
        const [asked] = rpcCalls(seen, "api_rate_limit_consume");
        const args = asked.body as { p_bucket_key: string; p_limit: number; p_window_ms: number };
        assert.ok(args.p_bucket_key.startsWith(`${item.scope}:`), `${item.name}: its own limit, ${args.p_bucket_key}`);
        assert.deepEqual([args.p_limit, args.p_window_ms], [10, 60_000], `${item.name}: ten a minute`);
        assert.equal(writesTo(seen, "audit_logs").length, 0, `${item.name}: refused before the audit row`);
        // What the screen prints from this very answer: the sentence, never the code.
        assert.equal(await downloadRefusalMessage(response, "fallback"), "Too many requests. Please try again shortly.", item.name);
      },
      { env: DEV_AUTH_ENV },
    );
  }

  // The limit itself cannot be read: refused, in words, and logged once.
  for (const item of EXPORTS.slice(0, 2)) {
    const lines: string[] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      await withPostgrestStandIn(
        { rpc: { api_rate_limit_consume: () => ({ body: { code: "57P03", message: "the database system is starting up" }, status: 500 }) }, tables: {} },
        async () => {
          const response = await item.run(getRequest(item.path, item.who));
          assert.equal(response.status, 500, item.name);
          assert.equal(
            await downloadRefusalMessage(response, "fallback"),
            "The CRM export could not be prepared. Try again shortly.",
            `${item.name}: a sentence, never the database's own text`,
          );
        },
        { env: DEV_AUTH_ENV },
      );
    } finally {
      console.error = realError;
    }
    // Our own log lines only: off production the error monitor adds its note that nothing was stored.
    const logged = lines.filter((line) => line.startsWith('{"severity":"ERROR"'));
    assert.equal(logged.length, 1, `${item.name}: one failure is one log line, got ${logged.length}`);
  }

  // The portal's scope read is inside the same net: its failure answers a message too.
  const down = { body: { code: "57P03", message: "the database system is starting up" }, status: 500 };
  const standIn: StandIn = {
    failReads: { au_v_employee_directory: down, employees: down },
    rpc: RATE_LIMIT_ALLOWS,
    tables: {},
    unknownRpc: () => down,
  };
  const realError = console.error;
  console.error = () => undefined;
  try {
    await withPostgrestStandIn(
      standIn,
      async () => {
        const response = await portalMasterExport(getRequest(EXPORTS[1].path, EXPORTS[1].who));
        assert.equal(response.status, 500, "the scope could not be read");
        // The employee list wraps its database error in a plain Error, so its text reads like one of ours.
        assert.equal(await downloadRefusalMessage(response, "fallback"), "The CRM export could not be prepared. Try again shortly.");
      },
      { env: DEV_AUTH_ENV },
    );
  } finally {
    console.error = realError;
  }
}

async function downloadMessageTests() {
  const answer = (body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 500 });
  assert.equal(await downloadRefusalMessage(answer({ error: "rate_limited", message: "Too many." }), "f"), "Too many.", "the sentence first");
  assert.equal(await downloadRefusalMessage(answer({ error: "Forbidden" }), "f"), "Forbidden", "then the error");
  assert.equal(await downloadRefusalMessage(answer({ error: " ", message: 5 }), "f"), "f", "never an empty line");
  assert.equal(await downloadRefusalMessage(answer("<html>"), "f"), "f", "nor a page that is not JSON");

  const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
  const table = source("src/components/crm/crm-master-table.tsx");
  assert.ok(table.includes("downloadRefusalMessage(response,"), "the CRM Master table prints it");
  const calendar = source("src/components/employee-portal/planning-calendar.tsx");
  assert.ok(calendar.includes("downloadRefusalMessage(response,"), "and so does the Planning Calendar");
  assert.ok(!/href=\{?[`"][^`"]*calendar\/export/.test(calendar), "whose export is never a link that could replace the page");
}

async function mappingUpload(headers: string[], row: unknown[], path: string): Promise<Request> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Mapping");
  sheet.addRow(headers);
  sheet.addRow(row);
  const form = new FormData();
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  form.append("file", new File([(await workbook.xlsx.writeBuffer()) as unknown as BlobPart], "mapping.xlsx", { type }));
  return new Request(`http://localhost:3000${path}`, {
    body: form,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "x-phoenix-hr-id": ADMIN.hrId, "x-phoenix-role": ADMIN.role },
    method: "POST",
  });
}

async function storedIdTests() {
  const writes: Array<[string, () => Promise<Response>]> = [
    ["customer mapping", async () => resolveCustomer(devAuthRequest("POST", "/api/admin/crm/resolve-customer", ADMIN, { action: "pending", crmContactId: 7 }))],
    ["region mapping", async () => resolveRegion(devAuthRequest("POST", "/api/admin/crm/resolve-region", ADMIN, { action: "pending", crmRegionId: 7 }))],
    ["identity mapping", async () => resolveIdentity(devAuthRequest("POST", "/api/admin/visits-report/resolve-identity", ADMIN, { action: "pending", crmId: 7 }))],
    ["customer upload", async () => customerImport(await mappingUpload(["CRM contactID", "Brick ID", "Status"], [7, "", "Ignored"], "/api/admin/crm/customer-mapping/import"))],
    ["region upload", async () => regionImport(await mappingUpload(["CRM regionID", "Brick ID", "Status"], [7, "", "Ignored"], "/api/admin/crm/region-mapping/import"))],
  ];
  for (const [name, run] of writes) {
    await withPostgrestStandIn(
      { rpc: RATE_LIMIT_ALLOWS, tables: {} },
      async (seen) => {
        const response = await run();
        assert.equal(response.status, 200, `${name}: ${await response.clone().text()}`);
        const saved = seen
          .filter((entry) => entry.kind === "write")
          .map(writtenRow)
          .filter((row) => "resolved_by_hr_id" in row);
        assert.equal(saved.length, 1, `${name}: one mapping saved`);
        assert.equal(saved[0].resolved_by_hr_id, "B-10", `${name}: the id as it is written, never the session's lower-case key`);
      },
      { env: DEV_AUTH_ENV },
    );
  }
}

/** 00:30 in Cairo on 24 December, while the server's own day is still the 23rd. */
async function atHalfPastMidnight(body: () => Promise<void>) {
  const RealDate = globalThis.Date;
  const now = RealDate.UTC(2026, 11, 23, 22, 30);
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length === 0 ? [now] : args) as [number]));
    }
    static now() {
      return now;
    }
  } as DateConstructor;
  try {
    await body();
  } finally {
    globalThis.Date = RealDate;
  }
}

async function cairoFileNameTests() {
  const files: Array<[string, string, (request: NextRequest) => Promise<Response>]> = [
    ["customer template", "/api/admin/crm/customer-mapping/template", customerTemplate],
    ["region template", "/api/admin/crm/region-mapping/template", regionTemplate],
    ["activity export", "/api/admin/activity/export", activityExport],
  ];
  for (const [name, path, run] of files) {
    await withPostgrestStandIn(
      { rpc: RATE_LIMIT_ALLOWS, tables: {}, unknownRpc: () => ({ body: [], status: 200 }) },
      async () => {
        await atHalfPastMidnight(async () => {
          const response = await run(getRequest(path, ADMIN));
          assert.equal(response.status, 200, `${name}: ${response.status === 200 ? "" : await response.text()}`);
          assert.match(response.headers.get("Content-Disposition") ?? "", /2026-12-24\.xlsx/, `${name}: named for the Cairo day`);
        });
      },
      { env: DEV_AUTH_ENV },
    );
  }
}

async function uncountedVisitTests() {
  const visit = (id: string, more: Record<string, unknown> = {}) => ({
    archived_at: null, capture_source: "rep", id, imported_from_ireports360_at: null, is_test: false,
    list_type: "PM", rep_hr_id: "AI-0029", visit_date: "2026-11-02", ...more,
  });
  await withPostgrestStandIn(
    {
      tables: {
        // `moved` is countable on a seat this run did not read; `held` is in no figure at all; `ruled` is one the owner
        // ruled out of the Ranks (26 Dec 2026), which counts nowhere either, so its flag must not vanish with it.
        phoenix_crm_countable_visits: [{ id: "moved", left_out_of_ranks: false }, { id: "read", left_out_of_ranks: false }, { id: "ruled", left_out_of_ranks: true }],
        phoenix_crm_visits: [visit("held"), visit("moved"), visit("read"), visit("ruled", { visit_date: "2026-11-03" }), visit("typed", { capture_source: "admin" })],
      },
    },
    async () => {
      const flags = new Map<string, string[]>(["held", "moved", "read", "ruled", "typed"].map((id) => [id, ["coordinate_replay"]]));
      const cases = await readUncountedFlaggedSaves(flags, new Set(["read"]));
      assert.deepEqual(
        cases,
        [{ day: "2026-11-02", flags: ["coordinate_replay"], kind: "visit", repKey: "ai0029" }, { day: "2026-11-03", flags: ["coordinate_replay"], kind: "visit", repKey: "ai0029" }],
        "only the visits no figure counts; one that counts on another seat is not called uncounted",
      );
    },
  );
}

export async function runFieldCrmExportsAndIdsTests() {
  await downloadMessageTests();
  await exportLimitTests();
  await storedIdTests();
  await cairoFileNameTests();
  await uncountedVisitTests();
}
