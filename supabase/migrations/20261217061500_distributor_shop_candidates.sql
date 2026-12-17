-- distributor_shop_candidates
--
-- WHAT THIS CHANGES:
--   1. New table public.distributor_shop_candidates: for one pharmacy of the Ibn Sina or Pharma Overseas sheets,
--      the place id Google's free id-only search answered first, and whether that place's name was checked yet.
--      RLS on, no policy, server only.
--   2. distributor_shop_locations accepts one more verdict, 'two_of_that_name'.
--   3. Two read-only functions: phx_distributor_shops_to_search (the pharmacies not searched yet, the most useful
--      first) and phx_distributor_places_to_name (the places whose name is still to be checked).
--   4. New table public.google_free_lookups and phx_take_free_google_lookup: one is taken before each question to
--      Google that has a monthly free allowance, so two runs at once can never pass it together.
--   5. phx_distributor_shops_to_locate, which the older lookup read, is dropped. Nothing live calls it: it came in
--      with this same change.
-- WHY: owner, 17 Dec 2026: "proceed with the 66710 look ups but use a free accurate way". Google answers a place
--   SEARCH for ids alone free and without a limit, so every pharmacy can be searched now; only the name check and
--   the point are inside a monthly free allowance. The rule and its measured accuracy:
--   src/lib/venues/distributor-shop-location.ts.
-- ROLLBACK: drop the three functions, public.distributor_shop_candidates and public.google_free_lookups (loses only
--   Google's answers, which the hourly job asks again, and the month's count); run phx_distributor_shops_to_locate again from 20261217042853.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration writes three counter rows and drops no data.

begin;
set local lock_timeout = '5s';

create table if not exists public.distributor_shop_candidates (
  book text not null check (book in ('pharma_overseas', 'ibn_sina')),
  code_key text not null check (char_length(code_key) between 1 and 60),
  distributor_code text not null,
  customer_code text not null,
  sheet_name text not null,
  sheet_address text not null,
  brick_id text not null,
  -- Null: Google's search has no pharmacy to answer with. Google lets an app keep a place id for good.
  google_place_id text,
  -- How many pharmacies the search answered, five at most: the fewer, the likelier the first one is the shop.
  answers smallint not null default 0 check (answers between 0 and 5),
  -- Where it stands in the queue for the name check, the smallest first (checkTurn in the service's rule).
  turn double precision not null,
  searched_at timestamptz not null default now(),
  -- When autocomplete was asked for its name, and when it was settled: placed, or refused for good.
  suggested_at timestamptz,
  settled_at timestamptz,
  primary key (book, code_key)
);

comment on table public.distributor_shop_candidates is
  'The place id Google''s free id-only search answered for a pharmacy of the Ibn Sina or Pharma Overseas sheets, before its name is checked (owner, 17 Dec 2026). Written and read by src/lib/venues/distributor-shop-location-service.ts.';

alter table public.distributor_shop_candidates
  add column if not exists answers smallint not null default 0 check (answers between 0 and 5);

create index if not exists distributor_shop_candidates_open_idx
  on public.distributor_shop_candidates (turn)
  where settled_at is null and google_place_id is not null;
create index if not exists distributor_shop_candidates_place_idx
  on public.distributor_shop_candidates (google_place_id)
  where google_place_id is not null;

alter table public.distributor_shop_candidates enable row level security;
revoke all on table public.distributor_shop_candidates from public, anon, authenticated;
grant select, insert, update, delete on table public.distributor_shop_candidates to service_role;

create table if not exists public.google_free_lookups (
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  kind text not null check (kind in ('suggestion', 'listing', 'point')),
  used integer not null default 0 check (used >= 0),
  primary key (month, kind)
);

comment on table public.google_free_lookups is
  'How many questions with a monthly free allowance the distributor pharmacies asked Google in one Cairo month. Taken through phx_take_free_google_lookup before the question is asked; the allowances are FREE_LOOKUPS_A_MONTH in src/lib/venues/distributor-shop-location.ts.';

alter table public.google_free_lookups enable row level security;
revoke all on table public.google_free_lookups from public, anon, authenticated;
grant select, insert, update, delete on table public.google_free_lookups to service_role;

-- What was asked in December 2026 before this table existed: the first 4,417 pharmacies and the accuracy tests.
insert into public.google_free_lookups (month, kind, used)
values ('2026-12', 'suggestion', 800), ('2026-12', 'listing', 2300), ('2026-12', 'point', 600)
on conflict (month, kind) do nothing;

create or replace function public.phx_take_free_google_lookup(p_month text, p_kind text, p_cap integer)
returns boolean
language sql
volatile
security definer
set search_path to 'public'
as $function$
  with taken as (
    insert into public.google_free_lookups as g (month, kind, used)
    select p_month, p_kind, 1 where p_cap >= 1
    on conflict (month, kind) do update set used = g.used + 1 where g.used < p_cap
    returning 1
  )
  select exists (select 1 from taken);
$function$;

comment on function public.phx_take_free_google_lookup(text, text, integer) is
  'Takes one of a month''s free questions to Google, or answers false when the allowance is spent.';

revoke execute on function public.phx_take_free_google_lookup(text, text, integer) from public, anon, authenticated;
grant execute on function public.phx_take_free_google_lookup(text, text, integer) to service_role;

alter table public.distributor_shop_locations drop constraint if exists distributor_shop_locations_verdict_check;
alter table public.distributor_shop_locations add constraint distributor_shop_locations_verdict_check
  check (verdict in ('located', 'not_one_shop', 'closed', 'address_not_found', 'not_a_shop', 'another_name', 'two_of_that_name', 'far_from_brick'));

create or replace function public.phx_distributor_shops_to_search(p_periods text[], p_limit integer)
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
  brick_longitude double precision,
  turn double precision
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
        btrim(m.customer_name) as customer_name, btrim(m.address) as address, m.brick_id,
        coalesce(u.times, 0) as times, coalesce(k.customers, 0) as customers
      from public.source_of_sales_customer_map m
      left join bricks k on k.brick_id = m.brick_id
      left join buyers u on u.dist = m.distributor_code and u.key = lower(ltrim(btrim(m.customer_code), '0'))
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
    -- A shop that bought lately in a brick with PM customers, then any shop of such a brick, then the rest.
    select s.*,
      case when s.customers > 0 and s.times > 0 then 0 when s.customers > 0 then 1 else 2 end as tier,
      row_number() over (partition by s.brick_id order by s.times desc, s.book, s.code_key) as place_in_brick
    from shops s
  )
  select k.book, k.code_key, k.distributor_code, k.customer_code, k.customer_name, k.address,
    k.brick_id, bk.brick_name, g.latitude, g.longitude,
    -- A shop the older address lookup already refused comes after the others of its tier: 5% of those were placed
    -- by the name check on 17 Dec 2026.
    k.tier * 1000000
      + case when exists (select 1 from public.distributor_shop_locations o where o.book = k.book and o.code_key = k.code_key) then 500000 else 0 end
      + k.place_in_brick / sqrt(greatest(k.customers, 1)::double precision) as turn
  from ranked k
  join public.source_of_sales_bricks bk on bk.brick_id = k.brick_id
  join lateral (
    select gl.latitude::double precision as latitude, gl.longitude::double precision as longitude
    from public.geo_locations gl
    where gl.source_type = 'brick_centroid' and gl.source_key = k.brick_id
      and gl.geocode_status = 'success' and gl.latitude is not null and gl.longitude is not null
    limit 1
  ) g on true
  where not exists (
    -- Searched already as the sheet says it today.
    select 1 from public.distributor_shop_candidates c
    where c.book = k.book and c.code_key = k.code_key
      and c.sheet_name = k.customer_name and c.sheet_address = k.address and c.brick_id = k.brick_id
  )
  and not exists (
    -- Placed already, or settled by the sheet alone.
    select 1 from public.distributor_shop_locations l
    where l.book = k.book and l.code_key = k.code_key and l.verdict in ('located', 'not_one_shop', 'closed')
      and l.sheet_name = k.customer_name and l.sheet_address = k.address and l.brick_id = k.brick_id
  )
  order by turn, k.brick_id, k.book, k.code_key
  limit greatest(0, least(p_limit, 10000));
$function$;

comment on function public.phx_distributor_shops_to_search(text[], integer) is
  'The Ibn Sina and Pharma Overseas pharmacies with a sheet address that Google''s free id-only search has not been asked about, the most useful first.';

create or replace function public.phx_distributor_places_to_name(p_step text, p_limit integer)
returns table (
  google_place_id text,
  book text,
  code_key text,
  distributor_code text,
  customer_code text,
  customer_name text,
  address text,
  brick_id text,
  brick_name text,
  brick_latitude double precision,
  brick_longitude double precision,
  turn double precision
)
language sql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $function$
  with next_places as (
    -- One check settles every pharmacy whose search answered this place, so places are queued, not pharmacies.
    select c.google_place_id, min(c.turn) as turn
    from public.distributor_shop_candidates c
    where c.google_place_id is not null and c.settled_at is null
      and case p_step when 'suggestions' then c.suggested_at is null when 'listing' then c.suggested_at is not null else false end
    group by c.google_place_id
    order by 2, 1
    limit greatest(0, least(p_limit, 10000))
  )
  select c.google_place_id, c.book, c.code_key, c.distributor_code, c.customer_code, c.sheet_name, c.sheet_address,
    c.brick_id, bk.brick_name, g.latitude, g.longitude, c.turn
  from next_places n
  join public.distributor_shop_candidates c on c.google_place_id = n.google_place_id and c.settled_at is null
  join public.source_of_sales_bricks bk on bk.brick_id = c.brick_id
  join lateral (
    select gl.latitude::double precision as latitude, gl.longitude::double precision as longitude
    from public.geo_locations gl
    where gl.source_type = 'brick_centroid' and gl.source_key = c.brick_id
      and gl.geocode_status = 'success' and gl.latitude is not null and gl.longitude is not null
    limit 1
  ) g on true
  order by n.turn, c.google_place_id, c.turn, c.book, c.code_key;
$function$;

comment on function public.phx_distributor_places_to_name(text, integer) is
  'The places Google''s free search answered whose name is still to be checked, with every pharmacy waiting on each: by autocomplete (suggestions) or, where that was silent, by the listing itself (listing).';

revoke execute on function public.phx_distributor_shops_to_search(text[], integer) from public, anon, authenticated;
grant execute on function public.phx_distributor_shops_to_search(text[], integer) to service_role;
revoke execute on function public.phx_distributor_places_to_name(text, integer) from public, anon, authenticated;
grant execute on function public.phx_distributor_places_to_name(text, integer) to service_role;

drop function if exists public.phx_distributor_shops_to_locate(text[], integer);

notify pgrst, 'reload schema';

commit;
