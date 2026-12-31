// Keeps the previous release's page files available after a release (owner, 15 Dec 2026: "keep the previous
// release's files available after each release").
//
// A page open in someone's browser asks for script files by the names its own release gave them. A new release
// brings new names and the old container goes away, so the next button that needs a file not yet loaded got a 404
// and the page had to reload. This runs in the image just BEFORE the server starts (the Dockerfile's CMD), while
// the release it replaces is still the one answering:
//   1. it writes a list of this release's own files into `.next/static`, for the NEXT release to read;
//   2. it reads the live release's list and downloads the files this release does not have, so this server
//      serves both;
//   3. it writes the list again, with what it carried.
//
// It must run before the server, not beside it: Next reads the folder ONCE as it starts and answers 404 for
// anything that appears later.
//
// 🔴 IT NEVER STOPS A RELEASE. Nothing here throws out of `main`, the work has a time budget, and the CMD bounds
// the whole process and starts the server whatever it returned. The worst case is the old behaviour: one reload.
//
// Plain Node, no imports from `src/`: the runtime image carries this file alone.
// Account: docs/deployment.md, "The previous release's page files". Pinned by tests/carry-release-files.test.ts.

import { createHash, createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A file stays available this long after the release that brought it was replaced… */
export const KEEP_REPLACED_MS = 6 * 60 * 60 * 1000;
/** …and no carry may pass these, newest files first. */
export const MAX_CARRIED_FILES = 5_000;
export const MAX_CARRIED_BYTES = 80 * 1024 * 1024;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** The whole carry. The Dockerfile's `timeout` sits above it, so the second list is normally written. */
export const CARRY_BUDGET_MS = 20_000;
const LIST_TIMEOUT_MS = 5_000;
const FILE_TIMEOUT_MS = 8_000;
const PARALLEL = 16;
const LIST_VERSION = 1;

const SHA256 = /^[0-9a-f]{64}$/;
/** The names Next gives its files. Anything else is refused, so a list can never name a path outside the folder. */
const SAFE_SEGMENT = /^[A-Za-z0-9_~()@+=,[\]-][A-Za-z0-9._~()@+=,[\]-]*$/;

/** True for a relative path made only of plain names: no "..", no hidden file, no drive, no backslash. */
export function isSafeFilePath(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 300) return false;
  return value.split("/").every((segment) => SAFE_SEGMENT.test(segment));
}

/**
 * The list's own file name. It comes from a secret both releases hold, because the list names every script of
 * every screen and has no reason to be readable by a stranger. No secret, no list, and nothing is carried.
 */
export function listFileName(secret) {
  if (!secret) return null;
  return `release-files-${createHmac("sha256", secret).update("phoenix-release-files").digest("hex").slice(0, 40)}.json`;
}

/** Reads a list, dropping any entry that is not exactly what this file writes. */
export function parseList(text) {
  const raw = JSON.parse(text);
  if (raw?.version !== LIST_VERSION || !Array.isArray(raw.files)) throw new Error("not a release file list");
  return raw.files.filter(
    (file) =>
      isSafeFilePath(file?.path) &&
      SHA256.test(file.sha256) &&
      Number.isInteger(file.bytes) &&
      file.bytes >= 0 &&
      file.bytes <= MAX_FILE_BYTES &&
      (file.replacedAt === null || (Number.isFinite(file.replacedAt) && file.replacedAt > 0)),
  );
}

/**
 * Which of the live release's files to bring over: its own, always, and the earlier ones it was still keeping
 * until their time is up. A file this release already has is never fetched. Newest first, within the caps.
 */
export function planCarry({ liveFiles, ownPaths, now }) {
  const wanted = new Map();
  for (const file of liveFiles) {
    if (ownPaths.has(file.path) || wanted.has(file.path)) continue;
    const replacedAt = Math.min(file.replacedAt ?? now, now);
    if (now - replacedAt >= KEEP_REPLACED_MS) continue;
    wanted.set(file.path, { ...file, replacedAt });
  }
  const plan = [];
  let bytes = 0;
  for (const file of [...wanted.values()].sort((a, b) => b.replacedAt - a.replacedAt || a.bytes - b.bytes)) {
    if (plan.length >= MAX_CARRIED_FILES || bytes + file.bytes > MAX_CARRIED_BYTES) break;
    bytes += file.bytes;
    plan.push(file);
  }
  return { bytes, leftOut: wanted.size - plan.length, plan };
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function readOwnFiles(staticDir, listName) {
  const files = [];
  const entries = await readdir(staticDir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const relative = path.relative(staticDir, full).split(path.sep).join("/");
    if (relative === listName || !isSafeFilePath(relative)) continue;
    if ((await stat(full)).size > MAX_FILE_BYTES) continue;
    const bytes = await readFile(full);
    files.push({ path: relative, sha256: sha256(bytes), bytes: bytes.length, replacedAt: null });
  }
  return files;
}

/** Written beside the folder and moved in whole, so a stop half-way never leaves a broken file to be served. */
async function placeFile(staticDir, workDir, relative, bytes, name) {
  const target = path.join(staticDir, ...relative.split("/"));
  const draft = path.join(workDir, name);
  await writeFile(draft, bytes);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(draft, target);
}

async function writeList(staticDir, workDir, listName, files) {
  await placeFile(staticDir, workDir, listName, JSON.stringify({ version: LIST_VERSION, files }), "list");
}

async function get(fetcher, url, timeoutMs, budget) {
  const response = await fetcher(url, {
    redirect: "error",
    signal: AbortSignal.any([budget, AbortSignal.timeout(timeoutMs)]),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

/**
 * The whole step. Returns what happened, as the fields of the one log line; it throws only when this release's
 * own list could not be written.
 *
 * @param {{ budgetMs?: number, fetcher?: typeof fetch, now?: number, origin?: string | null, secret?: string, staticDir: string }} input
 * @returns {Promise<{ outcome: string, reason?: string, ownFiles?: number, carriedFiles?: number, carriedBytes?: number, notCarried?: number, failed?: number, firstFailure?: string, ms?: number }>}
 */
export async function carryReleaseFiles({
  budgetMs = CARRY_BUDGET_MS,
  fetcher = fetch,
  now = Date.now(),
  origin,
  secret,
  staticDir,
}) {
  const listName = listFileName(secret);
  if (!listName) return { outcome: "skipped", reason: "no CRON_SECRET" };
  // A container restarted with its disk intact already holds its list and what it carried.
  if (existsSync(path.join(staticDir, listName))) return { outcome: "already_done" };

  const startedAt = performance.now();
  const took = () => Math.round(performance.now() - startedAt);
  const workDir = path.join(path.dirname(staticDir), "release-files-work");
  await mkdir(workDir, { recursive: true });
  try {
    const own = await readOwnFiles(staticDir, listName);
    await writeList(staticDir, workDir, listName, own);
    if (!origin) return { outcome: "skipped", reason: "no live address", ownFiles: own.length, ms: took() };

    const budget = AbortSignal.timeout(budgetMs);
    const base = `${origin.replace(/\/+$/, "")}/_next/static/`;
    let liveFiles;
    try {
      // `?t=` because every answer under /_next/static may be cached for a year.
      liveFiles = parseList(await (await get(fetcher, `${base}${listName}?t=${now}`, LIST_TIMEOUT_MS, budget)).text());
    } catch (error) {
      return { outcome: "no_list", reason: String(error?.message ?? error), ownFiles: own.length, ms: took() };
    }

    const { leftOut, plan } = planCarry({ liveFiles, now, ownPaths: new Set(own.map((file) => file.path)) });
    const carried = [];
    let failed = 0;
    let firstFailure;
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, plan.length) }, async (_, worker) => {
        while (next < plan.length && !budget.aborted) {
          const file = plan[next++];
          try {
            const url = base + file.path.split("/").map(encodeURIComponent).join("/");
            const bytes = Buffer.from(await (await get(fetcher, url, FILE_TIMEOUT_MS, budget)).arrayBuffer());
            if (bytes.length !== file.bytes || sha256(bytes) !== file.sha256) throw new Error("not the listed file");
            await placeFile(staticDir, workDir, file.path, bytes, `file-${worker}`);
            carried.push(file);
          } catch (error) {
            failed += 1;
            firstFailure ??= `${file.path}: ${error?.message ?? error}`;
          }
        }
      }),
    );
    if (carried.length > 0) await writeList(staticDir, workDir, listName, [...own, ...carried]);

    return {
      outcome: budget.aborted ? "out_of_time" : "carried",
      ownFiles: own.length,
      carriedFiles: carried.length,
      carriedBytes: carried.reduce((sum, file) => sum + file.bytes, 0),
      notCarried: plan.length - carried.length + leftOut,
      failed,
      ...(firstFailure ? { firstFailure } : {}),
      ms: took(),
    };
  } finally {
    await rm(workDir, { force: true, recursive: true }).catch(() => undefined);
  }
}

/** Where the release still serving answers. `RELEASE_FILES_ORIGIN` is for the image's own boot test. */
export function liveOrigin(env) {
  if (env.RELEASE_FILES_ORIGIN) return env.RELEASE_FILES_ORIGIN;
  return env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : null;
}

/**
 * Does this process answer pages? The worker and the robot run the same image and show nobody a page, yet each
 * release they fetched the page files from their own old container, and Railway bills what that container sends.
 * Anything else, a typo included, carries as before.
 */
export function answersPages(role) {
  return !["worker", "robot"].includes(String(role ?? "").trim().toLowerCase());
}

async function main() {
  let result;
  try {
    result = answersPages(process.env.PHOENIX_PROCESS_ROLE)
      ? await carryReleaseFiles({
          origin: liveOrigin(process.env),
          secret: process.env.CRON_SECRET,
          staticDir: path.join(process.cwd(), ".next", "static"),
        })
      : { outcome: "not_needed", reason: "this process answers no pages" };
  } catch (error) {
    result = { outcome: "failed", reason: String(error?.message ?? error) };
  }
  const quiet =
    result.outcome === "carried" ? result.notCarried === 0 : ["already_done", "not_needed"].includes(result.outcome);
  console.log(
    JSON.stringify({
      severity: quiet ? "INFO" : "WARNING",
      message: "The previous release's page files",
      event: "release_files_carried",
      ...result,
    }),
  );
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
