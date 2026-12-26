// Read-only. data.json + sign-ins.json + visits-with-network.json -> rows.json: every visit, how its location was written, and where the rep really was when that can be shown.
import { readFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2]; const J = f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const D = J("data.json"), NET = new Map(J("visits-with-network.json").map(v => [v.id, v])), S = J("sign-ins.json");
// the API hands a coordinate back cut to 15 digits, so a 32-bit value is compared at 15 digits, never exactly
const f32 = x => Number(Math.fround(x).toPrecision(15)) === Number(Number(x).toPrecision(15)), dec = x => (String(x).split(".")[1] ?? "").length, num = x => x == null ? null : Number(x);
const km = (a, b) => 111.32 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180));
const T = t => t == null ? null : Date.parse(t);
const parts = t => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(t).map(p => [p.type, p.value]));
const prov = new Map(D.prov.map(p => [p.visit_id, p])), cust = new Map(D.customers.map(c => [c.id, c]));
const name = new Map(D.people.map(p => [p.hr_id.toUpperCase(), p.nickname?.trim() || p.full_name])), nm = h => h ? name.get(h.toUpperCase()) ?? "not an employee" : null;
// points AI-0029 repeats to the last digit on different days
const day = t => { const p = parts(t); return `${p.year}-${p.month}-${p.day}`; };
const rep29 = {}; for (const v of D.visits) if (v.rep_hr_id === "AI-0029" && v.lat != null) (rep29[`${v.lat},${v.lon}`] ??= new Set()).add(v.visit_date);
const longPoint = (lat, lon) => dec(lat) > 8 || dec(lon) > 8;
// how one reading was written: which style, or normal
function style(hr, lat, lon, acc) {
  if (lat == null || lon == null) return "none";
  if (acc != null && Number(acc) === 0) return "zero";
  if (hr === "B-1") return acc != null && Number(acc) === 1 && longPoint(lat, lon) ? "maybe" : "normal"; // two visits only: the pattern of an app, not proven
  if (acc != null && Number(acc) === 1) { if (longPoint(lat, lon) && f32(lat) && f32(lon)) return "one-float"; if (longPoint(lat, lon) || hr === "B-132" || (hr === "PD-0040")) return "one"; return "normal"; }
  if (hr === "AI-0029" && (rep29[`${lat},${lon}`]?.size ?? 0) >= 2) return "repeat";
  return "normal";
}
// every reading each phone gave, with its style
const R = {}; const add = (hr, t, lat, lon, acc, what, loose = false) => { if (lat == null || lon == null || !t) return; lat = num(lat); lon = num(lon); acc = num(acc); const s = style(hr, lat, lon, acc); (R[hr] ??= []).push({ t, lat, lon, acc, what, s, loose }); };
for (const v of D.visits) add(v.rep_hr_id, T(prov.get(v.id)?.fix_taken_at) ?? T(v.captured_at), v.lat, v.lon, v.accuracy_meters, "a visit");
for (const p of [...D.places, ...D.shared]) { add(p.created_by_hr_id, T(p.captured_at), p.pin_lat, p.pin_lon, p.pin_accuracy_meters, "a place saved"); if (!p.admin_photo_by_hr_id) add(p.created_by_hr_id, T(p.photo_captured_at), p.photo_lat, p.photo_lon, p.photo_accuracy_meters, "a clinic photo"); }
for (const s of D.starts) add(s.rep_hr_id, T(s.started_at), s.lat, s.lon, s.accuracy_meters, "start of the day", true);
for (const r of D.refused) { const k = /visit/i.test(r.subject_kind) ? "a refused visit" : "a refused photo"; add(r.rep_hr_id, T(r.refused_at), r.lat, r.lon, r.accuracy_meters, k, true); add(r.rep_hr_id, T(r.refused_at), r.photo_lat, r.photo_lon, r.photo_accuracy_meters, k, true); }
for (const p of D.pins) add(p.pharmacy_pin_captured_by_hr_id, T(p.pharmacy_pin_captured_at), p.pharmacy_pin_lat, p.pharmacy_pin_lon, p.pharmacy_pin_accuracy_meters, "a pharmacy saved");
for (const c of D.camera) add(c.rep_hr_id, T(c.taken_at) ?? T(c.received_at), c.lat, c.lon, c.accuracy_meters, "a camera photo");
for (const h in R) R[h].sort((a, b) => a.t - b.t);
// 🔴 A refused visit and a day start carry the moment of the TAP: the reading behind them can be older. So such a reading is
// taken to be as old as the oldest this rep's phone ever sent (4 minutes at least), counted from the first press that carried it.
const oldest = {}; for (const v of D.visits) { const a = prov.get(v.id)?.fix_age_seconds; if (a != null) oldest[v.rep_hr_id] = Math.max(oldest[v.rep_hr_id] ?? 4, a / 60); }
for (const h in R) for (const [i, x] of R[h].entries()) { x.t0 = x.t; for (let j = i - 1; j >= 0 && x.t - R[h][j].t < 3 * 36e5; j--) if (R[h][j].lat === x.lat && R[h][j].lon === x.lon) x.t0 = R[h][j].t; }
// the rep's own evening, night or Friday internet line
const fixed = ip => /^(156\.(19[2-9]|2\d\d)|197\.(3[2-9]|4\d|5\d|6[0-3])|41\.(3[2-9]|4\d|23[2-9]))\./.test(ip); const nights = {};
for (const s of S) { const r = (s.hr_id ?? "").toUpperCase(); if (!r || !s.ip) continue; const t = T(s.created_at), p = parts(t), h = +p.hour; if (h >= 20 || h < 8 || p.weekday === "Fri") ((nights[r] ??= {})[s.ip.split(",")[0].trim()] ??= []).push(t); }
const home = (hr, ip, t) => fixed(ip) && nights[hr]?.[ip]?.some(x => Math.abs(x - t) < 7 * 864e5 && Math.abs(x - t) > 36e5);
const comp = {}; for (const c of D.companions) (comp[c.visit_id] ??= new Set()).add(c.hr_id);
const cplace = {}; for (const p of D.custPlaces) { const o = cplace[p.customer_id]; if (!o || (p.status === "active" && o.status !== "active")) cplace[p.customer_id] = p; }
const APP = { zero: "Fake GPS by ByteRev, possible", "one-float": "GPS Emulator, matches exactly", one: "Fake GPS by ByteRev, likely", repeat: "App not identified", maybe: "Fake GPS by ByteRev, possible" };
const out = [];
for (const v of D.visits) {
  const hr = v.rep_hr_id, t = T(prov.get(v.id)?.fix_taken_at) ?? T(v.captured_at), c = cust.get(v.customer_id) ?? {}, pl = cplace[v.customer_id], p = parts(T(v.captured_at));
  const lat = num(v.lat), lon = num(v.lon), acc = num(v.accuracy_meters), s = style(hr, lat, lon, acc), here = { lat, lon };
  const net = NET.get(v.id), atHome = net ? !!home(hr, net.ip, T(v.created_at)) : null;
  const row = { id: v.id, hr, rep: nm(hr), at: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`, visitDate: v.visit_date, weekday: p.weekday, customer: c.name ?? v.pharmacy_name ?? "", customerId: v.customer_id, ctype: c.customer_type, spec: c.speciality, grade: c.grade, list: v.list_type, brick: pl?.brick_name, area: pl?.area_name,
    kind: { single: "Single", double: "Double", chain: "Chain", product_manager: "With product manager" }[v.kind] ?? v.kind, with: [...new Set([...(comp[v.id] ?? []), v.manager_hr_id, v.senior_hr_id, v.product_manager_hr_id].filter(x => x && x.toUpperCase() !== hr))].map(nm).join(", "), planned: v.is_unplanned || v.unplanned_kind ? (v.unplanned_kind === "out_of_list" ? "Not on the list" : "Out of plan") : "Planned",
    products: (v.products ?? []).join(", "), comment: [v.comment, v.detail_comment].filter(Boolean).join("\n"), lat, lon, acc, style: s, app: s === "one" && ["B-141", "B-124", "PD-0027"].includes(hr) ? APP["one-float"] : APP[s] ?? null, dist: num(v.distance_meters), plat: num(pl?.lat), plon: num(pl?.lon), net: net ? (atHome ? "Own home line" : fixed(net.ip) ? "Another fixed line" : "Mobile data") : "Not kept" };
  if (s === "none") Object.assign(row, { reading: "No location", real: "Not known", sure: "Not known" });
  else if (s === "normal") Object.assign(row, { reading: "Phone's own", real: "As saved", sure: "Phone's own reading", rlat: lat, rlon: lon });
  else {
    row.reading = "From an app"; if (s === "repeat") row.reading = "Same exact point on other days";
    const g = R[hr].filter(x => x.s === "normal" && !(x.acc != null && x.acc > 300)); let best = null, proof = null, strong = null, before = null, after = null;
    for (const x of g) { const m = Math.abs(x.t - t) / 6e4; if (m > 720) continue; const d = km(here, x) ; const o = { ...x, m, d }; if (x.t <= t && (!before || m < before.m)) before = o; if (x.t > t && (!after || m < after.m)) after = o; if (!best || m < best.m) best = o;
      const slack = ((x.acc ?? 50) + 100) / 1000; const mins = x.loose && x.t <= t ? (t - x.t0) / 6e4 + (oldest[hr] ?? 4) : m; const kmh = (d - slack) / Math.max(mins / 60, 1 / 60); o.kmh = Math.round(kmh); if (d - slack > 1 && kmh > 150 && (!proof || m < proof.m)) proof = o; if (x.loose && x.t <= t && d - slack > 1 && kmh > 60 && (!strong || m < strong.m)) strong = o; }
    const say = o => `${o.what} ${o.t <= t ? "before" : "after"}`;
    const put = (o, real, sure) => Object.assign(row, { real, sure, rlat: o.lat, rlon: o.lon, rat: (q => `${q.year}-${q.month}-${q.day}T${q.hour}:${q.minute}:${q.second}`)(parts(o.t)), rmin: Math.round(o.m * 10) / 10, rkm: Math.round(o.d * 100) / 100, rwhat: say(o), rkmh: o.kmh ?? null, rage: Math.round((oldest[hr] ?? 4) * 10) / 10 });
    if (proof) put(proof, atHome ? "Elsewhere, on the rep's own home internet line" : "Elsewhere", "Proven: too far to travel in that time");
    else if (strong) put(strong, "Elsewhere", strong.what === "start of the day" ? "Strong: the work day was started that far away minutes before" : "Strong: this phone was refused that far away minutes apart");
    else if (atHome) { row.real = "On the rep's own home internet line"; row.sure = "Strong: the internet line this rep uses in the evening"; if (best && best.m <= 60) put(best, row.real, row.sure); }
    else if (best && best.m <= 30) { if (best.d <= 0.5) put(best, "At or near the saved point", "Supports the visit"); else put(best, "Near this other point", best.d / Math.max(best.m / 60, 1 / 60) > 60 ? "Likely: far for the time between" : "Possible: could have travelled"); }
    else { row.real = "Not known"; row.sure = "Nothing close in time shows it"; if (best && best.m <= 180) put(best, row.real, row.sure); }
  }
  if (row.rlat != null && row.plat != null && row.real !== "Not known") row.rcust = Math.round(km({ lat: row.rlat, lon: row.rlon }, { lat: row.plat, lon: row.plon }) * 100) / 100;
  out.push(row);
}
out.sort((a, b) => a.hr === b.hr ? (a.at < b.at ? -1 : 1) : a.hr < b.hr ? -1 : 1);
writeFileSync(`${dir}/rows.json`, JSON.stringify({ at: D.at, rows: out }));
const tab = {}; for (const r of out) { const k = tab[r.rep] ??= { visits: 0, own: 0, app: 0, repeat: 0, none: 0, proven: 0, home: 0, likely: 0, possible: 0, supports: 0, unknown: 0 }; k.visits++; if (r.reading === "Phone's own") k.own++; else if (r.reading === "No location") k.none++; else { if (r.style === "repeat") k.repeat++; else k.app++; if (/^Proven/.test(r.sure)) k.proven++; else if (/^Strong/.test(r.sure)) k.home++; else if (/^Likely/.test(r.sure)) k.likely++; else if (/^Possible/.test(r.sure)) k.possible++; else if (/^Supports/.test(r.sure)) k.supports++; else k.unknown++; } }
console.table(tab); for (const h in R) { const c = {}; for (const x of R[h]) c[x.what + "/" + x.s] = (c[x.what + "/" + x.s] ?? 0) + 1; console.log(h, JSON.stringify(c)); }
