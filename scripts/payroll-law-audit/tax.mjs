import { readFileSync, writeFileSync } from "node:fs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bm = Object.fromEntries(d.batches.map((b) => [b.id, b.month]));
const emp = Object.fromEntries(d.emp.map((e) => [e.hr_id, e]));
// yearly tax on a yearly taxable amount (after the 20,000), with the law's step-by-step loss of low bands
const STEP = [[40000,0],[55000,.1],[70000,.15],[200000,.2],[400000,.225],[1200000,.25],[Infinity,.275]];
export function annualTax(taxable, highEarner = true) {
  if (taxable <= 0) return 0; taxable = Math.floor(taxable / 10) * 10;
  let drop = 0; if (highEarner) for (const lim of [600000,700000,800000,900000,1200000]) if (taxable > lim) drop++;
  const b = STEP.slice(drop); let lo = 0, t = 0;
  for (const [up, r] of b) { const s = Math.min(taxable, up) - lo; if (s > 0) t += s * r; lo = up; if (taxable <= up) break; }
  return t;
}
export function grossUp(netYear, he = true) { // tax borne by company, itself taxable
  if (netYear <= 0) return 0; let lo = netYear, hi = netYear * 2;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (m - annualTax(m - 20000, he) < netYear) lo = m; else hi = m; }
  return annualTax(hi - 20000, he);
}
const days = (r, m) => { // 30-day months
  if (r.working_days != null && r.calendar_days) return r.working_days >= r.calendar_days ? 30 : r.working_days * 30 / r.calendar_days;
  const e = emp[r.hr_id] ?? {}; const h = r.hire_date ?? e.hire_date, x = e.resignation_date; let a = 1, b = 30;
  if (h && h.slice(0, 7) === `2026-${String(m).padStart(2, "0")}`) a = Math.min(30, +h.slice(8, 10));
  if (x && x.slice(0, 7) === `2026-${String(m).padStart(2, "0")}`) b = Math.min(30, +x.slice(8, 10));
  return Math.max(1, b - a + 1);
};
if (process.argv[3]) {
const P = {};
for (const r of d.records) { const m = bm[r.batch_id]; (P[r.hr_id] ??= []).push({ ...r, m, D: days(r, m) }); }
const out = [];
for (const [id, rs] of Object.entries(P)) {
  let D = 0, base = 0, allow = 0, var_ = 0, slip = 0, cash = 0;
  for (const r of rs) {
    D += r.D; const f = r.D / 30;
    base += +r.base_salary * f; allow += (+r.extra_cost_of_living + +r.fuel_allowance) * f;
    var_ += +r.incentive + +r.bonus + +r.overtime; slip += +r.employment_income_tax; cash += +r.month_salary - +r.expenses;
  }
  const T = (n, he) => grossUp(n * 360 / D, he) * D / 360;
  out.push({ id, name: rs[0].full_name, n: rs.length, D, base, allow, var_, cash, slip, tBase: T(base), tBase0: T(base, false), tAll: T(base + allow + var_), tCash: T(cash), annualGross: ((base + allow + var_) * 360 / D) + grossUp((base + allow + var_) * 360 / D) });
}
const s = (k) => Math.round(out.reduce((a, x) => a + x[k], 0));
console.log("people", out.length); for (const k of ["base","allow","var_","cash","slip","tBase","tBase0","tAll","tCash"]) console.log(k, s(k));
console.log("above 600k gross/yr:"); for (const x of out.filter((x) => x.annualGross > 600000).sort((a, b) => b.annualGross - a.annualGross)) console.log(x.id, x.name, Math.round(x.annualGross), "D", x.D, "slip", Math.round(x.slip), "tBase", Math.round(x.tBase), "noHE", Math.round(x.tBase0), "tAll", Math.round(x.tAll), "tCash", Math.round(x.tCash));
writeFileSync(process.argv[3], JSON.stringify(out));
console.log("null working_days by month", JSON.stringify(d.records.reduce((a, r) => { if (r.working_days == null) a[bm[r.batch_id]] = (a[bm[r.batch_id]] ?? 0) + 1; return a; }, {})));
}
