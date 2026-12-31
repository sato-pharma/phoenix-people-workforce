#!/usr/bin/env node
// scripts/nightly-next-security.mjs
// ---------------------------------------------------------------------------
// TELL THE OWNER ON TELEGRAM THE NIGHT NEXT.JS PUBLISHES A SECURITY FIX PHOENIX DOES NOT HAVE (owner,
// 31 Dec 2026: "Add the alert").
//
// WHY THE TWO ALARMS WE HAD COULD NOT SEE IT. `pnpm audit` and Dependabot alerts both read GitHub's PUBLIC
// advisory feed. On 15 Dec 2026 Next.js published 16.5.2 with eight security fixes, five of them high, on its
// own repository's security page. Sixteen days later the five high ones were still "Not Found" in the public
// feed, so both alarms were clean every night while production ran 16.5.1. They arrived on 31 Dec by accident,
// inside a routine update (#1831). This reads the page they are published on.
//
//   node scripts/nightly-next-security.mjs           # ask, write the verdict file; exit 1 when he must hear
//   node scripts/nightly-next-security.mjs --send    # build the message from that file and send it
//
// It runs in security-scan.yml's `library-warnings` job, beside nightly-library-warnings.mjs, whose sender it
// shares: two runs, so the one that reads the internet never holds the Telegram token, and a verdict that was
// never written is "could not run", never "clean".
//
// THE RANGES ARE TYPED BY HAND, about forty spellings over 87 notices: `>= 16.0.0, <= 16.5.1`, `<14.2.25, >15.0.0
// and <15.2.3`, `>= 13.3, >= 14, >=15`, `16.3.?`, `=>14.0`. So a range is read as a walk over its comparators, and
// an open-ended one is settled by the versions the notice says are fixed, and `fixed in 16.3.?` by dates. tests/nightly-next-security.test.ts
// holds the real spellings and replays the release that started this.
//
// NODE BUILT-INS ONLY, and no install: the version is the exact pin in package.json.
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { compareVersions } from "./deps-refresh/downgrades.mjs";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { sendTelegram } from "./nightly-library-warnings.mjs";
import { cairoStamp } from "./synthetic-telegram-alert.mjs";

refuseUnknownFlags({
  name: "nightly-next-security",
  entry: import.meta.url,
  known: ["--send"],
});

const API = "https://api.github.com/repos/vercel/next.js";
const NOTICES_URL = `${API}/security-advisories?state=published&per_page=100`;
const PAGE_URL = "https://github.com/vercel/next.js/security/advisories";
/** Between tries, in milliseconds. The step has two minutes. */
const BACKOFF_MS = [0, 5_000, 15_000];
/** A guard against a `next` link that never ends; there was one page of 87 on 31 Dec 2026. */
const MAX_PAGES = 20;
/** Fixes named in the message before "and N more". */
const MAX_LISTED = 8;

const SEVERITY_ORDER = ["critical", "high", "medium", "low"];
const EXACT = /^\d+\.\d+\.\d+$/;

/** `15`, `13.4`, `16.3.?` and `10.x` as the first version they can mean, and the first one past them. */
function widen(raw) {
  const [core, pre] = raw.replace(/^v/i, "").split(/-(.*)/s);
  const parts = core.split(".");
  const known = parts.findIndex((part) => !/^\d+$/.test(part));
  const numbers = (known === -1 ? parts : parts.slice(0, known)).map(Number);
  const partial = numbers.length < 3;
  const floor = [0, 1, 2].map((i) => numbers[i] ?? 0).join(".") + (pre && !partial ? `-${pre}` : "");
  if (!partial) return { floor, next: null };
  const bumped = numbers.map((n, i) => (i === numbers.length - 1 ? n + 1 : n));
  return { floor, next: [0, 1, 2].map((i) => bumped[i] ?? 0).join(".") };
}

/**
 * Every stretch of versions a hand-written range names. A lower bound opens a stretch and an upper one closes
 * it, so a comma may mean "and" or "or" and both come out right. `above: null` is open-ended.
 *
 * @param {string} text
 * @returns {{ from: string | null, fromOpen: boolean, above: string | null, aboveIn: boolean }[]}
 */
export function readRange(text) {
  const tokens = [...String(text ?? "").matchAll(/(>=|=>|≥|<=|=<|≤|>|<|=)?\s*(v?\d+(?:\.(?:\d+|x|\?|\*)){0,2}(?:-[0-9A-Za-z.-]+)?)(\s+-\s+(?=v?\d))?/gi)];
  const spans = [];
  let open = null;
  const close = () => {
    if (open) spans.push({ ...open, above: null, aboveIn: false });
    open = null;
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const [, sign = "", raw, hyphen] = tokens[i];
    const { floor, next } = widen(raw);
    const nextSign = tokens[i + 1]?.[1] ?? "";
    const upper = /^(<=|=<|≤|<)$/.test(sign);
    const lower = /^(>=|=>|≥|>)$/.test(sign) || Boolean(hyphen) || (sign === "" && /^(<=|=<|≤|<)$/.test(nextSign));
    if (lower) {
      close();
      // `> 13.4` leaves out the whole 13.4 line; `> 13.4.1` leaves out that one version.
      open = sign === ">" ? { from: next ?? floor, fromOpen: next === null } : { from: floor, fromOpen: false };
    } else if (upper || tokens[i - 1]?.[3]) {
      const inclusive = !upper || sign !== "<";
      // `< 16.3.?` cannot be placed inside 16.3, so it covers the whole line: a false alarm beats a silence.
      const unknownPatch = /[?x*]/i.test(raw);
      const above = next !== null && (inclusive || unknownPatch) ? next : floor;
      spans.push({ from: open?.from ?? null, fromOpen: open?.fromOpen ?? false, above, aboveIn: inclusive && next === null });
      open = null;
    } else {
      close();
      spans.push({ from: floor, fromOpen: false, above: next ?? floor, aboveIn: next === null });
    }
  }
  close();
  return spans;
}

function covers(span, version) {
  const low = span.from === null ? 1 : compareVersions(version, span.from);
  if (low === null || low < 0 || (low === 0 && span.fromOpen)) return false;
  if (span.above === null) return true;
  const high = compareVersions(version, span.above);
  return high !== null && (high < 0 || (high === 0 && span.aboveIn));
}

const line = (version, depth) => version.split(".").slice(0, depth).join(".");

/**
 * The released versions a notice says carry the fix, lowest first. Canaries are left out: we never run one.
 * `16.3.?` is a fix somewhere in 16.3 that nobody went back to fill in, so it is `named: false`.
 *
 * @returns {{ version: string, named: boolean }[]}
 */
function fixedVersions(text) {
  return [...String(text ?? "").matchAll(/(\d+\.\d+)(?:\.(\d+|\?|x))?(-[0-9A-Za-z.-]+)?/gi)]
    .filter((match) => !match[3])
    .map((match) => ({ version: `${match[1]}.${/^\d+$/.test(match[2] ?? "") ? match[2] : 0}`, named: !/^[?x]$/i.test(match[2] ?? "") }))
    .sort((a, b) => compareVersions(a.version, b.version) ?? 0);
}

/** Next.js puts the release out a minute before the notices about it, so a day of slack is ample. */
const RELEASE_SLACK_MS = 24 * 60 * 60 * 1000;

/**
 * Does `version` still lack this fix? The fix in our own minor line decides; then one in our major; and an
 * open-ended range (`>= 13.3`) stops at the first fixed version we are already past.
 */
function lacks({ version, spans, fixed, anywhere, publishedAt, releasedAt }) {
  // From the whole notice: one entry may say `< 16.3.3` and the next one name the fix in 15.5.
  const sameMinor = anywhere.filter((fix) => line(fix.version, 2) === line(version, 2));
  const named = sameMinor.find((fix) => fix.named);
  // `16.3.0`, fixed in 16.3.8: typed as one version, meant as the line up to the fix.
  const lineUpToTheFix = (span) => sameMinor.length > 0 && span.above !== null && span.from === span.above && line(span.from, 2) === line(version, 2);
  const span = spans.find((candidate) => covers(candidate, version) || lineUpToTheFix(candidate));
  if (!span) return false;
  if (named) return (compareVersions(version, named.version) ?? -1) < 0;
  if (sameMinor.length > 0) {
    // `16.3.?` while we run 16.3: a version that came out with the notice or after it is the one that fixed it.
    const [released, published] = [Date.parse(releasedAt ?? ""), Date.parse(publishedAt ?? "")];
    return !(released >= published - RELEASE_SLACK_MS);
  }
  const sameMajor = fixed.filter((fix) => line(fix.version, 1) === line(version, 1));
  if (sameMajor.length > 0) return sameMajor.some((fix) => (compareVersions(fix.version, version) ?? 1) > 0);
  return !(span.above === null && fixed.some((fix) => (compareVersions(fix.version, version) ?? 1) < 0));
}

/**
 * What Next.js's own notices mean for the version we run.
 *
 * @param {{ notices: unknown, version: string, releasedAt?: string | null }} input `releasedAt`: when our version came out
 * @returns {{ kind: "clean" | "unread" } | { kind: "missing", version: string, safe: string | null, fixes: { title: string, severity: string, url: string, safe: string | null }[] }}
 */
export function judgeNotices({ notices, version, releasedAt = null }) {
  // No notices at all is a page we did not really read: Next.js has published 87.
  if (!EXACT.test(String(version)) || !Array.isArray(notices) || notices.length === 0) return { kind: "unread" };
  const fixes = [];
  for (const notice of notices) {
    if (notice?.withdrawn_at) continue;
    let missing = false;
    let safe = null;
    const entries = (notice?.vulnerabilities ?? []).filter((entry) => /^next(\.js)?$/.test(entry?.package?.name || "next"));
    const anywhere = entries.flatMap((entry) => fixedVersions(entry.patched_versions)).sort((a, b) => compareVersions(a.version, b.version) ?? 0);
    for (const entry of entries) {
      const spans = readRange(entry.vulnerable_version_range);
      const fixed = fixedVersions(entry.patched_versions);
      // A range with no version in it at all: say so to him rather than decide it is not ours.
      if (!lacks({ version, spans: spans.length > 0 ? spans : [{ from: null, fromOpen: false, above: null, aboveIn: false }], fixed, anywhere, publishedAt: notice.published_at, releasedAt })) continue;
      missing = true;
      safe = fixed.find((fix) => fix.named && line(fix.version, 1) === line(version, 1) && (compareVersions(fix.version, version) ?? -1) > 0)?.version ?? safe;
    }
    if (!missing) continue;
    fixes.push({
      title: String(notice.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 140) || String(notice.ghsa_id ?? "a notice with no title"),
      severity: SEVERITY_ORDER.includes(notice.severity) ? notice.severity : "unrated",
      url: typeof notice.html_url === "string" ? notice.html_url : PAGE_URL,
      safe,
    });
  }
  if (fixes.length === 0) return { kind: "clean" };
  const rank = (severity) => (SEVERITY_ORDER.indexOf(severity) + SEVERITY_ORDER.length + 1) % (SEVERITY_ORDER.length + 1);
  fixes.sort((a, b) => rank(a.severity) - rank(b.severity));
  const unfixed = fixes.some((fix) => fix.safe === null);
  const safe = unfixed ? null : fixes.map((fix) => String(fix.safe)).sort((a, b) => compareVersions(a, b) ?? 0).at(-1) ?? null;
  return { kind: "missing", version, safe, fixes };
}

/**
 * The message, as plain text (a stray underscore in a parse mode once lost a whole alert to HTTP 400).
 *
 * @param {{ verdict: any, now: Date, runUrl?: string }} input
 */
export function buildNextAlert({ verdict, now, runUrl }) {
  const when = `${cairoStamp(now)} Cairo`;
  const fixes = verdict?.kind === "missing" && Array.isArray(verdict.fixes) ? verdict.fixes : [];
  if (fixes.length === 0) {
    return [
      "Next.js security check could not run",
      `${when}: Next.js's own security page gave no readable answer, so it is not known whether Phoenix is missing a fix. It tries again tomorrow night.`,
      ...(runUrl ? [`What stopped it: ${runUrl}`] : []),
    ].join("\n\n");
  }
  const counts = [...new Set(fixes.map((fix) => fix.severity))].map((severity) => `${fixes.filter((fix) => fix.severity === severity).length} ${severity}`);
  const listed = fixes.slice(0, MAX_LISTED).map((fix) => `- ${fix.severity}: ${fix.title}`);
  if (fixes.length > MAX_LISTED) listed.push(`- and ${fixes.length - MAX_LISTED} more`);
  return [
    `NEXT.JS SECURITY: Phoenix is missing ${fixes.length === 1 ? "a fix" : `${fixes.length} fixes`}`,
    `${when}: Next.js, the framework Phoenix runs on, has published ${fixes.length === 1 ? "a security fix" : "security fixes"} that Phoenix does not have (${counts.join(", ")}). Phoenix is on ${verdict.version}. The site keeps running and nothing is blocked.`,
    listed.join("\n"),
    verdict.safe
      ? `Safe version: ${verdict.safe} or newer\nTell Claude: update Next.js to ${verdict.safe}`
      : "At least one of these notices does not name a fixed version yet.\nTell Claude: read the Next.js security notice and protect Phoenix",
    `About it: ${fixes[0].url}`,
  ].join("\n\n");
}

/**
 * One GitHub read. The run's own token lifts the 60-an-hour limit, which every job on a shared machine draws from.
 * These pages are public, so a token they will not take is no reason to go without the answer.
 */
async function askGitHub(url, { token, fetchImpl }) {
  const get = (authorization) =>
    fetchImpl(url, {
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "nightly-next-security", ...authorization },
      signal: AbortSignal.timeout(10_000),
    });
  const response = await get(token ? { Authorization: `Bearer ${token}` } : {});
  return token && [401, 403, 404].includes(response.status) ? get({}) : response;
}

/**
 * Every published notice, or null. A page that fails makes the whole read fail: half a list is not an answer.
 *
 * @param {{ token?: string, fetchImpl?: (url: string, init: any) => Promise<any> }} input
 */
export async function readNotices({ token, fetchImpl = fetch }) {
  const notices = [];
  let url = NOTICES_URL;
  for (let page = 0; url && page < MAX_PAGES; page += 1) {
    const response = await askGitHub(url, { token, fetchImpl });
    if (!response.ok) return null;
    const body = await response.json();
    if (!Array.isArray(body)) return null;
    notices.push(...body);
    url = /<([^>]+)>;\s*rel="next"/.exec(response.headers?.get("link") ?? "")?.[1] ?? "";
    if (url && !url.startsWith("https://api.github.com/")) return null;
  }
  return url ? null : notices;
}

/**
 * When the version we run came out, or null. Only a notice that says `16.3.?` needs it, and without it that
 * notice counts as missing, so a failed read here can add a message and never hide one.
 *
 * @param {{ version: string, token?: string, fetchImpl?: (url: string, init: any) => Promise<any> }} input
 */
export async function readReleaseDate({ version, token, fetchImpl = fetch }) {
  try {
    const response = await askGitHub(`${API}/releases/tags/v${version}`, { token, fetchImpl });
    return response.ok ? ((await response.json())?.published_at ?? null) : null;
  } catch {
    return null;
  }
}

function verdictPath() {
  return path.join(process.env.RUNNER_TEMP?.trim() || os.tmpdir(), "next-security.json");
}

async function ask() {
  const version = JSON.parse(readFileSync("package.json", "utf8")).dependencies?.next;
  for (const wait of BACKOFF_MS) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      const token = process.env.GITHUB_TOKEN?.trim();
      const [notices, releasedAt] = await Promise.all([readNotices({ token }), readReleaseDate({ version, token })]);
      const verdict = judgeNotices({ notices, version, releasedAt });
      if (verdict.kind !== "unread") return { verdict, version, read: notices?.length ?? 0 };
      console.log(`Next.js's security page gave no readable answer (${notices === null ? "the request failed" : `${notices.length} notices, version ${version}`}).`);
    } catch (error) {
      console.log(`Next.js's security page could not be read: ${String(error instanceof Error ? error.message : error).slice(0, 300)}`);
    }
  }
  return { verdict: { kind: "unread" }, version, read: 0 };
}

async function main() {
  if (!process.argv.includes("--send")) {
    // First, so a check killed half way leaves "unread" behind and never an older night's answer.
    writeFileSync(verdictPath(), JSON.stringify({ kind: "unread" }));
    const { verdict, version, read } = await ask();
    writeFileSync(verdictPath(), JSON.stringify(verdict));
    if (verdict.kind === "clean") {
      console.log(`Next.js ${version} has every published security fix (${read} notices read).`);
      return 0;
    }
    console.log(`::error::${buildNextAlert({ verdict, now: new Date() }).replaceAll("\n", " ")}`);
    return 1;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_ALERT_CHAT_ID?.trim();
  if (!token || !chatId) {
    console.log("::error::Next.js security alert NOT sent: TELEGRAM_BOT_TOKEN or TELEGRAM_ALERT_CHAT_ID is not set for this job.");
    return 1;
  }
  let verdict = null;
  try {
    verdict = JSON.parse(readFileSync(verdictPath(), "utf8"));
  } catch {
    // The check was killed before it wrote one. The message then says it could not run.
  }
  try {
    await sendTelegram({ token, chatId, text: buildNextAlert({ verdict, now: new Date(), runUrl: process.env.RUN_URL }) });
  } catch (error) {
    console.log(`::error::Next.js security alert FAILED to deliver, so it reached nobody: ${error.message}`);
    return 1;
  }
  console.log("Next.js security alert delivered.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
