import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const S = process.argv[2];
const b64 = readFileSync(S + "/out.b64", "latin1").split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[A-Za-z0-9+/]+=*$/.test(l)).join("");
const data = JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf8"));
writeFileSync(S + "/live.json", JSON.stringify(data));
const area = JSON.parse(readFileSync(S + "/area.json", "utf8"));
const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const rows = new Map(data.territories.filter((t) => t.repName).map((t) => [t.seatId, { ...t, judged: 0, entries: 0, ok: 0, shares: [], bought: 0, bShares: [], bOk: 0, said: {} }]));
for (const c of data.customers) {
  const s = rows.get(c.seatId); if (!s) continue;
  const key = s.line === "cns" ? "office" : "products";
  for (const p of c[key]) s.said[p.family] = (s.said[p.family] ?? 0) + p.rx;
  if (!c.codes || !c.closed.length) continue;
  s.judged++;
  const per = [];
  c[key].forEach((p) => {
    const sold = Math.max(0, mean(c.closed.map((m) => p.months[m] ?? 0)));
    const base = c.products.find((x) => x.family === p.family);
    const real = Math.max(0, mean(c.closed.map((m) => base?.months[m] ?? 0)));
    const sh = Math.min(1, sold / p.rx); per.push(sh); s.entries++; if (sold >= p.rx) s.ok++;
    if (real > 0) { s.bought++; s.bShares.push(sh); if (sold >= p.rx) s.bOk++; }
  });
  s.shares.push(mean(per));
}
const res = [...rows.values()].map((s) => {
  const a = s.seatId.split("-").pop();
  const ratios = Object.entries(s.said).map(([f, v]) => { const k = area[`${s.line}|${a}|${f}`]; return [f, v, k ?? null, k > 0 ? Math.round((v / k) * 100) / 100 : null]; });
  const over = ratios.filter((r) => r[3] !== null && r[3] > 1).length;
  return { line: s.line, seat: a, rep: s.repName, listed: s.customers, filled: s.filled, zero: s.zeroOnly, judged: s.judged, entries: s.entries, ok: s.ok, svs: 100 * mean(s.shares), boughtPct: s.entries ? 100 * s.bought / s.entries : 0, fair: 100 * mean(s.bShares), over: `${over}/${ratios.length}`, ratios: ratios.map((r) => `${r[0].slice(0, 5)} ${r[3] ?? "-"}`).join(" ") };
});
console.log(data.readAt, data.published.join(" "));
for (const line of ["cns", "pedia", "anti_infective"]) {
  const l = res.filter((r) => r.line === line && r.entries).sort((a, b) => b.svs - a.svs);
  l.forEach((r, i) => (r.rank = i + 1)); [...l].sort((a, b) => b.fair - a.fair).forEach((r, i) => (r.fRank = i + 1));
  console.log(`\n${line} ${l.length} reps | rank rep seat listed/filled/zero judged ok/entries sold-vs-said bought% fair(rank) over-area ratios`);
  for (const r of l) console.log(r.rank, r.rep, r.seat, `${r.listed}/${r.filled}/${r.zero}`, r.judged, `${r.ok}/${r.entries}`, r.svs.toFixed(1), r.boughtPct.toFixed(0) + "%", `${r.fair.toFixed(1)} (${r.fRank})`, r.over, "[" + r.ratios + "]");
}
writeFileSync(S + "/score.json", JSON.stringify(res));
