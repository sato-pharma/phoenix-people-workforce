import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { createClosingLoadGate } from "../src/lib/sales/closing-load-gate.ts";
import { loadClosingPerformanceReview } from "../src/lib/sales/closing-performance-review.ts";
import { loadMonthlyClosingPartsWithStoreSplit } from "../src/lib/sales/monthly-closing-with-store-split.ts";
import { stripComments } from "./support/comment-strip.ts";
import { REVIEW_LINE, REVIEW_MONTHS, reviewDatabase } from "./support/performance-review-database.ts";
import { withPostgrestStandIn, type Seen } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Performance Review". The CNS review took 13 seconds: it read every sales row of every month for the
// "of which Office" grid it never prints, waited for the chosen month before starting the others, and asked each shared
// list again for every month. These run the REAL review on the shared stand-in.

const NEWEST = REVIEW_MONTHS[REVIEW_MONTHS.length - 1];
const DISTRIBUTOR_RPC = "phx_closing_distributor_product";

/** The month's sales rows; the direct-order submitters are a read of their own (`is_direct`) and stay. */
const salesRowReads = (seen: Seen[]) =>
  seen.filter((entry) => entry.table === "source_of_sales_import_rows" && !entry.params.has("is_direct"));
const monthsAsked = (seen: Seen[]) =>
  seen.filter((entry) => entry.rpc === DISTRIBUTOR_RPC).map((entry) => (entry.body as { p_period: string }).p_period);

async function theReviewNeverReadsForTheOfficeGrid(): Promise<void> {
  await withPostgrestStandIn(reviewDatabase(), async (seen) => {
    const review = await loadClosingPerformanceReview({ availablePeriods: [...REVIEW_MONTHS], line: REVIEW_LINE, periods: [NEWEST] });
    assert.deepEqual(review.months, [...REVIEW_MONTHS], "every published month is there");
    assert.deepEqual(salesRowReads(seen), [], "RED the review reads no sales row: it prints no Office figure");
    assert.deepEqual(monthsAsked(seen).sort(), [...REVIEW_MONTHS], "RED and reads each month once");
    const area = review.areaValueByMonth.find((row) => row.key === "A1");
    assert.deepEqual(area?.perMonth, [83, 93, 103, 113].map((units) => units * 20), "each month's own sales, the published split included");
  });
}

async function theOfficeGridIsWholeOrAbsent(): Promise<void> {
  await withPostgrestStandIn(reviewDatabase(), async (seen) => {
    const light = await loadMonthlyClosingPartsWithStoreSplit({ line: REVIEW_LINE, period: NEWEST }, { officeGrid: false });
    assert.equal(light.office, null, "RED a grid whose Office share was not worked out is never handed over");
    assert.equal(salesRowReads(seen).length, 0);
    const whole = await loadMonthlyClosingPartsWithStoreSplit({ line: REVIEW_LINE, period: NEWEST });
    assert.ok(whole.office, "the closing screen still gets its Office grid");
    assert.ok(salesRowReads(seen).length > 0, "RED worked out from the month's rows, as always");
    assert.deepEqual(light.combined, whole.combined, "and the closing itself is the same either way");
    assert.deepEqual(light.retail, whole.retail);
  });
}

async function theMonthsStartTogether(): Promise<void> {
  for (const availablePeriods of [[...REVIEW_MONTHS], null]) {
    await withPostgrestStandIn(reviewDatabase(), async () => {
      const answer = globalThis.fetch;
      const asked = new Set<string>();
      let release: () => void = () => {};
      let gaveUp = false;
      const othersAsked = new Promise<void>((resolve) => { release = resolve; });
      const timer = setTimeout(() => { gaveUp = true; release(); }, 4_000);
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes(DISTRIBUTOR_RPC)) {
          const period = (JSON.parse(String(init?.body)) as { p_period: string }).p_period;
          asked.add(period);
          if (asked.size >= 3) release();
          // The chosen month is not answered until two others have been asked for.
          if (period === NEWEST) await othersAsked;
        }
        return answer(input, init);
      }) as typeof fetch;
      try {
        await loadClosingPerformanceReview({ availablePeriods, line: REVIEW_LINE, periods: [NEWEST] });
      } finally {
        clearTimeout(timer);
        globalThis.fetch = answer;
      }
      assert.equal(gaveUp, false, `RED the other months wait for the chosen one (${availablePeriods ? "a manager" : "the admin screen"})`);
    });
  }
}

async function anEarlyMonthIsOnlyUsedForItsOwnLine(): Promise<void> {
  await withPostgrestStandIn(reviewDatabase(), async () => {
    // A line the closing does not hold falls back to the first one it does; the early months were read for the other name.
    const fallback = await loadClosingPerformanceReview({ availablePeriods: [...REVIEW_MONTHS], line: "Not A Line", periods: [NEWEST] });
    const plain = await loadClosingPerformanceReview({ availablePeriods: [...REVIEW_MONTHS], line: REVIEW_LINE, periods: [NEWEST] });
    assert.equal(fallback.line, REVIEW_LINE);
    assert.deepEqual({ ...fallback, generatedAt: "" }, { ...plain, generatedAt: "" }, "the fallback review is the line's own");
    // A month the closing does not hold falls back to the newest, and the series follows the month really shown.
    const missing = await loadClosingPerformanceReview({ line: REVIEW_LINE, periods: ["2026-12"] });
    assert.equal(missing.period, NEWEST);
    assert.deepEqual(missing.months, [...REVIEW_MONTHS]);
    assert.ok(missing.areaValueByMonth.every((row) => row.perMonth.every((value) => value !== null)), "with every month's figures");
  });
  const review = stripComments(readFileSync("src/lib/sales/closing-performance-review.ts", "utf8"));
  assert.match(review, /seriesLine === requestedLine \? earlyMonths\.get\(period\)/, "RED an early month is taken only when the line shown is the line it was read for");
  assert.match(review, /earlySeats && parts\.combined\.period === headlineGuess/, "RED and the early seats only when the month shown is the month they were read for");
}

async function theGateKeepsTheLightReadApart(): Promise<void> {
  const loads: string[] = [];
  const answers: Array<() => void> = [];
  const gate = createClosingLoadGate<{ office: string | null }>({
    maxConcurrent: 4,
    load: async (_input, options) => {
      loads.push(options?.officeGrid ? "whole" : "light");
      await new Promise<void>((resolve) => answers.push(resolve));
      return { office: options?.officeGrid ? "grid" : null };
    },
  });
  const month = { line: "CNS", period: NEWEST };
  const tick = () => new Promise<void>((done) => setImmediate(done));
  const light = gate.load(month, { officeGrid: false });
  const whole = gate.load(month);
  await tick();
  assert.deepEqual(loads, ["light", "whole"], "RED a caller that shows the Office grid never joins a read without it");
  const joined = gate.load(month, { officeGrid: false });
  await tick();
  assert.equal(loads.length, 2, "RED a lighter ask joins the whole read under way: a download reads its month once");
  answers.forEach((resolve) => resolve());
  assert.deepEqual([(await light).office, (await whole).office, (await joined).office], [null, "grid", "grid"]);
  const kept = await gate.load(month, { reuseMs: 10_000 });
  assert.equal(kept.office, "grid", "RED a kept light read is never handed to a screen that shows the grid");
}

function eachListIsAskedOncePerPage(): void {
  const ran = spawnSync(
    process.execPath,
    ["--conditions=react-server", "--experimental-strip-types", "--experimental-specifier-resolution=node", "--no-warnings",
      "--import", "./tests/register-alias-loader.mjs", "tests/support/performance-review-render.mjs"],
    { encoding: "utf8", timeout: 60_000 },
  );
  assert.equal(ran.status, 0, `the renderer ran: ${ran.stderr}`);
  const out = JSON.parse(ran.stdout.trim().split("\n").at(-1) ?? "{}") as Record<"first" | "second" | "outside", Record<string, number>> & { same: boolean };
  const lists = [
    "source_of_sales_products?line",
    "source_of_sales_import_batches?period",
    "source_of_sales_areas?area_code,area_name,region_code",
    "source_of_sales_products?product_code,product_name,factory_price,family,family_code,source,line,normalized_line",
    "au_v_line_area_map?operational_region_code,dm_seat_id",
    "au_v_line_area_map_all?area_code,operational_region_code,effective_from,effective_to",
    "employees?hr_id,full_name,name_ar,region_code",
  ];
  for (const list of lists) {
    assert.equal(out.first[list], 1, `RED one page asks once, whatever its months: ${list}`);
    assert.equal(out.second[list], 1, `RED and the next page asks again, never the last one's answer: ${list}`);
    assert.ok(out.outside[list] >= REVIEW_MONTHS.length, `RED outside a page (an export, a publish, a job) nothing is remembered: ${list}`);
  }
  assert.equal(out.same, true, "the page and the plain call show the same figures");
}

export async function runClosingPerformanceReviewListsOnceTests(): Promise<void> {
  await theReviewNeverReadsForTheOfficeGrid();
  await theOfficeGridIsWholeOrAbsent();
  await theMonthsStartTogether();
  await anEarlyMonthIsOnlyUsedForItsOwnLine();
  await theGateKeepsTheLightReadApart();
  eachListIsAskedOncePerPage();
}
