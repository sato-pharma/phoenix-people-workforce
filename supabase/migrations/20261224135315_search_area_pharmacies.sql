-- WHAT  phx_search_area_pharmacies: the pharmacies of the distributors' customer sheets by name or code, the
--       doctor's own area first. Read by Customer Validation's search box in Marketing Requests.
-- WHY   Owner, 24 Dec 2026: "make him able to search by name or code of the pharmacy".
--       phx_search_direct_order_customers ranks the whole country and cuts at 100, so a common name (more than 100
--       pharmacies are called الشفاء) could leave out the one beside the doctor. Here the area decides the order
--       BEFORE the cut. A name is looked for in the doctor's region; a code everywhere, because a code names one shop.
--       The name is matched as in that function: every typed word anywhere in the name, in any order, with
--       صيدلية / دكتور and a leading ال left out. A code matches with or without its leading zeros.
-- ROLLBACK  drop function public.phx_search_area_pharmacies(text, text, text, text[], integer);

create or replace function public.phx_search_area_pharmacies(
  p_query text,
  p_area_code text,
  p_region_code text,
  p_distributor_codes text[],
  p_limit integer default 60
)
returns table (
  distributor_code text,
  customer_code text,
  customer_name text,
  address text,
  brick_id text,
  area_code text
)
language sql
stable
set search_path to ''
as $function$
  with probe as materialized (
    select
      btrim(coalesce(p_query, '')) as raw,
      regexp_replace(btrim(coalesce(p_query, '')), '^0+(?=.)', '') as bare,
      (
        select array_agg('%' || t.word || '%' order by char_length(t.word) desc, t.word)
        from (
          select case when n.w like U&'\0627\0644%' and char_length(n.w) >= 4 then substr(n.w, 3) else n.w end as word
          from regexp_split_to_table(btrim(coalesce(p_query, '')), U&'[[:space:][:punct:]\060C\061B]+') as piece
          cross join lateral (select public.phx_normalize_arabic(piece) as w) n
        ) t
        where t.word is not null
          and t.word <> all (array['صيدليه', 'الصيدليه', 'صيدليات', 'ص', 'د', 'دكتور', 'دكتوره', 'pharmacy', 'dr'])
      ) as patterns
  ),
  hits as (
    select m.id, m.distributor_code, m.customer_code, m.customer_name, m.address, m.brick_id, m.area_code,
           ltrim(m.customer_code, '0') = p.bare as exact_code
    from public.source_of_sales_customer_map m, probe p
    where m.active
      and p.bare ~ '^[0-9A-Za-z-]{3,30}$'
      and p.bare ~ '[0-9]'
      and m.customer_code ilike '%' || p.bare || '%'
      and m.distributor_code = any (p_distributor_codes)

    union all

    select m.id, m.distributor_code, m.customer_code, m.customer_name, m.address, m.brick_id, m.area_code,
           false as exact_code
    from public.source_of_sales_customer_map m, probe p
    where m.active
      and char_length(p.raw) >= 2
      and p.patterns is not null
      and public.phx_normalize_arabic(m.customer_name) ilike p.patterns[1]
      and (cardinality(p.patterns) = 1 or public.phx_normalize_arabic(m.customer_name) ilike all (p.patterns))
      and m.distributor_code = any (p_distributor_codes)
      and (p_region_code is null or m.region_code = p_region_code)
  )
  select h.distributor_code, h.customer_code, h.customer_name, h.address, h.brick_id, h.area_code
  from (select distinct on (id) * from hits order by id, exact_code desc) h
  order by
    h.exact_code desc,
    (h.area_code = p_area_code) desc nulls last,
    (h.customer_name is not null) desc,
    char_length(h.customer_name) asc nulls last,
    h.customer_name asc nulls last,
    h.customer_code asc
  limit least(greatest(coalesce(p_limit, 60), 1), 200);
$function$;

revoke execute on function public.phx_search_area_pharmacies(text, text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.phx_search_area_pharmacies(text, text, text, text[], integer) to service_role;
