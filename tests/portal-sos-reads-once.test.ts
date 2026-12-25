import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { getEmployeeDirectory } from "../src/lib/employees/employee-directory.ts";
import { getPortalSosDashboard } from "../src/lib/sales/portal-sos-dashboard.ts";
import { getSosDashboard, resolveSosSelectedPeriods, startSosDashboardSources } from "../src/lib/sales/sos-dashboard.ts";
import { rpcCalls, withPostgrestStandIn, type Failure, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Source of Sales". A district manager waited 6 to 9 seconds. The month before was read only after the
// month on screen, every list was read three times, and the trend worked its price list out again for each row it found.
// Pinned here: each list is read once and the two months side by side, what the page then shows, that lists read for one
// person never serve another, and that the trend keeps its price list.

const MONTHS = ["2026-07", "2026-08"];
const DETAIL = "rpc/phx_exec_distributor_product";

const database = (over: Partial<StandIn> = {}): StandIn => ({
  rpc: {
    phx_exec_distributor_product: (args) => [
      { area_code: "CA1", distributor_code: "IS", official_line: "CNS", product_code: "P1", product_name: "P1", region_code: "CA", units: 1, value: args.p_period === "2026-08" ? 300 : 200 },
    ],
    phx_exec_sos_trend: () => [{ period: "2026-07", units: 1, value: 200 }],
    phx_sos_distinct_distributors: () => [{ distributor_code: "IS" }],
  },
  tables: {
    employees: [{ hr_id: "T-0001", full_name: "Manager One", is_active: true, employment_status: "Active", base_role: "National Sales Manager", line_id: 1 }],
    lines: [{ id: 1, code: "cns", name: "CNS", is_active: true }],
    monthly_closing_publications: MONTHS.map((period) => ({ line: "cns", period, unpublished_at: null })),
    source_of_sales_areas: [{ active: true, area_code: "CA1", area_name: "Nasr City", region_code: "CA" }],
    source_of_sales_distributors: ["IS", "PS"].map((distributor_code) => ({ active: true, distributor_code, distributor_name: distributor_code })),
    source_of_sales_import_batches: MONTHS.map((period) => ({ distributor_code: "IS", id: period, period, status: "validated" })),
    source_of_sales_products: [{ active: true, factory_price: 1, line: "CNS", product_code: "P1", product_name: "P1" }],
    source_of_sales_regions: [{ active: true, region_code: "CA", region_name: "Cairo" }],
  },
  unknownRpc: () => ({ body: [], status: 200 }),
  ...over,
});
const as = (hrId: string, role: PhoenixRole) => createAccessContext({ hrId, loginId: hrId, role, source: "session" });
const manager = () => as("T-0001", "National Sales Manager");

/** Answers a wave only once the code has asked for everything it can: a read's wave is how many answers it had to wait for. */
async function waves<T>(run: () => Promise<T>): Promise<{ value: T; of: (what: string) => number[] }> {
  const inner = globalThis.fetch;
  const asked: Array<{ what: string; wave: number }> = [];
  let wave = 1, waiting: Array<() => void> = [], timer: ReturnType<typeof setTimeout> | undefined;
  const release = () => { const batch = waiting; waiting = []; wave += 1; for (const go of batch) go(); };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    asked.push({ what: `${url.pathname.replace("/rest/v1/", "")}?${url.searchParams.get("select") ?? ""}`, wave });
    waiting.push(() => void inner(input, init).then(resolve, reject));
    clearTimeout(timer);
    timer = setTimeout(release, 25);
  })) as typeof fetch;
  try {
    const value = await run();
    return { of: (what) => asked.filter((entry) => entry.what.startsWith(what)).map((entry) => entry.wave).sort((a, b) => a - b), value };
  } finally {
    globalThis.fetch = inner;
  }
}

async function eachListIsReadOnceAndTheMonthsLoadTogether() {
  await withPostgrestStandIn(database(), async () => {
    // The staff list is held in memory for every page; here it is loaded first, as it is on the live site.
    await getEmployeeDirectory();
    const { of, value } = await waves(() => getPortalSosDashboard({}, manager()));
    for (const list of ["source_of_sales_regions?", "source_of_sales_areas?", "source_of_sales_bricks?", "source_of_sales_products?", "monthly_closing_publications?"]) {
      assert.equal(of(list).length, 1, `RED ${list} is read once for the whole page, not ${of(list).length} times`);
    }
    const [figures, before] = of(DETAIL);
    assert.deepEqual([of(DETAIL).length, before], [2, figures], "RED the month before is asked for beside the month on screen");
    assert.equal(of("rpc/phx_exec_sos_trend")[0], figures, "RED and the trend beside them");
    const names = of("rpc/phx_sos_distinct_distributors")[0];
    assert.ok(names >= figures - 1 && names <= figures, "the distributor names are on their way");
    assert.ok(figures <= 4, `RED the figures are asked for by the fourth answer, not ${figures}`);

    assert.equal(value.data.period, "2026-08", "the latest published month opens");
    assert.equal(value.data.summary.totalValue, 300);
    assert.deepEqual(value.data.trend.map((point) => [point.period, point.value]), [["2026-07", 200], ["2026-08", 300]]);
    assert.deepEqual([value.comparison?.previousPeriod, value.comparison?.previousTotalValue, value.comparison?.totalValueDelta], ["2026-07", 200, 0.5], "RED the arrow is August against July");
    assert.deepEqual(value.comparison?.prevValueByCode.product, { P1: 200 });
    assert.deepEqual(value.scope.allowedDistributorCodes, new Set(["IS"]));
    assert.deepEqual(value.data.filters.distributors.map((option) => option.code), ["IS"], "RED the distributor list is still trimmed to who sold in his scope");
  });
}

async function theFiguresNeverWaitForTheDistributorNames() {
  await withPostgrestStandIn(database(), async () => {
    await getEmployeeDirectory();
    const inner = globalThis.fetch;
    let figuresAsked: () => void = () => undefined;
    const asked = new Promise<"asked">((resolve) => { figuresAsked = () => resolve("asked"); });
    let answer = "";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes(DETAIL)) figuresAsked();
      if (url.includes("phx_sos_distinct_distributors")) answer = await Promise.race([asked, new Promise<string>((resolve) => setTimeout(() => resolve("still waiting"), 1500))]);
      return inner(input, init);
    }) as typeof fetch;
    try {
      await getPortalSosDashboard({}, manager());
    } finally {
      globalThis.fetch = inner;
    }
    assert.equal(answer, "asked", "RED the figures are asked for while the distributor names are still on their way");
  });
}

async function aMonthWithNothingBeforeItIsReadAlone() {
  assert.deepEqual(resolveSosSelectedPeriods({ period: "2026-07" }, MONTHS), ["2026-07"]);
  assert.deepEqual(resolveSosSelectedPeriods({ period: "2025-01" }, [...MONTHS].reverse()), ["2026-08"], "a month he may not see opens the latest one");
  assert.deepEqual(resolveSosSelectedPeriods({ period: "2026-07", periods: ["2026-08"] }, MONTHS), ["2026-08"], "the list of months wins over the single one");
  await withPostgrestStandIn(database(), async (seen) => {
    const first = await getPortalSosDashboard({ period: "2026-07" }, manager());
    assert.equal(first.comparison, null, "RED no month before, no arrow");
    assert.deepEqual(rpcCalls(seen, "phx_exec_distributor_product").map((call) => (call.body as { p_period: string }).p_period), ["2026-07"], "RED and another month is not read in its place");
    seen.length = 0;
    const picked = await getPortalSosDashboard({ period: "2026-07", periods: ["2026-08"] }, manager());
    assert.deepEqual([picked.data.period, picked.comparison], ["2026-08", null], "RED a month is never compared with itself");
    assert.equal(rpcCalls(seen, "phx_exec_distributor_product").length, 1);
  });
  // August published, July not: July is neither read nor compared with.
  const one = database();
  one.tables.monthly_closing_publications = one.tables.monthly_closing_publications.filter((row) => row.period === "2026-08");
  await withPostgrestStandIn(one, async (seen) => {
    const { comparison, data } = await getPortalSosDashboard({}, manager());
    assert.deepEqual([data.availablePeriods, comparison], [["2026-08"], null], "RED an unpublished month appears nowhere");
    assert.ok(!rpcCalls(seen, "phx_exec_distributor_product").some((call) => (call.body as { p_period: string }).p_period === "2026-07"));
  });
}

async function aFailedMonthBeforeLeavesThePageStanding() {
  const down: Failure = { body: { message: "canceling statement due to statement timeout" }, status: 500 };
  const failing = database();
  const sold = failing.rpc!.phx_exec_distributor_product;
  failing.rpc!.phx_exec_distributor_product = (args, standIn) => args.p_period === "2026-07" ? down : typeof sold === "function" ? sold(args, standIn) : sold;
  await withPostgrestStandIn(failing, async () => {
    const { comparison, data } = await getPortalSosDashboard({}, manager());
    assert.deepEqual([data.summary.totalValue, comparison], [300, null], "RED the month on screen stands, without an arrow");
  });
}

async function listsReadForOnePersonNeverServeAnother() {
  await withPostgrestStandIn(database(), async (seen) => {
    const chief = as("T-0009", "CEO");
    const chiefs = await startSosDashboardSources(chief).ready;
    assert.equal(chiefs.salesScope.canViewAllSales, true);
    seen.length = 0;
    await getSosDashboard({}, chief, { omitCoverageWarning: true }, chiefs);
    assert.ok(!seen.some((entry) => entry.table === "source_of_sales_regions"), "his own lists are not read again");
    seen.length = 0;
    await getSosDashboard({}, manager(), { omitCoverageWarning: true }, chiefs);
    assert.ok(seen.some((entry) => entry.table === "source_of_sales_regions"), "RED the chief's lists are ignored for a manager");
    assert.deepEqual((rpcCalls(seen, "phx_exec_distributor_product")[0].body as { p_lines: string[] }).p_lines, ["CNS"], "RED who still reads his own line alone");
  });
}

function theTrendKeepsItsPriceList() {
  const folder = new URL("../supabase/migrations/", import.meta.url);
  const last = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()
    .map((name) => readFileSync(new URL(name, folder), "utf8")).filter((sql) => /create or replace function public\.phx_exec_sos_trend\(/i.test(sql)).at(-1) ?? "";
  const body = (last.split("function public.phx_exec_sos_trend(")[1] ?? "").split("$function$")[1] ?? "";
  assert.equal(body.match(/period_price as materialized \(/g)?.length, 2, "RED both readings of the trend keep the price list: folded into the join it is worked out again for every row");
  assert.ok(!body.includes("period_price as ("), "RED and neither goes back to the folded one");
}

export async function runPortalSosReadsOnceTests() {
  theTrendKeepsItsPriceList();
  await eachListIsReadOnceAndTheMonthsLoadTogether();
  await theFiguresNeverWaitForTheDistributorNames();
  await aMonthWithNothingBeforeItIsReadAlone();
  await aFailedMonthBeforeLeavesThePageStanding();
  await listsReadForOnePersonNeverServeAnother();
}
