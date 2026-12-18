#!/usr/bin/env node
// main-build-retries-weekly.mjs — every Monday at 09:00 Cairo, count how often main's build had to retry in
// the week before, and send the count to the owner's Telegram.
//
// Owner, 18 Dec 2026: "count main's build retries every Monday". Context: between 14 and 18 Dec, 4 of 172
// main builds stalled until GitHub cancelled them at 20 minutes, with no log to say why. PR 1269 (merged
// 18 Dec) cuts an attempt at 10 minutes and tries once more; PR 1271 makes the Build step log a heartbeat
// line every minute. This report says whether the stalls are going away, and for every retry it quotes the
// heartbeat's last reading before the cut (memory, swap, load, busiest process).
//
// THE WINDOW is the 7 full Cairo days before today: run on a Monday, that is Monday 00:00 to Sunday 24:00.
// THE SOURCE is GitHub's Actions API through the `gh` CLI signed in on this laptop: every ci.yml run pushed
// to main, every attempt of its `validate` job, and that job's `Build` step. One build is one attempt of
// `validate` whose Build step ran. Its verdict:
//   first time     Build succeeded in under 10 minutes
//   retried        Build succeeded after 10 minutes or more (the first attempt was cut; the ci.yml warning
//                  "the build stopped after 10 minutes" is in its log)
//   failed again   Build failed after 20 minutes or more (the retry hung as well)
//   real error     Build failed in under 10 minutes (a code or dependency error; never retried)
//   cancelled      Build or validate was cancelled (before PR 1269 a stall ended this way; after it, only a
//                  person or a newer run on the same commit cancels one)
//
// IT ONLY REPORTS. It changes nothing on GitHub. A reading that fails still sends a message that says so,
// so a silent Monday is never read as "no retries". DRY=1 or --dry-run prints the message and sends
// nothing (it still checks the bot). --until-now ends the window now instead of at today's Cairo midnight
// (for a test on a weekday). Log: ~/.claude/scripts/main-build-retries.log; last week's counts:
// ~/.claude/scripts/main-build-retries.state.json.
// Task: "Phoenix main build retries - Weekly" (Monday 09:00, windowless, starts late if the laptop was off).
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const REPO = "sato-pharma/phoenix-people-workforce";
const PRIMARY = "F:\\Phoenix Workforce\\phoenix-workforce";
const HERE = join(homedir(), ".claude", "scripts");
const LOG = join(HERE, "main-build-retries.log");
const STATE = join(HERE, "main-build-retries.state.json");
const DRY = process.env.DRY === "1" || process.argv.includes("--dry-run");
const UNTIL_NOW = process.argv.includes("--until-now");
const SELFTEST = process.argv.includes("--selftest");
const known = new Set(["--dry-run", "--until-now", "--selftest"]);
const unknown = process.argv.slice(2).filter((a) => !known.has(a));
if (unknown.length) { console.error(`unknown argument(s): ${unknown.join(" ")} (known: ${[...known].join(", ")})`); process.exit(2); }

const stamp = () => new Date().toLocaleString("sv-SE", { timeZone: "Africa/Cairo" });
const log = (m) => { if (DRY) console.log(m); appendFileSync(LOG, `${stamp()} ${DRY ? "[dry] " : ""}${m}\n`); };

// ---- time: Cairo midnights in UTC ---------------------------------------------------------------------
const cairoDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
function cairoMidnightUtc(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12));
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", timeZoneName: "longOffset" })
    .formatToParts(noonUtc).find((p) => p.type === "timeZoneName")?.value ?? "GMT+02:00";
  const mm = off.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  const minutes = mm ? (mm[1] === "-" ? -1 : 1) * (Number(mm[2]) * 60 + Number(mm[3] ?? 0)) : 120;
  return new Date(Date.UTC(y, m - 1, d) - minutes * 60_000);
}
const addDays = (ymd, n) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const today = cairoDate(new Date());
const end = UNTIL_NOW ? new Date() : cairoMidnightUtc(today);
const start = cairoMidnightUtc(addDays(today, -7));
const dayLabel = (d) => d.toLocaleString("en-GB", { timeZone: "Africa/Cairo", weekday: "short", day: "numeric", month: "short" });
const whenLabel = (s) => new Date(s).toLocaleString("en-GB", { timeZone: "Africa/Cairo", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const lastDay = new Date(end.getTime() - 1);

// ---- GitHub through gh ------------------------------------------------------------------------------
const GH = ["C:\\Program Files\\GitHub CLI\\gh.exe", "gh"].find((p) => p === "gh" || existsSync(p));
const ghRaw = (path) => new Promise((resolve, reject) =>
  execFile(GH, ["api", path], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 120_000, windowsHide: true },
    (err, out, errOut) => (err ? reject(new Error(`gh api ${path.split("?")[0]}: ${(errOut || err.message).trim().split("\n")[0]}`)) : resolve(out))));
const gh = async (path) => JSON.parse(await ghRaw(path));
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// ---- Telegram -----------------------------------------------------------------------------------------
function readEnv() {
  const env = {};
  for (const line of readFileSync(join(PRIMARY, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return env;
}
async function send(text) {
  const env = readEnv();
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!url || !key || !token) throw new Error("Supabase or Telegram settings missing in the primary checkout's .env.local");
  if (!url.includes("ozucdzovmcqvepbozvqf")) throw new Error(".env.local does not name the production project");
  const H = { apikey: key, Authorization: `Bearer ${key}`, "User-Agent": "phoenix-watch/1.0" };
  const sb = async (q) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { headers: H, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`${q.split("?")[0]}: HTTP ${r.status}`);
    return r.json();
  };
  // The owner's chat, the way admin-telegram-mirror.ts finds him: standing admin email -> hr_id -> connected chat.
  const hr = (await sb("employees?select=hr_id&work_email=ilike.omar.anwar@satopharma.com&limit=1"))[0]?.hr_id;
  if (!hr) throw new Error("the standing admin email matched no employee");
  const chats = (await sb(`telegram_connections?select=telegram_chat_id&status=eq.connected&hr_id=ilike.${encodeURIComponent(hr)}`)).map((r) => r.telegram_chat_id).filter(Boolean);
  if (!chats.length) throw new Error("the owner has no connected Telegram chat");
  if (DRY) {
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    console.log(`DRY RUN - would send to ${chats.length} chat(s); bot token ${me?.ok ? "valid (getMe)" : "REJECTED or unreachable"}\n----\n${text}\n----`);
    return true;
  }
  let sent = 0;
  for (const c of chats) {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ chat_id: String(c), text, disable_web_page_preview: "true" }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (r?.ok) sent += 1;
  }
  return sent > 0;
}

// ---- the reading --------------------------------------------------------------------------------------
const prNumber = (msg) => (msg ?? "").split("\n")[0].match(/\(#(\d+)\)\s*$/)?.[1] ?? null;
const prTitle = (msg) => (msg ?? "").split("\n")[0].replace(/\s*\(#\d+\)\s*$/, "").replace(/^\w+(\([^)]*\))?!?:\s*/, "");

async function heartbeatAtCut(jobId, failedAgain) {
  // The log of a retried attempt: the heartbeat's last line before ci.yml's "the build stopped after 10
  // minutes" warning, and any kernel out-of-memory line printed after it. A log GitHub no longer has (or a
  // build from before the heartbeat existed) answers null, and the report says so.
  let text;
  try { text = await ghRaw(`repos/${REPO}/actions/jobs/${jobId}/logs`); } catch { return null; }
  return parseHeartbeat(text, failedAgain);
}
export function parseHeartbeat(text, failedAgain) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, ""));
  const cut = lines.findIndex((l) => l.includes("the build stopped after 10 minutes"));
  const upto = failedAgain || cut < 0 ? lines.length : cut;
  let beat = null;
  for (let i = upto - 1; i >= 0; i--) {
    const m = lines[i].match(/^build heartbeat, attempt minute (\d+): (available .*)$/);
    if (m) { beat = `minute ${m[1]}: ${m[2]}`; break; }
  }
  const oom = cut < 0 ? [] : lines.slice(cut + 1, cut + 12).filter((l) => /out of memory|killed process/i.test(l)).slice(0, 2);
  return { beat, oom, sawCut: cut >= 0 };
}

async function read() {
  const created = `${start.toISOString().replace(/\.\d{3}Z$/, "Z")}..${end.toISOString().replace(/\.\d{3}Z$/, "Z")}`;
  const runs = [];
  let total = 0;
  for (let page = 1; page <= 10; page++) {
    const r = await gh(`repos/${REPO}/actions/workflows/ci.yml/runs?branch=main&event=push&created=${encodeURIComponent(created)}&per_page=100&page=${page}`);
    total = r.total_count;
    runs.push(...r.workflow_runs);
    if (r.workflow_runs.length < 100) break;
  }
  const builds = [];
  await pool(runs, 6, async (run) => {
    const jobs = (await gh(`repos/${REPO}/actions/runs/${run.id}/jobs?filter=all&per_page=100`)).jobs;
    for (const v of jobs.filter((j) => j.name === "validate")) {
      const b = v.steps?.find((s) => s.name === "Build");
      if (!b || b.conclusion === "skipped" || !b.started_at) continue;
      const min = b.completed_at ? (new Date(b.completed_at) - new Date(b.started_at)) / 60_000 : null;
      let verdict;
      if (b.conclusion === "cancelled" || (v.conclusion === "cancelled" && b.conclusion !== "success")) verdict = "cancelled";
      else if (b.conclusion === "success") verdict = min !== null && min >= 10 ? "retried" : "first";
      else if (b.conclusion === "failure") verdict = min !== null && min >= 20 ? "failedAgain" : "realError";
      else verdict = "unfinished";
      builds.push({ run, job: v, min, verdict });
    }
  });
  builds.sort((a, b) => new Date(a.job.started_at) - new Date(b.job.started_at));
  for (const x of builds.filter((x) => x.verdict === "retried" || x.verdict === "failedAgain")) x.hb = await heartbeatAtCut(x.job.id, x.verdict === "failedAgain");
  return { runs, total, builds };
}

function render({ runs, total, builds }, previous) {
  const n = (v) => builds.filter((x) => x.verdict === v).length;
  const firsts = builds.filter((x) => x.verdict === "first").map((x) => x.min).sort((a, b) => a - b);
  const median = firsts.length ? firsts[Math.floor(firsts.length / 2)] : null;
  const counts = { builds: builds.length, retried: n("retried"), failedAgain: n("failedAgain"), realError: n("realError"), cancelled: n("cancelled"), unfinished: n("unfinished") };
  const out = [];
  out.push(`Main's build, ${dayLabel(start)} to ${dayLabel(lastDay)}${UNTIL_NOW ? " (until now)" : ""}`);
  out.push("");
  const retryWord = counts.retried === 1 ? "1 had to retry" : `${counts.retried} had to retry`;
  out.push(`${counts.builds} builds: ${n("first")} passed first time, ${retryWord} and then passed.`);
  const bad = [];
  if (counts.failedAgain) bad.push(`${counts.failedAgain} hung twice and failed`);
  if (counts.realError) bad.push(`${counts.realError} failed on a real error`);
  if (counts.cancelled) bad.push(`${counts.cancelled} cancelled`);
  if (counts.unfinished) bad.push(`${counts.unfinished} still running`);
  if (bad.length) out.push(`Also: ${bad.join(", ")}.`);
  if (median !== null) out.push(`A normal build took ${median.toFixed(1)} min (slowest ${firsts.at(-1).toFixed(1)}).`);
  if (previous && previous.builds !== undefined) {
    const prevBad = (previous.retried ?? 0) + (previous.failedAgain ?? 0) + (previous.cancelled ?? 0);
    out.push(`The week before: ${previous.retried ?? 0} retried, ${prevBad - (previous.retried ?? 0)} hung or cancelled, of ${previous.builds}.`);
  }
  const listed = builds.filter((x) => x.verdict === "retried" || x.verdict === "failedAgain" || x.verdict === "cancelled");
  if (listed.length) {
    out.push("");
    out.push(listed.length > 8 ? `The first 8 of ${listed.length}:` : "Each one:");
    for (const x of listed.slice(0, 8)) {
      const pr = prNumber(x.run.head_commit?.message);
      const what = pr ? `PR ${pr} "${prTitle(x.run.head_commit?.message)}"` : `commit ${x.run.head_sha.slice(0, 9)}`;
      const jobMin = x.job.completed_at ? (new Date(x.job.completed_at) - new Date(x.job.started_at)) / 60_000 : null;
      const label = { retried: "retried, passed", failedAgain: "hung twice, FAILED", cancelled: jobMin !== null && jobMin >= 19 ? "stalled until GitHub cancelled it" : "cancelled" }[x.verdict];
      out.push(`- ${whenLabel(x.job.started_at)}, ${what}: ${label}${x.min !== null ? `, ${x.min.toFixed(0)} min` : jobMin !== null ? `, ${jobMin.toFixed(0)} min` : ""}`);
      if (x.hb?.beat) out.push(`  last reading before the cut, ${x.hb.beat.slice(0, 150)}`);
      else if (x.hb) out.push("  no heartbeat line in its log");
      else if (x.verdict !== "cancelled") out.push("  its log could not be read");
      for (const o of x.hb?.oom ?? []) out.push(`  kernel: ${o.slice(0, 120)}`);
    }
  }
  if (total > 1000) out.push(`\nWARNING: GitHub lists ${total} runs and returns at most 1,000, so this count is short.`);
  out.push(`\n${runs.length} main runs read from GitHub. A build that retries costs about 10 extra minutes; one that hangs twice fails main's check and holds that deploy.`);
  return { text: out.join("\n"), counts };
}

if (SELFTEST) {
  const T = (s) => `2026-12-21T10:${s}.1234567Z `;
  const sample = [
    T('50:00') + 'build heartbeat, attempt minute 8: available 900 MB, swap used 2000 of 9215 MB, load 3.0 2.9 2.5, busiest: 180% 2400MB next build',
    T('50:00') + '##[group]build heartbeat, attempt minute 8: top processes and kernel memory lines',
    T('51:00') + 'build heartbeat, attempt minute 9: available 210 MB, swap used 5800 of 9215 MB, load 4.1 3.6 2.9, busiest: 195% 5100MB next build',
    T('52:00') + '##[warning]the build stopped after 10 minutes (exit 124; a normal build takes 3.5 to 6.2) and is trying once more from a clean .next',
    T('52:01') + '[Mon Dec 21 10:51:40 2026] Out of memory: Killed process 4242 (node) total-vm:9000000kB',
    T('53:00') + 'build heartbeat, attempt minute 1: available 5200 MB, swap used 300 of 9215 MB, load 1.0 1.0 1.0, busiest: 99% 800MB next build',
  ].join('\n');
  const checks = [];
  const a = parseHeartbeat(sample, false);
  checks.push(['retried: the reading just before the cut', a.beat?.startsWith('minute 9: available 210 MB')]);
  checks.push(['retried: the kernel line after the cut', a.oom.length === 1 && /Killed process 4242/.test(a.oom[0])]);
  checks.push(['retried: the cut was seen', a.sawCut === true]);
  const b = parseHeartbeat(sample, true);
  checks.push(['failed again: the last reading of the log', b.beat?.startsWith('minute 1: available 5200 MB')]);
  const c = parseHeartbeat(T('00:00') + 'Creating an optimized production build', false);
  checks.push(['no heartbeat: says none', c.beat === null && c.sawCut === false]);
  for (const [name, ok] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
}

let previous = null;
try { previous = JSON.parse(readFileSync(STATE, "utf8")); } catch { /* first week */ }
try {
  const reading = await read();
  const { text, counts } = render(reading, previous?.window === start.toISOString() ? previous.before : previous);
  const ok = await send(text);
  log(`week ${dayLabel(start)}..${dayLabel(lastDay)}: ${counts.builds} builds, ${counts.retried} retried, ${counts.failedAgain} failed again, ${counts.realError} real errors, ${counts.cancelled} cancelled; Telegram ${DRY ? "not sent (dry run)" : ok ? "sent" : "FAILED"}`);
  if (!DRY && !UNTIL_NOW) writeFileSync(STATE, JSON.stringify({ window: start.toISOString(), ...counts, before: previous?.window === start.toISOString() ? previous.before : previous }, null, 2));
  process.exit(ok ? 0 : 1);
} catch (e) {
  const reason = String(e?.message ?? e).slice(0, 300);
  log(`NO REPORT: ${reason}`);
  try { await send(`Main's build weekly count: NO REPORT this week. It could not be read: ${reason}\nThis does not mean there were no retries. Tell Claude: "fix the weekly build count".`); } catch (e2) { log(`and the NO REPORT message could not be sent either: ${String(e2?.message ?? e2).slice(0, 200)}`); }
  process.exit(1);
}
