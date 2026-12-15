-- open_geo_hexagon_facts
--
-- WHAT THIS CHANGES: a new reference table, public.geo_open_hexagon_facts — one row per H3 cell at
--   resolution 7 (about 5 km²) across Egypt, carrying two OPEN-DATA facts side by side:
--     * population  — Kontur Population (released 2026-12-01, CC BY 4.0), summed from its
--                     resolution-8 cells to their resolution-7 parent;
--     * pharmacies  — the places Overture Maps (release 2026-11-18.0, CDLA-Permissive-2.0 / ODbL
--                     sources) files as a pharmacy or drugstore, counted per cell.
--   And one reader, public.geo_open_hexagon_facts_for(cells text[]), so the Territory Management
--   hexagon view asks for every cell it draws in ONE call (a PostgREST .in() over 20,000 cells
--   would pass the ~16 KB header limit).
-- WHY: owner, 15 Dec 2026 — "Kontur Population (H3) · Overture Maps Places" beside the AM · PM ·
--   Pharmacies hexagons: how many people live in a hexagon and how many pharmacies the open map
--   knows there, so an empty hexagon can be read as "nobody lives here" or "a gap".
--   These two are MARKET facts. They are never added to, or subtracted from, the three Phoenix
--   customer counts (.claude/rules/crm.md: AM · PM · Pharmacies are three counts apart).
-- ACCESS: reference data with no person in it, read by the server with the service role only.
--   RLS on with no policy, and every browser role revoked, like every other public table here.
-- ROLLBACK: drop function public.geo_open_hexagon_facts_for(text[]); drop table public.geo_open_hexagon_facts;
--   (reference data only, reloadable from the two public sources.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.geo_open_hexagon_facts (
  cell text primary key check (cell ~ '^[0-9a-f]{15}$'),
  population integer not null default 0 check (population >= 0),
  pharmacies integer not null default 0 check (pharmacies >= 0),
  population_release text,
  pharmacies_release text,
  updated_at timestamptz not null default now()
);

comment on table public.geo_open_hexagon_facts is
  'Open-data facts per H3 resolution-7 cell in Egypt: Kontur population (CC BY 4.0) and Overture Maps pharmacy places. Market facts only — never added to the AM, PM or Pharmacies customer counts.';

alter table public.geo_open_hexagon_facts enable row level security;
revoke all on table public.geo_open_hexagon_facts from public, anon, authenticated;
grant select, insert, update, delete on table public.geo_open_hexagon_facts to service_role;

create or replace function public.geo_open_hexagon_facts_for(cells text[])
returns table (cell text, population integer, pharmacies integer)
language sql
stable
security invoker
set search_path = public
as $$
  select f.cell, f.population, f.pharmacies
  from public.geo_open_hexagon_facts f
  where f.cell = any(cells);
$$;

revoke execute on function public.geo_open_hexagon_facts_for(text[]) from public, anon, authenticated;
grant execute on function public.geo_open_hexagon_facts_for(text[]) to service_role;

commit;
