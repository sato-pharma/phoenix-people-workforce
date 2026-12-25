import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { getSosDashboard, type SosDashboardFilters, type SosDashboardOptions } from "../src/lib/sales/sos-dashboard.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE SOURCE OF SALES DASHBOARD JOINS AREAS BY THE MONTH ON SCREEN (owner, 24 Dec 2026: "Fix those areas").
 *
 * It joined them by today's rule, looked up by the line's display name. So Pedia's August showed Fayoum and
 * Beni Suef apart although its closing was sent with one row, CNS's July showed one although its closing has
 * two, and Anti Infective's Ismailia and Suez were never joined: no rule is filed under "Anti Infective".
 * The real dashboard runs here against the shared in-memory database.
 */

const AREAS: Row[] = [
  { active: true, area_code: "GZ6", area_name: "Fayoum", region_code: "GZ" },
  { active: true, area_code: "UE9", area_name: "Beni Suef", region_code: "GZ" },
  { active: true, area_code: "OT2", area_name: "Suez", region_code: "OT" },
  { active: true, area_code: "OT9", area_name: "Ismailia", region_code: "OT" },
];
const PERIODS = ["2026-07", "2026-08", "2026-09", "2026-10"];

/** Every line sells 100 in the first area of its pair and 40 in the second, every month. */
function database(): StandIn {
  const sold = (args: Record<string, unknown>) => {
    const lines = args.p_lines as string[];
    const areas = args.p_areas as string[];
    return ["Pedia", "CNS", "Anti Infective"]
      .filter((line) => lines.length === 0 || lines.includes(line))
      .flatMap((line) =>
        (line === "Anti Infective" ? ["OT2", "OT9"] : ["GZ6", "UE9"]).map((area_code, index) => ({
          area_code, distributor_code: "IS", official_line: line, product_code: "P1", product_name: "P1",
          region_code: line === "Anti Infective" ? "OT" : "GZ", units: 1, value: index === 0 ? 100 : 40,
        })),
      )
      .filter((row) => areas.length === 0 || areas.includes(row.area_code));
  };
  return {
    rpc: { phx_exec_distributor_product: sold },
    tables: {
      source_of_sales_areas: AREAS,
      source_of_sales_distributors: [{ active: true, distributor_code: "IS", distributor_name: "Ibn Sina" }],
      source_of_sales_import_batches: PERIODS.map((period) => ({ distributor_code: "IS", id: period, period, status: "validated" })),
      source_of_sales_products: ["Pedia", "CNS", "Anti Infective"].map((line, i) => ({ active: true, factory_price: 1, line, product_code: `P${i + 1}`, product_name: `P${i + 1}` })),
      source_of_sales_regions: [
        { active: true, region_code: "GZ", region_name: "Giza" },
        { active: true, region_code: "OT", region_name: "Others" },
      ],
    },
    unknownRpc: () => ({ body: [], status: 200 }),
  };
}

const admin = createAccessContext({ hrId: "B-10", loginId: "B-10", role: "Super Admin" });
const load = (filters: SosDashboardFilters, options: SosDashboardOptions = {}) =>
  getSosDashboard(filters, admin, { omitCoverageWarning: true, ...options });
const rows = (data: Awaited<ReturnType<typeof load>>) => data.byArea.map((row) => `${row.label} ${row.value}`);

export async function runSosDashboardMergedAreasByMonthTests() {
  await withPostgrestStandIn(database(), async (seen) => {
    const joined = (line: string, period: string) => load({ lines: [line], period }).then(rows);
    assert.deepEqual(await joined("Pedia", "2026-08"), ["Fayoum - Beni Suef 140"], "🔴 Pedia's August is one area, as its closing was sent");
    assert.deepEqual(await joined("Pedia", "2026-09"), ["Fayoum 100", "Beni Suef 40"], "and two from September");
    assert.deepEqual(await joined("CNS", "2026-07"), ["Fayoum 100", "Beni Suef 40"], "🔴 CNS's July is two areas, as its closing was sent");
    assert.deepEqual(await joined("CNS", "2026-08"), ["Fayoum - Beni Suef 140"], "and one from August");
    assert.deepEqual(await joined("Anti Infective", "2026-08"), ["Suez 100", "Ismailia 40"]);
    assert.deepEqual(await joined("Anti Infective", "2026-09"), ["Ismailia and Suez 140"], "🔴 found by the line's code, not its name");

    // Several lines together never join: one line's areas would misgroup the others'.
    assert.deepEqual(rows(await load({ lines: ["Pedia", "CNS"], period: "2026-08" })), ["Fayoum 200", "Beni Suef 80"]);

    // The picker, the coverage count and the filter follow the same month.
    const august = await load({ areas: ["GZ6"], lines: ["Pedia"], period: "2026-08" });
    assert.deepEqual(august.filters.areas.map((area) => area.label), ["Fayoum - Beni Suef", "Suez", "Ismailia"]);
    assert.equal(august.summary.totalAreas, 3);
    assert.equal(august.summary.totalValue, 140, "🔴 picking the joined area brings both halves");
    assert.equal((await load({ areas: ["GZ6"], lines: ["Pedia"], period: "2026-09" })).summary.totalValue, 100, "in September it is Fayoum alone");
    assert.deepEqual(rows(await load({ areas: ["UE9"], lines: ["Pedia"], period: "2026-08" })), ["Fayoum - Beni Suef 140"], "Beni Suef, still picked from another month, never shows half under the joint name");

    // A viewer held to one half reaches no further, the trend included.
    seen.length = 0;
    const scoped = await load({ areas: ["GZ6"], lines: ["Pedia"], period: "2026-08" }, { allowedAreaCodes: new Set(["GZ6"]) });
    assert.equal(scoped.summary.totalValue, 100);
    assert.deepEqual((rpcCalls(seen, "phx_exec_sos_trend")[0]?.body as { p_areas: string[] }).p_areas, ["GZ6"], "🔴 the other half is not asked for");

    // A month beside another is split the way the month on screen is, or a merge reads as growth.
    const growth = await load({ lines: ["Anti Infective"], period: "2026-09" }, { includeMomComparison: true });
    assert.ok(growth.momComparison, "August is there to compare with");
    assert.deepEqual([growth.momComparison.newAreas, growth.momComparison.lostAreas], [[], []], "🔴 Ismailia is joined, not lost");
    assert.deepEqual(rows(await load({ lines: ["Pedia"], period: "2026-08" }, { areaMergePeriod: "2026-09" })), ["Fayoum 100", "Beni Suef 40"]);
  });

  const portal = stripComments(readFileSync("src/lib/sales/portal-sos-dashboard.ts", "utf8"));
  assert.ok(portal.includes("getSosDashboard(previousFilters, ctx, { ...options, areaMergePeriod: period }, sources)"), "the portal's month before is joined as the month on screen");
}
