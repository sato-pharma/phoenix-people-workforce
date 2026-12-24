import { readFileSync } from "node:fs";
import { grossUp } from "./tax.mjs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bm = Object.fromEntries(d.batches.map((b) => [b.id, b.month])); const R = d.records.map((r) => ({ ...r, m: bm[r.batch_id] }));
const act = d.emp.filter((e) => e.employment_status === "active");
const months = (f) => { const [y, m, dd] = f.split("-").map(Number); const s = y * 12 + m - 1 + (dd > 1 ? 1 : 0); return Math.max(0, 2026 * 12 + 10 - s + 1); };
const w = act.filter((e) => e.social_insurance_status !== "yes" && e.social_insurance_status !== "no" && +e.base_salary > 0);
const over = w.filter((e) => e.hire_date <= "2026-12-10"); let c = 0, n = 0; for (const e of over) { const m = months(e.hire_date); if (m) n++; c += m * Math.min(16700, +e.base_salary / 1.3) * .2975; }
console.log("waiting Form 1", w.length, "past 2 weeks", over.length, "with a full month owed", n, "contributions Aug..Nov", Math.round(c), "earliest", over.map((e) => e.hire_date + " " + e.hr_id).sort().slice(0, 4));
for (const [nm, x] of [["CEO", 248487], ["fin adviser", 60361], ["TMM", 53687]]) console.log(nm, x, "tax if net salary", Math.round(grossUp(x * 12) / 12));
const q1 = act.filter((e) => e.hire_date >= "2026-01-01" && e.hire_date <= "2026-03-31" && +e.base_salary > 0); console.log("reach a year Jan-Mar 2027", q1.length, "raise", Math.round(q1.reduce((a, e) => a + Math.max(350, .03 * +e.social_insurance_wage), 0)));
console.log("Dec-hired", act.filter((e) => e.hire_date >= "2025-12-01" && e.hire_date <= "2025-12-31").map((e) => e.hr_id + e.hire_date).join(" "));
for (const id of ["AI-0008", "AI-0011", "OF-0004"]) console.log(id, R.filter((r) => r.hr_id === id).map((r) => `${r.m}: paid ${Math.round(r.month_salary)} oadd ${r.other_additions} (${r.comment ?? ""})`).join(" | "));
const cy = R.filter((r) => r.hr_id === "A-12"); console.log("A-12 inc", cy.reduce((a, r) => a + +r.incentive, 0), "tax w/", Math.round(grossUp(90000 * 12 + 240000) - grossUp(90000 * 12)));
const highs = act.filter((e) => { const y = (+e.base_salary + +e.extra_cost_of_living + +e.fuel_allowance) * 12; return y > 0 && y + grossUp(y) - 20000 > 600000; }); console.log("active over 600k", highs.map((e) => e.hr_id + " " + e.full_name).join(", "), "monthly effect on base", Math.round(highs.reduce((a, e) => a + (grossUp(+e.base_salary * 12) - grossUp(+e.base_salary * 12, false)) / 12, 0)));
// tax effect of allowances alone, incentives alone, year to date
const T = JSON.parse(readFileSync(process.argv[3], "utf8")); console.log("YTD slip", Math.round(T.reduce((a, x) => a + x.slip, 0)), "base law", Math.round(T.reduce((a, x) => a + x.tBase, 0)), "all", Math.round(T.reduce((a, x) => a + x.tAll, 0)), "active only", T.filter((x) => act.some((e) => e.hr_id === x.id)).length);
