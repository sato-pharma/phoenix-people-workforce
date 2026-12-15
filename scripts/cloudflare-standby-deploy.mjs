#!/usr/bin/env node
// Deploy Phoenix's standby scheduler to Cloudflare Workers (owner, 15 Dec 2026).
//
//   node scripts/cloudflare-standby-deploy.mjs           deploy the Worker and hand it the cron secret
//   node scripts/cloudflare-standby-deploy.mjs --check   say what is deployed, change nothing
//
// What it does, in order:
//   1. reads production's CRON_SECRET from Railway (the Railway CLI's own sign-in) — never printed;
//   2. `wrangler deploy` from cloudflare/standby-scheduler/ (the Worker and its */10 cron trigger);
//   3. `wrangler secret put CRON_SECRET`, the value sent through stdin, never on a command line.
//
// It uses the Wrangler CLI's own Cloudflare sign-in. When that has expired it stops and says so: the
// sign-in (`wrangler login`) opens a Cloudflare page in the browser that only the account owner can
// approve. Re-run this after any CRON_SECRET rotation, or the Worker's calls are refused and its
// heartbeat (phoenix-cloudflare-standby) goes stale, which the sweep then reports.
// Why the Worker exists: src/lib/observability/standby-scheduler.ts.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ entry: import.meta.url, known: ["--check"], name: "cloudflare-standby-deploy" });

const WORKER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "cloudflare", "standby-scheduler");
const RAILWAY_PROJECT_ID = "dc218ad3-99b7-4aff-be38-953a57524a71";
const WEB_SERVICE = "phoenix-people-workforce";
const shell = process.platform === "win32";

function stop(message) {
  console.error(`STOP: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  return spawnSync(command, args, { cwd: WORKER_DIR, encoding: "utf8", shell, ...options });
}

const who = run("wrangler", ["whoami"], { env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } });
if (who.status !== 0 || /Not logged in|not authenticated/i.test(`${who.stdout}${who.stderr}`)) {
  stop("the Cloudflare sign-in for Wrangler has expired. Run `wrangler login` once (it opens Cloudflare in the browser), then run this again.");
}

if (process.argv.includes("--check")) {
  const deployments = run("wrangler", ["deployments", "list"], { env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } });
  console.log(deployments.stdout || deployments.stderr);
  process.exit(deployments.status ?? 1);
}

const variables = run(
  "railway",
  ["variables", "--json", "--service", WEB_SERVICE, "--environment", "production", "--project", RAILWAY_PROJECT_ID],
  { cwd: process.cwd() },
);
let cronSecret = "";
try {
  cronSecret = String(JSON.parse(variables.stdout).CRON_SECRET ?? "").trim();
} catch {
  stop("could not read production's settings from Railway. Is the Railway CLI signed in? (railway login)");
}
if (!cronSecret) stop("production has no CRON_SECRET on Railway, so the Worker would be refused.");

const deploy = run("wrangler", ["deploy"], { stdio: ["ignore", "inherit", "inherit"] });
if (deploy.status !== 0) stop(`wrangler deploy failed (exit ${deploy.status}).`);

const secret = run("wrangler", ["secret", "put", "CRON_SECRET"], { input: cronSecret, stdio: ["pipe", "inherit", "inherit"] });
if (secret.status !== 0) stop(`the Worker is deployed but did not take CRON_SECRET (exit ${secret.status}). Run this again.`);

console.log("Done: phoenix-standby-scheduler is deployed, runs every 10 minutes and holds production's CRON_SECRET.");
