// Page speed of the real site, against the budget in scripts/lib/lighthouse-budgets.mjs.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────
//   node scripts/lighthouse-production.mjs
//
// Runs ONLY inside .github/workflows/synthetic-journeys.yml, after the journeys, on the first run of
// the day (or a dispatch with lighthouse=true). It needs the journeys' own sign-in: the `setup`
// project writes the synthetic Super Admin's session to tests/synthetic/.auth/admin.json, and this
// script hands those cookies to a fresh Chromium so Lighthouse reads each page signed in — no second
// sign-in, no new row in auth_login_attempts.
//
// 🔴 NEVER POINT IT AT THE APP FROM THIS LAPTOP. It drives a headless browser, and the owner's rule
// is that the app is opened only where he can watch it (~/.claude/CLAUDE.md). On the runner it is the
// same kind of thing the journeys already are: a monitor of production, read in the run log.
//
// 🔴 ONLY NUMBERS LEAVE: the result stays in memory, the run summary gets the scores and timings, and
// nothing is written to disk or uploaded (the repository is public). Why each budget line is what it
// is, and why this is not on every pull request: scripts/lib/lighthouse-budgets.mjs.
//
// Exit 0 every page within budget · 3 a page over budget · 1 nothing could be measured (no session
// file, no browser). The workflow step is continue-on-error, so no exit here can withhold a deploy.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import {
  LIGHTHOUSE_PAGES,
  lighthouseSummaryMarkdown,
  overBudget,
  readLighthouseResult,
} from "./lib/lighthouse-budgets.mjs";
import { refuseArguments } from "./lib/refuse-arguments.mjs";

refuseArguments({
  name: "lighthouse-production",
  usage:
    "node scripts/lighthouse-production.mjs\n" +
    "  Measures four production pages against scripts/lib/lighthouse-budgets.mjs. Takes no arguments.\n" +
    "  Runs only in .github/workflows/synthetic-journeys.yml, after the journeys, never from a laptop.",
  hints: ["to measure now, dispatch synthetic-journeys.yml with lighthouse=true"],
});

const AUTH_STATE_PATH = "tests/synthetic/.auth/admin.json";
const BASE_URL = (process.env.SYNTHETIC_BASE_URL || "https://phoenix-hr.satopharma.com").replace(/\/+$/, "");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

if (!fs.existsSync(AUTH_STATE_PATH)) {
  console.log(`::warning::Page speed was not measured: ${AUTH_STATE_PATH} is missing, so the journeys never signed in.`);
  process.exit(1);
}
const state = JSON.parse(fs.readFileSync(AUTH_STATE_PATH, "utf8"));
const host = new URL(BASE_URL).hostname;
// Only the site's own cookies, never another host's — the session goes nowhere but the site.
const cookies = (state.cookies ?? []).filter((cookie) => host === cookie.domain.replace(/^\./, "") || host.endsWith(cookie.domain));

const { chromium } = await import("playwright");
const { default: lighthouse, desktopConfig } = await import("lighthouse");

const port = await freePort();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "phoenix-lighthouse-"));
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  args: [`--remote-debugging-port=${port}`],
});
await context.addCookies(cookies);

const readings = [];
try {
  for (const page of LIGHTHOUSE_PAGES) {
    const url = `${BASE_URL}${page.path}`;
    try {
      // disableStorageReset: a storage reset would clear the session and measure the sign-in page.
      const result = await lighthouse(
        url,
        { port, logLevel: "error", output: "json", onlyCategories: ["performance", "accessibility"], disableStorageReset: true },
        desktopConfig,
      );
      readings.push(readLighthouseResult(page, result?.lhr));
    } catch (error) {
      console.log(`::warning::Page speed of ${page.path} could not be read: ${error instanceof Error ? error.message : String(error)}`);
      readings.push(readLighthouseResult(page, null));
    }
  }
} finally {
  await context.close();
  fs.rmSync(profile, { force: true, recursive: true });
}

const summary = lighthouseSummaryMarkdown(readings);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);

const over = readings.filter((reading) => overBudget(reading).length > 0);
for (const reading of over) {
  console.log(`::warning::Page speed over budget on ${reading.name} (${reading.path}): ${overBudget(reading).join("; ")}.`);
}
process.exit(over.length === 0 ? 0 : 3);
