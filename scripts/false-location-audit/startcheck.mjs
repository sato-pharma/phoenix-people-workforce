import { readFileSync } from "node:fs";
const dir = process.argv[2]; const J = f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")); const S = J("sess.json"), D = J("starts.json");
const parts = t => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(t).map(x => [x.type, x.value])); return [+p.hour, p.weekday]; };
const fixed = ip => /^(156\.(19[2-9]|2\d\d)|197\.(3[2-9]|4\d|5\d|6[0-3])|41\.(3[2-9]|4\d|23[2-9]))\./.test(ip);
const dist = (a, b) => 111320 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180));
const fmt = t => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(t).replace(",", "");
const by = {}; for (const s of S) { const r = (s.hr_id ?? "").toUpperCase(); if (r && s.ip) (by[r] ??= []).push({ t: Date.parse(s.created_at), ip: s.ip.split(",")[0].trim() }); }
const res = []; for (const r of new Set(D.map(d => d.rep_hr_id))) { const ss = by[r] ?? []; const night = {}; for (const s of ss) { const [h, w] = parts(s.t); if (h >= 20 || h < 8 || w === "Fri") (night[s.ip] ??= []).push(s.t); }
 const hits = []; for (const d of D.filter(d => d.rep_hr_id === r && d.lat)) { const t = Date.parse(d.started_at); const s = ss.filter(s => s.t <= t && t - s.t < 10 * 60e3).at(-1); if (s && fixed(s.ip) && night[s.ip]?.some(x => Math.abs(x - t) < 7 * 864e5 && Math.abs(x - t) > 3600e3)) hits.push({ ...d, t, st: s.t, ip: s.ip }); }
 let spread = 0; for (const a of hits) for (const b of hits) spread = Math.max(spread, dist(a, b)); const starts = D.filter(d => d.rep_hr_id === r).length; if (hits.length) res.push({ r, starts, fromHomeLine: hits.length, spreadKm: +(spread / 1000).toFixed(2), hits }); }
res.sort((a, b) => b.spreadKm * b.fromHomeLine - a.spreadKm * a.fromHomeLine); console.table(res.slice(0, 25).map(({ hits, ...x }) => x));
for (const r of ["B-145","B-141","PD-0018"]) for (const h of (res.find(x => x.r === r)?.hits ?? [])) console.log(r, "sign-in", fmt(h.st), h.ip, "| start", fmt(h.t), h.lat.toFixed(5), h.lon.toFixed(5), "acc", h.accuracy_meters);
