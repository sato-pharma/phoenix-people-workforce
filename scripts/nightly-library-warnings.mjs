#!/usr/bin/env node
// scripts/nightly-library-warnings.mjs
// ---------------------------------------------------------------------------
// TELL THE OWNER ON TELEGRAM, OVERNIGHT, THAT A LIBRARY WARNING WILL BLOCK THE NEXT DEPLOY (owner,
// 31 Dec 2026: "Add the nightly alert").
//
// WHY. The dependency audit behind the required `checks` reads an advisory feed that moves on its own.
// On 30 Dec 2026 at 21:10 UTC two high advisories on `ws` were published; the next two merges (#1801 and
// #1748) had touched no library, went red on `main`, and the release gate held both out of production.
// He found out from Railway saying "failed" on every service. Nothing had told him the gate had closed.
//
// IT ASKS THE GATE'S OWN QUESTION. The arguments are AUDIT_ARGS, imported from ci-dependency-audit.mjs,
// so what this warns about and what stops a deploy cannot drift apart. `--json` changes only the format.
//
//   node scripts/nightly-library-warnings.mjs           # ask, write the verdict file; exit 1 when he must hear
//   node scripts/nightly-library-warnings.mjs --send    # build the message from that file and send it
//
// Two runs, so the one that starts pnpm never holds the Telegram token. The second reads the first's
// verdict; a missing or unreadable verdict (the step was killed) is "could not run", never "clean".
//
// NODE BUILT-INS ONLY, and no install: `pnpm audit` reads the lockfile, not node_modules.
// ---------------------------------------------------------------------------

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { AUDIT_ARGS } from "./ci-dependency-audit.mjs";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { cairoStamp } from "./synthetic-telegram-alert.mjs";

refuseUnknownFlags({
  name: "nightly-library-warnings",
  entry: import.meta.url,
  known: ["--send"],
});

/** The severities `--audit-level=high` stops a deploy on. */
const BLOCKING = new Set(["high", "critical"]);
/** npm's advisory service drops a request now and then; ask again before calling the night unread. */
const BACKOFF_MS = [0, 15_000, 45_000];
/** Libraries named in the message before "and N more". */
const MAX_LISTED = 6;

/** `>=8.23.2` → `8.23.2 or newer`. The feed writes `<0.0.0` when no release fixes the warning. */
export function safeVersion(patched) {
  const range = String(patched ?? "").trim();
  if (!range || range === "<0.0.0") return null;
  const floor = /^>=\s*([0-9][^\s|]*)$/.exec(range);
  return floor ? `${floor[1]} or newer` : range;
}

/**
 * What one `pnpm audit … --json` answer means for the next deploy.
 *
 * `blocked` needs BOTH the gate's own non-zero exit and an advisory that explains it. `clean` needs exit 0
 * AND a report that counted at least one library: an audit that read nothing also exits 0. Everything else
 * is `unread`, because "we could not ask" must never be told as "nothing is wrong".
 *
 * @param {{ stdout: string, status: number | null }} answer
 */
export function readAudit({ stdout, status }) {
  let report = null;
  try {
    const text = String(stdout ?? "");
    report = JSON.parse(text.slice(Math.max(0, text.indexOf("{"))));
  } catch {
    return { kind: "unread" };
  }
  if (!report || typeof report.advisories !== "object" || report.advisories === null) return { kind: "unread" };

  if (status === 0) {
    return Number(report.metadata?.totalDependencies) > 0 ? { kind: "clean" } : { kind: "unread" };
  }

  const byLibrary = new Map();
  for (const advisory of Object.values(report.advisories)) {
    if (!BLOCKING.has(advisory?.severity) || !advisory.module_name) continue;
    const library = byLibrary.get(advisory.module_name) ?? { name: advisory.module_name, versions: [], safe: [], warnings: 0, url: null };
    library.warnings += 1;
    library.url ??= typeof advisory.url === "string" ? advisory.url : null;
    for (const finding of advisory.findings ?? []) {
      if (finding?.version && !library.versions.includes(finding.version)) library.versions.push(finding.version);
    }
    const safe = safeVersion(advisory.patched_versions);
    if (!library.safe.includes(safe)) library.safe.push(safe);
    byLibrary.set(advisory.module_name, library);
  }
  return byLibrary.size > 0 ? { kind: "blocked", libraries: [...byLibrary.values()] } : { kind: "unread" };
}

function libraryLine(library) {
  const version = library.versions.length > 0 ? ` ${library.versions.join(" and ")}` : "";
  const warnings = library.warnings === 1 ? "1 warning" : `${library.warnings} warnings`;
  // One advisory with no fix is enough to keep the gate shut, whatever the others offer.
  const cure = library.safe.includes(null) ? "no fixed version exists yet" : `safe version: ${library.safe.join(", and ")}`;
  return `- ${library.name}${version} (${warnings}), ${cure}`;
}

/**
 * The message, as plain text: a stray underscore in a parse mode once lost a whole alert to HTTP 400.
 *
 * @param {{ verdict: { kind: string, libraries?: any[] } | null, now: Date, runUrl?: string, test?: boolean }} input
 */
export function buildLibraryAlert({ verdict, now, runUrl, test = false }) {
  const when = `${cairoStamp(now)} Cairo`;
  if (test) {
    return [
      "TEST: library warning alert",
      `${when}: this is a test, sent on purpose. No library was checked and nothing is blocked.`,
      "When a new security warning on a library would block your next deploy, this chat names the library and the safe version.",
    ].join("\n\n");
  }

  const libraries = verdict?.kind === "blocked" && Array.isArray(verdict.libraries) ? verdict.libraries : [];
  if (libraries.length === 0) {
    return [
      "Library check could not run",
      `${when}: the nightly check for library warnings got no answer, so it is not known whether the next deploy is blocked. It tries again tomorrow night.`,
      ...(runUrl ? [`What stopped it: ${runUrl}`] : []),
    ].join("\n\n");
  }

  const listed = libraries.slice(0, MAX_LISTED).map(libraryLine);
  if (libraries.length > MAX_LISTED) listed.push(`- and ${libraries.length - MAX_LISTED} more`);
  const names = libraries.slice(0, MAX_LISTED).map((library) => library.name).join(", ");
  return [
    "LIBRARY WARNING: the next deploy will be blocked",
    `${when}: a new security warning covers ${libraries.length === 1 ? "a library" : `${libraries.length} libraries`} Phoenix uses. The version that is live keeps running, but nothing merged from now on goes live until this is fixed.`,
    listed.join("\n"),
    `Tell Claude: fix the library warning on ${names}`,
    ...(libraries[0].url ? [`About it: ${libraries[0].url}`] : []),
  ].join("\n\n");
}

/**
 * Send one plain-text message. Throws with the token removed; the request URL carries it.
 *
 * @param {{ token: string, chatId: string, text: string, fetchImpl?: (url: string, init: any) => Promise<any> }} input
 */
export async function sendTelegram({ token, chatId, text, fetchImpl = fetch }) {
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok === false) {
      throw new Error(`Telegram answered ${response.status}${payload?.description ? `: ${payload.description}` : ""}`);
    }
  } catch (error) {
    throw new Error(String(error instanceof Error ? error.message : error).replaceAll(token, "[token]"));
  }
}

function verdictPath() {
  return path.join(process.env.RUNNER_TEMP?.trim() || os.tmpdir(), "library-warnings.json");
}

function askTheGate() {
  let verdict = { kind: "unread" };
  for (const wait of BACKOFF_MS) {
    if (wait > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    const windows = process.platform === "win32";
    const result = spawnSync(windows ? "pnpm.cmd" : "pnpm", [...AUDIT_ARGS, "--json"], { encoding: "utf8", shell: windows, timeout: 60_000 });
    verdict = readAudit({ stdout: result.stdout ?? "", status: result.status });
    if (verdict.kind !== "unread") return verdict;
    console.log(`The audit gave no readable answer (exit ${result.status ?? "none"}). ${String(result.stderr ?? "").trim().slice(0, 600)}`);
  }
  return verdict;
}

async function main() {
  if (!process.argv.includes("--send")) {
    // First, so a check killed half way leaves "unread" behind and never an older night's answer.
    writeFileSync(verdictPath(), JSON.stringify({ kind: "unread" }));
    const verdict = askTheGate();
    writeFileSync(verdictPath(), JSON.stringify(verdict));
    if (verdict.kind === "clean") {
      console.log("No library warning would block a deploy tonight.");
      return 0;
    }
    console.log(`::error::${buildLibraryAlert({ verdict, now: new Date() }).replaceAll("\n", " ")}`);
    return 1;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_ALERT_CHAT_ID?.trim();
  if (!token || !chatId) {
    console.log("::error::Library warning alert NOT sent: TELEGRAM_BOT_TOKEN or TELEGRAM_ALERT_CHAT_ID is not set for this job.");
    return 1;
  }
  let verdict = null;
  try {
    verdict = JSON.parse(readFileSync(verdictPath(), "utf8"));
  } catch {
    // The check was killed before it wrote one. The message then says it could not run.
  }
  const test = process.env.IS_TEST?.trim() === "true";
  try {
    await sendTelegram({ token, chatId, text: buildLibraryAlert({ verdict, now: new Date(), runUrl: process.env.RUN_URL, test }) });
  } catch (error) {
    console.log(`::error::Library warning alert FAILED to deliver, so it reached nobody: ${error.message}`);
    return 1;
  }
  console.log(test ? "TEST library alert delivered." : "Library alert delivered.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
