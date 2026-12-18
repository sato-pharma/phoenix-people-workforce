-- distributor_shop_locations
--
-- WHAT THIS CHANGES:
--   1. New table public.distributor_shop_locations: for one pharmacy of the Ibn Sina or Pharma Overseas
--      sheets (book + code without its leading zeros), the place on Google Maps its name and address lead
--      to, or why none was taken. RLS on, no policy, server only.
--   2. New read-only function phx_distributor_shops_to_locate: the pharmacies nobody has asked about yet,
--      in the bricks where Phoenix CRM has PM customers, the most useful first.
--   3. public.phoenix_crm_customer_pharmacy_links accepts a pharmacy chosen from those: source_kind
--      'distributor_address', the one kind whose lat and lon may be empty.
-- WHY: owner, 17 Dec 2026, after 15-20 reps and managers said the same few pharmacies repeat for every
--   customer of a brick and the ones that order from the distributors are missing: "u will get the customer
--   long and lat from his text address in the disb sheet ... I mean pharmacies". Google's terms let an app
--   keep a place id for good and its point for 30 days, so the point lives in this one table, is read again
--   before that, and is never copied onto a link. The rule and its measured accuracy:
--   src/lib/venues/distributor-shop-location.ts.
--   A table of its own and not distributor_address_pins: Direct Orders VALIDATES a venue on a pin there, by
--   a stricter rule, and must never read these.
-- ROLLBACK: drop function public.phx_distributor_shops_to_locate(text[], integer);
--   drop table public.distributor_shop_locations;  (loses only the points, which the hourly job rebuilds)
--   The two link checks go back to their old text only once no link has source_kind 'distributor_address'.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- This migration writes no rows and drops no data.

begin;
set local lock_timeout = '5s';

create table if not exists public.distributor_shop_locations (
  book text not null check (book in ('pharma_overseas', 'ibn_sina')),
  -- The code without leading zeros, in small letters: the key a pharmacy added by hand is held under too.
  code_key text not null check (char_length(code_key) between 1 and 60),
  distributor_code text not null,
  customer_code text not null,
  verdict text not null check (verdict in ('located', 'not_one_shop', 'closed', 'address_not_found', 'not_a_shop', 'another_name', 'far_from_brick')),
  sheet_name text not null,
  sheet_address text not null,
  brick_id text not null,
  google_place_id text,
  latitude double precision,
  longitude double precision,
  looked_up_at timestamptz not null default now(),
  located_at timestamptz,
  primary key (book, code_key),
  constraint distributor_shop_locations_point_check check (
    (
      verdict = 'located'
      and google_place_id is not null
      and latitude is not null and latitude between -90 and 90
      and longitude is not null and longitude between -180 and 180
      and located_at is not null
    )
    or (
      verdict <> 'located'
      and google_place_id is null
      and latitude is null
      and longitude is null
      and located_at is null
    )
  )
);

comment on table public.distributor_shop_locations is
  'Where a pharmacy of the Ibn Sina or Pharma Overseas sheets stands, from its sheet name and address (owner, 17 Dec 2026). Offered to reps on Customer potential; never used to validate a venue. Written and read by src/lib/venues/distributor-shop-location-service.ts.';

create index if not exists distributor_shop_locations_point_idx
  on public.distributor_shop_locations (latitude, longitude)
  where verdict = 'located';
create index if not exists distributor_shop_locations_located_at_idx
  on public.distributor_shop_locations (located_at)
  where verdict = 'located';
create index if not exists distributor_shop_locations_looked_up_at_idx
  on public.distributor_shop_locations (looked_up_at);

alter table public.distributor_shop_locations enable row level security;
revoke all on table public.distributor_shop_locations from public, anon, authenticated;
grant select, insert, update, delete on table public.distributor_shop_locations to service_role;

create or replace function public.phx_distributor_shops_to_locate(p_periods text[], p_limit integer)
returns table (
  book text,
  code_key text,
  distributor_code text,
  customer_code text,
  customer_name text,
  address text,
  brick_id text,
  brick_name text,
  brick_latitude double precision,
  brick_longitude double precision
)
language sql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $function$
  with bricks as (
    -- The bricks where a PM customer has a clinic, and how many such customers each has.
    select p.brick_id, count(distinct p.customer_id) as customers
    from public.phoenix_crm_places p
    join public.phoenix_crm_customers c on c.id = p.customer_id
    where p.status = 'active' and not p.is_test and p.brick_id is not null
      and c.list_type = 'PM' and c.status = 'active' and not c.is_test
    group by p.brick_id
  ),
  buyers as (
    -- How regularly a customer buys: its products by month. Units of different products are never added.
    select upper(btrim(r.distributor_code)) as dist, lower(ltrim(btrim(r.client_code), '0')) as key,
      count(distinct (r.product_code, r.period)) as times
    from public.source_of_sales_customer_directory_rollup r
    join public.source_of_sales_import_batches b on b.id = r.batch_id and b.status = 'validated'
    where r.period = any (p_periods)
      and upper(btrim(r.distributor_code)) in ('PS', 'PS-T', 'IS', 'IS-S', 'IS-L')
      and r.client_code is not null
    group by 1, 2
  ),
  shops as (
    select distinct on (s.book, s.code_key) s.*
    from (
      select case when m.distributor_code in ('PS', 'PS-T') then 'pharma_overseas' else 'ibn_sina' end as book,
        lower(ltrim(btrim(m.customer_code), '0')) as code_key,
        m.distributor_code, btrim(m.customer_code) as customer_code,
        btrim(m.customer_name) as customer_name, btrim(m.address) as address, m.brick_id, u.times, k.customers
      from public.source_of_sales_customer_map m
      join bricks k on k.brick_id = m.brick_id
      join buyers u on u.dist = m.distributor_code and u.key = lower(ltrim(btrim(m.customer_code), '0'))
      where m.active
        and m.distributor_code in ('PS', 'PS-T', 'IS', 'IS-S', 'IS-L')
        and char_length(btrim(coalesce(m.address, ''))) >= 8
        and btrim(coalesce(m.customer_name, '')) <> ''
    ) s
    where s.code_key <> ''
    -- IS before IS-S and IS-L, PS before PS-T: one list of customers behind each pair of books.
    order by s.book, s.code_key, char_length(s.distributor_code), s.distributor_code
  ),
  ranked as (
    select s.*, row_number() over (partition by s.brick_id order by s.times desc, s.book, s.code_key) as place_in_brick
    from shops s
    left join public.distributor_shop_locations l on l.book = s.book and l.code_key = s.code_key
    where l.book is null
      or l.sheet_name <> s.customer_name or l.sheet_address <> s.address or l.brick_id <> s.brick_id
  )
  select k.book, k.code_key, k.distributor_code, k.customer_code, k.customer_name, k.address,
    k.brick_id, bk.brick_name, g.latitude, g.longitude
  from ranked k
  join public.source_of_sales_bricks bk on bk.brick_id = k.brick_id
  join lateral (
    select gl.latitude::double precision as latitude, gl.longitude::double precision as longitude
    from public.geo_locations gl
    where gl.source_type = 'brick_centroid' and gl.source_key = k.brick_id
      and gl.geocode_status = 'success' and gl.latitude is not null and gl.longitude is not null
    limit 1
  ) g on true
  -- Every brick gets its best customers first; a brick with more PM customers goes deeper, sooner.
  order by k.place_in_brick / sqrt(k.customers::numeric), k.brick_id, k.book, k.code_key
  limit greatest(0, least(p_limit, 10000));
$function$;

comment on function public.phx_distributor_shops_to_locate(text[], integer) is
  'The Ibn Sina and Pharma Overseas pharmacies that bought in these months and whose sheet address nobody has looked up yet, in the bricks with PM customers, the most useful first.';

revoke execute on function public.phx_distributor_shops_to_locate(text[], integer) from public, anon, authenticated;
grant execute on function public.phx_distributor_shops_to_locate(text[], integer) to service_role;

alter table public.phoenix_crm_customer_pharmacy_links
  drop constraint if exists phoenix_crm_customer_pharmacy_links_source_kind_check,
  add constraint phoenix_crm_customer_pharmacy_links_source_kind_check
    check (source_kind in ('crm_pharmacy', 'marketing_pharmacy', 'direct_order', 'manual', 'distributor_address')),
  alter column lat drop not null,
  alter column lon drop not null,
  drop constraint if exists phoenix_crm_customer_pharmacy_links_point_check,
  add constraint phoenix_crm_customer_pharmacy_links_point_check
    check (source_kind = 'distributor_address' or (lat is not null and lon is not null));

comment on column public.phoenix_crm_customer_pharmacy_links.lat is
  'Where the pharmacy stands. Empty only for source_kind ''distributor_address'': its point comes from Google, may be kept 30 days, and lives in distributor_shop_locations.';

notify pgrst, 'reload schema';

commit;
