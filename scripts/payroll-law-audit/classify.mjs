import { readFileSync } from "node:fs";
import { annualTax, grossUp } from "./tax.mjs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bm = Object.fromEntries(d.batches.map((b) => [b.id, b.month]));
const emp = Object.fromEntries(d.emp.map((e) => [e.hr_id, e]));
const near = (a, b, t = 2) => Math.abs(a - b) <= t;
function kind(base, tax) {
  if (!tax) return "zero";
  if (near(tax, grossUp(base * 12, false) / 12)) return "grossed-up";
  for (const [nm, si] of [["max", 16700 * .11], ["rule", Math.min(16700, base / 1.3) * .11], ["base", Math.min(16700, base) * .11], ["none", 0], ["2025max", 14500 * .11]])
    if (near(tax, annualTax((base - si) * 12 - 20000, false) / 12)) return "as-gross/" + nm;
  return "other";
}
const by = {};
for (const r of d.records) { const m = bm[r.batch_id]; const k = kind(+r.base_salary, +r.employment_income_tax); (by[m] ??= {})[k] = (by[m][k] ?? 0) + 1; }
for (const m of Object.keys(by)) console.log(m, JSON.stringify(by[m]));
const nov = d.records.filter((r) => bm[r.batch_id] === 11);
let sSlip = 0, sLaw = 0, sAll = 0, sHe = 0; const rows = [];
for (const r of nov) { const b = +r.base_salary, al = +r.extra_cost_of_living + +r.fuel_allowance; const slip = +r.employment_income_tax, law = grossUp(b * 12) / 12, all = grossUp((b + al) * 12) / 12;
  sSlip += slip; sLaw += law; sAll += all; rows.push({ id: r.hr_id, n: r.full_name, b, al, slip, law: Math.round(law), all: Math.round(all), k: kind(b, slip) }); }
console.log("Nov full-month: slip", Math.round(sSlip), "law on base", Math.round(sLaw), "law on base+allow", Math.round(sAll));
const g = {}; for (const x of rows) { const q = g[x.k] ??= { n: 0, slip: 0, law: 0, all: 0 }; q.n++; q.slip += x.slip; q.law += x.law; q.all += x.all; } console.log(JSON.stringify(g, (k, v) => typeof v === "number" ? Math.round(v) : v, 1));
for (const x of rows.filter((x) => x.k === "other" || x.k === "zero")) console.log(JSON.stringify(x));
