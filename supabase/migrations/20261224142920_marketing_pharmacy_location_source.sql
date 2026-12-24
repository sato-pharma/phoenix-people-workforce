-- WHAT  1. marketing_pharmacies.location_source: where a location nobody captured for the pharmacy was copied from.
--          Null means it was captured or pinned for this pharmacy.
--       2. phx_search_area_pharmacies looks for a name in the region the SHEETS file the doctor's area under.
-- WHY   Owner, 24 Dec 2026: a pharmacy with its location and its code on file "is validated, no need to validate it
--       again". Marketing takes that location from other parts of Phoenix, a shop's Google point included. A copy must
--       be told from a visit: Direct Orders never reads one as somebody's visit, and a Google point is renewed or
--       removed within its 30 days, while a pin a person put on the same spot is never moved. Until now the two were
--       told apart by their coordinates, which a person's own pin can share.
--       The search: Delta (3) and the two halves of Upper Egypt exist in the organogram alone, so a name there found
--       nothing on the sheets.
-- DATA  Marks the pharmacies already standing on a sheet-address pin: 7 on production. No location changes.
-- ROLLBACK  alter table public.marketing_pharmacies drop column location_source; and run
--       20261224135315_search_area_pharmacies.sql again.

alter table public.marketing_pharmacies
  add column if not exists location_source text;

alter table public.marketing_pharmacies
  drop constraint if exists marketing_pharmacies_location_source_check;

alter table public.marketing_pharmacies
  add constraint marketing_pharmacies_location_source_check check (
    location_source is null
    or location_source in ('direct_orders', 'phoenix_crm', 'marketing', 'customer_potential', 'distributor_address', 'shop_point')
  );

comment on column public.marketing_pharmacies.location_source is
  'Where a location nobody captured for this pharmacy was copied from: direct_orders, phoenix_crm or marketing (a person stood there), customer_potential (read by Marketing alone), distributor_address (the pin of its sheet address) or shop_point (Google''s point of the distributor''s shop, renewed or removed within 30 days). Null: captured or pinned for this pharmacy. Kept when a copied point is removed, so the pharmacy is placed again.';

update public.marketing_pharmacies p
set location_source = 'distributor_address'
where p.location_source is null
  and p.captured_at is null
  and p.captured_latitude is not null
  and p.evidence_status <> 'complete'
  and exists (
    select 1 from public.distributor_address_pins d
    where d.latitude = p.captured_latitude and d.longitude = p.captured_longitude
  );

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
      ) as patterns,
      -- The sheets keep the region an area had: Delta (3) and the two halves of Upper Egypt are the organogram's alone.
      (select array_agg(distinct b.region_code) from public.source_of_sales_bricks b where b.area_code = p_area_code) as regions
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
      and ((p.regions is null and p_region_code is null) or m.region_code = p_region_code or m.region_code = any (p.regions))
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
