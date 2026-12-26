-- brick_borders
--
-- WHAT THIS CHANGES: a new reference table, public.brick_borders, one row per brick that has a border:
--     * worked_out — the border Phoenix makes from the pharmacies it already knows
--       (scripts/brick-borders-build.ts, which rewrites this column and nothing else);
--     * drawn      — the border a Super Admin drew by hand on Territory Management. It wins over
--       worked_out, and no rebuild ever touches it. Taking it back leaves worked_out in force.
--   Both are GeoJSON MultiPolygon coordinates, [lng, lat]. A brick with no row has no border, and a place
--   near it is matched by the nearest brick point, as every place was before this table.
-- WHY: a brick had one map point and no border. On 407 pharmacies a person stood at, whose distributor code
--   already names the brick, the nearest point is the right brick 55% of the time; the known pharmacies
--   around the place name the right one 79%. Items 319 and 320 of the free integrations. Account: docs/brick-borders.md.
-- ACCESS: reference data with no person in it but the HR ID of who drew a border. Read and written by the
--   server with the service role only: RLS on with no policy, every browser role revoked.
-- ROLLBACK: drop table public.brick_borders; (the app then matches every place by the nearest point.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.brick_borders (
  brick_id text primary key references public.source_of_sales_bricks (brick_id) on update cascade on delete cascade,
  worked_out jsonb check (worked_out is null or jsonb_typeof(worked_out) = 'array'),
  worked_out_at timestamptz,
  drawn jsonb check (drawn is null or jsonb_typeof(drawn) = 'array'),
  drawn_by_hr_id text,
  drawn_at timestamptz,
  constraint brick_borders_not_empty check (worked_out is not null or drawn is not null),
  constraint brick_borders_drawn_by_someone check ((drawn is null) = (drawn_by_hr_id is null) and (drawn is null) = (drawn_at is null))
);

comment on table public.brick_borders is
  'Where a brick ends: worked_out from known pharmacies by scripts/brick-borders-build.ts, drawn by hand on Territory Management. drawn wins. GeoJSON MultiPolygon coordinates, [lng, lat].';

alter table public.brick_borders enable row level security;
revoke all on table public.brick_borders from public, anon, authenticated;
grant select, insert, update, delete on table public.brick_borders to service_role;

commit;
