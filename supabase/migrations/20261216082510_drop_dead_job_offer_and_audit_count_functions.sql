-- drop_dead_job_offer_and_audit_count_functions
--
-- WHAT THIS CHANGES: drops six functions that can only fail when called.
--   * public.accept_offer_and_create_employee, private.phx_approve_accepted_offer_v2 and
--     private.phx_reserve_offer_employee_hr_id_v2 read public.job_offers and public.job_offer_audit_logs,
--     which no longer exist;
--   * public.fn_get_audit_module_counts reads public.v_unified_audit_logs, which no longer exists;
--   * public.phx_approve_accepted_offer and public.phx_reserve_offer_employee_hr_id only pass their
--     arguments to the two private functions above.
-- No table, row or live function is touched.
--
-- WHY: the old job-offer screens and the unified audit view were retired and these were left behind.
-- Read on production on 16 Dec 2026, before the drop: no other function, trigger, policy, pg_cron job or
-- catalog dependency uses them, pg_stat_statements holds no call to the two public wrappers, and nothing in src/,
-- app/, scripts/ or tests/ calls any of the six. Approved by the owner the same day.
--
-- ROLLBACK: supabase/scripts/20261216_restore_dead_job_offer_functions.sql re-creates all six, body and
-- grants, as production held them. They would still fail until their tables and view exist again.

begin;

-- The wrappers first, then what they call. No CASCADE: an unexpected dependent must stop this.
drop function if exists public.phx_approve_accepted_offer(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, jsonb);
drop function if exists public.phx_reserve_offer_employee_hr_id(uuid);
drop function if exists private.phx_approve_accepted_offer_v2(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, jsonb);
drop function if exists private.phx_reserve_offer_employee_hr_id_v2(uuid);
drop function if exists public.accept_offer_and_create_employee(uuid, text, date, date, date, date, date);
drop function if exists public.fn_get_audit_module_counts();

commit;
