-- prospect_places
--
-- WHAT THIS CHANGES: a new reference table, public.prospect_places — one row per hospital, clinic or
--   doctor's rooms in Egypt that the free Overture map knows (CDLA-Permissive-2.0), already sorted to
--   the kinds and specialities our medical reps visit (src/lib/prospection/open-places.ts), and one
--   reader, public.prospect_places_within(...), that answers every place inside a box in ONE call.
-- WHY: owner, 25 Dec 2026 — "we can make a module called prospection, and when the rep open
--   prospection, he have a map, and this map show the doctors … so he can prospect them when he is new".
--   Asked which doctors, he chose "Open map only": nothing of Phoenix's own customers is in this table.
-- ACCESS: reference data, no employee and no customer of ours in it. Read by the server with the
--   service role only: RLS on with no policy, and every browser role revoked.
-- LOADED BY: scripts/prospect-places/load.ts, which replaces the whole table with a new release.
-- ROLLBACK: drop function public.prospect_places_within(double precision, double precision, double precision, double precision);
--   drop table public.prospect_places;  (reloadable from the public source.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.prospect_places (
  id text primary key,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('hospital', 'clinic', 'doctor')),
  speciality text,
  lat double precision not null check (lat between 21 and 32),
  lon double precision not null check (lon between 24 and 38),
  phone text,
  address text,
  confidence numeric not null check (confidence between 0 and 1),
  release text not null,
  updated_at timestamptz not null default now()
);

create index if not exists prospect_places_lat_lon_idx on public.prospect_places (lat, lon);

comment on table public.prospect_places is
  'Hospitals, clinics and doctors from the free Overture map (CDLA-Permissive-2.0), for the Prospection page. Open data only: never a Phoenix customer, and never counted with one.';

alter table public.prospect_places enable row level security;
revoke all on table public.prospect_places from public, anon, authenticated;
grant select, insert, update, delete on table public.prospect_places to service_role;

-- One jsonb answer, so a dense city is one request and never a page cut at 1,000 rows.
create or replace function public.prospect_places_within(
  p_south double precision,
  p_north double precision,
  p_west double precision,
  p_east double precision
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id, 'name', p.name, 'kind', p.kind, 'speciality', p.speciality,
        'lat', p.lat, 'lon', p.lon, 'phone', p.phone, 'address', p.address, 'release', p.release
      )
      order by p.id
    ),
    '[]'::jsonb
  )
  from public.prospect_places p
  where p.lat between p_south and p_north
    and p.lon between p_west and p_east;
$$;

revoke execute on function public.prospect_places_within(double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.prospect_places_within(double precision, double precision, double precision, double precision) to service_role;

commit;
