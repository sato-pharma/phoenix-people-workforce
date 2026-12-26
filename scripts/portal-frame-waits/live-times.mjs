// Read-only: the portal's live page times before and after PR 1713 (live 26 Dec 2026, 12:40 Cairo = 10:40 UTC).
// Usage: node --env-file=<.env.local> portal-after.mjs
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url?.includes("ozucdzovmcqvepbozvqf")) throw new Error("not production");
const read = async (from, to) => {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const q = new URLSearchParams({ select: "hour,path,metric,count,p50_ms,p90_ms", kind: "eq.hard", metric: "in.(wait,fcp)", path: "like./employee-portals*", order: "hour,path,metric,device,network", limit: "1000", offset: String(offset) });
    q.append("hour", `gte.${from}`);
    q.append("hour", `lt.${to}`);
    const r = await fetch(`${url}/rest/v1/page_timings?${q}`, { headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    const page = await r.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
};
// The table keeps a middle per hour, not each load, so this is the middle of the hourly middles, weighted by loads.
const middle = (rows) => {
  const s = [...rows].sort((a, b) => a.p50_ms - b.p50_ms);
  const n = s.reduce((t, r) => t + r.count, 0);
  let seen = 0;
  for (const r of s) { seen += r.count; if (seen * 2 >= n) return { loads: n, ms: r.p50_ms }; }
  return { loads: 0, ms: null };
};
const show = (name, rows) => {
  for (const [what, keep] of [["home", (r) => r.path === "/employee-portals"], ["every portal page", () => true]])
    for (const metric of ["wait", "fcp"]) {
      const m = middle(rows.filter((r) => keep(r) && r.metric === metric));
      console.log(`${name} | ${what} | ${metric} | ${m.ms} ms | ${m.loads} loads`);
    }
};
const iso = (d) => new Date(d).toISOString();
const now = Date.now();
show("before (25 Dec 00:00 to 26 Dec 12:00 Cairo)", await read(iso("2026-12-24T22:00Z"), iso("2026-12-26T10:00Z")));
show("before, 26 Dec 09:00 to 12:00 only", await read(iso("2026-12-26T07:00Z"), iso("2026-12-26T10:00Z")));
show("after (26 Dec from 13:00 Cairo)", await read(iso("2026-12-26T11:00Z"), iso(now)));
// Like for like: the same three morning hours, the day of the change against the working day after it.
if (now >= Date.parse("2026-12-27T10:00Z")) show("after, 27 Dec 09:00 to 12:00 only", await read(iso("2026-12-27T07:00Z"), iso("2026-12-27T10:00Z")));
