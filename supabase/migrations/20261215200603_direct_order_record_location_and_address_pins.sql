-- direct_order_record_location_and_address_pins
--
-- WHAT THIS CHANGES:
--   1. Five nullable columns on public.direct_order_pharmacies (record_latitude, record_longitude,
--      record_address, record_location_source, record_located_at): the location a venue holds ON
--      RECORD when nobody photographed it for Direct Orders, and where that location came from
--      (Marketing, Phoenix CRM, or the pharmacy's address in the distributor sheet).
--   2. New table public.distributor_address_pins: for one distributor customer (distributor code +
--      customer code), the point its sheet address leads to, or why no point could be trusted. RLS on,
--      no policy, server only.
-- WHY: owner, 2026-12-15: "if any customer is validated anywhere make it also validated to be placed
--   once is enough" and "if a pharmacy have a location and have a distributor code in pharma overseas or
--   Ibn Sina, then this pharmacy is validated … we can pin accurate location to it from its address that
--   came in the distributor sheet". A validation claim means a person captured or filed something, so a
--   location that came from a record is kept on the venue itself and never written as a claim.
--   Google's terms let an app keep a place id for good but its point for 30 days, so located_at says when
--   the point was last read and the hourly job reads it again by its place id. The rules are
--   src/lib/venues/distributor-address-pin.ts and src/lib/direct-orders/venue-record-validation.ts.
-- ROLLBACK: drop table public.distributor_address_pins;  (loses only the pins, which the job rebuilds)
--   alter table public.direct_order_pharmacies drop column record_latitude, drop column record_longitude,
--     drop column record_address, drop column record_location_source, drop column record_located_at;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- This migration writes no rows and drops nothing.

begin;

alter table public.direct_order_pharmacies
  add column if not exists record_latitude double precision,
  add column if not exists record_longitude double precision,
  add column if not exists record_address text,
  add column if not exists record_location_source text,
  add column if not exists record_located_at timestamptz;

alter table public.direct_order_pharmacies
  drop constraint if exists direct_order_pharmacies_record_location_check;
alter table public.direct_order_pharmacies
  add constraint direct_order_pharmacies_record_location_check check (
    (
      record_location_source is null
      and record_latitude is null
      and record_longitude is null
      and record_located_at is null
    )
    or (
      record_location_source in ('marketing', 'phoenix_crm', 'distributor_address')
      -- A check that comes out null passes, so both halves are also said to be present.
      and record_latitude is not null and record_latitude between -90 and 90
      and record_longitude is not null and record_longitude between -180 and 180
      and record_located_at is not null
    )
  );

comment on column public.direct_order_pharmacies.record_location_source is
  'Where the location on record came from: marketing, phoenix_crm, or distributor_address (a pin made from the distributor sheet''s own address). Null when the venue has none, or has its own captured claim.';

create table if not exists public.distributor_address_pins (
  distributor_code text not null,
  customer_code text not null,
  verdict text not null check (verdict in ('pinned', 'no_listing', 'several_listings', 'address_elsewhere', 'address_not_found')),
  sheet_name text not null,
  sheet_address text not null,
  brick_id text,
  google_place_id text,
  latitude double precision,
  longitude double precision,
  looked_up_at timestamptz not null default now(),
  located_at timestamptz,
  primary key (distributor_code, customer_code),
  constraint distributor_address_pins_point_check check (
    (
      verdict = 'pinned'
      and google_place_id is not null
      and latitude is not null and latitude between -90 and 90
      and longitude is not null and longitude between -180 and 180
      and located_at is not null
    )
    or (
      verdict <> 'pinned'
      and google_place_id is null
      and latitude is null
      and longitude is null
      and located_at is null
    )
  )
);

comment on table public.distributor_address_pins is
  'The point a distributor customer''s sheet address leads to, or why none could be trusted. One row per customer, asked of Google once; asked again only when the sheet''s name or address changes. Written and read by src/lib/venues/distributor-address-pin-service.ts.';

create index if not exists distributor_address_pins_located_at_idx
  on public.distributor_address_pins (located_at)
  where verdict = 'pinned';

alter table public.distributor_address_pins enable row level security;
revoke all on table public.distributor_address_pins from public, anon, authenticated;
grant select, insert, update, delete on table public.distributor_address_pins to service_role;

notify pgrst, 'reload schema';

commit;
