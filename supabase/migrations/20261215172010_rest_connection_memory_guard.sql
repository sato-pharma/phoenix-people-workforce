-- WHAT
-- Two service-role-only functions for the API's database connections:
--   public.rest_connection_memory()  — how much memory the connection answering this call holds, and in
--                                      what. Reads only; returns no business data and no query text.
--   public.refresh_rest_connections() — asks PostgREST to reload its schema cache, which also closes every
--                                      pooled connection and gives its memory back. Changes no data.
--
-- WHY
-- On 15 December 2026 at 16:49:46 Cairo production's database ran out of memory and stopped answering for
-- three minutes. The memory was in PostgREST's own pooled connections: about 29 of them, taking the server
-- from 1,904 MB free to 157 MB in 19 minutes. 20261215172035 removed the cause (saved queries); this is the
-- net under it. A schema reload returned the memory within a minute, with no failed request, and the pool
-- recycles itself only every 30 minutes, so the app's once-a-minute reading needs a way to ask for one.
-- pg_log_backend_memory_contexts() is refused to `postgres` here, so a connection can only be measured from
-- inside itself — which is why the first function is called THROUGH the API.
-- Account: docs/observability.md, "When memory runs low".
--
-- ROLLBACK
--   drop function if exists public.refresh_rest_connections();
--   drop function if exists public.rest_connection_memory();

create or replace function public.rest_connection_memory()
returns jsonb
language sql
security definer
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'pid', pg_backend_pid(),
    'connected_at', (select a.backend_start from pg_stat_activity a where a.pid = pg_backend_pid()),
    'total_bytes', (select sum(m.total_bytes) from pg_backend_memory_contexts m),
    'used_bytes', (select sum(m.used_bytes) from pg_backend_memory_contexts m),
    'prepared_statements', (select count(*) from pg_prepared_statements),
    'generic_plans', (select coalesce(sum(p.generic_plans), 0) from pg_prepared_statements p),
    'custom_plans', (select coalesce(sum(p.custom_plans), 0) from pg_prepared_statements p),
    'by_context', (
      select jsonb_agg(jsonb_build_object('name', t.name, 'contexts', t.contexts, 'bytes', t.bytes) order by t.bytes desc)
      from (
        select m.name, count(*) as contexts, sum(m.total_bytes) as bytes
        from pg_backend_memory_contexts m
        group by m.name
        order by sum(m.total_bytes) desc
        limit 12
      ) t
    )
  );
$$;

comment on function public.rest_connection_memory() is
  'Memory held by the database connection answering this call, grouped by Postgres memory context. Call it through the API to measure a pooled connection. No query text, no business data; service_role only.';

revoke execute on function public.rest_connection_memory() from public, anon, authenticated;
grant execute on function public.rest_connection_memory() to service_role;

create or replace function public.refresh_rest_connections()
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  perform pg_notify('pgrst', 'reload schema');
  return clock_timestamp();
end;
$$;

comment on function public.refresh_rest_connections() is
  'Asks PostgREST to reload its schema cache, which closes its pooled connections and returns their memory. Called by the app''s database sampler when the server runs low; service_role only.';

revoke execute on function public.refresh_rest_connections() from public, anon, authenticated;
grant execute on function public.refresh_rest_connections() to service_role;
