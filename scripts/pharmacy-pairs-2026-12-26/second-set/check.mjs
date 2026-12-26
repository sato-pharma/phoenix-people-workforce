// What the readers said, against my own 125 verdicts; then the S pairs whose evidence is thin or that clash with one another.
import { pairs, line } from "./sheet.mjs"; import { verdict, mine, problems } from "./compare.mjs"; import fs from "node:fs";
const count = {}; for (const v of verdict.values()) count[v] = (count[v] ?? 0) + 1;
console.log("read", verdict.size, "of", pairs.length, count, "problems", JSON.stringify(problems).slice(0, 600));
const table = {}; const off = [];
for (const [id, m] of mine) { const v = verdict.get(id); if (!v) continue; const k = `mine ${m} / reader ${v}`; table[k] = (table[k] ?? 0) + 1; if (m !== "S" && v === "S") off.push(id); }
console.log(table, "reader S where I did not:", off.join(" "));
const by = new Map(pairs.map((p) => [p.id, p]));
if (process.argv[2] === "show") console.log(off.map((i) => `mine ${mine.get(i)} ` + line(by.get(i))).join("\n"));
// Joining every S: a group that would hold two codes of one distributor.
const S = pairs.filter((p) => verdict.get(p.id) === "S");
const up = new Map(); const root = (k) => { while (up.has(k) && up.get(k) !== k) k = up.get(k); return k; };
const node = (s) => s.pharmacyId ?? s.key; const codes = new Map();
for (const p of S) for (const s of [p.l, p.r]) codes.set(node(s), new Set([s.key, ...s.group.map((g) => g.key)]));
const clash = [];
for (const p of [...S].sort((a, b) => b.likelihood - a.likelihood)) {
  const [a, b] = [root(node(p.l)), root(node(p.r))]; if (a === b) continue;
  const company = (set) => [...set].map((k) => k.split("|")[0]);
  const A = codes.get(a), B = codes.get(b);
  if (company(A).some((c) => company(B).includes(c))) { clash.push(p.id); continue; }
  up.set(b, a); codes.set(a, new Set([...A, ...B]));
}
console.log("S", S.length, "clash with another S", clash.length);
const thin = S.filter((p) => {
  const noAddress = !p.l.addresses.length || !p.r.addresses.length; const same = /same address|same village|recorded by a person/.test(p.reason);
  return (noAddress && (p.words ?? 1) < 3) || (p.rivals.length && !same) || (/differ/.test(p.reason));
});
console.log("S with thin evidence", thin.length);
fs.writeFileSync(new URL("./state.json", import.meta.url), JSON.stringify({ clash, thin: thin.map((p) => p.id) }));
