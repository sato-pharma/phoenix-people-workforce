// scripts/lib/lighthouse-budgets.mjs
// ---------------------------------------------------------------------------
// THE PAGE-SPEED BUDGET, AND HOW ONE LIGHTHOUSE READING IS JUDGED AGAINST IT (owner, 15 Dec 2026:
// "Lighthouse CI"). No I/O here: `scripts/lighthouse-production.mjs` runs Lighthouse and hands each
// result to these functions; `tests/dev-quality-tools.test.ts` tests them without a browser.
//
// 🔴 WHY PRODUCTION AND NOT EVERY PULL REQUEST. A pull request never builds (owner, 5 Nov 2026: "Yes,
// skip the PR build"), and a page-speed number from `next dev` measures the compiler, not the page. So
// the budget is read against the real site, once a day, inside the synthetic journeys' first run of the
// day, signed in as the synthetic Super Admin the journeys already use. A merge that slows a page shows
// up the next morning, named by the page.
//
// 🔴 ONLY NUMBERS LEAVE THE RUN. The repository is public, so its run summaries are public. A Lighthouse
// result carries screenshots of the page and the text on it (payroll, people). The script keeps the
// result in memory, takes the scores and timings below, and writes nothing else anywhere: no report
// file, no artifact, no screenshot. `LIGHTHOUSE_READING_KEYS` is a reading's whole allow-list.
//
// 🔴 ONLY PAGES THE JOURNEYS ALREADY OPEN. Opening a page can write on its own (a mount effect, a
// carried-over customer). Every page here is one a synthetic journey already loads six times a day,
// so Lighthouse adds no write the journeys do not already make (tests/dev-quality-tools.test.ts).
// ---------------------------------------------------------------------------

/** The pages measured, each one a route a synthetic journey already opens. */
export const LIGHTHOUSE_PAGES = Object.freeze([
  { path: "/admin", name: "Admin home" },
  { path: "/employee-360", name: "Employee 360" },
  { path: "/leave-management/vacation-control", name: "Vacation control" },
  { path: "/admin/outstation/expenses", name: "Outstation expenses" },
]);

/**
 * The budget, on Lighthouse's desktop setting. A score is 0–1; a time is milliseconds.
 * Largest Contentful Paint and Total Blocking Time are Google's own "needs improvement" ceilings for
 * desktop; Cumulative Layout Shift is Google's "good" line, because a table that jumps under a finger
 * is the thing people here notice first.
 */
export const LIGHTHOUSE_BUDGETS = Object.freeze({
  performance: 0.5,
  accessibility: 0.85,
  largestContentfulPaintMs: 4000,
  totalBlockingTimeMs: 600,
  cumulativeLayoutShift: 0.1,
});

/** A reading's whole allow-list — numbers and the page, never anything the page showed. */
export const LIGHTHOUSE_READING_KEYS = Object.freeze([
  "path",
  "name",
  "signedIn",
  "performance",
  "accessibility",
  "largestContentfulPaintMs",
  "totalBlockingTimeMs",
  "cumulativeLayoutShift",
  "firstContentfulPaintMs",
]);

function score(lhr, category) {
  const value = lhr?.categories?.[category]?.score;
  return typeof value === "number" ? value : null;
}

function numeric(lhr, audit) {
  const value = lhr?.audits?.[audit]?.numericValue;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Takes the numbers out of one Lighthouse result. `signedIn` is false when the page ended on the
 * sign-in screen: that reading is about the sign-in page, never about the page asked for. With no result
 * at all (`lhr` null) it is null and every number is null.
 */
export function readLighthouseResult(page, lhr) {
  let finalPath = "";
  try {
    finalPath = new URL(lhr?.finalDisplayedUrl ?? lhr?.finalUrl ?? "").pathname;
  } catch {
    finalPath = "";
  }
  return {
    path: page.path,
    name: page.name,
    // null: Lighthouse gave no result at all, so whether the session held is unknown.
    signedIn: lhr ? finalPath !== "" && !finalPath.startsWith("/login") : null,
    performance: score(lhr, "performance"),
    accessibility: score(lhr, "accessibility"),
    largestContentfulPaintMs: numeric(lhr, "largest-contentful-paint"),
    totalBlockingTimeMs: numeric(lhr, "total-blocking-time"),
    cumulativeLayoutShift: numeric(lhr, "cumulative-layout-shift"),
    firstContentfulPaintMs: numeric(lhr, "first-contentful-paint"),
  };
}

/** Each line of the budget a reading breaks, in words. A missing number is a break too, never a pass. */
export function overBudget(reading, budgets = LIGHTHOUSE_BUDGETS) {
  if (reading.signedIn === null) return ["Lighthouse could not measure the page at all"];
  if (!reading.signedIn) return ["the page ended on the sign-in screen, so nothing about it was measured"];
  const out = [];
  const low = (key, label) => {
    const value = reading[key];
    if (value === null) out.push(`${label} could not be read`);
    else if (value < budgets[key]) out.push(`${label} ${Math.round(value * 100)} is under ${Math.round(budgets[key] * 100)}`);
  };
  const high = (key, label, unit) => {
    const value = reading[key];
    if (value === null) out.push(`${label} could not be read`);
    else if (value > budgets[key]) out.push(`${label} ${formatValue(value, unit)} is over ${formatValue(budgets[key], unit)}`);
  };
  low("performance", "performance");
  low("accessibility", "accessibility");
  high("largestContentfulPaintMs", "largest paint", "ms");
  high("totalBlockingTimeMs", "blocking time", "ms");
  high("cumulativeLayoutShift", "layout shift", "");
  return out;
}

function formatValue(value, unit) {
  if (unit === "ms") return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
  return value.toFixed(3);
}

function cell(value, kind) {
  if (value === null || value === undefined) return "—";
  if (kind === "score") return String(Math.round(value * 100));
  if (kind === "ms") return formatValue(value, "ms");
  return value.toFixed(3);
}

/** The run summary: one row per page, numbers only, then each broken line in words. */
export function lighthouseSummaryMarkdown(readings, budgets = LIGHTHOUSE_BUDGETS) {
  const lines = [
    "## Page speed (Lighthouse, desktop, production)",
    "",
    `Budget: performance ≥ ${Math.round(budgets.performance * 100)} · accessibility ≥ ${Math.round(budgets.accessibility * 100)} · ` +
      `largest paint ≤ ${formatValue(budgets.largestContentfulPaintMs, "ms")} · blocking time ≤ ${formatValue(budgets.totalBlockingTimeMs, "ms")} · ` +
      `layout shift ≤ ${budgets.cumulativeLayoutShift}`,
    "",
    "| Page | Performance | Accessibility | Largest paint | Blocking time | Layout shift | Within budget |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const reading of readings) {
    const broken = overBudget(reading, budgets);
    // A page that ended on the sign-in screen measured the sign-in page: its numbers are not printed.
    const shown = reading.signedIn ? reading : {};
    lines.push(
      `| ${reading.name} (\`${reading.path}\`) | ${cell(shown.performance, "score")} | ${cell(shown.accessibility, "score")} | ` +
        `${cell(shown.largestContentfulPaintMs, "ms")} | ${cell(shown.totalBlockingTimeMs, "ms")} | ${cell(shown.cumulativeLayoutShift, "")} | ` +
        `${broken.length === 0 ? "yes" : "**no**"} |`,
    );
  }
  const breaks = readings.flatMap((reading) => overBudget(reading, budgets).map((line) => `- ${reading.name}: ${line}`));
  if (breaks.length > 0) lines.push("", "Over budget:", ...breaks);
  return `${lines.join("\n")}\n`;
}
