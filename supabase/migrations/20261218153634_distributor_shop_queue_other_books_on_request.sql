-- WHAT: phx_distributor_shops_to_search hands out the other distributors' shops (20261218152443) only when it is
--       asked for them, through a new p_other_books argument that defaults to false. Its two-argument form is dropped
--       so a call with two arguments reaches this one, and reads exactly the Ibn Sina and Pharma Overseas shops it
--       read on 17 Dec.
-- WHY:  the code serving when the books were widened checks a sheet row against the Ibn Sina and Pharma Overseas
--       codes alone, so it would have settled all 9,144 queued shops of the other books as "not one shop" without a
--       search, and the queue would have skipped them for good. Measured before this file: no row of another book in
--       distributor_shop_locations or distributor_shop_candidates. The code that places them passes true.
-- ROLLBACK: re-apply 20261218152443_distributor_shop_books_for_cns.sql's function after dropping this one:
--       drop function public.phx_distributor_shops_to_search(text[], integer, boolean);

drop function if exists public.phx_distributor_shops_to_search(text[], integer);

create or replace function public.phx_distributor_shops_to_search(p_periods text[], p_limit integer, p_other_books boolean default false)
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
    -- The bricks where a PM customer has a clinic, how many such customers each has, and how many are CNS.
    select p.brick_id, count(distinct p.customer_id) as customers,
      count(distinct p.customer_id) filter (where c.line_code = 'cns') as cns_customers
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
      and upper(btrim(r.distributor_code)) in ('PS', 'PS-T', 'IS', 'IS-S', 'IS-L', 'RM', 'RM-T', 'SF', 'SF-T', 'EG', 'EG-HOS', 'EG-BR', 'EP', 'EP-BK', 'MC', 'EZB')
      and r.client_code is not null
    group by 1, 2
  ),
  sheet as (
    select case
        when m.distributor_code in ('PS', 'PS-T') then 'pharma_overseas'
        when m.distributor_code in ('IS', 'IS-S', 'IS-L') then 'ibn_sina'
        when m.distributor_code in ('RM', 'RM-T') then 'ramco'
        when m.distributor_code in ('SF', 'SF-T') then 'sofico'
        when m.distributor_code in ('EG', 'EG-HOS', 'EG-BR') then 'egd'
        when m.distributor_code in ('EP', 'EP-BK') then 'epda'
        when m.distributor_code in ('MC') then 'mec'
        when m.distributor_code in ('EZB') then 'el_ezaby'
      end as book,
      m.*
    from public.source_of_sales_customer_map m
    where m.active
      and m.distributor_code in ('PS', 'PS-T', 'IS', 'IS-S', 'IS-L', 'RM', 'RM-T', 'SF', 'SF-T', 'EG', 'EG-HOS', 'EG-BR', 'EP', 'EP-BK', 'MC', 'EZB')
  ),
  shops as (
    select distinct on (s.book, s.code_key) s.*
    from (
      select m.book,
        lower(ltrim(btrim(m.customer_code), '0')) as code_key,
        m.distributor_code, btrim(m.customer_code) as customer_code,
        btrim(m.customer_name) as customer_name, btrim(m.address) as address, m.brick_id,
        coalesce(u.times, 0) as times,
        -- Another distributor's shop is offered to CNS alone, so it is ranked by the CNS customers of its brick.
        case when m.book in ('pharma_overseas', 'ibn_sina') then coalesce(k.customers, 0) else coalesce(k.cns_customers, 0) end as customers
      from sheet m
      left join bricks k on k.brick_id = m.brick_id
      left join buyers u on u.dist = m.distributor_code and u.key = lower(ltrim(btrim(m.customer_code), '0'))
      where char_length(btrim(coalesce(m.address, ''))) >= 8
        and btrim(coalesce(m.customer_name, '')) <> ''
        -- 🔴 Another distributor's shop only where a CNS customer has a clinic (owner, 18 Dec 2026: "CNS only"), and only
        -- for a caller that can place one: the code before this change settled every such shop "not one shop".
        and (m.book in ('pharma_overseas', 'ibn_sina') or (p_other_books and coalesce(k.cns_customers, 0) > 0))
    ) s
    where s.code_key <> ''
    -- IS before IS-S and IS-L, PS before PS-T, RM before RM-T: one list of customers behind each company's books.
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

comment on function public.phx_distributor_shops_to_search(text[], integer, boolean) is
  'The sheet pharmacies with an address that Google''s free id-only search has not been asked about, the most useful first: Ibn Sina and Pharma Overseas everywhere, and with p_other_books every other distributor (but El Qema and EPDA-Pharmacies) only where a CNS customer has a clinic.';

revoke execute on function public.phx_distributor_shops_to_search(text[], integer, boolean) from public, anon, authenticated;
grant execute on function public.phx_distributor_shops_to_search(text[], integer, boolean) to service_role;
