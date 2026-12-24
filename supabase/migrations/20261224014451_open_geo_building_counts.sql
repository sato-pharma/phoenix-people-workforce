-- open_geo_building_counts
--
-- WHAT THIS CHANGES: a new reference table, public.geo_open_building_counts — one row per H3 cell
--   wherever a satellite saw a building in Egypt: resolution 9 (about 0.1 km²) where a resolution-8 cell
--   holds 300 buildings or more, because city bricks stand a few hundred metres apart, and that
--   resolution-8 cell (about 0.8 km²) everywhere else. Never both for one place. Each row carries:
--     * open_ground   — eight figures, June 2016 to June 2023: the buildings standing on ground that was
--                       open or nearly open in 2016 (under 20 buildings in a resolution-9 cell of about
--                       10 hectares). The rise from one year to the next is new building;
--     * all_buildings — every building in the cell in June 2023, on any ground.
--   And one reader, public.geo_open_building_counts_packed(), which answers the whole table as one text
--   ("cell,n2016,…,n2023,all;…"): every row is needed at once, because a building belongs to the brick
--   nearest to it, and the app works that out from the bricks' pins of the day.
-- WHY: owner, 24 Dec 2026 — "which bricks gained the most buildings each year from 2016 to 2023, to see
--   where new clinics and pharmacies open". Source: Google Open Buildings 2.5D Temporal (CC BY 4.0).
--   The open-ground line is measured, not chosen for looks: on ground already full in 2016 the yearly
--   reading swings by up to half a million buildings with the quality of the picture, both ways, and buries
--   the growth. Account: docs/open-building-counts.md.
--   These are MARKET facts, never added to the AM, PM or Pharmacies counts (.claude/rules/crm.md).
-- ACCESS: reference data with no person in it, read by the server with the service role only.
--   RLS on with no policy, and every browser role revoked, like geo_open_hexagon_facts beside it.
-- ROLLBACK: drop function public.geo_open_building_counts_packed(); drop table public.geo_open_building_counts;
--   (reference data only, reloadable from the public source.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.geo_open_building_counts (
  cell text primary key check (cell ~ '^[0-9a-f]{15}$'),
  open_ground integer[] not null
    check (cardinality(open_ground) = 8 and array_position(open_ground, null) is null and 0 <= all (open_ground)),
  all_buildings integer not null check (all_buildings >= 0),
  updated_at timestamptz not null default now()
);

comment on table public.geo_open_building_counts is
  'Buildings per H3 cell in Egypt from Google Open Buildings 2.5D Temporal (CC BY 4.0): resolution 9 where a resolution-8 cell holds 300 buildings or more, resolution 8 elsewhere, never both for one place. open_ground = those on ground open or nearly open in 2016, June 2016 to June 2023; all_buildings = every building in June 2023. Market facts only — never added to the AM, PM or Pharmacies customer counts.';

alter table public.geo_open_building_counts enable row level security;
revoke all on table public.geo_open_building_counts from public, anon, authenticated;
grant select, insert, update, delete on table public.geo_open_building_counts to service_role;

create or replace function public.geo_open_building_counts_packed()
returns text
language sql
stable
security invoker
set search_path = public
as $$
  select string_agg(c.cell || ',' || array_to_string(c.open_ground, ',') || ',' || c.all_buildings, ';')
  from public.geo_open_building_counts c;
$$;

revoke execute on function public.geo_open_building_counts_packed() from public, anon, authenticated;
grant execute on function public.geo_open_building_counts_packed() to service_role;

commit;
