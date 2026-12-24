import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bm = Object.fromEntries(d.batches.map((b) => [b.id, b.month]));
const R = d.records.map((r) => ({ ...r, m: bm[r.batch_id] }));
const act = d.emp.filter((e) => e.employment_status === "active");
console.log("types", JSON.stringify(act.reduce((a, e) => (a[e.contract_type] = (a[e.contract_type] ?? 0) + 1, a), {})), "ins", JSON.stringify(act.reduce((a, e) => (a[e.social_insurance_status] = (a[e.social_insurance_status] ?? 0) + 1, a), {})));
const nov = Object.fromEntries(R.filter((r) => r.m === 11).map((r) => [r.hr_id, r]));
console.log("active not on Nov payslips:"); for (const e of act.filter((e) => !nov[e.hr_id])) console.log(" ", e.hr_id, e.full_name, "|", e.job_title, "| hired", e.hire_date, "| net", e.net_salary, "base", e.base_salary, "tax", e.taxes, "ins", e.social_insurance_status, e.social_insurance_wage);
console.log("lowest pay:"); for (const e of [...act].filter((e) => +e.net_salary > 0).sort((a, b) => a.net_salary - b.net_salary).slice(0, 12)) console.log(" ", e.hr_id, e.full_name, e.job_title, "base", e.base_salary, "basic", e.basic_salary, "net", e.net_salary, "hired", e.hire_date);
// raises: first base in 2026 vs latest
const first = {}, last = {}; for (const r of R.sort((a, b) => a.m - b.m)) { first[r.hr_id] ??= r; last[r.hr_id] = r; }
const old = act.filter((e) => e.hire_date && e.hire_date < "2025-12-25" && last[e.hr_id]);
let same = [], up = []; for (const e of old) { const f = +first[e.hr_id].base_salary, l = +(e.base_salary); (l > f * 1.0001 ? up : same).push([e.hr_id, e.full_name, e.hire_date, f, l]); }
console.log("active with a year or more:", old.length, "base went up in 2026:", up.length, "same:", same.length); console.log("UP", up.map((x) => x.join(" ")).join("\n   ")); console.log("SAME", same.map((x) => x.join(" ")).join("\n   "));
console.log("log range", d.log.map((l) => l.changed_at).sort()[0], d.log.map((l) => l.changed_at).sort().at(-1));
