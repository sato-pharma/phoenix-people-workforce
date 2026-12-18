-- record_each_connection_refresh
--
-- WHAT THIS CHANGES:
--   public.db_connection_refreshes — one row each time the API's database connections are refreshed: when,
--     who asked (the worker's low-memory guard, or a person by hand), and the memory reading that made the
--     worker ask. Host figures only: no name, no id, no query text.
--   public.refresh_rest_connections() becomes refresh_rest_connections(p_mem_available_mb, p_swap_used_mb,
--     p_source), all three optional, and writes that row before it asks PostgREST to reload. A call with no
--     arguments (the recipe in docs/owner-operations-recipes.md, or the app still on the old code during a
--     deploy) still works and is recorded as `by_hand`.
--
-- WHY:
--   The refresh closes every pooled API connection at once. Until now it was written only to the worker's
--   Railway log, which is gone once 20 newer deployments have replaced it. On 16 Dec 2026 at 16:30:53-59 Cairo
--   nine kinds of request timed out together (91 error rows, the database did not restart), and by 18 Dec the
--   logs that could say whether a refresh fired in that minute no longer existed. This table keeps the answer.
--
-- The record can never cost the refresh: if the insert fails it raises a WARNING and the reload still goes.
--
-- ROLLBACK
--   drop function if exists public.refresh_rest_connections(numeric, numeric, text);
--   -- then re-create the no-argument function from 20261215172010_rest_connection_memory_guard.sql
--   drop table if exists public.db_connection_refreshes;  -- SAFE: diagnostic rows only
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new empty table and one replaced function.

begin;

create table if not exists public.db_connection_refreshes (
  id bigint generated always as identity primary key,
  refreshed_at timestamptz not null default clock_timestamp(),
  source text not null check (source in ('worker', 'by_hand')),
  mem_available_mb numeric,
  swap_used_mb numeric
);

comment on table public.db_connection_refreshes is
  'One row each time refresh_rest_connections() closes the API''s pooled database connections: when, who asked (worker = the low-memory guard, by_hand = a person), and the memory reading behind it. Host figures only; service_role only.';

create index if not exists db_connection_refreshes_refreshed_at_idx on public.db_connection_refreshes (refreshed_at desc);

alter table public.db_connection_refreshes enable row level security;
revoke all on table public.db_connection_refreshes from public, anon, authenticated;
grant select on table public.db_connection_refreshes to service_role;

drop function if exists public.refresh_rest_connections();

create or replace function public.refresh_rest_connections(
  p_mem_available_mb numeric default null,
  p_swap_used_mb numeric default null,
  p_source text default 'by_hand'
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  begin
    insert into public.db_connection_refreshes (source, mem_available_mb, swap_used_mb)
    values (case when p_source = 'worker' then 'worker' else 'by_hand' end, p_mem_available_mb, p_swap_used_mb);
  exception when others then
    -- The refresh matters more than its record: it runs on the minute the server is lowest on memory.
    raise warning 'db_connection_refreshes insert failed: %', sqlerrm;
  end;
  perform pg_notify('pgrst', 'reload schema');
  return clock_timestamp();
end;
$$;

comment on function public.refresh_rest_connections(numeric, numeric, text) is
  'Asks PostgREST to reload its schema cache, which closes its pooled connections and returns their memory, and records the refresh in db_connection_refreshes. Called by the app''s database sampler when the server runs low (source worker), or by hand; service_role only.';

revoke execute on function public.refresh_rest_connections(numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.refresh_rest_connections(numeric, numeric, text) to service_role;

commit;
