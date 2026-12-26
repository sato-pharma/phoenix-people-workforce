// data.json + old.json + home.json -> rows.json: every visit of the people with a fake location, with its verdict, app and evidence.
const fs = require("fs"); const W = process.argv[2]; const J = f => JSON.parse(fs.readFileSync(`${W}/${f}`, "utf8"));
const D = J("data.json"), OLD = J("old.json"), HOME = new Set(J("home.json")), CASES = JSON.parse(fs.readFileSync(process.argv[3], "utf8")).cases;
const up = x => String(x ?? "").toUpperCase(), P = process.argv.slice(4);
const reason = new Map(D.left.map(l => [l.visit_id, l.reason])), prov = new Map(D.prov.map(p => [p.visit_id, p])), cust = new Map(D.customers.map(c => [c.id, c.name]));
const person = new Map(D.people.map(p => [up(p.hr_id), p])), name = h => { const p = person.get(up(h)); return p ? (p.nickname?.trim() || p.full_name) : "Not an employee"; };
const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], day = d => `${+d.slice(8, 10)} ${M[+d.slice(5, 7) - 1]}`;
const wall = t => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`; };
const clock = w => { const h = +w.slice(11, 13); return `${h % 12 || 12}:${w.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const dec = v => Math.max(...[v.lat, v.lon].map(x => (String(x).split(".")[1] ?? "").length)), long = v => [v.lat, v.lon].some(x => Math.abs(x - Math.round(x * 1e7) / 1e7) > 1e-10);
const k7 = v => `${Number(v.lat).toFixed(7)},${Number(v.lon).toFixed(7)}`, far = m => m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`, days = l => [...new Set(l.map(v => v.visit_date))].sort();
const km = (a, b) => 111.32 * Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180));
const list = l => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
const oldBy = new Map(); for (const o of OLD) { const k = `${up(o.entered_by_hr_id)}|${k7(o)}`; if (!oldBy.has(k)) oldBy.set(k, []); oldBy.get(k).push(o); }
const V = D.visits.filter(v => P.includes(up(v.entered_by_hr_id)) && !v.archived_at).map(v => ({ ...v, p: up(v.entered_by_hr_id), pr: prov.get(v.id), a: v.accuracy_meters == null ? null : Number(v.accuracy_meters), w: wall(v.captured_at) })).sort((a, b) => a.captured_at < b.captured_at ? -1 : 1);
const byId = new Map(V.map(v => [v.id, v])), mine = Map.groupBy(V, v => v.p), HEIGHT = { "AI-0029": "The same phone read 19 to 21 m later that day.", "B-108": "The same phone read 25 to 28 m that afternoon.", "B-136": "The same phone read 74 to 82 m that afternoon.", "B-139": "The same phone read 58 to 59 m that afternoon." };
const PROF = "Fake GPS Location Professional", LOCA = "LocaEdit", BYTE = "Fake GPS by ByteRev", EMU = "GPS Emulator", NONE = "No app found";
const zeroApp = { "B-124": `${BYTE}, possible`, "B-170": `${BYTE}, possible`, "B-145": "Not known" };
function fake(v) {
  const r = reason.get(v.id) ?? "", m = v.pr?.reading_marks, home = HOME.has(v.id) ? " It was also sent over the internet line this person uses at home at night." : "", n = mine.get(v.p);
  if (v.linked_from_visit_id) { const x = byId.get(v.linked_from_visit_id); return [appOf(x), `Phoenix filed this pharmacy visit by itself from the fake visit to ${cust.get(x.customer_id)} at the same moment.`]; }
  const same = n.filter(x => k7(x) === k7(v) && !x.linked_from_visit_id), past = oldBy.get(`${v.p}|${k7(v)}`) ?? [];
  const pastSaid = past.length ? ` The old CRM holds this same point too, on ${days(past).length === 1 ? day(days(past)[0]) : `${days(past).length} days from ${day(days(past)[0])} to ${day(days(past).at(-1))}`}.` : "";
  if (/never moved/.test(r)) return [appOf(v), `The point never moved in ${m.readings} readings, at a height of ${Math.round(m.altitude)} m. A real phone's point moves a little every time. ${HEIGHT[v.p]}`];
  if (v.a === 0) return [appOf(v), `The error is exactly 0 m, which no real phone ever claims.${long(v) ? ` The location has ${dec(v)} decimals, where an Android phone gives 7.` : ""}${pastSaid}${home}${caseSaid(v)}`];
  if (v.a === 1 && [EMU].includes(appOf(v))) return [EMU, `The error is exactly 1 m, and both coordinates are kept in a number format no phone sends. Of all the apps we ran, only GPS Emulator writes the two together.${home}${caseSaid(v)}`];
  if (v.p === "B-1") return [appOf(v), `The error is exactly 1 m and the location has ${dec(v)} decimals, where an Android phone gives 7. ${v.visit_date === "2026-12-05" ? "This Android phone wrote 7 decimals on its 6 other visits." : "It came from an Android phone used only this once."} Nosiba's own phone is an iPhone.`];
  if (v.a === 1) { const ones = n.filter(x => x.a === 1 && !x.linked_from_visit_id); return [appOf(v), `The error is exactly 1 m${v.p === "B-136" ? "" : `, as on ${ones.length} visits to ${new Set(ones.map(x => x.customer_id)).size} customers`}. A real phone's error changes every time.${long(v) ? ` The location has ${dec(v)} decimals, where an Android phone gives 7.` : ""}${pastSaid}${home}`]; }
  if (same.length > 1 && days(same).length > 1 || past.length) { const all = days([...same]); const other = same.some(x => x.a !== v.a);
    return [appOf(v), all.length > 1 ? `Exactly the same point, to the last digit, was sent on ${all.length} different days: ${list(all.map(day))}${other ? ", and the error changed" : `, with the same error of ${v.a} m`}. A real phone never lands on the same digits twice.${pastSaid}${home}` : `This exact point, to the last digit, was already sent before, on ${list(days(past).map(day))}, in the old CRM.${same.length > 1 ? ` It was sent for ${same.length} doctors on ${day(v.visit_date)}, with a different error each time.` : ""} A real phone never lands on the same digits twice.`]; }
  if (long(v)) return [appOf(v), `The location has ${dec(v)} decimals, where an Android phone gives 7. The error is ${v.a} m, inside the 4 to 25 m this app holds.`];
  throw new Error(`no evidence for ${v.id} ${v.p} ${r}`);
}
function appOf(v) {
  if (v.a === 0) return zeroApp[v.p]; if (["B-141", "PD-0027"].includes(v.p) || v.p === "B-124") return EMU; if (v.p === "B-132" || v.p === "PD-0040" || (v.p === "B-136" && v.a === 1)) return `${BYTE}, likely`;
  if (v.p === "B-136") return PROF; if (v.p === "B-139") return long(v) || v.visit_date === "2026-12-26" ? PROF : `${PROF}, likely`; if (v.p === "B-108") return LOCA; if (v.p === "AI-0029") return v.visit_date === "2026-12-26" ? LOCA : `${LOCA}, likely`; return "Not known";
}
function caseSaid(v) { const c = v.p === "B-124" && CASES.find(c => Math.abs(Date.parse(`${c.t2}Z`) - Date.parse(`${v.w}Z`)) < 90000); if (!c) return ""; used.add(c.t2); const gap = Math.round(Math.abs(Date.parse(`${c.t2}Z`) - Date.parse(`${c.t1}Z`)) / 1000), said = gap < 90 ? `${gap} seconds` : `${Math.round(gap / 60)} minutes`;
  return ` The same phone was in ${c.town1} at ${clock(c.t1)}, ${km(c.a, c.b).toFixed(0)} km away, only ${said} ${c.how === "after" ? "later" : "before"}.`; }
const used = new Set();
// Aya's three of 1 November: the same mark as the nine on the list, still counted in the KPIs.
const NEW_FAKE = new Set(V.filter(v => v.p === "B-139" && !reason.has(v.id) && v.a < 60 && oldBy.has(`${v.p}|${k7(v)}`)).map(v => v.id));
// Basma's app holds its error between 5.0 and 6.6 m on every fake visit of hers.
const h29 = (mine.get("AI-0029") ?? []).filter(v => !v.linked_from_visit_id), free = h29.filter(v => !reason.has(v.id)), five = free.filter(v => v.a === 5).length, fakes29 = h29.filter(v => reason.has(v.id)), fake5 = fakes29.filter(v => v.a === 5).length, held = new Map();
for (let i = 1; i < h29.length; i++) { const x = h29[i - 1], y = h29[i]; if (k7(x) === k7(y) && x.a !== y.a && x.visit_date === y.visit_date) { held.set(x.id, [y, "after"]); held.set(y.id, [x, "before"]); } }
function suspicious(v) {
  if (v.p !== "AI-0029" || v.linked_from_visit_id || v.a < 5 || v.a > 6.6) return null; const h = held.get(v.id), home = HOME.has(v.id), accompanied = v.kind !== "single"; if (accompanied && v.a > 5 && !h && !home) return null;
  const out = []; const gap = h && Math.max(1, Math.round(Math.abs(Date.parse(h[0].captured_at) - Date.parse(v.captured_at)) / 60000)); if (h) out.push(`The visit ${gap} ${gap === 1 ? "minute" : "minutes"} ${h[1]} it has exactly the same point with another error (${v.a} m here, ${h[0].a} m there). A real phone almost never does that.`);
  if (v.a === 5) out.push(`The error is exactly 5 m, as on ${five} of these visits. Other Android phones write that on 1 visit in 140, and ${fake5} of the ${fakes29.length} fake visits say it too.`); else out.push(`The error is ${v.a} m, inside the 5 to 6.6 m of all the fake visits. Other Android phones are there on 1 visit in 10${h || home ? "" : ", so this alone is not proof"}.`);
  if (home) out.push("It was sent over the internet line this person uses at home at night."); if (accompanied) out.push("A manager is recorded on it, which speaks for the visit."); return [`${LOCA}, possible`, out.join(" ")];
}
function real(v) {
  if (v.linked_from_visit_id) { const x = byId.get(v.linked_from_visit_id); return `Phoenix filed this pharmacy visit by itself from the visit to ${cust.get(x?.customer_id) ?? "the doctor"} at the same moment, and that location is real.`; }
  const u = v.pr?.user_agent ?? "", m = v.pr?.reading_marks, phone = /iPhone|iPad|Macintosh/.test(u) ? "An iPhone's own reading" : "The phone's own reading", d = v.distance_meters;
  const bits = [`${phone}: an ordinary error of ${v.a} m${v.a >= 100 ? ", a rough reading" : ""}, and no app's mark.`]; if (m && m.points >= 3) bits.push("The point moved while the phone was reading it, as a real one does.");
  if (d != null) bits.push(d > 300 ? `The location is real, but it is ${far(d)} from the doctor's saved place.` : `It is ${d} m from the doctor's saved place.`);
  if (v.p === "AI-0029" && v.a >= 5 && v.a <= 6.6) bits.push("Its error is one the app writes too, but a manager is recorded on the visit."); return bits.join(" ");
}
const rows = V.map(v => { const f = reason.has(v.id) || NEW_FAKE.has(v.id); let s = f ? fake(v) : null, verdict = f ? "Fake" : null; if (!f) { let t = suspicious(v); if (!t && v.linked_from_visit_id) { const x = byId.get(v.linked_from_visit_id), y = x && !reason.has(x.id) && suspicious(x); if (y) t = [y[0], `Phoenix filed this pharmacy visit by itself from the suspicious visit to ${cust.get(x.customer_id)} at the same moment.`]; } if (t) { s = t; verdict = "Suspicious"; } else { s = [NONE, real(v)]; verdict = "Real"; } }
  if (NEW_FAKE.has(v.id)) s[1] += " Found today: it still counts in the KPIs.";
  return { id: v.id, p: v.p, at: v.w, customer: cust.get(v.customer_id) ?? "Name not read", list: v.list_type, with: [...new Set([v.manager_hr_id, v.senior_hr_id, v.product_manager_hr_id].filter(x => x && up(x) !== v.p))].map(name).join(", "), verdict, app: s[0], why: s[1], lat: v.lat, lon: v.lon }; });
const others = Map.groupBy(D.visits.filter(v => !v.archived_at && !P.includes(up(v.entered_by_hr_id))), v => up(v.entered_by_hr_id)), reps = [...others].filter(([h]) => /medical rep/i.test(person.get(h)?.job_title ?? ""));
fs.writeFileSync(`${W}/rows.json`, JSON.stringify({ at: D.at, rows, others: { reps: reps.length, visits: reps.reduce((a, [, l]) => a + l.length, 0) }, tries: D.blocked.filter(b => b.reason === "fake_location").map(b => ({ p: up(b.rep_hr_id), at: wall(b.refused_at), customer: cust.get(b.customer_id) })), byOthers: D.visits.filter(v => P.includes(up(v.rep_hr_id)) && up(v.rep_hr_id) !== up(v.entered_by_hr_id)).length }));
const t = {}; for (const r of rows) { const k = `${r.p} ${name(r.p)}`; (t[k] ??= { Fake: 0, Suspicious: 0, Real: 0 })[r.verdict]++; } console.table(t); console.log("new fakes", NEW_FAKE.size, "| other reps", reps.length, "| cases used", used.size, "of", CASES.length, "| five", five, "free", free.length, "| people on list not covered", [...new Set(D.left.map(l => D.visits.find(v => v.id === l.visit_id)).map(v => up(v?.entered_by_hr_id)))].filter(x => !P.includes(x)));
const seen = {}; for (const r of rows) { const key = `${r.verdict}|${r.p}|${r.app}`; (seen[key] ??= []).push(r); } for (const [k, l] of Object.entries(seen)) console.log(`${k} ×${l.length}\n   ${l[0].why}\n   ${l[Math.floor(l.length / 2)].why}`);
