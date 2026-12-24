-- phx_same_shop_codes
--
-- WHAT THIS CHANGES (Potential vs sales, owner 2026-12-24):
--   1. phx_shop_name_key(text): the name of a shop as one key, whoever's sheet it is written on.
--   2. One index on source_of_sales_customer_map, by brick and that key.
--   3. phx_same_shop_codes(pairs): for the distributor codes of the linked pharmacies, every GROUP of codes Phoenix holds
--      as one shop.
--
-- WHY:
--   His words: "the pharmacies calculate the sales for this pharmacy from all distributors, not just Ibn Sina or POS …
--   even if direct order to this pharmacy to be calculated". A linked pharmacy carries the one or two codes it was
--   linked by, so what it bought from Ramco, EGD, Sofico, EPDA, El Ezaby or by direct order was missing.
--
--   A group is codes held together by one record:
--     venue      a verified direct-order pharmacy: its distributor codes, its Sato code and those of venues merged into it
--     marketing  a marketing pharmacy's distributor codes
--     crm        a Phoenix CRM pharmacy's distributor links
--     place      sheet shops standing at one Google place
--     name       customer-map rows, and verified direct-order pharmacies, of one name in one brick
--   This function only GATHERS. Which group is one shop, and what a linked pharmacy may take from it, is decided in
--   src/lib/phoenix-crm/same-shop-rules.ts, where the rules are tested.
--
--   phx_shop_name_key is src/lib/phoenix-crm/same-shop-rules.ts `shopNameKey`, step for step: the distributors write the
--   place after the name ("الايمان - منشأة القناطر", "شيرين جابر / اكتوبر"), so the key is the first part of the name that
--   says anything, folded by phoenix_crm_fold_name, without "ال", "عبد" joined to its name, and without the words every
--   pharmacy's name carries.
--
--   El Qema (QM) is masked from every sales read and is never returned.
--
-- SECURITY DEFINER (search_path public), executable by service_role only, like phx_closing_customer_products_for_pairs.
-- The answer is one jsonb value, so no row cap can cut it.
--
-- ROLLBACK:
--   drop function if exists public.phx_same_shop_codes(text[]);
--   drop index if exists public.sos_customer_map_shop_key_idx;
--   drop function if exists public.phx_shop_name_key(text);
--
-- Nothing here is destructive or bulk: two functions and one index; no row is touched.

begin;

set local lock_timeout = '10s';

create or replace function public.phx_shop_name_key(p_name text)
returns text
language plpgsql
immutable
parallel safe
set search_path to 'public'
as $$
declare
  v_part text;
  v_key text;
begin
  -- The parts of the name in order, then the whole of it; the first that says anything names the shop.
  foreach v_part in array regexp_split_to_array(coalesce(p_name, ''), '[-–—_/\\(ـ]') || array[coalesce(p_name, '')] loop
    -- phoenix_crm_fold_name's own steps, in its order: NFKC and lower case, the letter folds, the marks, everything that
    -- is not a letter or a number as a space, the titles out. Written out here because it is called for every row of a
    -- brick, and unnesting each name into words cost half a millisecond a name.
    v_key := translate(lower(normalize(v_part, NFKC)), 'أإآٱىة', 'اااايه');
    v_key := regexp_replace(v_key, '[ًٌٍَُِّْٰـ]', '', 'g');
    v_key := ' ' || btrim(regexp_replace(v_key, '[^[:alnum:]]+', ' ', 'g')) || ' ';
    v_key := regexp_replace(v_key, ' (?:د|دكتور|دكتوره|الدكتور|الدكتوره|دكتره|dr|drs|doctor|prof|professor|mr|mrs|ms)(?= )', '', 'g');
    -- "عبد" joined to its name, then the article off every word long enough to carry one.
    v_key := regexp_replace(v_key, ' عبد (?=[^ ])', ' عبد', 'g');
    v_key := regexp_replace(v_key, ' عبدال(?=[^ ]{2})', ' عبد', 'g');
    v_key := regexp_replace(v_key, ' ال(?=[^ ]{2})', ' ', 'g');
    v_key := regexp_replace(v_key, ' (?:صيدليه|صيدليات|اجزخانه|ص|ل|ه|pharmacy|pharmacies|pharma|ph|phcy)(?= )', '', 'g');
    v_key := replace(v_key, ' ', '');
    if length(v_key) >= 3 then
      return v_key;
    end if;
  end loop;
  return '';
end;
$$;

comment on function public.phx_shop_name_key(text) is
  'A shop''s name as one key: the first part of the name that says anything, folded, without the article and the words '
  'every pharmacy carries. Empty for a name under three letters, which is never a key. The same steps as shopNameKey in '
  'src/lib/phoenix-crm/same-shop-rules.ts.';

revoke execute on function public.phx_shop_name_key(text) from public, anon, authenticated;
grant execute on function public.phx_shop_name_key(text) to service_role;

create index if not exists sos_customer_map_shop_key_idx
  on public.source_of_sales_customer_map (brick_id, public.phx_shop_name_key(customer_name))
  where active;

create or replace function public.phx_same_shop_codes(p_pairs text[])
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
    select v.id, v.phoenix_pharmacy_code, v.pharmacy_name, v.pharmacy_address, v.brick_id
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
    union all
    select 'place', l.google_place_id, l.distributor_code, l.customer_code, l.brick_id, l.sheet_name, l.sheet_address
    from public.distributor_shop_locations l
    where l.verdict = 'located' and l.google_place_id is not null
  ),
  record_keys as materialized (
    select r.*, upper(btrim(r.distributor_code)) as dist,
           regexp_replace(lower(regexp_replace(r.customer_code, '\s+', '', 'g')), '^0+(?=.)', '') as code_key
    from records r
  ),
  -- The customer-map row of each asked code. The three forms a sheet writes a code in, so the unique index answers.
  anchors as materialized (
    select distinct m.brick_id, public.phx_shop_name_key(m.customer_name) as name_key
    from asked a
    join public.source_of_sales_customer_map m
      on m.distributor_code = a.distributor_code
     and m.customer_code = any (array[a.code_key, upper(a.code_key), lpad(a.code_key, 10, '0')])
     and m.active
    where m.brick_id is not null
  ),
  names as (
    select 'name' as kind, a.brick_id || '|' || a.name_key as group_id, m.distributor_code, m.customer_code, m.brick_id,
           m.customer_name as shop_name, m.address
    from anchors a
    join public.source_of_sales_customer_map m
      on m.brick_id = a.brick_id and public.phx_shop_name_key(m.customer_name) = a.name_key and m.active
    where a.name_key <> ''
    union all
    select 'name', a.brick_id || '|' || a.name_key, 'DIRECTREQ', v.phoenix_pharmacy_code, v.brick_id, v.pharmacy_name, v.pharmacy_address
    from venues v
    join anchors a on a.brick_id = v.brick_id and a.name_key = public.phx_shop_name_key(v.pharmacy_name)
    where a.name_key <> ''
  ),
  gathered as (
    select k.kind, k.group_id, k.dist as distributor_code, k.customer_code, k.brick_id, k.shop_name, k.address
    from record_keys k
    where (k.kind, k.group_id) in (
      select h.kind, h.group_id from record_keys h join asked a on a.distributor_code = h.dist and a.code_key = h.code_key
    )
    union all
    select n.kind, n.group_id, upper(btrim(n.distributor_code)), n.customer_code, n.brick_id, n.shop_name, n.address
    from names n
  ),
  told as (
    select g.*, count(*) over (partition by g.kind, g.group_id) as members,
           min(ltrim(g.customer_code, '0')) over (partition by g.kind, g.group_id) as first_code,
           max(ltrim(g.customer_code, '0')) over (partition by g.kind, g.group_id) as last_code
    from gathered g
    where g.distributor_code <> 'QM'
  )
  -- A group of one code, on however many channels, says nothing new.
  select coalesce(jsonb_agg(jsonb_build_array(
           t.kind, t.group_id, t.distributor_code, t.customer_code, t.brick_id, t.shop_name, t.address, b.brick_name
         ) order by t.kind, t.group_id, t.distributor_code, t.customer_code), '[]'::jsonb)
  from told t
  left join public.source_of_sales_bricks b on b.brick_id = t.brick_id
  where t.members > 1 and t.first_code is distinct from t.last_code;
$$;

comment on function public.phx_same_shop_codes(text[]) is
  'Potential vs sales: for the distributor codes in p_pairs ("DIST|code"), every group of codes Phoenix holds as one shop, '
  'as [kind, group, distributor_code, customer_code, brick_id, shop_name, address, brick_name] rows in one jsonb array. '
  'It gathers only; src/lib/phoenix-crm/same-shop-rules.ts decides.';

revoke execute on function public.phx_same_shop_codes(text[]) from public, anon, authenticated;
grant execute on function public.phx_same_shop_codes(text[]) to service_role;

notify pgrst, 'reload schema';

commit;
