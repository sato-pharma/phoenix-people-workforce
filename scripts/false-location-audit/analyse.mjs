import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const [dir, asdir] = process.argv.slice(2);
const J = f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const prov = new Map(J("prov.json").map(p => [p.visit_id, p]));
const nets = []; // v4 prefixes
const toInt = ip => ip.split(".").reduce((a, b) => a * 256 + +b, 0);
for (const [a, name] of [[8452, "WE"], [36935, "Vodafone"], [24835, "Vodafone"], [24863, "Orange"], [37069, "Orange"], [36992, "Etisalat"], [20928, "Noor"], [37191, "Raya"]]) for (const p of JSON.parse(readFileSync(`${asdir}/as${a}.json`, "utf8")).data.prefixes) { const [ip, len] = p.prefix.split("/"); if (!ip.includes(":")) nets.push([toInt(ip), +len, name + ":" + a]); }
nets.sort((x, y) => y[1] - x[1]);
const cache = new Map();
const asn = ip => { if (ip.includes(":")) return "v6"; if (cache.has(ip)) return cache.get(ip); const n = toInt(ip); let r = "?"; for (const [b, l, nm] of nets) { const s = 2 ** (32 - l); if (Math.floor(n / s) === Math.floor(b / s)) { r = nm; break; } } cache.set(ip, r); return r; };
const reqs = [];
for (const f of readdirSync(`${dir}/http`)) for (const l of readFileSync(`${dir}/http/${f}`, "utf8").split("\n")) { if (!l) continue; const o = JSON.parse(l); if (o.method !== "POST" || o.httpStatus >= 300) continue; const t = Date.parse(o.timestamp.slice(0, 23) + "Z"); reqs.push({ t, d: o.totalDuration, ip: o.srcIp, ua: o.clientUa, id: o.requestId }); }
const uniq = new Map(reqs.map(r => [r.id, r])); const R = [...uniq.values()].sort((a, b) => a.t - b.t);
const V = J("visits.json").map(v => ({ ...v, t: Date.parse(v.created_at), ua: prov.get(v.id)?.user_agent, inst: prov.get(v.id)?.device_install_id })).sort((a, b) => a.t - b.t);
let miss = 0, amb = 0; const M = [];
for (const v of V) { if (!v.ua) continue; let lo = 0, hi = R.length; while (lo < hi) { const m = (lo + hi) >> 1; if (R[m].t < v.t - 20000) lo = m + 1; else hi = m; } const c = []; for (let i = lo; i < R.length && R[i].t <= v.t + 1500; i++) if (R[i].ua === v.ua && R[i].t - 200 <= v.t && R[i].t + R[i].d + 1500 >= v.t) c.push(R[i]); if (!c.length) { miss++; continue; } const ips = new Set(c.map(x => x.ip)); if (ips.size > 1) { amb++; continue; } M.push({ ...v, ip: c[0].ip, as: asn(c[0].ip) }); }
console.log("requests", R.length, "visits", V.length, "matched", M.length, "miss", miss, "ambiguous", amb);
writeFileSync(`${dir}/matched.json`, JSON.stringify(M));
const odd = v => [0, 1].includes(Number(v.accuracy_meters));
for (const r of ["B-124", "B-141", "B-170", "B-132", "B-145", "AI-0029"]) { const mv = M.filter(v => v.rep_hr_id === r); for (const k of [true, false]) { const s = mv.filter(v => odd(v) === k); const by = {}; for (const v of s) by[v.as] = (by[v.as] ?? 0) + 1; const ipc = {}; for (const v of s) (ipc[v.ip] ??= []).push(v); const top = Object.entries(ipc).map(([ip, a]) => [ip, a.length, new Set(a.map(v => v.visit_date)).size, new Set(a.map(v => v.customer_id)).size]).sort((a, b) => b[1] - a[1]).slice(0, 6); console.log(r, k ? "ODD" : "normal", s.length, JSON.stringify(by), "ips", Object.keys(ipc).length, "top", JSON.stringify(top)); } }
