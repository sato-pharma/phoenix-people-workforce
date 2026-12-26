// Rep -> doctor -> the doctor's pharmacies -> what the rep said, the last closed month, the average (owner, 26 Dec 2026).
//   node shape.mjs <live.json> <out.json>   then   python book.py <out.json> <folder>
// CNS on the Office-share figures, a shared pharmacy split by prescriptions: the same two choices as the pictures.
import { readFileSync, writeFileSync } from "node:fs";
import { load } from "../../potential-daily/data.mjs";
import { tidy, tidyArea } from "../shell.mjs";
const D = JSON.parse(readFileSync(process.argv[2], "utf8")), { lines } = await load();
const LABEL = { Saginko: "Saginkgo", Dopaminict: "Dopaminect" }, ORDER = ["Royafloxacin", "Saginko", "Tebofortin", "Conviban", "Rispadex", "Dolabactin", "Dopaminict", "Lacto Advanced", "Ivyronc", "Guamusin"];
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const bySeat = new Map(); for (const c of D.customers) (bySeat.get(c.seatId) ?? bySeat.set(c.seatId, []).get(c.seatId)).push(c);
const out = { readAt: D.readAt, lines: {} };
for (const [line, file] of [["anti_infective", "Anti-Infective"], ["cns", "CNS"], ["pedia", "Pedia"]]) {
  const months = D.published.filter((p) => p.startsWith(`${line}|`)).map((p) => p.split("|")[1]).sort(), last = months.at(-1), reps = new Map();
  for (const s of lines[line].seats) {
    if (!s.people.length) continue;
    const k = s.people.map((p) => p.hr).sort().join("+"), dm = s.dm.people.map((p) => tidy(p.nick || String(p.full ?? "").split(/\s+/).slice(0, 2).join(" "))).join(" and ");
    const r = reps.get(k) ?? reps.set(k, { name: s.people.map((p) => tidy(p.nick || p.full || "Unnamed employee")).join(" and "), areas: [], dm: dm ? dm + (s.dm.acting ? " (acting)" : "") : "No DM yet", team: s.dm.region, doctors: [] }).get(k);
    r.areas.push(tidyArea(s.area));
    for (const c of bySeat.get(s.seat) ?? []) {
      const shops = line === "cns" ? c.phsOffice : c.phs, list = line === "cns" ? c.office : c.products;
      if (c.closed.join() !== months.join()) throw new Error(`${c.name}: other months than the line's closings`);
      const bought = (f, ms) => shops.filter((x) => x.coded).reduce((t, x) => t + mean(ms.map((m) => x.months[m]?.[f] ?? 0)), 0);
      r.doctors.push({ id: c.id, name: c.name.replace(/\s+/g, " ").trim(), judged: c.codes > 0, shops: shops.map((x) => ({ name: x.name.replace(/\s+/g, " ").trim(), coded: x.coded, doctors: x.shared + 1 })),
        products: [...list].sort((a, b) => ORDER.indexOf(a.family) - ORDER.indexOf(b.family)).map((p) => ({ name: LABEL[p.family] ?? p.family, said: p.rx, last: Math.max(0, p.months[last] ?? 0), avg: Math.max(0, mean(months.map((m) => p.months[m] ?? 0))), noneLast: bought(p.family, [last]) <= 0, noneAvg: bought(p.family, months) <= 0 })) });
    }
  }
  const score = (d) => (d.judged ? mean(d.products.map((p) => Math.min(1, p.avg / p.said))) : -1);
  for (const r of reps.values()) r.doctors.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "ar"));
  out.lines[line] = { file, months, reps: [...reps.values()] };
  const ds = [...reps.values()].flatMap((r) => r.doctors), j = ds.filter((d) => d.judged).flatMap((d) => d.products);
  console.log(file, reps.size, "reps", ds.length, "doctors", j.length, "potentials judged", "last", j.filter((p) => p.last >= p.said).length, "avg", j.filter((p) => p.avg >= p.said).length, "not judged", ds.filter((d) => !d.judged).flatMap((d) => d.products).length);
}
writeFileSync(process.argv[3], JSON.stringify(out));
