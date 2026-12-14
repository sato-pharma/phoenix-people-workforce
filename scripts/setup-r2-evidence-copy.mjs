#!/usr/bin/env node
/**
 * One command that sets up the off-site copy of the evidence photos in Cloudflare R2 (owner, 14 Dec 2026:
 * "automate this", about the R2 setup).
 *
 *   node scripts/setup-r2-evidence-copy.mjs
 *
 * Run it in YOUR OWN terminal: it asks for one Cloudflare key without showing it, and every secret it makes
 * goes straight to Railway through stdin, so no key is ever printed, written to a file or put on a command line.
 *
 * Before it, two things only a person can do in the Cloudflare dashboard:
 *   1. R2 Object Storage → turn R2 on (Cloudflare wants a card on file, even for the free 10 GB).
 *   2. My Profile → API Tokens → Create Token → Custom token with
 *        Account · Workers R2 Storage · Edit      (to make the bucket)
 *        User    · API Tokens         · Edit      (to make the bucket's own key, and to delete this one after)
 *      That is the "setup key" this script asks for. It deletes it at the end, so it is used exactly once.
 *
 * What it does, in order. It is safe to run again: the bucket is reused, and each run makes a fresh bucket key
 * and replaces the four settings (a run that stops after step 3 leaves that one key unused in Cloudflare):
 *   1. Reads the setup key's own id and the Cloudflare account.
 *   2. Makes the bucket `phoenix-evidence` in Western Europe (location hint WEUR, the DEFAULT jurisdiction —
 *      never the "eu" jurisdiction, whose different host `src/lib/offsite-copy/r2.ts` does not speak).
 *   3. Makes an API token that can read, write and list objects in THAT bucket only, and turns it into the
 *      S3 pair R2 documents: access key = the token's id, secret = SHA-256 of the token's value.
 *   4. Proves the pair works by listing the bucket with the app's own signer (`listR2Objects`).
 *   5. Sets R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_EVIDENCE_BUCKET on the WORKER
 *      (`phoenix-workforce-worker`, production) — the first three without a deploy, the last with one.
 *   6. Deletes the setup key.
 *
 * It never deletes a bucket, an object or any other token.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({ name: "setup-r2-evidence-copy", entry: import.meta.url, known: ["--account"] });

export const BUCKET = "phoenix-evidence";
export const LOCATION_HINT = "weur";
export const WORKER_SERVICE = "phoenix-workforce-worker";
export const RAILWAY_PROJECT_ID = "dc218ad3-99b7-4aff-be38-953a57524a71";
export const BUCKET_TOKEN_NAME = "Phoenix evidence off-site copy (worker)";
export const OBJECT_WRITE_GROUP = "Workers R2 Storage Bucket Item Write";
const API = "https://api.cloudflare.com/client/v4";

/** The policy resource R2 documents for one bucket in the default jurisdiction. */
export function r2BucketResource(accountId, bucket) {
  return `com.cloudflare.edge.r2.bucket.${accountId}_default_${bucket}`;
}

/** R2's S3 pair from an API token: access key = its id, secret = SHA-256 (hex) of its value. */
export function s3CredentialsFromToken(token) {
  if (!token?.id || !token?.value) throw new Error("Cloudflare returned a token with no id or value");
  return { accessKeyId: token.id, secretAccessKey: createHash("sha256").update(token.value, "utf8").digest("hex") };
}

/** Exactly one account, or the one whose id was given; anything else is a question for the person. */
export function pickAccount(accounts, wantedId) {
  if (wantedId) {
    const hit = accounts.find((a) => a.id === wantedId);
    if (!hit) throw new Error(`the setup key cannot see account ${wantedId}`);
    return hit;
  }
  if (accounts.length === 1) return accounts[0];
  if (accounts.length === 0) throw new Error("the setup key can see no Cloudflare account — give it the account under Account Resources");
  throw new Error(`the setup key sees ${accounts.length} accounts (${accounts.map((a) => a.name).join(", ")}); run again with --account <id>`);
}

/** The variables the worker needs, in the order they are set: the deploying one last. */
export function workerVariables({ accountId, accessKeyId, secretAccessKey, bucket }) {
  return [
    ["R2_ACCOUNT_ID", accountId],
    ["R2_ACCESS_KEY_ID", accessKeyId],
    ["R2_SECRET_ACCESS_KEY", secretAccessKey],
    ["R2_EVIDENCE_BUCKET", bucket],
  ];
}

function askHidden(prompt) {
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error("stdin is not a terminal, so the key cannot be hidden — run this in your own PowerShell"));
  }
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = "";
    const done = (fn) => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off("data", onData);
      process.stdout.write("\n");
      fn();
    };
    const onData = (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n" || char === "\u0004") return done(() => (value ? resolve(value.trim()) : reject(new Error("nothing typed"))));
        if (char === "\u0003") return done(() => reject(new Error("cancelled")));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    process.stdin.on("data", onData);
  });
}

async function cf(key, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { ok: response.ok && json.success !== false, status: response.status, result: json.result, errors: json.errors ?? [] };
}

const describe = (r) => r.errors.map((e) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${r.status}`;

function stop(message) {
  console.error(`\nSTOPPED — ${message}`);
  process.exit(1);
}

async function main() {
  const accountArg = process.argv.indexOf("--account");
  const wantedAccount = accountArg > 0 ? process.argv[accountArg + 1] : undefined;

  console.log("Phoenix — Cloudflare R2 setup for the off-site copy of the evidence photos\n");
  const key = await askHidden("Paste the Cloudflare setup key and press Enter (it is not shown): ").catch((e) => stop(e.message));

  const verify = await cf(key, "GET", "/user/tokens/verify");
  if (!verify.ok) stop(`Cloudflare did not accept that key (${describe(verify)}). Copy it again from the dashboard.`);
  const setupKeyId = verify.result.id;

  const accounts = await cf(key, "GET", "/accounts?per_page=50");
  if (!accounts.ok) stop(`could not read the Cloudflare account (${describe(accounts)}).`);
  let account;
  try {
    account = pickAccount(accounts.result ?? [], wantedAccount);
  } catch (error) {
    stop(error.message);
  }
  console.log(`1/6 Cloudflare account: ${account.name}`);

  const existing = await cf(key, "GET", `/accounts/${account.id}/r2/buckets/${BUCKET}`);
  if (existing.ok) {
    console.log(`2/6 Bucket ${BUCKET} already exists (location ${existing.result?.location ?? "unknown"}) — reused.`);
  } else {
    const made = await cf(key, "POST", `/accounts/${account.id}/r2/buckets`, { name: BUCKET, locationHint: LOCATION_HINT, storageClass: "Standard" });
    if (!made.ok) {
      const text = describe(made);
      if (/enable R2|10042/i.test(text)) stop("R2 is not turned on yet. Cloudflare dashboard → R2 Object Storage → turn it on (it asks for a card), then run this again.");
      if (/permission|auth|10000/i.test(text)) stop(`the setup key may not make buckets (${text}). It needs Account · Workers R2 Storage · Edit.`);
      stop(`the bucket could not be made (${text}).`);
    }
    console.log(`2/6 Bucket ${BUCKET} made in Western Europe.`);
  }

  const groups = await cf(key, "GET", "/user/tokens/permission_groups");
  if (!groups.ok) stop(`could not read the token permission list (${describe(groups)}). The setup key needs User · API Tokens · Edit.`);
  const group = (groups.result ?? []).find((g) => g.name === OBJECT_WRITE_GROUP);
  if (!group) stop(`Cloudflare no longer lists the permission "${OBJECT_WRITE_GROUP}".`);

  const token = await cf(key, "POST", "/user/tokens", {
    name: BUCKET_TOKEN_NAME,
    policies: [{ effect: "allow", resources: { [r2BucketResource(account.id, BUCKET)]: "*" }, permission_groups: [{ id: group.id }] }],
  });
  if (!token.ok) stop(`the bucket's key could not be made (${describe(token)}). The setup key needs User · API Tokens · Edit.`);
  const { accessKeyId, secretAccessKey } = s3CredentialsFromToken(token.result);
  console.log(`3/6 Made the key "${BUCKET_TOKEN_NAME}": read, write and list in ${BUCKET} only.`);

  const { listR2Objects } = await import("../src/lib/offsite-copy/r2.ts");
  const config = { accountId: account.id, accessKeyId, secretAccessKey, bucket: BUCKET };
  let proven = false;
  let lastError = "";
  for (let attempt = 1; attempt <= 6 && !proven; attempt += 1) {
    try {
      const objects = await listR2Objects(config, "");
      console.log(`4/6 The new key lists the bucket (${objects.size} file(s) in it now).`);
      proven = true;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await new Promise((r) => setTimeout(r, 5000)); // a new token can take a few seconds to reach R2
    }
  }
  if (!proven) stop(`the new key could not list the bucket after 30 seconds (${lastError}). Nothing was set on Railway; run this again.`);

  const variables = workerVariables({ accountId: account.id, accessKeyId, secretAccessKey, bucket: BUCKET });
  for (const [index, [name, value]] of variables.entries()) {
    const last = index === variables.length - 1;
    const args = ["variable", "set", name, "--stdin", "--service", WORKER_SERVICE, "--environment", "production", "--project", RAILWAY_PROJECT_ID];
    if (!last) args.push("--skip-deploys");
    const railway = spawnSync("railway", args, { encoding: "utf8", input: value, shell: process.platform === "win32" });
    if (railway.error || railway.status !== 0) {
      stop(`Railway did not take ${name} (exit ${railway.status ?? "none"}). Is the Railway CLI signed in? (railway login). Run this again — it reuses the bucket.`);
    }
  }
  console.log(`5/6 Railway: the four R2_* settings are on ${WORKER_SERVICE} (production), sent through stdin; the worker is redeploying.`);

  const removed = await cf(key, "DELETE", `/user/tokens/${setupKeyId}`);
  if (removed.ok) console.log("6/6 The setup key is deleted — it worked once and cannot be used again.");
  else console.log(`6/6 The setup key could NOT be deleted (${describe(removed)}): delete it in Cloudflare → My Profile → API Tokens.`);

  console.log("\nDone. The first hourly copy runs at minute 23 once the worker is back up.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => stop(error instanceof Error ? error.message : String(error)));
}
