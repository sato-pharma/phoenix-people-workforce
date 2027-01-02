-- WHAT: every table with row level security on and no policy gets one policy that refuses the browser
-- roles in words: server_only_no_browser_access, RESTRICTIVE, FOR ALL, anon and authenticated, false.
-- WHY: the Supabase advisor read `rls_enabled_no_policy` 343 on production on 2 Jan 2027. All 343 were
-- already closed (row security on, no policy, no browser grant), by silence. This writes the same answer
-- down, so a NEW table with no policy is now the only thing the advisor can list. Nothing opens: the app
-- reads these tables with the service role, which row level security does not apply to.
-- RESTRICTIVE on purpose: a permissive policy added later by mistake cannot open the table beside it.
-- Opening a table to signed-in users means dropping this policy in the same migration.
-- ROLLBACK: drop policy server_only_no_browser_access on <table>, for each table that carries it.
-- The managed schemas left out are the same ones phx_ci_advisor_counts() leaves out.
do $$
declare
  r record;
  v_done integer := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in
    select n.nspname, c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and c.relrowsecurity
       and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
       and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'auth', 'storage', 'realtime',
                             'vault', 'extensions', 'graphql', 'graphql_public', 'cron', 'net', 'supabase_migrations')
       and n.nspname not like 'pg\_%'
       and n.nspname not like 'pgsodium%'
       and n.nspname not like 'supabase\_%'
     order by 1, 2
  loop
    execute format(
      'create policy server_only_no_browser_access on %I.%I as restrictive for all to anon, authenticated using (false) with check (false)',
      r.nspname, r.relname);
    v_done := v_done + 1;
  end loop;
  raise notice 'server_only_no_browser_access written on % table(s)', v_done;
end
$$;
