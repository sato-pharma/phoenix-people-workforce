-- WHAT: phx_ci_advisor_counts() reports two more advisor categories, `no_primary_key` and
-- `unindexed_foreign_keys`, so the daily check holds both at zero.
-- WHY: neither was watched. Five foreign keys arrived with no index after 13 Nov 2026, against the standing
-- rule, and 513 tables with no key, and nothing said so until the advisor was read by hand on 2 Jan 2027.
-- The other five categories are the body of 20261030211500, unchanged. Both new ones were matched against
-- the live advisor the same day (513 and 5) before anything was fixed.
-- ROLLBACK: re-run the function from 20261030211500_advisor_counts_see_a_crash_restart.
create or replace function public.phx_ci_advisor_counts()
returns table(category text, current_count integer)
language sql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
  with app_tables as (
    select c.oid, c.relrowsecurity
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast',
                             'auth', 'storage', 'realtime', 'vault', 'extensions',
                             'graphql', 'graphql_public', 'cron', 'net', 'supabase_migrations')
       and n.nspname not like 'pg\_%'
       and n.nspname not like 'pgsodium%'
       and n.nspname not like 'supabase\_%'
  )
  select 'rls_enabled_no_policy'::text, count(*)::integer
    from app_tables t
   where t.relrowsecurity
     and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = t.oid)
  union all
  select 'no_primary_key', count(*)::integer
    from app_tables t
   where not exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = t.oid and k.contype = 'p')
  union all
  select 'unindexed_foreign_keys', count(*)::integer
    from app_tables t
    join pg_catalog.pg_constraint k on k.conrelid = t.oid and k.contype = 'f'
   where not exists (
     select 1 from pg_catalog.pg_index i
      where i.indrelid = k.conrelid and i.indisvalid
        and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(k.conkey)] = k.conkey)
  union all
  select 'function_search_path_mutable', count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind = 'f'
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
                      where cfg like 'search_path=%')
     and not exists (select 1 from pg_catalog.pg_depend d
                      where d.objid = p.oid
                        and d.classid = 'pg_proc'::regclass
                        and d.deptype = 'e')
  union all
  select 'extension_in_public', count(*)::integer
    from pg_catalog.pg_extension e
    join pg_catalog.pg_namespace n on n.oid = e.extnamespace
   where n.nspname = 'public'
  union all
  select 'authenticated_security_definer_function_executable', count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  union all
  select 'unused_index', count(*)::integer
    from pg_catalog.pg_stat_user_indexes s
    join pg_catalog.pg_index i on i.indexrelid = s.indexrelid
   where s.idx_scan = 0
     and not i.indisunique
     and not i.indisprimary
     and not exists (select 1 from pg_catalog.pg_constraint ct where ct.conindid = i.indexrelid)
  union all
  select 'stats_age_hours',
         coalesce(extract(epoch from (now() - greatest(s.stats_reset, k.stats_reset))) / 3600, -1)::integer
    from pg_catalog.pg_stat_database s
   cross join pg_catalog.pg_stat_checkpointer k
   where s.datname = current_database();
$function$;

revoke execute on function public.phx_ci_advisor_counts() from public, anon, authenticated;
grant execute on function public.phx_ci_advisor_counts() to service_role;
