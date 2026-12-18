-- film_mask_names_hold_the_short_names — the film studio's name list learns the names the screens print.
--
-- WHAT THIS CHANGES:
--   public.connector_film_mask_names() — the read-only function whose names a film swaps for made-up ones
--   before a frame is taken. Same shape (one jsonb array), same rule (two words or more, five characters or
--   more), same privileges; it reads more places:
--     - the short name of every employee (employees.nickname), the name on every account (app_auth_users)
--       and the names on past payslips, so people who have left are covered;
--     - the first two words of every staff name, because some screens shorten the long name themselves;
--     - applicants read from WhatsApp and interviews booked by name alone, WhatsApp chat names;
--     - pharmacies, doctors, places and reps as the visits, the visit archive, the marketing files and the
--       distributors' files spell them, and the Satoslim online customers.
-- WHY: the first film (15 Dec 2026, a page scout nobody else saw) showed staff under their real names. The
--   list held employees.full_name, the long legal name, and every screen prints the short one: 141 of the
--   212 short names were on no list. Films are made to be posted, so this is the privacy of the feature.
-- ROLLBACK: re-run the function from 20261120123519_connector_film_jobs.sql.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This change is neither destructive nor bulk: one read-only function is replaced. It writes nothing.

begin;

create or replace function public.connector_film_mask_names()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with staff as materialized (
    select btrim(v) as v
    from (
      select full_name as v from public.employees
      union select name_ar from public.employees
      union select nickname from public.employees
      union select name from public.app_auth_users
      union select full_name from public.salary_records
      union select name_ar from public.salary_records
      union select name_ar from public.employee_id_card_names
      union select full_name_ar from public.automated_payroll_non_employees
      union select payee_full_name_ar from public.automated_payroll_standing_transfers
      union select contract_signatory_name_ar from public.employee_hiring_profile
      union select employee_name from public.employee_resignations
      union select employee_name from public.hr_ops_report_lines
      union select manager_name from public.hr_ops_report_lines
      union select employee_name from public.sales_records
      union select employee_name from public.v2_vacation_requests
      union select employee_name from public.expense_claims
      union select manager_name from public.position_vacancies
      union select rep_name from public.rep_rank_standings
      union select agent_name from public.phoenix_crm_visit_archive
    ) s
    where v is not null
      -- An account's own title ("Phoenix System Administrator") is not a person's name.
      and v !~* '^phoenix\s'
  )
  select coalesce(jsonb_agg(distinct n), '[]'::jsonb)
  from (
    select btrim(v) as n
    from (
      select v from staff
      union all
      select w[1] || ' ' || w[2]
      from (select regexp_split_to_array(v, '\s+') as w from staff) parts
      where array_length(w, 1) >= 3
        and w[1] ~ '^[[:alpha:]]{3,}$'
        and w[2] ~ '^[[:alpha:]]{3,}$'
        and w[2] !~* '^(abd|abdel|abdul|abo|abou|abu|ibn|bin|عبد|ابو|أبو)$'
      union all select full_name from public.ats_candidates
      union all select cv_reference_name from public.ats_candidates
      union all select full_name from public.ats_whatsapp_cv_archive
      union all select external_name from public.ats_interview_bookings
      union all select candidate_name from public.offers
      union all select full_name from public.medical_insurance_members
      union all select contact_name from public.whatsapp_inbox_conversations
      union all select name from public.crm_contacts
      union all select name_ar from public.crm_contacts
      union all select contact_name from public.ireports360_contacts
      union all select contact_name_ar from public.ireports360_contacts
      union all select name from public.phoenix_crm_customers
      union all select primary_pharmacy_name from public.phoenix_crm_customers
      union all select name from public.phoenix_crm_manager_customers
      union all select name from public.phoenix_crm_shared_places
      union all select pharmacy_name from public.phoenix_crm_visits
      union all select customer_name from public.phoenix_crm_visit_archive
      union all select pharmacy_name from public.direct_order_pharmacies
      union all select doctor_name from public.direct_order_pharmacies
      union all select display_name from public.marketing_customers
      union all select contact_name from public.marketing_customer_contacts
      union all select display_name from public.marketing_pharmacies
      union all select customer_name from public.source_of_sales_customer_map
      union all select client_name from public.source_of_sales_channel_customer_rollup
      union all select customer_name from public.satoslim_online_orders
    ) raw
    where v is not null
  ) names
  where length(n) >= 5 and n ~ '\s';
$$;

revoke execute on function public.connector_film_mask_names() from public, anon, authenticated;
grant execute on function public.connector_film_mask_names() to service_role;

comment on function public.connector_film_mask_names() is
  'Every distinct person, doctor, customer and pharmacy name (two words or more), short names included, the ChatGPT connector''s film masking swaps for a made-up one. Service role only.';

commit;
