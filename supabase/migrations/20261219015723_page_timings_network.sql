-- page_timings_network
--
-- WHAT THIS CHANGES: page_timings gains one column, network: how good the tablet's connection was when the page
--   loaded or the tap happened, as the browser itself grades it (navigator.connection.effectiveType): '4g', '3g',
--   '2g', 'slow-2g', or 'unknown' when the browser does not say. It joins the primary key, so an hour of one page
--   keeps its 4g and 3g loads apart, and phx_page_timings_record takes it, reading a row without it as 'unknown'.
-- WHY: owner, 19 Dec 2026, "record the connection type with each page timing". The same server answers office
--   pages in about 1 s all day and field pages in 1.9 s typical, 6.7 s for the slowest tenth, worst at 12:00-16:00
--   while reps are out. With the connection grade beside each timing, the slow tail can be read against the
--   network the rep was on, instead of being inferred from the hour.
-- WHAT IT IS NOT: a person. The grade is one of five fixed words the browser computes from its own measured round
--   trip and bandwidth; no address, carrier, user agent or identity reaches the table
--   (src/lib/observability/page-timing-intake.ts decides what gets this far).
-- READERS: phx_page_timings_summary and every report group by path, kind, device and metric and sum the counts, so
--   they keep working unchanged; they simply sum across the grades.
-- ORDER: apply BEFORE the code that sends it ships. Until then the running code sends rows without network, which
--   the new function files as 'unknown'. Every row already stored becomes 'unknown' through the column default.
-- ROLLBACK (only once no deployed code sends network):
--   restore the function from 20261101233000_page_timings.sql (on conflict (hour, path, kind, device, metric));
--   then fold the grades back into one row per key, drop the key and the column:
--   create temp table pt as select hour, path, kind, device, metric, sum(count)::int as count,
--     round(sum(p50_ms::numeric * count) / sum(count))::int as p50_ms, round(sum(p90_ms::numeric * count) / sum(count))::int as p90_ms,
--     max(max_ms) as max_ms, max(updated_at) as updated_at from public.page_timings group by 1, 2, 3, 4, 5;
--   delete from public.page_timings; alter table public.page_timings drop constraint page_timings_pkey;
--   alter table public.page_timings drop column network;
--   insert into public.page_timings select * from pt;
--   alter table public.page_timings add constraint page_timings_pkey primary key (hour, path, kind, device, metric);
--
-- Nothing is deleted or rewritten: the column arrives with a constant default, and the key is rebuilt over the same
-- rows (54,385 on production on 19 Dec 2026, 13 MB).

begin;

alter table public.page_timings
  add column if not exists network text not null default 'unknown';

alter table public.page_timings drop constraint if exists page_timings_network_check;
alter table public.page_timings
  add constraint page_timings_network_check check (network in ('4g', '3g', '2g', 'slow-2g', 'unknown'));

alter table public.page_timings drop constraint if exists page_timings_pkey;
alter table public.page_timings
  add constraint page_timings_pkey primary key (hour, path, kind, device, metric, network);

comment on column public.page_timings.network is
  'How good the connection was, as the browser grades it (navigator.connection.effectiveType): 4g, 3g, 2g, slow-2g, or unknown when the browser does not say. Never a person, a carrier or an address (owner, 2026-12-19).';

-- Record a batch of hour rows, merging into an hour another process (or this one, before a restart) already wrote.
-- p_rows is an array of {hour, path, kind, device, metric, network, count, p50_ms, p90_ms, max_ms}. A row without
-- network, or with a grade this table does not know, is filed as 'unknown', so one odd row never loses the batch.
create or replace function public.phx_page_timings_record(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_written integer;
begin
  insert into public.page_timings as t (hour, path, kind, device, metric, network, count, p50_ms, p90_ms, max_ms)
  select r.hour, r.path, r.kind, r.device, r.metric,
         case when r.network in ('4g', '3g', '2g', 'slow-2g') then r.network else 'unknown' end,
         r.count, r.p50_ms, r.p90_ms, r.max_ms
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
    hour timestamptz, path text, kind text, device text, metric text, network text,
    count integer, p50_ms integer, p90_ms integer, max_ms integer)
  where r.hour is not null and r.path is not null and r.kind is not null and r.device is not null
    and r.metric is not null and coalesce(r.count, 0) > 0
    and r.p50_ms is not null and r.p90_ms is not null and r.max_ms is not null
  on conflict (hour, path, kind, device, metric, network) do update set
    count = t.count + excluded.count,
    p50_ms = round((t.p50_ms::numeric * t.count + excluded.p50_ms::numeric * excluded.count) / (t.count + excluded.count))::integer,
    p90_ms = round((t.p90_ms::numeric * t.count + excluded.p90_ms::numeric * excluded.count) / (t.count + excluded.count))::integer,
    max_ms = greatest(t.max_ms, excluded.max_ms),
    updated_at = now();
  get diagnostics v_written = row_count;
  return v_written;
end;
$$;

revoke execute on function public.phx_page_timings_record(jsonb) from public, anon, authenticated;
grant execute on function public.phx_page_timings_record(jsonb) to service_role;

commit;
