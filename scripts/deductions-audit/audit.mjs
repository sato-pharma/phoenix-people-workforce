// Tests every charged day against every evidence source. Reads the JSON pulled by pull.mjs, writes audit.json.
import { readFileSync, writeFileSync } from "node:fs";
const out = process.argv[2];
const J = (n) => JSON.parse(readFileSync(`${out}/${n}.json`, "utf8"));
const K = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const emp = new Map(J("employees").map((e) => [K(e.hr_id), e]));
const name = (k) => { const e = emp.get(K(k)); return e ? e.nickname || e.full_name : String(k ?? ""); };
const ev = new Map(); // key|day -> {src: [text]}
const add = (hr, day, src, text) => {
  const k = K(hr); const d = String(day ?? "").slice(0, 10);
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
  const id = `${k}|${d}`; const o = ev.get(id) ?? {}; (o[src] ??= []).push(text); ev.set(id, o);
};
const span = (a, b, f) => { let c = String(a ?? "").slice(0, 10); const e = String(b ?? a ?? "").slice(0, 10); for (let i = 0; i < 400 && c && c <= e; i++) { f(c); const t = new Date(`${c}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); c = t.toISOString().slice(0, 10); } };
const hhmm = (ts) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ts));
for (const v of J("visits")) {
  const people = new Map();
  for (const [slot, hr] of [["rep", v.r], ["manager", v.m], ["senior", v.s], ["pm", v.p], ...(v.c ?? []).map((c) => ["companion", c])]) if (K(hr) && !people.has(K(hr))) people.set(K(hr), slot);
  for (const [k, slot] of people) add(k, v.d, slot === "rep" ? "visit" : "partner_visit", { t: hhmm(v.captured_at ?? v.created_at), slot, rep: v.r, list: v.list_type, arch: v.archived_at });
}
for (const v of J("mgrvisits")) {
  add(v.m, v.d, "own_visit", { t: hhmm(v.created_at), area: v.area_name, half: v.half });
  for (const c of v.c ?? []) if (K(c) !== K(v.m)) add(c, v.d, "named_on_manager_visit", { t: hhmm(v.created_at), by: v.m, area: v.area_name });
}
for (const a of J("activities")) add(a.r, a.d, "activity", { t: a.t, half: a.h, note: a.note, by: K(a.e) === K(a.r) ? null : a.e, at: a.created_at });
for (const a of J("starts")) add(a.r, a.d, "day_start", {});
for (const a of J("dayrecords")) if (a.status === "confirmed" && !a.voided_at) add(a.employee_hr_id, a.dd, "day_record", { t: a.activity_type, note: a.note });
for (const a of J("disputes")) add(a.employee_hr_id, a.dd, `review_${a.status}${a.item_source ? "_item" : ""}`, { claim: a.claim_text, note: a.admin_decision_note, at: a.decided_at, created: a.created_at });
for (const a of J("clar")) add(a.employee_hr_id, a.dd, "clarification", { text: a.clarification_text, status: a.status, res: a.resolution });
for (const i of J("interviews")) for (const h of new Set([i.interviewer_hr_id, ...(i.panelist_hr_ids ?? [])].map(K).filter(Boolean))) add(h, new Date(new Date(i.starts_at).getTime()).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }), "interview", { t: hhmm(i.starts_at), outcome: i.outcome });
for (const i of J("dayint")) add(i.r, i.d, "day_interview", {});
const okTrip = (s) => { const t = String(s ?? "").trim().toLowerCase(); return t && !/^(reject|cancel|withdraw)/.test(t); };
for (const t of J("tripreq")) span(t.a, t.b, (d) => { add(t.r, d, okTrip(t.status) ? "trip" : "trip_refused", { to: t.to_label ?? t.to_city, st: t.status }); if (t.medical_trip_hr_id && K(t.medical_trip_hr_id) !== K(t.r)) add(t.medical_trip_hr_id, d, "trip_named_by_other", { by: t.r, st: t.status, to: t.to_label ?? t.to_city }); });
for (const t of J("tripexp")) span(t.a, t.b, (d) => add(t.r, d, okTrip(t.status) && (!t.hr_status || okTrip(t.hr_status)) ? "trip" : "trip_refused", { to: t.to_location, st: t.status }));
for (const t of J("claims")) span(t.a, t.b, (d) => add(t.r, d, okTrip(t.status) ? "expense_claim" : "claim_refused", { to: t.destination_label, st: t.status, src: t.source }));
for (const l of J("leave")) span(l.a, l.b, (d) => add(l.r, d, `leave_${l.status}`, { t: l.t, part: l.p, pay: l.payment_status, unpaid: l.unpaid_duration_days, paid: l.paid_duration_days, id: l.id }));
for (const e of J("excuses")) add(e.r, e.d, `excuse_${e.status}`, { t: e.excuse_type, h: e.duration_hours });
for (const e of J("attexc")) add(e.r, e.d, `att_exception_${e.status}`, { t: e.reason });
for (const p of J("punches")) add(p.r, p.d, "punch", { f: p.f, l: p.l, n: p.n });
// old CRM: hr id, else the crm id learned from rows that carry both, else employees.crm_id
const old = J("old"); const learn = new Map();
for (const o of old) { if (o.r && o.rc) (learn.get(o.rc) ?? learn.set(o.rc, new Set()).get(o.rc)).add(K(o.r)); if (o.m && o.mc) (learn.get(o.mc) ?? learn.set(o.mc, new Set()).get(o.mc)).add(K(o.m)); }
const who = (hr, crm) => (K(hr) ? [K(hr)] : [...(learn.get(crm) ?? [])]);
const LEAVE_T = new Set([-4]);
for (const o of old) {
  const leave = LEAVE_T.has(Number(o.vt));
  for (const k of who(o.r, o.rc)) add(k, o.d, leave ? "old_leave" : "old_visit", { n: o.n, vt: o.vt, vd: o.vd });
  for (const k of who(o.m, o.mc)) add(k, o.d, "old_partner", { n: o.n, by: o.r });
}
for (const o of J("oldcheck")) for (const k of who(o.r, o.rc)) add(k, o.d, "old_checkin", { n: o.n });
for (const l of J("late")) add(l.r, l.d, `late_${l.status}`, { kind: l.kind, c: l.customer_name, why: l.decision_reason });
for (const l of J("removed")) add(l.r, l.d, "removed_visit", { by: l.removed_by_hr_id });
for (const l of J("far")) add(l.r, l.d, `far_${l.status}`, { m: l.distance_meters });
for (const p of J("photos")) add(p.r, p.d, "photo", { p: p.purpose, n: p.n, used: p.used });
for (const f of J("fcr")) { if (!f.not_held_reason && !f.not_held_reason_code) { add(f.c, f.d, "coaching_report", { rep: f.r }); add(f.r, f.d, "coaching_report", { coach: f.c }); } }
for (const f of J("cr")) { add(f.c, f.d, "old_coaching", { rep: f.r, st: f.status }); add(f.r, f.d, "old_coaching", { coach: f.c, st: f.status }); }

const grp = (e) => (/medical rep/i.test(e?.job_title ?? "") ? "Rep" : /(district|regional|national)/i.test(e?.job_title ?? "") ? "Field manager" : "Other");
const rows = [];
for (const c of J("candidates")) {
  const e = emp.get(c.k); const dates = c.applied_dates ?? c.dates ?? [];
  const st = c.decision_status === "Approved for Payroll" ? (c.superseded_at ? "Approved, then replaced" : "Approved") : c.decision_status === "Do Not Take Action" ? "Dropped" : "Not decided";
  for (const d of dates.length ? dates : [null]) {
    const day = d ? String(d).slice(0, 10) : null;
    rows.push({ id: c.id, src: "month", cat: c.category, sys: c.source_system, k: c.k, hr: c.employee_hr_id, name: name(c.k), title: e?.job_title, g: grp(e), line: e?.line_id, month: c.month_key, day, days: Number(c.applied_value ?? c.raw_value), n: dates.length, amt: Number(c.applied_amount ?? c.estimated_amount), st, reason: c.reason, note: [c.hr_note, c.decision_reason].filter(Boolean).join(" | "), evd: c.evidence, ev: day ? ev.get(`${c.k}|${day}`) ?? {} : {}, hire: e?.hire_date, last: e?.last_working_date, created: c.created_at, decided: c.decided_at });
  }
}
for (const c of J("daily")) for (const d of c.dates ?? []) { const k = K(c.employee_hr_id); const e = emp.get(k); const day = String(d).slice(0, 10); rows.push({ id: c.id, src: "daily", cat: c.category, sys: c.source_system, k, hr: c.employee_hr_id, name: name(k), title: e?.job_title, g: grp(e), line: e?.line_id, month: day.slice(0, 7), day, days: Number(c.days_count), n: (c.dates ?? []).length, amt: Number(c.amount), st: c.released_at ? "Released daily" : "Daily, not released", reason: c.reason, note: c.hr_note, ev: ev.get(`${k}|${day}`) ?? {}, hire: e?.hire_date, last: e?.last_working_date, created: c.created_at }); }
writeFileSync(`${out}/audit.json`, JSON.stringify(rows));
writeFileSync(`${out}/ev.json`, JSON.stringify([...ev]));
console.log("rows", rows.length);
const t = {};
for (const r of rows.filter((x) => x.g !== "Other")) {
  const strong = Object.keys(r.ev).filter((s) => !/^(leave_|excuse_|punch|photo|day_start|removed|far_|late_|trip_refused|claim_refused|review_|clarification|old_checkin|old_coaching|coaching)/.test(s));
  const key = [r.g, r.src, r.cat, r.month, r.st].join(" | ");
  const o = (t[key] ??= { days: 0, contradicted: 0, src: {} }); o.days++;
  if (strong.length) { o.contradicted++; for (const s of strong) o.src[s] = (o.src[s] ?? 0) + 1; }
}
for (const k of Object.keys(t).sort()) console.log(k, "| days", t[k].days, "| with a work record", t[k].contradicted, JSON.stringify(t[k].src));
