import assert from "node:assert/strict";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { GET as bricksGet } from "../app/api/sales/vs-target/bricks/route.ts";
import { POST as dropPost } from "../app/api/sales/targets/drop/route.ts";
import { POST as savePost } from "../app/api/sales/targets/save/route.ts";
import { computeSalesAccessScope } from "../src/lib/sales/access-scope.ts";
import { publishClosing } from "../src/lib/sales/monthly-closing-publication.ts";
import { loadClosedTargetMonths } from "../src/lib/sales/monthly-targets.ts";
import { assertTargetsAreaInBound, targetsBoundFromSalesScope } from "../src/lib/sales/portal-targets.ts";
import { savedTargetsMessage } from "../src/lib/sales/targets-save-message.ts";
import { vsTargetBoundFromSalesScope } from "../src/lib/sales/vs-target-scope.ts";
import { DEV_AUTH_ENV, devAuthRequest, RATE_LIMIT_ALLOWS, rpcCalls, withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The six important findings of the Monthly Closing, targets and reviews review (23 Dec 2026). The routes and
// the publish run for real against the shared in-memory database; what is asserted is what they wrote.

const ADMIN = { hrId: "B-10", role: "Super Admin" };
const DOWN = { body: { code: "57P03", message: "the database system is starting up" }, status: 503 };

const published = (normalized_line: string, period: string, more: Row = {}): Row => ({
  line: normalized_line, normalized_line, period, published_at: "2026-10-05T13:25:15.000Z", published_by: "B-10",
  unpublished_at: null, unpublished_by: null, ...more,
});

function targetsDatabase(more: Partial<StandIn> = {}): StandIn {
  return {
    rpc: {
      ...RATE_LIMIT_ALLOWS,
      phx_drop_monthly_targets: () => 4,
      phx_upsert_monthly_targets: (args) => (args.p_rows as unknown[]).length,
    },
    tables: {
      au_v_line_area_map: [
        { area_code: "CA1", area_name: "Cairo 1", carries_target: true, line_code: "cns" },
        { area_code: "CA1", area_name: "Cairo 1", carries_target: true, line_code: "anti_infective" },
      ],
      monthly_closing_locks: [
        { normalized_line: "cns", period: "2026-10", unlocked_at: null },
        { normalized_line: "cns", period: "2026-08", unlocked_at: "2026-09-13T19:30:01.000Z" },
      ],
      monthly_closing_publications: [
        published("anti infective", "2026-09"),
        published("cns", "2026-09", { unpublished_at: "2026-10-11T00:00:00.000Z" }),
      ],
      source_of_sales_products: [{ active: true, factory_price: 100, id: 1, product_code: "TEB", product_name: "Tebofortine" }],
    },
    ...more,
  };
}

const save = (line: string, period: string) =>
  savePost(devAuthRequest("POST", "/api/sales/targets/save", ADMIN, { line, period, rows: [{ areaCode: "CA1", productCode: "TEB", targetValue: 5 }] }));
const drop = (line: string, period: string) => dropPost(devAuthRequest("POST", "/api/sales/targets/drop", ADMIN, { line, period }));

async function closedMonthTargetsTests() {
  await withPostgrestStandIn(
    targetsDatabase(),
    async (seen) => {
      assert.deepEqual([...(await loadClosedTargetMonths())].sort(), ["anti_infective|2026-09", "cns|2026-10"], "withdrawn and unlocked months are open");

      // Published, then locked: refused, and nothing reaches the write.
      for (const [line, period, said] of [["anti_infective", "2026-09", "Anti Infective September 2026"], ["cns", "2026-10", "CNS October 2026"]] as const) {
        const answer = (await (await save(line, period)).json()) as { errors: { code: string; message: string }[]; upserted: number };
        assert.equal(answer.upserted, 0, `${said}: nothing saved`);
        assert.equal(answer.errors[0]?.code, "closing_closed", `${said}: ${JSON.stringify(answer)}`);
        assert.ok(answer.errors[0].message.startsWith(`${said} has a published or locked`), answer.errors[0].message);
        assert.equal((await drop(line, period)).status, 409, `${said}: nor can its targets be dropped`);
      }
      assert.equal(rpcCalls(seen, "phx_upsert_monthly_targets").length + rpcCalls(seen, "phx_drop_monthly_targets").length, 0, "no target was written or dropped");

      // One line's closed month never closes another line's, and a withdrawn month is open again.
      const open = (await (await save("cns", "2026-09")).json()) as { upserted: number };
      assert.equal(open.upserted, 1, `CNS September is withdrawn, so it saves: ${JSON.stringify(open)}`);
      assert.equal((await drop("cns", "2026-09")).status, 200, "and can be dropped");
    },
    { env: DEV_AUTH_ENV },
  );

  // 🔴 A guard that cannot be read refuses. It used to answer "not published" and let the write through.
  const realError = console.error;
  console.error = () => undefined;
  try {
    for (const table of ["monthly_closing_publications", "monthly_closing_locks"]) {
      await withPostgrestStandIn(
        targetsDatabase({ failReads: { [table]: DOWN } }),
        async (seen) => {
          assert.equal((await save("anti_infective", "2026-12")).status, 500, `${table} unread: no save`);
          assert.equal((await drop("anti_infective", "2026-12")).status, 500, `${table} unread: no drop`);
          assert.equal(rpcCalls(seen, "phx_upsert_monthly_targets").length + rpcCalls(seen, "phx_drop_monthly_targets").length, 0, `${table} unread: nothing written`);
        },
        { env: DEV_AUTH_ENV },
      );
    }
  } finally {
    console.error = realError;
  }

  assert.equal(savedTargetsMessage({ errors: [], upserted: 3 }), "Saved 3 target rows.");
  assert.equal(
    savedTargetsMessage({ errors: [{ message: "CNS is closed." }, { message: "CNS is closed." }], upserted: 0 }),
    "Saved 0 target rows. 2 rejected: CNS is closed.",
    "one reason is said once",
  );
  assert.match(savedTargetsMessage({ errors: ["a.", "b.", "c.", "d."].map((message) => ({ message })), upserted: 0 }), /4 rejected: a\. b\. c\. And 1 more reason\.$/);
}

async function republishTests() {
  const line = "CNS";
  const period = "2026-09";
  const tables = {
    monthly_closing_publications: [published("cns", period, { unpublished_at: "2026-10-11T00:00:00.000Z", unpublished_by: "B-10" })],
    source_of_sales_import_batches: [{ period, status: "validated" }],
    source_of_sales_products: [{ active: true, line }],
  };
  await withPostgrestStandIn({ rpc: {}, tables, unknownRpc: () => ({ body: [], status: 200 }) }, async () => {
    const row = () => tables.monthly_closing_publications[0];
    const first = String(row().published_at);
    await publishClosing({ actorHrId: "B-10", line, notify: false, period });
    const second = String(row().published_at);
    assert.equal(row().unpublished_at, null, "the month is out again");
    assert.notEqual(second, first, "under a new time, so its notice is not taken for the first one's");
    assert.ok(Math.abs(Date.now() - Date.parse(second)) < 60_000, "and that time is now");
    await publishClosing({ actorHrId: "B-10", line, notify: false, period });
    assert.equal(row().published_at, second, "pressing Publish again changes nothing, so nobody is told twice");
    assert.equal(tables.monthly_closing_publications.length, 1, "still the one row");
  });
}

const scopeOf = (role: "District Manager" | "Medical Rep" | "National Sales Manager", businessScope: "LINE" | "SELF" | "TEAM", viewerLineName: string | null, areas: string[] = []) =>
  computeSalesAccessScope({
    businessScope,
    role,
    seatAreaScope: areas.length > 0 ? { areaCodes: new Set(areas), factRegionCodes: new Set(["CA"]) } : null,
    viewerLineName,
    viewerRegionName: "Cairo",
  } as Parameters<typeof computeSalesAccessScope>[0]);

function boundTests() {
  // ── the National Sales Manager opens every area of his line, and only his line ──
  const nsm = targetsBoundFromSalesScope(scopeOf("National Sales Manager", "LINE", "Pedia"));
  assert.doesNotThrow(() => assertTargetsAreaInBound(nsm, "CA1", "pedia"), "any area of his own line opens");
  assert.throws(() => assertTargetsAreaInBound(nsm, "CA1", "cns"), /line is outside your territory/, "another line's never does");
  assert.throws(() => assertTargetsAreaInBound(targetsBoundFromSalesScope(scopeOf("National Sales Manager", "LINE", null)), "CA1", "pedia"), /outside your territory/, "nor any area when his line is unknown");
  // 🔴 A medical rep's bound has no areas and one line too. He must not open his colleagues' areas.
  assert.throws(() => assertTargetsAreaInBound(targetsBoundFromSalesScope(scopeOf("Medical Rep", "SELF", "Pedia")), "CA1", "pedia"), /area is outside your territory/, "a rep is still refused");

  // ── a manager whose line resolves to nothing sees nothing, never the other lines ──
  const manager = createAccessContext({ hrId: "B-118", role: "District Manager", source: "dev-header" });
  for (const lineName of [null, "Head Office"]) {
    assert.deepEqual(vsTargetBoundFromSalesScope(scopeOf("District Manager", "TEAM", lineName, ["CA1"]), manager), { kind: "none" }, `line ${lineName}: no rows`);
  }
  const seated = vsTargetBoundFromSalesScope(scopeOf("District Manager", "TEAM", "Pedia", ["CA1"]), manager);
  assert.ok(seated.kind === "areas" && seated.areaCodes.has("CA1"), "a manager with a line keeps his areas");
  assert.deepEqual(seated.kind === "areas" ? [...(seated.lineCodes ?? [])] : null, ["pedia"], "on his own line only");
}

async function brickMonthTests() {
  const brick = (line_code: string, area_code: string, brick_id: string, period: string): Row => ({
    actual_units: 1, actual_value: 100, area_code, area_name: area_code, brick_id, brick_name: brick_id, line_code, period, rep_hr_id: null, units: 1, value: 100,
  });
  const open = async (area: string, period: string) => {
    let bricks: string[] = [];
    await withPostgrestStandIn(
      {
        rpc: {
          phx_sales_brick_detail: () => [
            brick("pedia", "GZ6", "FAYOUM", period), brick("pedia", "UE9", "BENI-SUEF", period),
            brick("anti_infective", "OT2", "SUEZ", period), brick("anti_infective", "OT9", "ISMAILIA", period),
          ],
        },
        tables: { monthly_closing_publications: [published("pedia", period), published("anti infective", period)] },
        unknownRpc: () => ({ body: [], status: 200 }),
      },
      async () => {
        const url = `http://localhost:3000/api/sales/vs-target/bricks?period=${period}&area=${area}`;
        const response = await bricksGet(new Request(url, { headers: { host: "localhost:3000", "x-phoenix-hr-id": ADMIN.hrId, "x-phoenix-role": ADMIN.role } }));
        const text = await response.text();
        assert.equal(response.status, 200, text);
        bricks = ["FAYOUM", "BENI-SUEF", "SUEZ", "ISMAILIA"].filter((name) => text.includes(name));
      },
      { env: DEV_AUTH_ENV },
    );
    return bricks;
  };
  // Pedia's Fayoum and Beni Suef are one area up to August; Anti Infective's Ismailia and Suez only from September.
  assert.deepEqual(await open("GZ6", "2026-08"), ["FAYOUM", "BENI-SUEF"], "August opens the merged area's two halves");
  assert.deepEqual(await open("GZ6", "2026-10"), ["FAYOUM"], "October keeps them apart");
  assert.deepEqual(await open("OT9", "2026-08"), ["ISMAILIA"], "August's Ismailia opens its own bricks");
  assert.deepEqual(await open("OT2", "2026-08"), ["SUEZ"], "and Suez no longer shows both");
  assert.deepEqual(await open("OT2", "2026-10"), ["SUEZ", "ISMAILIA"], "October is the one merged area");
}

export async function runMonthlyClosingReviewFixesTests() {
  boundTests();
  await closedMonthTargetsTests();
  await republishTests();
  await brickMonthTests();
}
