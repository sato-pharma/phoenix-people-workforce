import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { buildSalesLift, salesLiftSentence } from "../src/lib/marketing-requests/roi-lift.ts";

/**
 * Marketing ROI Report — "Extra sales": the paid pharmacies against similar ones.
 *
 * Made-up figures. What matters: a month with no sale keeps its cost, the months add up to the total, a
 * loss is never dressed as a gain, and the view stays outside the ROI verdict and out of a request's way.
 */
export function runMarketingRoiLiftTests() {
  const money = (value: number) => String(Math.round(value));
  const lift = buildSalesLift(
    {
      pairs: [
        { after: 900, before: 1000, expected: 1200, payMonth: "2026-08" },
        { after: 0, before: 0, expected: 0, payMonth: "2026-08" },
        { after: 500, before: 0, expected: 0, payMonth: "2026-09" },
        { after: 77, before: 77, expected: 77, payMonth: "2030-01" },
      ],
      spend: [
        { cost: 300, months: 3, payMonth: "2026-08", requests: 2 },
        { cost: 100, months: 2, payMonth: "2026-09", requests: 1 },
        { cost: 50, months: 1, payMonth: "2026-10", requests: 1 },
      ],
    },
    "2026-10",
  );
  assert.deepEqual(lift.rows.map((row) => row.payMonth), ["2026-10", "2026-09", "2026-08"], "newest month first");
  assert.deepEqual(lift.rows[0], {
    after: 0,
    before: 0,
    cost: 50,
    expected: 0,
    extra: 0,
    months: 1,
    payMonth: "2026-10",
    requests: 1,
  }, "a month whose pharmacies sold nothing keeps its cost");
  assert.equal(lift.rows[2].extra, -300, "extra is after less expected, not after less before");
  assert.equal(lift.rows[1].extra, 500, "a pharmacy that never bought before is all extra");
  assert.deepEqual(lift.total, { after: 1400, before: 1000, cost: 450, expected: 1200, extra: 200, requests: 4 });
  assert.equal(lift.pairs, 3, "a pair whose month has no request is not counted");
  assert.equal(lift.pairsWithSales, 2);

  assert.match(salesLiftSentence(lift, money), /sold EGP 200 more than similar pharmacies/);
  const worse = { ...lift, total: { ...lift.total, extra: -200 } };
  assert.match(salesLiftSentence(worse, money), /^No extra sales yet: .* EGP 200 less/);
  assert.match(salesLiftSentence(buildSalesLift(null, ""), money), /^No paid request/);
  assert.match(salesLiftSentence({ ...lift, pairsWithSales: 0 }, money), /no distributor sales/);

  // Company-wide readers only, decided on the server; the last month is the newest one published everywhere.
  const service = readFileSync("src/lib/marketing-requests/roi-lift-service.ts", "utf8");
  assert.match(service, /if \(!readsMarketingSalesLift\(access\)\) \{\s+throw new Error\("Forbidden/);
  assert.match(service, /newestCompanyPublishedPeriod\(await loadSalesReleaseKeys\(\)\)/);
  assert.match(service, /RESTRICTED_PRODUCT_CODES/);

  // The function counts a pharmacy and product once, compares equal months each side, and prices both alike.
  const file = readdirSync("supabase/migrations").find((name) => name.endsWith("_marketing_sales_lift.sql"));
  assert.ok(file, "the migration is in the repository");
  const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
  assert.match(sql, /select distinct on \(d\.parent_distributor_code, c\.normalized_pharmacy_code, upper\(btrim\(sp\.product_code\)\)\)/);
  assert.match(sql, /cl\.pay_month - make_interval\(months => cl\.months\)/);
  assert.match(sql, /cl\.pay_month \+ make_interval\(months => cl\.months\)/);
  assert.match(sql, /from public, anon, authenticated;/);

  // It decides nothing: neither the verdict nor the way a request is raised or approved reads it.
  for (const path of [
    "src/lib/marketing-requests/roi-report-service.ts",
    "src/lib/marketing-requests/service.ts",
    "src/lib/marketing-requests/roi-business-report-service.ts",
  ]) {
    assert.doesNotMatch(readFileSync(path, "utf8"), /roi-lift|phx_marketing_sales_lift/, path);
  }
}
