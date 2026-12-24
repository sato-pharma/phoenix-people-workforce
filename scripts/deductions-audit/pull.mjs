// READ ONLY (every query runs in a read-only transaction). Every charge and every evidence source, to JSON files.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const TREE = "F:/Phoenix Workforce/_wt-work-evidence-gaps";
const require = createRequire(`${TREE}/package.json`);
const pg = require("postgres");
const postgres = typeof pg === "function" ? pg : pg.default;
const out = process.argv[2];
const only = (process.argv[3] || "").split(",").filter(Boolean);
const env = readFileSync(`${TREE}/.env.local`, "utf8");
const pick = (k) => {
  const m = env.match(new RegExp(`^${k}=(.*)$`, "m"));
  return m ? m[1].trim().replace(/^["']|["']$/g, "") : null;
};
const url = new URL(pick("SUPABASE_DB_URL"));
const ref = /pooler/.test(url.hostname) ? url.username.split(".")[1] : url.hostname.split(".")[1];
if (ref !== "ozucdzovmcqvepbozvqf") {
  console.log("not production:", ref);
  process.exit(2);
}
if (!/pooler/.test(url.hostname)) {
  url.username = `postgres.${ref}`;
  url.hostname = "aws-1-eu-central-1.pooler.supabase.com";
}
const sql = postgres(url.toString(), { max: 4, prepare: false, ssl: "require", connect_timeout: 30 });
const Q = {
  candidates: `select c.id,c.category,c.source_system,c.employee_hr_id,c.employee_hr_id_compact k,c.employee_name,c.month_key,c.unit,c.raw_value,c.estimated_amount,c.reason,c.evidence,c.dates,c.created_by,c.created_at,c.locked_at,c.superseded_at,c.superseded_by_candidate_id,
   d.decision_status,d.decision_reason,d.hr_note,d.applied_value,d.applied_amount,d.applied_dates,d.decided_by,d.decided_at from deductions_candidates c left join deductions_decisions d on d.candidate_id=c.id
   where c.superseded_at is null or d.decision_status='Approved for Payroll'`,
  daily: `select * from daily_deductions_lines`,
  dailypub: `select * from daily_deductions_publications`,
  dailydisp: `select * from daily_deductions_disputes`,
  publines: `select * from deductions_publication_lines`,
  refunds: `select * from dispute_refunds`,
  employees: `select hr_id,full_name,nickname,job_title,hire_date::text,employment_status,manager_hr_id,line_id,area_id,resignation_date::text,last_working_date::text,crm_id,work_half from employees`,
  visits: `select v.id,v.visit_date::text d,v.captured_at,v.created_at,v.kind,v.list_type,v.rep_hr_id r,v.manager_hr_id m,v.senior_hr_id s,v.product_manager_hr_id p,v.entered_by_hr_id e,v.archived_at,v.is_unplanned,(select array_agg(hr_id) from phoenix_crm_visit_companions c where c.visit_id=v.id) c from phoenix_crm_visits v where not v.is_test and v.imported_from_ireports360_at is null and v.visit_date>='2026-07-01'`,
  mgrvisits: `select v.id,v.manager_hr_id m,v.visit_date::text d,v.half,v.created_at,v.area_name,(select array_agg(hr_id) from phoenix_crm_visit_companions c where c.manager_visit_id=v.id) c from phoenix_crm_manager_visits v where not v.is_test`,
  activities: `select rep_hr_id r,entered_by_hr_id e,activity_date::text d,activity_type t,half_day h,note,created_at from phoenix_crm_day_activities where not is_test`,
  starts: `select rep_hr_id r,started_on::text d from phoenix_crm_day_starts where not is_test`,
  dayrecords: `select *,record_date::text dd from private_calendar_day_records`,
  disputes: `select *, dispute_date::text dd from private_calendar_data_disputes`,
  clar: `select *, activity_date::text dd from private_calendar_no_activity_clarifications`,
  interviews: `select id,starts_at,duration_minutes,interviewer_hr_id,panelist_hr_ids,shared_with_hr_ids,outcome,interviewer_confirmation from ats_interview_bookings where starts_at>='2026-06-30'`,
  dayint: `select activity_date::text d,person_hr_id r,source from phoenix_crm_day_interviews where not is_test`,
  tripreq: `select id,employee_hr_id r,status,(trip_start_date at time zone 'Africa/Cairo')::date::text a,(trip_end_date at time zone 'Africa/Cairo')::date::text b,to_label,to_city,medical_trip_hr_id,medical_trip_name from outstation_expense_requests`,
  tripexp: `select id,hr_id r,status,hr_status,expense_date::text a,to_date::text b,to_location from outstation_expenses`,
  claims: `select id,employee_hr_id r,status,source,(trip_start_date at time zone 'Africa/Cairo')::date::text a,(trip_end_date at time zone 'Africa/Cairo')::date::text b,destination_label from expense_claims`,
  leave: `select id,employee_hr_id r,vacation_type t,day_part p,start_date::text a,end_date::text b,status,payment_status,duration_days,paid_duration_days,unpaid_duration_days,unpaid_reason,created_at from v2_vacation_requests`,
  excuses: `select employee_hr_id r,excuse_date::text d,excuse_type,duration_hours,status from v2_excuse_requests`,
  attexc: `select employee_hr_id r,exception_date::text d,reason,status from attendance_exceptions`,
  punches: `select employee_hr_id r,(punch_time at time zone 'Africa/Cairo')::date::text d,count(*)::int n,to_char(min(punch_time at time zone 'Africa/Cairo'),'HH24:MI') f,to_char(max(punch_time at time zone 'Africa/Cairo'),'HH24:MI') l from attendance_raw_punches where punch_time>='2026-06-30' group by 1,2`,
  old: `select visit_date::text d,agent_hr_id r,agent_crm_id::text rc,double_hr_id m,double_crm_id::text mc,visit_type vt,visit_type_description vd,count(*)::int n from ireports360_visits where visit_date>='2026-07-01' group by 1,2,3,4,5,6,7`,
  oldcheck: `select agent_hr_id r,agent_crm_id::text rc,(check_date at time zone 'Africa/Cairo')::date::text d,count(*)::int n from ireports360_checkins where check_date>='2026-06-30' group by 1,2,3`,
  late: `select sender_hr_id r,pressed_day::text d,status,kind,customer_name,pressed_at_device,arrived_at,decision_reason from phoenix_crm_late_visits where not is_test`,
  removed: `select visit_date::text d,rep_hr_id r,removed_by_hr_id,removed_at from phoenix_crm_removed_visits where not is_test`,
  far: `select rep_hr_id r,visit_date::text d,status,distance_meters from phoenix_crm_far_visit_holds where not is_test`,
  photos: `select issued_to_hr_id r,purpose,((coalesce(used_at,issued_at) - interval '2 hours') at time zone 'Africa/Cairo')::date::text d,count(*)::int n,count(used_at)::int used from phoenix_crm_photo_uploads where not is_test group by 1,2,3`,
  fcr: `select rep_hr_id r,coach_hr_id c,visit_date::text d,shared_at,not_held_reason,not_held_reason_code,calls_observed from rep_field_coaching_reports`,
  cr: `select medical_rep_hr_id r,coach_hr_id c,coaching_date::text d,status from coaching_reports`,
  overrides: `select *, observed_date::text od, observed_end_date::text oe from attendance_holiday_overrides`,
  salary: `select s.* from salary_records s join automated_payroll_runs r on r.published_batch_id=s.batch_id`,
  runs: `select id,month_key,phase,published_batch_id,published_at from automated_payroll_runs`,
  lines: `select * from lines`,
};
const names = Object.keys(Q).filter((n) => !only.length || only.includes(n));
await Promise.all(
  names.map(async (n) => {
    try {
      const rows = await sql.begin("read only", (t) => t.unsafe(Q[n]));
      writeFileSync(`${out}/${n}.json`, JSON.stringify(rows));
      console.log(n, rows.length);
    } catch (e) {
      console.log("FAIL", n, e.message);
    }
  }),
);
await sql.end();
