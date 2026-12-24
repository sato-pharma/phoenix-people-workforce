import { readFileSync } from "node:fs";
import { grossUp } from "./tax.mjs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bm = Object.fromEntries(d.batches.map((b) => [b.id, b.month]));
const R = d.records.map((r) => ({ ...r, m: bm[r.batch_id] }));
const has = (id, m) => R.find((r) => r.hr_id === id && r.m === m);
for (const [m, ids] of [[8, "A-13 AI-0008 AI-0011 B-105 B-131 B-14 B-144 B-156 B-157 B-164 B-167 B-23 B-25 B-3 B-55 CN-0004 CN-0005 OF-0004 PD-0006 PD-0009"], [9, "A-7 B-128 B-156 B-188 HR-010"], [10, "B-133 B-156 B-172 CN-0010 PD-0017 PD-0029"], [11, "PD-0013 PD-0015 PD-0025 PD-0037 PD-0041"]]) console.log(m, ids.split(" ").map((i) => i + ":" + (has(i, m) ? "PAYSLIP " + Math.round(has(i, m).month_salary) : "none")).join(" "));
// deductions over 25% (excluding the mid-month pro-rata "other")
for (const r of R) { const pay = +r.net_salary, x = +r.crm + +r.finger_print + +r.unpaid_vacations; if (x > pay * .25) console.log("over 25%", r.m, r.hr_id, "net", pay, "crm", r.crm, "fp", r.finger_print, "unpaid", r.unpaid_vacations, "days", r.working_days); if (+r.loans > pay * .1) console.log("loan over 10%", r.m, r.hr_id, r.loans, "of", pay); }
// penalties over five basic days in a month
for (const r of R) { const day = +r.base_salary * .7 / 30; const p = +r.crm + +r.finger_print; if (p > 5 * day) console.log("over 5 basic days", r.m, r.hr_id, r.full_name, "crm+fp", p, "=", (p / day).toFixed(1), "basic days"); }
console.log("cash total 2026", Math.round(R.reduce((a, r) => a + +r.month_salary, 0)));
// Martyrs' fund, 0.05% of basic pay for Nov
console.log("martyrs Nov", (R.filter((r) => r.m === 11).reduce((a, r) => a + +r.base_salary, 0) * .0005).toFixed(0));
// 2027 yearly run rate for active staff
const act = d.emp.filter((e) => e.employment_status === "active" && +e.base_salary > 0); let s = 0, l = 0, al = 0; for (const e of act) { s += +e.taxes; l += grossUp(+e.base_salary * 12) / 12; al += grossUp((+e.base_salary + +e.extra_cost_of_living + +e.fuel_allowance) * 12) / 12; }
console.log("active", act.length, "stored tax", Math.round(s), "law on base", Math.round(l), "law with allowances", Math.round(al));
const low = act.filter((e) => +e.taxes < grossUp(+e.base_salary * 12) / 12 - 50); console.log("below law on base", low.length, "short", Math.round(low.reduce((a, e) => a + grossUp(+e.base_salary * 12) / 12 - +e.taxes, 0)), "hired before Sep 2026", low.filter((e) => e.hire_date < "2026-09-01").length); const hi = act.filter((e) => +e.taxes > grossUp(+e.base_salary * 12) / 12 + 50); console.log("above", hi.map((e) => e.hr_id + " " + Math.round(+e.taxes - grossUp(+e.base_salary * 12) / 12)).join(", "));
