-- distributor_shop_locations_ask_again
--
-- WHAT THIS CHANGES:
--   The read-only function phx_distributor_shops_to_locate also returns, from January 2027 and after every
--   pharmacy never asked about, the pharmacies Google answered "no" on before the question named the
--   governorate (3,825 rows on 17 Dec 2026). Nothing else in it changes, and no row is written.
-- WHY: owner, 17 Dec 2026: "use the address + pharmacy name + sos normalizer to know the brick and area then
--   region that convert address to long and lat". Measured on 249 pharmacies whose spot is known, naming the
--   governorate places 79 where the older question placed 68, so the older noes are worth one more lookup.
-- ROLLBACK: run the function again from 20261217034910_distributor_shop_locations.sql.

begin;
set local lock_timeout = '5s';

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
    select s.*, row_number() over (partition by w.asked_before, s.brick_id order by s.times desc, s.book, s.code_key) as place_in_brick,
      w.asked_before
    from shops s
    left join public.distributor_shop_locations l on l.book = s.book and l.code_key = s.code_key
    cross join lateral (
      select l.book is not null and l.sheet_name = s.customer_name and l.sheet_address = s.address and l.brick_id = s.brick_id as asked_before
    ) w
    where not w.asked_before
      -- Answered "no" before the question named the governorate: asked once more. Only in a later month than
      -- the first time, because the month's allowance is counted from the one row a shop has.
      or (
        l.verdict in ('address_not_found', 'not_a_shop', 'another_name', 'far_from_brick')
        and l.looked_up_at < timestamptz '2026-12-17 03:00:00+00'
        and now() >= timestamptz '2027-01-01 00:00:00+02'
      )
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
  -- A shop never asked about always comes before one asked again.
  order by k.asked_before, k.place_in_brick / sqrt(k.customers::numeric), k.brick_id, k.book, k.code_key
  limit greatest(0, least(p_limit, 10000));
$function$;

comment on function public.phx_distributor_shops_to_locate(text[], integer) is
  'The Ibn Sina and Pharma Overseas pharmacies that bought in these months and whose sheet address nobody has looked up yet, in the bricks with PM customers, the most useful first; then, from January 2027, those answered no before the question named the governorate.';

revoke execute on function public.phx_distributor_shops_to_locate(text[], integer) from public, anon, authenticated;
grant execute on function public.phx_distributor_shops_to_locate(text[], integer) to service_role;

notify pgrst, 'reload schema';

commit;
