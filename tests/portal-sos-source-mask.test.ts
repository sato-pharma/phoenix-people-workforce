import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  MASKED_SOURCE_DISTRIBUTORS,
  MASKED_SOURCE_LABEL,
  maskCodeKeyedDistributorMap,
  maskPortalSosDashboard,
} from "../src/lib/sales/closing-source-mask.ts";
import { createAccessContext, type AccessContext } from "../src/lib/auth/permissions.ts";
import { getPortalSosDashboard, toPortalSosScopeView } from "../src/lib/sales/portal-sos-dashboard.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

const ROOT = process.cwd();

function ctx(role: string, scope = "self"): Pick<AccessContext, "role" | "scope"> {
  return { role, scope } as Pick<AccessContext, "role" | "scope">;
}

/**
 * A portal payload carrying El Qema in each of its structural shapes, as `getSosDashboard` builds them: a row's
 * label is the distributor's stored NAME, a customer row's `distributor` too, and only the code says who it is.
 */
function payload() {
  return {
    summary: { totalValue: 1_000_000 },
    byDistributor: [
      { code: "IS-S", label: "Ibn Sina", value: 600_000 },
      { code: "QM", label: "El Qema", value: 300_000 },
      { code: "EP", label: "EPDA", value: 100_000 },
    ],
    filters: {
      distributors: [{ code: "IS-S" }, { code: "QM" }, { code: "EP" }],
      products: [{ code: "P1" }],
    },
    topCustomers: [
      { code: "C1", name: "Pharmacy One", distributorCode: "QM", distributor: "El Qema", value: 50_000 },
      { code: "C2", name: "Pharmacy Two", distributorCode: "IS-S", distributor: "Ibn Sina", value: 40_000 },
    ],
  };
}

const LEADER = "QM";
/** Made up, so nothing can pass by knowing the real name: the mask has only the code to go by. */
const LEADER_NAME = "Unnamed Trading Co";
const MONTHS = ["2026-05", "2026-06"];

/** Pedia in two months: the masked distributor sells the most, and holds the largest customer. */
function database(): StandIn {
  const sold = (distributor_code: string, value: number) => ({
    area_code: "CA1", distributor_code, official_line: "Pedia", product_code: "P1", product_name: "P1", region_code: "CA", units: 1, value,
  });
  const customer = (client_code: string, client_name: string, distributor_code: string, value: number) => ({
    area_code: "CA1", client_code, client_name, distributor_code, region_code: "CA", units: 1, value,
  });
  return {
    rpc: {
      phx_exec_customers: () => [customer("C1", "Pharmacy One", LEADER, 500), customer("C2", "Pharmacy Two", "IS", 200)],
      phx_exec_distributor_product: () => [sold(LEADER, 700), sold("IS", 300)],
    },
    tables: {
      source_of_sales_areas: [{ active: true, area_code: "CA1", area_name: "Nasr City", region_code: "CA" }],
      source_of_sales_distributors: [
        { active: true, distributor_code: "IS", distributor_name: "Ibn Sina" },
        { active: true, distributor_code: LEADER, distributor_name: LEADER_NAME },
      ],
      source_of_sales_import_batches: MONTHS.flatMap((period) =>
        ["IS", LEADER].map((distributor_code) => ({ distributor_code, id: `${period}-${distributor_code}`, period, status: "validated" }))),
      source_of_sales_products: [{ active: true, factory_price: 1, line: "Pedia", product_code: "P1", product_name: "P1" }],
      source_of_sales_regions: [{ active: true, region_code: "CA", region_name: "Cairo" }],
    },
    unknownRpc: () => ({ body: [], status: 200 }),
  };
}

/** Everything the portal route and page hand the browser. */
async function browserReceives(role: "CEO" | "Super Admin") {
  const viewer = createAccessContext({ hrId: "TEST-1", loginId: "TEST-1", role });
  const { data, scope, comparison, uploadStatus } = await getPortalSosDashboard({ period: "2026-06" }, viewer);
  return { data, scope: toPortalSosScopeView(scope), comparison, uploadStatus };
}

/** The real loader, end to end: a mask that is right on a fixture and wrong on the payload is how the name got out. */
async function theRealPayloadNamesItToSuperAdminOnly() {
  await withPostgrestStandIn(database(), async () => {
    const shown = await browserReceives("Super Admin");
    const masked = await browserReceives("CEO");

    // It is really there to hide: leading, in the customers, the filter, the month before and the sentence.
    assert.equal(shown.data.byDistributor[0].label, LEADER_NAME);
    assert.equal(shown.data.topCustomers[0].distributor, LEADER_NAME, "a customer row carries the stored NAME");
    assert.equal(shown.data.topCustomers[0].distributorCode, LEADER, "and the code beside it, which is what a rule keys on");
    assert.ok(shown.data.filters.distributors.some((option) => option.code === LEADER));
    assert.equal(shown.comparison?.prevValueByCode.distributor[LEADER], 700);
    assert.ok(shown.data.insights.some((insight) => insight.text.startsWith(`${LEADER_NAME} leads distribution`)), "Super Admin still reads the name");

    // 🔴 The whole answer, not a list of fields: a new field that carries it fails here.
    const sent = JSON.stringify(masked);
    assert.ok(!sent.includes(LEADER_NAME), "the name is nowhere in what a masked viewer's browser receives");
    assert.ok(!sent.includes(`"${LEADER}"`), "nor is the code, as a value or as a key");
    assert.deepEqual(masked.data.topCustomers.map((row) => row.name), ["Pharmacy Two"], "its customers go with it: a customer says whose book it is");

    // No figure moves for anyone.
    for (const field of ["summary", "trend", "channelMix", "byRegion", "byArea", "byProduct", "byLine", "customerTop10Share"] as const) {
      assert.deepEqual(masked.data[field], shown.data[field], `${field} is the same for both`);
    }
    const figures = (rows: typeof shown.data.byDistributor) => rows.map(({ areas, products, regions, share, units, value }) => ({ areas, products, regions, share, units, value }));
    assert.deepEqual(figures(masked.data.byDistributor), figures(shown.data.byDistributor));
    assert.deepEqual(
      masked.data.insights,
      shown.data.insights.map((insight) => ({ ...insight, text: insight.text.replace(LEADER_NAME, MASKED_SOURCE_LABEL) })),
      "every sentence keeps its figures and loses only the name",
    );

    // The admin and workbook fields that hold distributors are never part of a portal answer.
    for (const { data } of [shown, masked]) {
      assert.deepEqual([data.momComparison, data.yoyComparison, data.detailRows], [undefined, undefined, undefined]);
    }
  });
}

/**
 * El Qema must leave no trace on the Source of Sales DASHBOARD either — owner 2026-09-09,
 * *"never anyone know that these sales are from Al Qimma, but they appear in their total and
 * achievements"*.
 *
 * WHY THIS EXISTS SEPARATELY FROM THE CLOSING MASK. The closing detail was masked first, and the
 * dashboard was left as a known gap. It is the WIDER surface of the two: the closing screens all
 * carry an explicit Super Admin check, while this dashboard is gated on `sales:read`, which
 * THIRTEEN of the nineteen roles hold — Medical Rep and plain Employee included. Measured against
 * production, `phx_sos_distinct_distributors` returns `QM` for Pedia, so the identity really was
 * reaching the one sales screen almost everybody can open.
 *
 * FIVE FIELDS CARRY IT and masking a subset is the same defect in a smaller place. Each rule below
 * is one of them, and `theRealPayloadNamesItToSuperAdminOnly` reads the whole answer.
 */
export async function runPortalSosSourceMaskTests() {
  const viewer = ctx("Medical Rep");

  // ── 1. the totals are UNTOUCHED — the owner's explicit constraint ─────────────────────────
  const masked = maskPortalSosDashboard(payload(), viewer);
  assert.equal(masked.summary.totalValue, 1_000_000, "masking must never move a total");
  assert.equal(
    masked.byDistributor.reduce((sum, row) => sum + row.value, 0),
    1_000_000,
    "the breakdown must still reconcile with the total — a DROPPED bar is its own kind of trace",
  );

  // ── 2. the ranked bar keeps its VALUE and loses its NAME ─────────────────────────────────
  const qema = masked.byDistributor.find((row) => row.value === 300_000);
  assert.ok(qema, "El Qema's value must still be present");
  assert.equal(qema.label, MASKED_SOURCE_LABEL, "its label must not name it");
  assert.ok(!qema.code, "and its code must not carry QM into a URL or a filter selection");

  // ── 3. the filter option is DROPPED, not blanked ─────────────────────────────────────────
  // An option is identity and nothing else, so there is no value to preserve — and a blank entry
  // in a filter list is an invitation to click on the thing being hidden.
  assert.deepEqual(
    masked.filters.distributors.map((option) => option.code),
    ["IS-S", "EP"],
    "the masked distributor must not be selectable",
  );
  assert.deepEqual(masked.filters.products, [{ code: "P1" }], "other filters are untouched");

  // ── 4. a customer row is a detail row, so it is REMOVED ──────────────────────────────────
  assert.deepEqual(masked.topCustomers, [payload().topCustomers[1]], "its customer goes, and the other row is left alone");

  // ── 5. the comparison map is keyed BY CODE, so the key itself leaks ──────────────────────
  const prior = { "IS-S": 500_000, QM: 250_000, EP: 90_000 };
  assert.deepEqual(
    maskCodeKeyedDistributorMap(prior, viewer),
    { "IS-S": 500_000, EP: 90_000 },
    "a code-keyed map leaks through its KEYS, not its values",
  );

  // ── 6. who may still see it ──────────────────────────────────────────────────────────────
  for (const revealer of [ctx("Super Admin"), ctx("Employee", "system")]) {
    const shown = maskPortalSosDashboard(payload(), revealer);
    assert.equal(shown.byDistributor[1].code, "QM", "Super Admin and the system context reveal");
    assert.equal(shown.filters.distributors.length, 3);
    assert.deepEqual(maskCodeKeyedDistributorMap(prior, revealer), prior);
  }

  // Every other role is masked. This is the assertion that fails if the reveal is ever widened —
  // and the reveal being wide is the whole risk, because the numbers look right either way.
  for (const role of ["Medical Rep", "District Manager", "Regional Manager", "National Sales Manager", "SFE Manager", "CEO", "Finance Manager", "Employee", "HR Operations"]) {
    const shown = maskPortalSosDashboard(payload(), ctx(role));
    assert.ok(
      !shown.filters.distributors.some((option) => MASKED_SOURCE_DISTRIBUTORS.has(option.code)),
      `${role} must not be offered El Qema as a filter`,
    );
  }

  // ── 7. the mask is applied at the dashboard's single RETURN, after the comparison ────────
  // Placing it earlier does not throw — it quietly changes the numbers, because the split keys on
  // the distributor and the comparison keys prior values by its code. Source-pinned for that
  // reason: there is no output that distinguishes "masked too early" from "correct".
  const dashboard = readFileSync(join(ROOT, "src/lib/sales/portal-sos-dashboard.ts"), "utf8");
  const maskAt = dashboard.indexOf("maskPortalSosDashboard(");
  const comparisonAt = dashboard.indexOf("computeComparison(");
  assert.ok(maskAt > 0, "the dashboard must apply the mask");
  assert.ok(comparisonAt > 0 && comparisonAt < maskAt, "the comparison must be computed BEFORE the mask");
  assert.match(
    dashboard,
    /return \{ data: masked, scope, comparison: maskedComparison, uploadStatus \};/,
    "the masked payload must be what is returned — an unmasked `data` here is the whole leak",
  );

  // The comparison's distributor map is NESTED at prevValueByCode.distributor, beside three other
  // dimensions. Reaching for `comparison.distributor` type-checks nowhere and was the first thing
  // this got wrong; pinned so the shape is asserted rather than remembered.
  assert.match(
    dashboard,
    /prevValueByCode\.distributor, ctx\)/,
    "the comparison mask must reach the NESTED prevValueByCode.distributor map",
  );

  // ── 8. and the real payload, read whole ──────────────────────────────────────────────────
  await theRealPayloadNamesItToSuperAdminOnly();
}
