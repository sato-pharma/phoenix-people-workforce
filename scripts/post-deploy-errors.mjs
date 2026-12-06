// scripts/post-deploy-errors.mjs: after a merge reaches production, did it bring a NEW error?
//
// Usage:
//   node scripts/post-deploy-errors.mjs <pr>            one reading
//   node scripts/post-deploy-errors.mjs <pr> --wait     re-read every 90 s until the window is covered or a new
//                                                       error shows (run it with run_in_background: true)
//   --window <minutes>   how long the merge must have served before CLEAN can be said (default 15)
//   --sha <merge sha>    instead of a PR number
//   --json               the whole reading, machine-readable
//
// Exit: 0 clean · 1 new errors · 2 too early (NOT a pass) · 3 not live · 4 not merged · 5 cannot tell.
//
// READ-ONLY EVERYWHERE: GitHub over REST (the PR, the compare, the production deployments), the production health
// probe, and the production app_error_events table. That table is read with the service role from .env.local when its
// URL names production. Without that key, or with a URL naming another project, it goes through the Supabase
// Management API's read-only query. That is how a Claude Code cloud session reads it: no service key, the network
// proxy adds the credential, and GraphQL is refused there, so `gh pr view` is never used. It writes nothing anywhere.
// The ship skill runs it after verify-shipped.mjs answers SHIPPED (.claude/skills/ship/SKILL.md, phase 7b). The
// decisions live in scripts/lib/post-deploy-errors.mjs.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { REPO } from "./required-check-names.mjs";
import {
  BASELINE_DAYS,
  DEFAULT_WINDOW_MINUTES,
  EXIT,
  classifyErrors,
  errorRowFilters,
  errorRowSql,
  errorTableSource,
  goLiveFrom,
  hasProductionSuccess,
  postDeployVerdict,
  readErrorRows,
  readErrorRowsViaManagementApi,
} from "./lib/post-deploy-errors.mjs";

refuseUnknownFlags({
  name: "post-deploy-errors",
  entry: import.meta.url,
  known: ["--wait", "--window", "--sha", "--json"],
  hints: [
    "one reading:        node scripts/post-deploy-errors.mjs <pr>",
    "watch the window:   node scripts/post-deploy-errors.mjs <pr> --wait   (in the background)",
  ],
});

const HEALTHZ = "https://phoenix-hr.satopharma.com/api/healthz";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POLL_MS = 90_000;
// This laptop's resolver stalls on about one lookup of the production domain in seven (measured 24 Oct 2026: the
// failing probes never connected, while the ones that did answered in a quarter of a second). One stall used to
// turn a whole reading into CANNOT TELL, so the probe gets three short tries before it gives up.
const HEALTHZ_TRIES = 3;
const HEALTHZ_TRY_MS = 8_000;
const WAIT_SLACK_MINUTES = 30;

const argv = process.argv.slice(2);
const flagValue = (flag) => {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
};
const asJson = argv.includes("--json");
const wait = argv.includes("--wait");
const windowMinutes = Number(flagValue("--window") ?? DEFAULT_WINDOW_MINUTES);
const shaArg = flagValue("--sha");
const prArg = argv.find((a, i) => /^\d+$/.test(a) && argv[i - 1] !== "--window");

if (!Number.isFinite(windowMinutes) || windowMinutes <= 0 || (!prArg && !shaArg)) {
  console.error("usage: node scripts/post-deploy-errors.mjs <pr> [--wait] [--window <minutes>] [--json]   (or --sha <merge sha>)");
  process.exit(EXIT.CANNOT_TELL);
}

// A cloud session reaches the internet only through the proxy named in HTTPS_PROXY, and Node's fetch ignores that
// variable unless NODE_USE_ENV_PROXY is set when Node starts (Node 22.21+, 24.5+). So the script starts itself once
// more with it set. Without it the Management API host does not even resolve (ENOTFOUND, measured 6 Dec 2026).
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const child = spawnSync(
    process.execPath,
    ["--disable-warning=UNDICI-EHPA", ...process.execArgv, fileURLToPath(import.meta.url), ...argv],
    { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } },
  );
  process.exit(child.status ?? EXIT.CANNOT_TELL);
}

// Loaded by hand rather than via a dependency, as backfill-cvs-to-drive.mjs does: this runs from a bare worktree,
// where `pnpm exec` is banned. A variable already set in the environment wins.
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(path.join(ROOT, ".env.local"));

// The repo's own noise rules, never a copy of them (browser-noise.ts imports through the `@/` alias, so the test
// suite's alias loader is registered first; it resolves from the working directory, hence the chdir). If they
// cannot load, every row is judged, which only makes the report noisier: the browser's network wording is in
// every week's baseline, so it reads as recurring, never as new.
const TS_AS_MODULE = `export async function load(url, context, nextLoad) {
  if (!context.format && /\.tsx?$/.test(new URL(url).pathname)) return nextLoad(url, { ...context, format: "module-typescript" });
  return nextLoad(url, context);
}`;

async function loadClassifiers() {
  try {
    process.chdir(ROOT);
    register(pathToFileURL(path.join(ROOT, "tests/alias-loader.mjs")).href);
    // Registered last, so it runs first: a .ts file is loaded as TypeScript ESM outright, instead of Node guessing
    // and printing a "reparsing as ES module" warning on every run (the repo's package.json declares no type).
    register(`data:text/javascript,${encodeURIComponent(TS_AS_MODULE)}`);
    const noise = await import(pathToFileURL(path.join(ROOT, "src/lib/error-monitor/browser-noise.ts")).href);
    const refusal = await import(pathToFileURL(path.join(ROOT, "src/lib/error-monitor/expected-refusal.ts")).href);
    return { classifiers: { isBrowserNoiseMessage: noise.isBrowserNoiseMessage, isModuleLockRefusal: refusal.isModuleLockRefusal }, note: null };
  } catch (error) {
    return { classifiers: null, note: `the noise rules did not load (${error instanceof Error ? error.message : String(error)}); every row was judged` };
  }
}

function gh(args) {
  try {
    return JSON.parse(execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }));
  } catch {
    return null;
  }
}

const cairo = (iso) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) + " Cairo"
    : "unknown";
const short = (sha) => String(sha ?? "").slice(0, 9);

async function readLiveRevision() {
  for (let attempt = 1; attempt <= HEALTHZ_TRIES; attempt += 1) {
    try {
      const res = await fetch(HEALTHZ, { signal: AbortSignal.timeout(HEALTHZ_TRY_MS), headers: { "cache-control": "no-cache" } });
      const revision = (await res.json())?.revision ?? null;
      if (revision) return revision;
    } catch {
      // a stalled lookup or a refused connection: try again
    }
    if (attempt < HEALTHZ_TRIES) await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return null;
}

// The first moment THIS run saw production serving something that carries the merge. goLiveFrom takes it when
// Railway never posted a success for any of those releases (see its comment).
let firstSeenServingAt = null;

async function readOnce(classifierLoad) {
  const out = { pr: prArg ? Number(prArg) : null, windowMinutes, readAt: new Date().toISOString(), notes: [] };
  if (classifierLoad.note) out.notes.push(classifierLoad.note);

  // 1 · the merge
  if (shaArg) {
    // Always the FULL sha. Releases on error rows are stamped with all 40
    // characters, so a short `--sha` matched none of them: the merge's own errors fell into the
    // baseline and the verdict read CLEAN (code review, 19 Oct 2026).
    const commit = gh(["api", `repos/${REPO}/commits/${shaArg}`]);
    if (!commit?.sha) return { ...out, verdict: { code: EXIT.CANNOT_TELL, label: "CANNOT TELL", note: `GitHub could not resolve --sha ${shaArg} to a commit` } };
    out.mergeSha = commit.sha;
  } else {
    // REST, never `gh pr view`: that is GraphQL, which a cloud session is refused (HTTP 403), so every reading there
    // said CANNOT TELL (5 Dec 2026, PR #933). A merged PR is `closed` with `merged_at`, and only then is
    // `merge_commit_sha` the merge, the same read as verify-shipped.mjs.
    const view = gh(["api", `repos/${REPO}/pulls/${prArg}`]);
    if (!view?.number) return { ...out, verdict: { code: EXIT.CANNOT_TELL, label: "CANNOT TELL", note: "GitHub could not read the PR" } };
    out.title = view.title;
    out.mergedAt = view.merged_at ?? null;
    out.mergeSha = view.merged_at ? (view.merge_commit_sha ?? null) : null;
    if (!out.mergedAt || !out.mergeSha) return { ...out, verdict: postDeployVerdict({ merged: false }) };
  }

  // 2 · what production serves, and whether it carries the merge
  out.liveRevision = await readLiveRevision();
  if (!out.liveRevision) return { ...out, verdict: { code: EXIT.CANNOT_TELL, label: "CANNOT TELL", note: "the production health probe gave no revision" } };
  let releases = [out.mergeSha];
  if (out.liveRevision !== out.mergeSha) {
    const compare = gh(["api", `repos/${REPO}/compare/${out.mergeSha}...${out.liveRevision}`]);
    if (!compare) return { ...out, verdict: { code: EXIT.CANNOT_TELL, label: "CANNOT TELL", note: "GitHub could not compare the merge with the live revision" } };
    if (compare.status !== "ahead" && compare.status !== "identical") return { ...out, verdict: postDeployVerdict({ live: false }) };
    releases = [out.mergeSha, ...(compare.commits ?? []).map((c) => c.sha)];
  }
  out.releases = [...new Set(releases)];
  firstSeenServingAt ??= out.readAt;

  // 3 · since when the merge has served: the first production `success` of any release that carries it
  const deployments = [];
  for (const sha of out.releases) {
    for (const d of gh(["api", `repos/${REPO}/deployments?sha=${sha}&per_page=10`]) ?? []) {
      deployments.push({ environment: d.environment, statuses: gh(["api", `repos/${REPO}/deployments/${d.id}/statuses`]) ?? [] });
    }
  }
  out.liveSince = goLiveFrom(deployments, firstSeenServingAt);
  if (!hasProductionSuccess(deployments)) {
    out.notes.push(
      `Railway posted no production success for any release carrying the merge (a row that reads failure while its commit serves is CARRIED), so the time is this run's first reading that saw production serving it, ${cairo(firstSeenServingAt)}` +
        (wait ? "" : "; one reading cannot time it, so run it with --wait"),
    );
  }
  out.liveMinutes = out.liveSince ? Math.max(0, Math.floor((Date.now() - Date.parse(out.liveSince)) / 60_000)) : null;

  // 4 · the app's own error table, on PRODUCTION: the service role only beside a production URL, else the
  // Management API's read-only query (errorTableSource says why)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const source = errorTableSource({ supabaseUrl, serviceKey });
  if (source.note) out.notes.push(source.note);
  let appRead = false;
  try {
    const baselineSince = new Date(Date.now() - BASELINE_DAYS * 86_400_000).toISOString();
    let examined;
    let baseline;
    if (source.kind === "rest") {
      const filters = errorRowFilters({ releases: out.releases, baselineSince });
      examined = await readErrorRows({ supabaseUrl, serviceKey, filters: filters.examined });
      baseline = await readErrorRows({ supabaseUrl, serviceKey, filters: filters.baseline });
    } else {
      const sql = errorRowSql({ releases: out.releases, baselineSince });
      const accessToken = process.env.SUPABASE_ACCESS_TOKEN || null;
      examined = await readErrorRowsViaManagementApi({ sql: sql.examined, accessToken });
      baseline = await readErrorRowsViaManagementApi({ sql: sql.baseline, accessToken });
    }
    out.app = { rows: examined.length, baselineRows: baseline.length, ...classifyErrors({ examined, baseline, classifiers: classifierLoad.classifiers }) };
    appRead = true;
  } catch (error) {
    out.notes.push(`the error table read failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  out.verdict = postDeployVerdict({ appRead, fresh: out.app?.fresh ?? [], liveMinutes: out.liveMinutes, windowMinutes });
  return out;
}

function render(out) {
  const L = [];
  L.push(`post-deploy errors: ${out.pr ? `PR ${out.pr}` : "merge"}${out.title ? ` "${out.title}"` : ""}${out.mergeSha ? ` · merge ${short(out.mergeSha)}` : ""}`);
  if (out.liveRevision) L.push(`  serving        ${short(out.liveRevision)}${out.releases ? `, carries the merge · live since ${cairo(out.liveSince)}${out.liveMinutes !== null && out.liveMinutes !== undefined ? `, ${out.liveMinutes} min` : ""}` : ""}`);
  if (out.releases) L.push(`  releases read  ${out.releases.map(short).join(", ")}`);
  if (out.app) {
    const recurringRows = out.app.recurring.reduce((n, g) => n + g.count, 0);
    L.push(`  error table    ${out.app.rows} rows in these releases: ${out.app.fresh.length} new, ${out.app.recurring.length} recurring (${recurringRows} rows), ${out.app.noise} noise · baseline ${out.app.baselineRows} rows over ${BASELINE_DAYS} days`);
    for (const g of out.app.fresh) {
      L.push(`  NEW  ${g.source} · ${g.message}  (in ${g.releases.map(short).join(", ") || "no release"})`);
      L.push(`       ${g.count}× · first ${cairo(g.firstAt)} · last ${cairo(g.lastAt)}${g.modules.length ? ` · ${g.modules.join(", ")}` : ""}${g.routes.length ? ` · ${g.routes.slice(0, 5).join(", ")}` : ""}`);
    }
    for (const g of out.app.recurring.slice(0, 5)) L.push(`  recurring  ${g.count}× ${g.source} · ${g.message}`);
  }
  for (const note of out.notes) L.push(`  note           ${note}`);
  L.push(`VERDICT: ${out.verdict.label} (${out.verdict.code}): ${out.verdict.note}`);
  return L.join("\n");
}

const classifierLoad = await loadClassifiers();
const startedAt = Date.now();
let reading = await readOnce(classifierLoad);
if (wait) {
  const capMs = (windowMinutes + WAIT_SLACK_MINUTES) * 60_000;
  const settled = (r) => [EXIT.CLEAN, EXIT.NEW, EXIT.NOT_MERGED].includes(r.verdict.code);
  while (!settled(reading) && Date.now() - startedAt < capMs) {
    console.error(`post-deploy-errors: ${reading.verdict.label}, reading again in ${POLL_MS / 1000} s (${reading.verdict.note})`);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    reading = await readOnce(classifierLoad);
  }
  if (!settled(reading)) reading.notes.push(`gave up waiting after ${Math.round((Date.now() - startedAt) / 60_000)} minutes: this last reading is NOT a pass`);
}
console.log(asJson ? JSON.stringify(reading, null, 2) : render(reading));
process.exit(reading.verdict.code);
