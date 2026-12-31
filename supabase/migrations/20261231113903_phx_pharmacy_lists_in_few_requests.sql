-- phx_pharmacy_lists_in_few_requests: the pharmacy lists' month in one request, and the account links by the register's index.
--
-- WHY (owner, 31 Dec 2026, "Fix the bricks answer"). A Medical Rep asked Fino which bricks have no sales and waited 7.3 s.
-- That answer, the Source of Sales lists and their sheet share one loader, and it paid for two things:
--   1. Four published months, each read a distributor file at a time: 75 requests, 56 of them empty, because most files
--      carry nothing of one line. Customer Count was cured of the same thing on 25 Dec (phx_closing_counting_rows).
--   2. phx_pharmacy_record_codes, 0.9 s on average and 2.2 s at worst: every call cleaned all 43,445 codes of the pharmacy
--      register again, though the register keeps each one cleaned and indexed.
--
-- WHAT CHANGES
--   phx_closing_pharmacy_rows(batches, line pattern): NEW. phx_closing_counting_rows' own rows and columns, in the same
--     order, and the customer's address last. The columns are PHARMACY_ROW_SELECT's in
--     src/lib/sales/monthly-closing-details.ts: change one, change both.
--   phx_pharmacy_record_codes(pairs): the register's part reads only the pharmacies asked about, through code_key's index.
--     The direct-order, marketing and CRM records, a few thousand rows, are gathered exactly as before.
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE. The caller names the validated batches, tests each row's line itself and
-- applies the viewer's reach, as it did on the rows it paged through. The links were compared on production, old body
-- against new, for each line's accounts in one month and in four (1,427 to 25,134 accounts): the same answer each time,
-- in a third to a half of the time. Stored code_key equals the cleaned customer_code in all 43,445 rows.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as before. Until the new one is applied the
-- app pages through the files (PGRST202); any other failure throws, never a short month.
--
-- ROLLBACK: drop function if exists public.phx_closing_pharmacy_rows(uuid[], text); then run the body of
--   phx_pharmacy_record_codes from 20261224170757_pharmacy_register_corrections.sql.
--
-- Nothing here touches an existing row.

begin;

set local lock_timeout = '5s';

create or replace function public.phx_closing_pharmacy_rows(p_batch_ids uuid[], p_line_pattern text)
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    json_agg(
      json_build_array(
        r.id, r.row_number, r.distributor_code, r.invoice_period, r.official_line, r.region_code, r.area_code, r.brick_id,
        r.client_code, r.product_code, r.qty, r.discount, r.value, r.is_direct,
        r.client_name, r.area_name, r.region_name, r.product_name, r.client_address
      )
      order by r.id
    ),
    '[]'::json
  )
  from public.source_of_sales_import_rows r
  where r.batch_id = any (p_batch_ids)
    and (p_line_pattern is null or r.official_line ilike p_line_pattern);
$$;

comment on function public.phx_closing_pharmacy_rows(uuid[], text) is
  'One closing month''s sales rows of one line, with what the pharmacy lists read. '
  'See supabase/migrations/20261231113903_phx_pharmacy_lists_in_few_requests.sql.';

revoke execute on function public.phx_closing_pharmacy_rows(uuid[], text) from public, anon, authenticated;
grant execute on function public.phx_closing_pharmacy_rows(uuid[], text) to service_role;

create or replace function public.phx_pharmacy_record_codes(p_pairs text[])
returns jsonb
language sql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $$
  with asked as materialized (
    -- "DIST|code"; a code is matched without its spaces, case and leading zeros, as pharmacyCodeKey files it.
    select distinct upper(btrim(split_part(x, '|', 1))) as distributor_code,
           regexp_replace(lower(regexp_replace(split_part(x, '|', 2), '\s+', '', 'g')), '^0+(?=.)', '') as code_key
    from unnest(coalesce(p_pairs, array[]::text[])) as x
    where split_part(x, '|', 1) <> '' and split_part(x, '|', 2) ~ '[1-9]'
  ),
  -- A venue merged into another belongs to the survivor, however long the chain (bounded).
  venue_root as materialized (
    with recursive chain(id, root, depth) as (
      select p.id, p.id, 0 from public.direct_order_pharmacies p where p.merged_into_pharmacy_id is null
      union all
      select p.id, c.root, c.depth + 1
      from public.direct_order_pharmacies p
      join chain c on p.merged_into_pharmacy_id = c.id
      where c.depth < 5
    )
    select id, root from chain
  ),
  venues as materialized (
    select v.id, v.pharmacy_name, v.pharmacy_address
    from public.direct_order_pharmacies v
    where v.merged_into_pharmacy_id is null
      and v.verification_status = 'verified'
      and v.venue_type = 'pharmacy'
  ),
  records as materialized (
    select 'venue' as kind, v.id::text as group_id, c.distributor_code, c.customer_code, c.mapped_brick_id as brick_id,
           v.pharmacy_name as shop_name, v.pharmacy_address as address
    from venues v
    join venue_root r on r.root = v.id
    join public.direct_order_pharmacy_distributor_codes c on c.pharmacy_id = r.id
    union all
    select 'venue', v.id::text, 'DIRECTREQ', p.phoenix_pharmacy_code, null, v.pharmacy_name, v.pharmacy_address
    from venues v
    join venue_root r on r.root = v.id
    join public.direct_order_pharmacies p on p.id = r.id
    union all
    select 'marketing', c.pharmacy_id::text, c.mapped_distributor_code, c.mapped_customer_code, c.mapped_brick_id,
           p.display_name, p.captured_address
    from public.marketing_pharmacy_distributor_codes c
    join public.marketing_pharmacies p on p.id = c.pharmacy_id
    where c.active and c.mapped_distributor_code is not null and c.mapped_customer_code is not null
      and p.venue_type = 'pharmacy'
    union all
    -- As the distributor's own sheet writes the shop, so the place each one names can be compared.
    select 'crm', l.crm_customer_id::text, l.distributor_code, l.customer_code, m.brick_id, l.distributor_customer_name, m.address
    from public.phoenix_crm_pharmacy_distributor_links l
    left join public.source_of_sales_customer_map m
      on m.distributor_code = l.distributor_code and m.customer_code = l.customer_code and m.active
    where l.active
  ),
  -- The company whose list a distributor code is on: Ibn Sina's channels, and a tender or branch copy, number once.
  people_keys as materialized (
    select r.kind, r.group_id, upper(btrim(r.distributor_code)) as dist, r.customer_code, r.brick_id, r.shop_name, r.address,
           case upper(btrim(r.distributor_code))
             when 'IS-S' then 'IS' when 'IS-L' then 'IS' when 'IS-T' then 'IS' when 'PS-T' then 'PS' when 'RM-T' then 'RM'
             when 'SF-T' then 'SF' when 'EG-HOS' then 'EG' when 'EG-BR' then 'EG' when 'EP-BK' then 'EP'
             else upper(btrim(r.distributor_code)) end as company,
           regexp_replace(lower(regexp_replace(r.customer_code, '\s+', '', 'g')), '^0+(?=.)', '') as code_key
    from records r
  ),
  asked_companies as materialized (
    select distinct
           case a.distributor_code
             when 'IS-S' then 'IS' when 'IS-L' then 'IS' when 'IS-T' then 'IS' when 'PS-T' then 'PS' when 'RM-T' then 'RM'
             when 'SF-T' then 'SF' when 'EG-HOS' then 'EG' when 'EG-BR' then 'EG' when 'EP-BK' then 'EP'
             else a.distributor_code end as company,
           a.code_key
    from asked a
  ),
  -- The register keeps each code already cleaned the same way, and indexed: only the pharmacies asked about are read,
  -- never all of its 43,000 codes, which took most of this function's time.
  register_wanted as materialized (
    select distinct c.pharmacy_id
    from asked_companies a
    join public.pharmacy_register_codes c on c.code_key = a.code_key
    where a.company = case upper(btrim(c.distributor_code))
             when 'IS-S' then 'IS' when 'IS-L' then 'IS' when 'IS-T' then 'IS' when 'PS-T' then 'PS' when 'RM-T' then 'RM'
             when 'SF-T' then 'SF' when 'EG-HOS' then 'EG' when 'EG-BR' then 'EG' when 'EP-BK' then 'EP'
             else upper(btrim(c.distributor_code)) end
  ),
  record_keys as materialized (
    select kind, group_id, dist, customer_code, brick_id, shop_name, address, company, code_key from people_keys
    union all
    select 'register', c.pharmacy_id::text, upper(btrim(c.distributor_code)), c.customer_code, c.brick_id, c.sheet_name, c.sheet_address,
           case upper(btrim(c.distributor_code))
             when 'IS-S' then 'IS' when 'IS-L' then 'IS' when 'IS-T' then 'IS' when 'PS-T' then 'PS' when 'RM-T' then 'RM'
             when 'SF-T' then 'SF' when 'EG-HOS' then 'EG' when 'EG-BR' then 'EG' when 'EP-BK' then 'EP'
             else upper(btrim(c.distributor_code)) end,
           c.code_key
    from register_wanted w
    join public.pharmacy_register_codes c on c.pharmacy_id = w.pharmacy_id
  ),
  wanted as materialized (
    select distinct k.kind, k.group_id from record_keys k join asked_companies a on a.company = k.company and a.code_key = k.code_key
  ),
  told as (
    select k.kind, k.group_id, k.dist, k.customer_code, k.brick_id, k.shop_name, k.address,
           min(k.company || '|' || k.code_key) over (partition by k.kind, k.group_id) as first_code,
           max(k.company || '|' || k.code_key) over (partition by k.kind, k.group_id) as last_code
    from record_keys k
    join wanted w on w.kind = k.kind and w.group_id = k.group_id
    where k.dist <> 'QM'
  )
  -- A group of one company's one code, on however many channels, says nothing new.
  select coalesce(jsonb_agg(jsonb_build_array(t.kind, t.group_id, t.dist, t.customer_code, t.brick_id, t.shop_name, t.address, b.brick_name)
           order by t.kind, t.group_id, t.dist, t.customer_code), '[]'::jsonb)
  from told t
  left join public.source_of_sales_bricks b on b.brick_id = t.brick_id
  where t.first_code is distinct from t.last_code;
$$;

revoke execute on function public.phx_pharmacy_record_codes(text[]) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_record_codes(text[]) to service_role;

notify pgrst, 'reload schema';

commit;
