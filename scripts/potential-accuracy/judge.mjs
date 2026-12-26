// HIS RULE (26 Dec 2026): a rep said N boxes a month and linked the pharmacies; what those pharmacies bought >= N is accurate, less is inaccurate.
import { readFileSync, writeFileSync } from "node:fs"; import { gunzipSync } from "node:zlib";
const [, , src, out] = process.argv;
const b64 = readFileSync(src, "utf8").split(/\r?\n/).filter((l) => /^[A-Za-z0-9+/=]+$/.test(l)).join("");
const D = JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf8"));
const seat = new Map(D.territories.map((t) => [t.seatId, t])); const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const rows = [], notJudged = { noCode: 0, notClosed: 0 };
for (const c of D.customers) {
  const t = seat.get(c.seatId); if (!t) continue; const cns = t.line === "cns";
  if (!c.closed.length) { notJudged.notClosed += c.products.length; continue; }
  const phs = (cns ? c.phsOffice : c.phs).filter((p) => p.coded);
  if (!c.codes) { notJudged.noCode += c.products.length; continue; }
  for (const p of cns ? c.office : c.products) {
    const share = mean(c.closed.map((m) => p.months[m] ?? 0));
    const full = mean(c.closed.map((m) => phs.reduce((s, x) => s + (x.months[m]?.[p.family] ?? 0), 0)));
    const own = phs.filter((x) => c.closed.some((m) => (x.months[m]?.[p.family] ?? 0) > 0));
    rows.push({ line: t.line, seatId: c.seatId, rep: t.repName, area: t.areaName, team: t.teamManager ?? t.teamName, doctor: c.name, id: c.id, product: p.family, said: p.rx, share, full, buyers: own.length, pharmacies: phs.length, shared: phs.filter((x) => x.shared > 0).length, closed: c.closed.length, phs: phs.map((x) => ({ name: x.name, shared: x.shared, avg: mean(c.closed.map((m) => x.months[m]?.[p.family] ?? 0)) })) });
  }
}
writeFileSync(out, JSON.stringify({ readAt: D.readAt, published: D.published, rows, territories: D.territories, notJudged }));
const say = (l, name) => { const a = l.filter((r) => r.share >= r.said - 1e-9), f = l.filter((r) => r.full >= r.said - 1e-9), z = l.filter((r) => r.full <= 0); return { name, potentials: l.length, accurate: a.length, "%": +(100 * a.length / l.length).toFixed(1), less: l.length - a.length - z.length, never: z.length, fullAccurate: f.length, "full%": +(100 * f.length / l.length).toFixed(1), said: Math.round(l.reduce((s, r) => s + r.said, 0)), sold: Math.round(l.reduce((s, r) => s + Math.max(0, r.share), 0)) }; };
console.log("read", D.readAt, "published", D.published.join(" ")); console.log("customers", D.customers.length, "not judged", notJudged, "zero only", D.territories.reduce((s, t) => s + t.zeroOnly, 0));
const staffed = rows.filter((r) => r.rep);
const L = ["anti_infective", "cns", "pedia"]; console.table([...L.map((l) => say(rows.filter((r) => r.line === l), l)), ...L.map((l) => say(staffed.filter((r) => r.line === l), l + " (rep in place)"))]);
for (const l of L) console.table([...new Set(rows.filter((r) => r.line === l).map((r) => r.product))].map((p) => say(rows.filter((r) => r.line === l && r.product === p), p)));
