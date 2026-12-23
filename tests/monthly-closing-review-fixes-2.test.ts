import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { jsonError } from "../app/api/employee-portals/territory-drilldown/_lib/route-utils.ts";
import { DELETE as unpublishRoute, POST as publishRoute } from "../app/api/sales/monthly-closing/publish/route.ts";
import { getMergedAreaNameAcross } from "../src/lib/sales/closing-area-merges.ts";
import { resolveSyncablePeriods, splitPublishedPeriods } from "../src/lib/sales/territory/scheduled-sync.ts";
import { TerritoryAccessError } from "../src/lib/sales/territory/service.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, devAuthRequest, RATE_LIMIT_ALLOWS, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The other six findings of the Monthly Closing, targets and reviews review (23 Dec 2026). The routes and
// the window run for real against the shared in-memory database; the two database functions were rehearsed
// on staging and are pinned here on their live definition.

const ADMIN = { hrId: "B-10", role: "Super Admin" };

const publication = (normalized_line: string, period: string, more: Row = {}): Row => ({
  line: normalized_line, normalized_line, period, published_at: "2026-12-04T18:12:13.000Z", published_by: "B-10",
  unpublished_at: null, unpublished_by: null, ...more,
});

const closingDatabase = (publications: Row[], more: Partial<StandIn> = {}): StandIn => ({
  rpc: { ...RATE_LIMIT_ALLOWS },
  tables: {
    monthly_closing_publications: publications,
    source_of_sales_import_batches: ["2026-09", "2026-10", "2026-11"].map((period) => ({ period, status: "validated" })),
    source_of_sales_products: ["CNS", "Pedia", "Anti Infective", "Head Office"].map((line) => ({ active: true, line })),
  },
  unknownRpc: () => ({ body: [], status: 200 }),
  ...more,
});

async function windowTests() {
  const lines = ["Anti Infective", "CNS", "Pedia"];
  const all = new Set(["anti infective", "cns", "pedia"]);
  assert.deepEqual(
    splitPublishedPeriods(new Map([["2026-11", new Set(["anti infective"])], ["2026-10", all]]), lines),
    { full: ["2026-10"], partial: ["2026-11"] },
    "one published line leaves the month open for the other two",
  );
  assert.deepEqual(
    splitPublishedPeriods(new Map([["2026-11", new Set(["anti infective"])]]), []),
    { full: ["2026-11"], partial: [] },
    "🔴 with no closing line to compare against, a published month is withheld whole",
  );

  // Withdrawn counts as published: it was sent.
  const publications = [
    ...lines.map((line) => publication(line.toLowerCase(), "2026-10", line === "CNS" ? { unpublished_at: "2026-11-20T00:00:00Z" } : {})),
    publication("anti infective", "2026-11"),
  ];
  await withPostgrestStandIn(closingDatabase(publications), async () => {
    assert.deepEqual(await resolveSyncablePeriods(4, new Date("2026-12-23T12:00:00Z")), {
      partlyPublishedPeriods: ["2026-11"],
      publishedPeriodsSkipped: ["2026-10"],
      syncablePeriods: ["2026-09", "2026-11", "2026-12"],
      window: ["2026-09", "2026-10", "2026-11", "2026-12"],
    });
  });
  // The lines that cannot be read stop the run; they never read as "nothing is published".
  const down = { body: { code: "57P03", message: "the database system is starting up" }, status: 503 };
  for (const table of ["monthly_closing_publications", "source_of_sales_products"]) {
    await withPostgrestStandIn(closingDatabase(publications, { failReads: { [table]: down } }), async () => {
      await assert.rejects(resolveSyncablePeriods(4), `${table} unread: no window`);
    });
  }
}

async function publishTests() {
  const tables = closingDatabase([]).tables;
  await withPostgrestStandIn(
    { ...closingDatabase([]), tables },
    async (seen) => {
      const publish = (line: string, period: string) =>
        publishRoute(devAuthRequest("POST", "/api/sales/monthly-closing/publish", ADMIN, { line, notify: false, period }));
      for (const [line, period, code] of [
        ["Antiinfective", "2026-11", "closing_line_unknown"],
        ["CNS", "2026-08", "closing_period_without_data"],
      ] as const) {
        const response = await publish(line, period);
        const answer = (await response.json()) as { code?: string; error?: string };
        assert.equal(response.status, 400, `${line} ${period}: ${JSON.stringify(answer)}`);
        assert.equal(answer.code, code);
        assert.match(String(answer.error), /nothing was published\.$/);
      }
      assert.equal(writesTo(seen, "monthly_closing_publications").length, 0, "🔴 a refused publish writes nothing");

      const ok = await publish("  cns ", "2026-11");
      assert.equal(ok.status, 200, await ok.text());
      assert.equal(tables.monthly_closing_publications[0]?.line, "CNS", "the line is stored in its own spelling");

      const withdrawn = await unpublishRoute(
        devAuthRequest("DELETE", "/api/sales/monthly-closing/publish", ADMIN, { line: "CNS", period: "2026-11" }),
      );
      assert.equal(withdrawn.status, 200, await withdrawn.text());
      const row = tables.monthly_closing_publications[0];
      assert.ok(row?.unpublished_at, "the month is withdrawn");
      assert.equal(row?.unpublished_by, row?.published_by, "a withdrawal names the person the way a publish does");
    },
    { env: DEV_AUTH_ENV },
  );
  const route = stripComments(readFileSync("app/api/sales/monthly-closing/publish/route.ts", "utf8"));
  assert.equal(route.split("actorHrId: resolveEmployeeIdentityId(access)").length - 1, 2, "publish and withdraw resolve the person with one function");
}

function areaNameTests() {
  assert.equal(getMergedAreaNameAcross("pedia", "GZ6", ["2026-08"]), "Fayoum - Beni Suef", "August's one area keeps its name after the rule ended");
  assert.equal(getMergedAreaNameAcross("anti_infective", "OT2", ["2026-07", "2026-08"]), null, "Suez is Suez in a review that ends in August");
  assert.equal(getMergedAreaNameAcross("anti_infective", "OT2", ["2026-08", "2026-10"]), "Ismailia and Suez");
  assert.equal(getMergedAreaNameAcross("pedia", "GZ6", ["2026-08", "2026-09"]), "Fayoum - Beni Suef", "the newest month that names it, not only the last month");
  assert.equal(getMergedAreaNameAcross("cns", "GZ6", []), null, "no month, no merge");

  const code = (file: string) => stripComments(readFileSync(file, "utf8"));
  for (const file of ["src/lib/sales/dashboard-canonical.ts", "src/lib/employee-portal/portal-sales-canonical.ts"]) {
    assert.ok(code(file).includes("getMergedAreaName(aggregate.lineCode, aggregate.areaCode, aggregate.period)"), `${file} names each row by its own month`);
  }
  assert.ok(code("src/lib/business-review/canonical.ts").includes("getMergedAreaNameAcross(lineCode, code, figurePeriodList)"), "the review names areas by the months it covers");
}

async function errorTextTests() {
  const said = async (error: unknown) => {
    const response = jsonError(error, "Failed to load territory drilldown.");
    return { message: ((await response.json()) as { message: string }).message, status: response.status };
  };
  const realError = console.error;
  console.error = () => undefined;
  try {
    for (const text of [
      'relation "public.source_of_sales_bricks" does not exist',
      "Territory sync failed: canceling statement due to statement timeout",
      "Territory sync failed: upstream request timeout",
    ]) {
      assert.deepEqual(await said(new Error(text)), { message: "Failed to load territory drilldown.", status: 500 }, text);
    }
  } finally {
    console.error = realError;
  }
  assert.deepEqual(await said(new TerritoryAccessError("Area X is outside your territory.")), { message: "Area X is outside your territory.", status: 403 });
  assert.equal((await said(new Error("Forbidden: Territory data sync is not available for your role."))).status, 403, "our own refusal is still said");

  for (const [file, name] of [
    ["app/employee-portals/monthly-closing/page.tsx", "error"],
    ["app/employee-portals/monthly-closing/performance-review/page.tsx", "error"],
    ["app/employee-portals/targets/page.tsx", "loadError"],
  ] as const) {
    const source = stripComments(readFileSync(file, "utf8"));
    assert.ok(source.includes(`clientSafeErrorMessage(${name}, "Failed to load`), `${file} never prints the raw error`);
    assert.ok(!source.includes(`${name}.message`), `${file} never prints the raw error`);
  }
}

/** The last migration that matches, whitespace folded: what the database holds. */
function live(pattern: RegExp): string {
  const dir = resolve("supabase/migrations");
  let found = "";
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    const match = pattern.exec(stripSqlComments(readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n")));
    if (match) found = match[0].replace(/\s+/g, " ").toLowerCase();
  }
  assert.ok(found, `no migration matches ${pattern}`);
  return found;
}

function databaseTests() {
  const run = live(/create\s+or\s+replace\s+function\s+public\.phx_sync_sos_run\s*\([\s\S]*?\$function\$\s*;/i);
  const frozen = run.slice(run.indexOf("with frozen_line"), run.indexOf("into v_frozen"));
  assert.ok(frozen.includes("from public.monthly_closing_publications p union"), "🔴 a published line's files are held back inside the function");
  assert.ok(!frozen.includes("unpublished_at"), "🔴 EVER published: a withdrawn month was sent too");
  assert.ok(frozen.includes("from public.monthly_closing_locks l where l.unlocked_at is null"), "and a locked line's");
  assert.ok(run.includes("fl.period in (r.invoice_period, b.period)"), "judged on the row's month and the file's");
  assert.ok(run.includes("and not (r.batch_id = any (v_frozen))"), "🔴 and the update steps around them");
  assert.ok(run.includes("set statement_timeout to '300s'"), "the run keeps its own time limit");

  const retake = live(/create\s+trigger\s+trg_publication_retake_snapshot[\s\S]*?;/i);
  assert.ok(retake.includes("before update on public.monthly_closing_publications"), retake);
  assert.ok(
    retake.includes("when (old.unpublished_at is not null and new.unpublished_at is null)"),
    "🔴 only a withdrawn month published again takes new figures; a second press never restates a live one",
  );
  const body = live(/create\s+or\s+replace\s+function\s+public\.phx_publication_retake_snapshot\s*\([\s\S]*?\$function\$\s*;/i);
  for (const column of ["units", "cells", "breakdown", "taken_at"]) assert.ok(body.includes(`new.snapshot_${column} :=`), `snapshot_${column}`);
  assert.ok(body.includes("phx_closing_publication_snapshot(new.line, new.period)"), "the same shape the drift check reads");
}

export async function runMonthlyClosingReviewFixes2Tests() {
  areaNameTests();
  databaseTests();
  await windowTests();
  await publishTests();
  await errorTextTests();
}
