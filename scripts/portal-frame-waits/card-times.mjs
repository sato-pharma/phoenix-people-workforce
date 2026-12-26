// Read-only: how long the portal home's cards take on live Phoenix, from its own home.card.* timers (process_health log).
// Usage, from the primary checkout: node card-times.mjs <from ISO> <to ISO> [--has <commit>] [--until <opens> <deadline ISO>]
//   --has    counts only the minutes of a release that contains this commit
//   --until  reads again every 10 minutes until this many double-visit opens are in, or the deadline passes
// "middle" = the middle of the minutes' middles, weighted by opens: the way the 26 Dec 2026 "before" figures were counted.
import { execFile, execFileSync } from "node:child_process";
const [fromArg, toArg, ...rest] = process.argv.slice(2);
const flag = (name, n = 1) => { const i = rest.indexOf(name); return i < 0 ? null : rest.slice(i + 1, i + 1 + n); };
const has = flag("--has")?.[0], until = flag("--until", 2);
const SVC = ["--environment", "production", "--service", "phoenix-people-workforce"];
const run = (args) => new Promise((ok) => execFile("railway", args, { encoding: "utf8", maxBuffer: 1 << 28, shell: true, timeout: 60_000 }, (error, out) => ok({ failed: Boolean(error), out: out ?? "" })));
const contains = new Map();
const wanted = (revision) => {
  if (!has) return true;
  if (!contains.has(revision)) { let yes = false; try { execFileSync("git", ["merge-base", "--is-ancestor", has, revision], { stdio: "ignore" }); yes = true; } catch {} contains.set(revision, yes); }
  return contains.get(revision);
};
async function read(from, to) {
  if (has) try { execFileSync("git", ["fetch", "-q", "origin", "main"], { timeout: 60_000 }); } catch {}
  contains.clear();
  // Railway misses a request now and then: asked again, up to five times, before giving up.
  let parsed = null;
  for (let ask = 1; !parsed; ask += 1) {
    const list = await run(["deployment", "list", ...SVC, "--limit", "100", "--json"]);
    try { parsed = JSON.parse(list.out); } catch { if (ask === 5) throw new Error("Railway did not give its list of releases"); await new Promise((ok) => setTimeout(ok, 20_000)); }
  }
  const all = (Array.isArray(parsed) ? parsed : parsed.deployments ?? []).map((d) => ({ at: Date.parse(d.createdAt), id: d.id, status: d.status })).filter((d) => /SUCCESS|REMOVED/.test(d.status)).sort((a, b) => a.at - b.at);
  // A release serves from a few minutes after it is made until the next one takes over, so the one before `from` counts too.
  const first = Math.max(0, all.findLastIndex((d) => d.at <= from) - 1);
  const use = all.slice(first).filter((d) => d.at < to);
  if (all.length && all[0].at > from) console.log("NOTE the list of releases starts after the window does");
  const timers = {}; const minutes = new Set(); let failed = 0;
  for (let i = 0; i < use.length; i += 6) for (const log of await Promise.all(use.slice(i, i + 6).map((d) => run(["logs", d.id, "--filter", '"@event:process_health"', "--lines", "1500"])))) {
    if (log.failed) failed += 1;
    for (const line of log.out.split("\n")) {
      const at = Date.parse(line.slice(0, 24).replace(/(\.\d{3})\d*/, "$1") + (line[23] === "Z" ? "" : "Z")); const m = /context=(\{.*\})\s*$/.exec(line);
      if (!m || !(at >= from && at < to) || !wanted(/revision="([0-9a-f]+)"/.exec(line)?.[1] ?? "")) continue;
      let c; try { c = JSON.parse(m[1]); } catch { continue; }
      const key = line.slice(0, 30); if (minutes.has(key)) continue; minutes.add(key);
      for (const [name, v] of Object.entries(c.timings ?? {})) if (name.startsWith("home.card.")) (timers[name.slice(10)] ??= []).push(v);
    }
  }
  return { failed, minutes: minutes.size, releases: use.length, timers };
}
const from = Date.parse(fromArg); const end = () => Math.min(Date.parse(toArg), Date.now());
let r = await read(from, end());
if (until) while ((r.timers.double_visit_focus ?? []).reduce((s, v) => s + v.count, 0) < Number(until[0]) && Date.now() < Date.parse(until[1])) { await new Promise((ok) => setTimeout(ok, 600_000)); r = await read(from, end()); }
console.log(`${fromArg} to ${new Date(end()).toISOString()} | releases ${r.releases}, logs not read ${r.failed}, minutes ${r.minutes}`);
for (const card of ["double_visit_focus", "early_birds", "cv_folders", "plan_adherence", "field_kpis"]) {
  const a = r.timers[card] ?? []; const b = a.flatMap((v) => Array(Math.min(v.count, 50)).fill(v.p50)).sort((x, y) => x - y);
  console.log(`${card} | opens ${b.length} | middle ${b[b.length >> 1] ?? "-"} ms | worst ${a.length ? Math.max(...a.map((v) => v.max)) : "-"} ms`);
}
