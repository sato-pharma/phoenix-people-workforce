// Hands each group's totals to its doctors: at least 1 each, by what they have entered today, never above 200.
import fs from "node:fs";
const [,, solved, out] = process.argv;
const g = JSON.parse(fs.readFileSync(solved, "utf8"));
const CAP = 200, puts = {}; let over = 0;
for (const [id, m] of Object.entries(g)) {
  const T = m.shops.map(() => 0); m.typeShops.forEach((ks, i) => ks.forEach((k) => (T[m.shops.indexOf(k)] += m.X[i])));
  m.types.forEach((members, i) => {
    const X = m.X[i], C = m.C[i]; if (!X) return;
    const acc = m.typeShops[i].reduce((a, k) => { const s = m.shops.indexOf(k); return a + m.U[s] / T[s]; }, 0);
    const pick = [...members].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, C);
    const give = pick.map(() => 1); let left = X - C; const w = pick.map((p) => Math.max(p[1], 1));
    // largest remainder, again and again while a doctor is at the cap
    while (left > 0) {
      const open = pick.map((_, j) => j).filter((j) => give[j] < CAP); const sum = open.reduce((n, j) => n + w[j], 0);
      const want = open.map((j) => [j, Math.min(CAP - give[j], (left * w[j]) / sum)]);
      let used = 0; for (const [j, v] of want) { const f = Math.floor(v); give[j] += f; used += f; }
      left -= used; if (left > 0) for (const [j, v] of want.sort((a, b) => (b[1] % 1) - (a[1] % 1))) { if (!left) break; if (give[j] < CAP) { give[j]++; left--; } }
    }
    if (give.reduce((a, b) => a + b, 0) !== X) throw new Error("does not add up " + id);
    if (acc < 0.6 - 1e-7 || acc > 0.66 + 1e-7) over++;
    pick.forEach((p, j) => { (puts[p[0]] ??= {})[m.f] = { put: give[j], acc, group: id }; });
  });
}
fs.writeFileSync(out, JSON.stringify(puts));
console.log("customers", Object.keys(puts).length, "figures", Object.values(puts).reduce((n, p) => n + Object.keys(p).length, 0), "outside the range", over);
