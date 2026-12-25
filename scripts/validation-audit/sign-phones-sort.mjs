// Sorts what sign-phones.ts read: whose number it is, and how often the sign agrees with a phone a rep already typed.  <in.json>
import { readFileSync } from "node:fs"; const rows = JSON.parse(readFileSync(process.argv[2], "utf8")); const key = (p) => String(p ?? "").replace(/[^0-9]/g, "").slice(-10);
const kind = (r) => { const h = r.his.filter((b) => b.n.length); if (!r.his.length) return "no board names him"; if (!h.length) return "his board has no mobile"; const one = h.filter((b) => b.people.length <= 1); if (!one.length) return "several doctors on his board"; return one.some((b) => b.leg === "clear") ? "HIS BOARD, clear" : "his board, partly read"; };
const count = (list, f) => list.reduce((m, r) => ((m[f(r)] = (m[f(r)] ?? 0) + 1), m), {});
const none = rows.filter((r) => !String(r.phone ?? "").trim()), has = rows.filter((r) => String(r.phone ?? "").trim());
console.log("no phone yet", none.length, count(none, kind)); console.log("shared building", count(none, (r) => !!r.shared), "source", count(none, (r) => r.source), "verdict", count(none, (r) => r.verdict));
const good = none.filter((r) => kind(r) === "HIS BOARD, clear"); const nums = (r) => [...new Set(r.his.filter((b) => b.people.length <= 1 && b.leg === "clear").flatMap((b) => b.n))]; console.log("customers", new Set(good.map((r) => r.customer)).size, "how many mobiles", count(good, (r) => nums(r).length), "lines", count(good, (r) => r.line));
// Calibration: he already has a phone, typed by his rep.
const dist = (a, b) => a.length === b.length ? [...a].filter((c, i) => c !== b[i]).length : 99; const cal = has.filter((r) => kind(r) === "HIS BOARD, clear" && /^1[0125]\d{8}$/.test(key(r.phone)));
const near = cal.map((r) => ({ r, d: Math.min(...nums(r).map((n) => dist(key(n), key(r.phone)))) })); console.log("calibration", cal.length, count(near, (x) => (x.d === 0 ? "same" : x.d <= 2 ? "1-2 digits off" : "another number")));
console.log("first listed is the typed one", cal.filter((r) => nums(r).length > 1 && nums(r).some((n) => key(n) === key(r.phone))).reduce((m, r) => { const i = nums(r).findIndex((n) => key(n) === key(r.phone)); m[i] = (m[i] ?? 0) + 1; return m; }, {}));
for (const s of [true, false]) { const c = near.filter((x) => x.r.strong === s); console.log("strong reader", s, count(c, (x) => (x.d === 0 ? "same" : x.d <= 2 ? "1-2 off" : "other"))); }
// The same number on more than one doctor.
const share = new Map(); for (const r of good) for (const n of nums(r)) share.set(n, (share.get(n) ?? new Set()).add(r.name)); console.log("numbers on several names", [...share.values()].filter((s) => s.size > 1).length, "of", share.size);
console.log(near.filter((x) => x.d > 0 && x.d <= 2).slice(0, 12).map((x) => `${x.r.phone} vs ${nums(x.r).join(" ")}`).join("\n"));
