import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const act = d.emp.filter((e) => e.employment_status === "active");
const today = "2026-12-24"; const RATE = 0.2975;
// full months worked from hire (joining month only if full) to the end of November 2026
const months = (from) => { if (!from) return 0; const [y, m, dd] = from.split("-").map(Number); let s = y * 12 + m - 1 + (dd > 1 ? 1 : 0); return Math.max(0, 2026 * 12 + 10 - s + 1); };
const reg = act.filter((e) => e.social_insurance_status === "yes"), un = act.filter((e) => e.social_insurance_status !== "yes");
const late = un.filter((e) => e.hire_date && e.hire_date <= "2026-12-10" && +e.base_salary > 0);
let owed = 0, n = 0; const buckets = {};
for (const e of late) { const m = months(e.hire_date); const w = Math.max(2700, Math.min(16700, +e.base_salary / 1.3)); owed += m * w * RATE; if (m) n++; const b = m >= 6 ? "6+" : m >= 3 ? "3-5" : m >= 1 ? "1-2" : "0"; buckets[b] = (buckets[b] ?? 0) + 1; }
console.log("registered", reg.length, "not", un.length, "past two weeks & paid", late.length, "with at least one owed month", n, "contributions to Nov", Math.round(owed), buckets);
console.log(late.map((e) => [e.hr_id, e.hire_date, e.social_insurance_status, e.social_insurance_number ? "has number" : "-", months(e.hire_date)].join(" ")).join("\n"));
const gap = reg.filter((e) => e.social_insurance_start_date && e.hire_date && e.social_insurance_start_date.slice(0, 10) > e.hire_date);
let g = 0; for (const e of gap) { const m = months(e.hire_date) - months(e.social_insurance_start_date.slice(0, 10)); const k = Math.max(0, m); g += k * Math.min(16700, +e.social_insurance_wage) * RATE; console.log("GAP", e.hr_id, e.full_name, e.hire_date, "->", e.social_insurance_start_date.slice(0, 10), k, "months"); }
console.log("gap people", gap.length, "contrib", Math.round(g), "reg without start", reg.filter((e) => !e.social_insurance_start_date).length);
// insured wage if the cost of living allowance is counted (and incentives not)
let a = 0, b = 0, c = 0; for (const e of act.filter((e) => +e.base_salary > 0)) { const cap = 19300, w0 = Math.min(cap, +e.base_salary / 1.3), w1 = Math.min(cap, (+e.base_salary + +e.extra_cost_of_living) / 1.3); a += w0; b += w1; if (w1 > w0 + 1) c++; }
console.log("2027 wage rule sum", Math.round(a), "with cost of living", Math.round(b), "people", c, "extra contributions/mo", Math.round((b - a) * .3075));
