// Was the second phone on the SAME trip as the own phone (one person with two devices), or on a trip of its own?
import { readFileSync } from "node:fs"; const D = process.argv[2]; const J = (f) => JSON.parse(readFileSync(`${D}/${f}.json`, "utf8"));
const now = J("now"); const names = new Map(now.names); const P = new Map(J("prov").map((p) => [p.visit_id, p]));
const status = new Map(now.phones.map((p) => [p.hr_id.toUpperCase() + "|" + p.install_id, p.status]));
const day = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(t), h = (t) => +new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(t);
const dist = (a, b) => 111320 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180));
const raw = J("visits"); if (process.argv[3] === "keys") console.log(Object.keys(raw[0]).join(" "));
const V = raw.filter((v) => !v.archived_at && !v.linked_from_visit_id && v.lat).map((v) => ({ ...v, w: (v.entered_by_hr_id ?? v.rep_hr_id).toUpperCase(), t: Date.parse(v.captured_at), i: P.get(v.id)?.device_install_id ?? "none" })).map((v) => ({ ...v, d: day(v.t), s: status.get(v.w + "|" + v.i) ?? "?" })).sort((a, b) => a.t - b.t);
const by = {}; for (const v of V) (by[v.w] ??= []).push(v);
const people = [...new Set(now.phones.filter((p) => p.status !== "own").map((p) => p.hr_id.toUpperCase()))].sort(); const rows = [];
for (const w of people) for (const p of now.phones.filter((x) => x.hr_id.toUpperCase() === w && x.status !== "own")) {
  const L = by[w] ?? []; const mine = L.filter((v) => v.i === p.install_id); let sandwich = 0, near = 0, alone = 0, ownSameDay = 0; const gaps = [];
  for (const v of mine) { const ownDay = L.filter((x) => x.d === v.d && x.i !== v.i); if (ownDay.length) ownSameDay++; const b = ownDay.filter((x) => x.t <= v.t).at(-1), a = ownDay.find((x) => x.t > v.t); const close = (x) => x && Math.abs(x.t - v.t) < 45 * 6e4 && dist(x, v) < 2000; if (close(b) && close(a)) sandwich++; if (close(b) || close(a)) near++; else alone++; const g = [b, a].filter(Boolean).sort((x, y) => Math.abs(x.t - v.t) - Math.abs(y.t - v.t))[0]; if (g) gaps.push([Math.round(Math.abs(g.t - v.t) / 6e4), +(dist(g, v) / 1000).toFixed(1)]); }
  gaps.sort((x, y) => x[0] - y[0]);
  rows.push({ who: names.get(w), id: w, ph: p.install_id.slice(0, 4), n: mine.length, days: new Set(mine.map((v) => v.d)).size, ownSameDay, sameTrip: near, between: sandwich, apart: alone, AM: mine.filter((v) => v.list_type === "AM").length, beforeNoon: mine.filter((v) => h(v.t) < 13).length, closest: gaps.slice(0, 4).map((g) => g.join("m/") + "km").join(" ") });
}
console.table(rows);
