// Knip, axe-core and Lighthouse (owner, 15 Dec 2026: "Knip   axe-core   Lighthouse CI").
//
//   1. KNIP is a report, never a gate: `report:dead-code` runs with --no-exit-code, no workflow runs it,
//      and its config never reads the frozen mobile app.
//   2. AXE-CORE runs inside the four fit harnesses on the page they already render: serious and critical
//      findings fail the harness, the rest are notes, and a positive control must fire first. The pane
//      script carries the same check for the browser pane.
//   3. LIGHTHOUSE reads production once a day inside the synthetic journeys: only pages a journey already
//      opens, only numbers leave (the repository is public), and the step can never withhold a deploy.
//
// Each invariant is asserted separately with its own message.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  AXE_FAILING_IMPACTS,
  AXE_NOTE_ONLY_RULES,
  AXE_WIDTHS,
  CONTROL_AXE,
  axeViolationLine,
  splitAxeViolations,
} from "../scripts/lib/fit-harness-axe.mjs";
import { paneMeasureScript } from "../scripts/lib/fit-harness-pane.mjs";
import {
  LIGHTHOUSE_BUDGETS,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_READING_KEYS,
  lighthouseSummaryMarkdown,
  overBudget,
  readLighthouseResult,
} from "../scripts/lib/lighthouse-budgets.mjs";

const read = (path: string) => readFileSync(path, "utf8");

/** The block of YAML belonging to one named step, up to the next step at the same indent. */
function step(source: string, name: string): string {
  const start = source.indexOf(`      - name: ${name}`);
  assert.notEqual(start, -1, `synthetic-journeys.yml no longer has a step named "${name}".`);
  const rest = source.slice(start + 1);
  const nextAt = rest.indexOf("\n      - name: ");
  return nextAt === -1 ? rest : rest.slice(0, nextAt);
}

function lhr(path: string, performance: number, lcp: number) {
  return {
    finalDisplayedUrl: `https://phoenix-hr.satopharma.com${path}`,
    categories: { performance: { score: performance }, accessibility: { score: 0.93 } },
    audits: {
      "largest-contentful-paint": { numericValue: lcp },
      "total-blocking-time": { numericValue: 120 },
      "cumulative-layout-shift": { numericValue: 0.01 },
      "first-contentful-paint": { numericValue: 800 },
      "final-screenshot": { details: { data: "data:image/jpeg;base64,SECRET" } },
    },
  };
}

export function runDevQualityToolsTests() {
  // ── 1. Knip ─────────────────────────────────────────────────────────────────────────────────────
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.devDependencies.knip, "6.56.0", "knip is pinned to an exact version");
  assert.match(pkg.scripts["report:dead-code"] ?? "", /^knip --no-exit-code$/, "the dead-code report never exits red — it is a report, not a gate");
  const knip = JSON.parse(read("knip.json"));
  assert.ok(knip.ignore.includes("mobile/**"), "Knip never reads the frozen mobile app");
  for (const workflow of readdirSync(".github/workflows")) {
    assert.ok(!/\bknip\b/.test(read(join(".github/workflows", workflow))), `${workflow}: Knip is a report someone runs, never a CI step`);
  }

  // ── 2. axe-core in the fit harnesses ───────────────────────────────────────────────────────────
  assert.equal(pkg.devDependencies["axe-core"], "4.14.1", "axe-core is pinned to an exact version");
  assert.deepEqual([...AXE_FAILING_IMPACTS].sort(), ["critical", "serious"], "only serious and critical findings fail a harness");
  assert.deepEqual([...AXE_WIDTHS], [375, 1280], "accessibility is read at the phone and at a laptop");
  const { failing, notes } = splitAxeViolations([
    { id: "color-contrast", impact: "serious", help: "Elements must meet minimum color contrast ratio thresholds", count: 4, targets: ["td > span"] },
    { id: "image-alt", impact: "critical", help: "Images must have alternative text", count: 2, targets: ["img"] },
    { id: "button-name", impact: "critical", help: "Buttons must have discernible text", count: 1, targets: [] },
    { id: "heading-order", impact: "moderate", help: "Heading levels should only increase by one", count: 1, targets: ["h3"] },
  ]);
  assert.deepEqual(failing.map((violation) => violation.id), ["color-contrast", "image-alt", "button-name"], "serious and critical fail — colour contrast included, since the house colours were darkened (owner, 15 Dec 2026)");
  assert.deepEqual(notes.map((violation) => violation.id), ["heading-order"], "a moderate finding is a note");
  assert.deepEqual(Object.keys(AXE_NOTE_ONLY_RULES), [], "no serious rule is counted-but-not-failed — one may join only on the owner's word");
  assert.equal(
    axeViolationLine(failing[0]),
    "serious  color-contrast ×4 — Elements must meet minimum color contrast ratio thresholds (td > span)",
    "a finding prints its impact, rule, count, help and where",
  );
  assert.match(CONTROL_AXE, /<img [^>]*>/, "the control plants an image with no alternative text");
  assert.match(CONTROL_AXE, /<button type="button"><\/button>/, "and a button with no name");
  assert.match(CONTROL_AXE, /probe\.remove\(\)/, "and always takes them out again");
  for (const harness of ["measure-rankings-fit", "measure-needs-you-fit", "measure-cv-lookup-fit", "measure-production-planning-fit"]) {
    const source = read(`scripts/${harness}.mjs`);
    assert.match(source, /import \{ AXE_WIDTHS, auditAccessibility(, axePaneScript)? \} from "\.\/lib\/fit-harness-axe\.mjs";/, `${harness} imports the accessibility check`);
    assert.match(source, /await auditAccessibility\((page|tab), \{ label: .*, fail \}\)/, `${harness} runs it, and its findings count as the harness's failures`);
  }
  assert.match(read("scripts/measure-cv-lookup-fit.mjs"), /harness\(css, SERVE_ONLY \? axePaneScript\(\) : ""\)/, "CV Lookup --serve carries axe too, though it has no fit READ of its own for the pane");
  const pane = paneMeasureScript({ READ: "1" });
  assert.match(pane, /window\.__axe = /, "a page served with --serve carries window.__axe() for the browser pane");
  assert.match(pane, /window\.__axeControl = /, "and the control beside it");
  assert.ok(pane.includes("axe.run"), "and axe-core itself");
  assert.equal((pane.match(/<\/script>/g) ?? []).length, 3, "three whole script tags: the fit readings, axe-core, then the two helpers");

  // ── 3. Lighthouse against production ───────────────────────────────────────────────────────────
  assert.equal(pkg.devDependencies.lighthouse, "13.8.0", "lighthouse is pinned to an exact version");
  const journeyRoutes = readdirSync("tests/synthetic/journeys")
    .map((file) => read(join("tests/synthetic/journeys", file)))
    .join("\n");
  for (const page of LIGHTHOUSE_PAGES) {
    assert.ok(journeyRoutes.includes(`route: "${page.path}"`), `${page.path} is measured only because a synthetic journey already opens it — so Lighthouse adds no write`);
  }

  const good = readLighthouseResult(LIGHTHOUSE_PAGES[0], lhr("/admin", 0.81, 1900));
  assert.deepEqual(Object.keys(good).sort(), [...LIGHTHOUSE_READING_KEYS].sort(), "a reading carries its allow-list only — no screenshot, no page text");
  assert.ok(!JSON.stringify(good).includes("SECRET"), "the result's screenshot never reaches a reading");
  assert.deepEqual(overBudget(good), [], "a page inside every line of the budget reads clean");

  const slow = readLighthouseResult(LIGHTHOUSE_PAGES[1], lhr("/employee-360", 0.41, 5200));
  assert.deepEqual(overBudget(slow), ["performance 41 is under 50", "largest paint 5.2 s is over 4.0 s"], "each broken line is named in words");

  const signedOut = readLighthouseResult(LIGHTHOUSE_PAGES[2], lhr("/login", 0.99, 500));
  assert.equal(signedOut.signedIn, false, "a page that ended on the sign-in screen is not a reading of the page asked for");
  assert.deepEqual(overBudget(signedOut), ["the page ended on the sign-in screen, so nothing about it was measured"], "and it is never a pass");

  const nothing = readLighthouseResult(LIGHTHOUSE_PAGES[3], null);
  assert.equal(nothing.signedIn, null, "no result at all is unknown, not signed out");
  assert.deepEqual(overBudget(nothing), ["Lighthouse could not measure the page at all"], "and a missing number is never a pass");

  const summary = lighthouseSummaryMarkdown([good, slow, signedOut, nothing]);
  assert.ok(!summary.includes("data:image"), "the public run summary carries numbers, never a picture");
  assert.match(summary, /\| Admin home \(`\/admin`\) \| 81 \| 93 \| 1\.9 s \| 120 ms \| 0\.010 \| yes \|/, "a clean row prints its numbers");
  assert.match(summary, /\| Vacation control \(`\/leave-management\/vacation-control`\) \| — \| — \| — \| — \| — \| \*\*no\*\* \|/, "the sign-in page's numbers are never printed as the page's");
  assert.equal(LIGHTHOUSE_BUDGETS.cumulativeLayoutShift, 0.1, "layout shift holds Google's 'good' line");

  const script = read("scripts/lighthouse-production.mjs");
  assert.ok(!/writeFileSync|createWriteStream|output:\s*"html"/.test(script), "the script writes no report file — only the run summary");
  assert.match(script, /fs\.appendFileSync\(process\.env\.GITHUB_STEP_SUMMARY, summary\)/, "the summary is the one thing it writes");
  assert.match(script, /disableStorageReset: true/, "the session survives, so the page is measured signed in");
  assert.match(script, /refuseArguments\(\{/, "it takes no arguments, so any flag is refused before it runs");

  const workflow = read(".github/workflows/synthetic-journeys.yml");
  const measure = step(workflow, "Measure page speed (Lighthouse)");
  assert.match(measure, /^\s*continue-on-error:\s*true\s*$/m, "🔴 the Lighthouse step can never turn the job red and withhold a production deploy");
  assert.match(measure, /^\s*timeout-minutes:\s*\d+\s*$/m, "and it carries its own timeout under the job's ceiling");
  assert.match(measure, /^\s*id:\s*lighthouse\s*$/m, "it has an id");
  assert.match(measure, /steps\.lighthouse-day\.outputs\.measure == 'true'/, "it runs only when the day's first run (or a hand-started one) asks for it");
  const decide = step(workflow, "Decide whether page speed is measured on this run");
  assert.match(decide, /steps\.journeys\.outcome == 'success'/, "only after the journeys passed — with production broken, a speed reading means nothing");
  assert.match(decide, /TZ=Africa\/Cairo date \+%H/, "the first run of the day is told by the Cairo clock");
  assert.ok(!/lighthouse/i.test(step(workflow, "Upload Playwright report")), "no Lighthouse output is ever uploaded");
}
