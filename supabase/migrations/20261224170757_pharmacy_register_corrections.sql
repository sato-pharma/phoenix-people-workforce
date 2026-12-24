-- pharmacy_register_corrections
--
-- WHAT THIS CHANGES (the pharmacy register, owner 2026-12-24, before its first release):
--   1. phx_pharmacy_register_separate(company, code, actor): the Super Admin takes a code off a pharmacy it does not
--      belong to. No later run ties it to that pharmacy again.
--   2. phx_pharmacy_register_answer refuses "one pharmacy" when the two sides hold different codes of one distributor, or
--      hold two codes he already said are two pharmacies.
--   3. One lock in all three writers, so a nightly run and an answer never write over each other. A new pharmacy is saved
--      with all its codes or not at all, and a code added to a merged pharmacy goes to the one that took it over.
--   4. phx_pharmacy_record_codes no longer gathers shops by their place on the map.
--
-- WHY:
--   A tie made by mistake could not be taken back. And a sheet shop is placed on the map by searching its name, so two
--   shops of one name stand on one point: 208 places hold two codes of one distributor.
--
-- ROLLBACK:
--   drop function if exists public.phx_pharmacy_register_separate(text, text, text);
--   then run the bodies of phx_pharmacy_register_save, phx_pharmacy_register_answer and phx_pharmacy_record_codes from
--   20261224163547_pharmacy_register.sql.
--
-- Nothing here touches an existing row.

begin;

set local lock_timeout = '10s';

-- p_create:  [{satoCode|null, name, brickId, codes: [code]}]     p_add: [{pharmacyId, codes: [code]}]
-- p_refresh: [{pharmacyId, name, brickId}]
-- A code already on a pharmacy stays there: only its sheet name, address and brick are brought up to date.
create or replace function public.phx_pharmacy_register_save(p_create jsonb, p_add jsonb, p_refresh jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $$
declare
  v_item jsonb;
  v_id uuid;
  v_code text;
  v_created integer := 0;
  v_linked integer := 0;
  v_rows integer;
  v_touched uuid[] := array[]::uuid[];
  v_codes jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('pharmacy_register'));
  for v_item in select value from jsonb_array_elements(coalesce(p_create, '[]'::jsonb)) loop
    v_code := nullif(v_item->>'satoCode', '');
    if v_code is null then
      v_code := 'SATO-' || lpad(nextval('public.pharmacy_register_sato_code_seq')::text, 6, '0');
    end if;
    insert into public.pharmacy_register (sato_code, pharmacy_name, brick_id)
    values (v_code, v_item->>'name', v_item->>'brickId')
    returning id into v_id;
    v_created := v_created + 1;
    v_touched := v_touched || v_id;
    v_codes := v_codes || jsonb_build_array(jsonb_build_object('pharmacyId', v_id, 'codes', v_item->'codes'));
  end loop;
  v_codes := v_codes || coalesce(p_add, '[]'::jsonb);

  insert into public.pharmacy_register_codes as held
    (pharmacy_id, company, code_key, distributor_code, customer_code, brick_id, sheet_name, sheet_address, tied_by, likelihood)
  select coalesce(own.merged_into_pharmacy_id, own.id), c->>'company', c->>'codeKey', c->>'distributorCode', c->>'customerCode', c->>'brickId',
         c->>'name', c->>'address', c->>'reason', (c->>'likelihood')::numeric
  from jsonb_array_elements(v_codes) p
  join public.pharmacy_register own on own.id = (p.value->>'pharmacyId')::uuid
  cross join jsonb_array_elements(p.value->'codes') c
  on conflict (company, code_key) do update
    set sheet_name = excluded.sheet_name, sheet_address = excluded.sheet_address, brick_id = excluded.brick_id
    where (held.sheet_name, held.sheet_address, held.brick_id) is distinct from (excluded.sheet_name, excluded.sheet_address, excluded.brick_id);
  get diagnostics v_linked = row_count;

  -- A code of a new pharmacy that somebody filed since the lists were read: refuse the whole part, or one pharmacy would
  -- stand under two Sato codes. The next run reads the register again.
  if (select count(*) from public.pharmacy_register_codes c where c.pharmacy_id = any (v_touched))
     <> (select coalesce(sum(jsonb_array_length(value->'codes')), 0) from jsonb_array_elements(coalesce(p_create, '[]'::jsonb))) then
    raise exception 'pharmacy_register_changed_meanwhile';
  end if;

  update public.pharmacy_register p
     set pharmacy_name = r.name, brick_id = r.brick, updated_at = now()
    from (select (value->>'pharmacyId')::uuid as id, value->>'name' as name, value->>'brickId' as brick from jsonb_array_elements(coalesce(p_refresh, '[]'::jsonb))) r
   where p.id = r.id and p.merged_into_pharmacy_id is null and (p.pharmacy_name, p.brick_id) is distinct from (r.name, r.brick);
  get diagnostics v_rows = row_count;

  select v_touched || coalesce(array_agg(coalesce(own.merged_into_pharmacy_id, own.id)), array[]::uuid[]) into v_touched
  from jsonb_array_elements(coalesce(p_add, '[]'::jsonb)) a
  join public.pharmacy_register own on own.id = (a.value->>'pharmacyId')::uuid;
  perform public.phx_pharmacy_register_recount(v_touched);
  return jsonb_build_object('created', v_created, 'codes', v_linked, 'refreshed', v_rows);
end;
$$;
revoke execute on function public.phx_pharmacy_register_save(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_save(jsonb, jsonb, jsonb) to service_role;

-- The Super Admin's answer. "One pharmacy" ties the two at once; two registered pharmacies become the older one.
create or replace function public.phx_pharmacy_register_answer(p_question bigint, p_same boolean, p_actor_hr_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  v_q public.pharmacy_register_questions%rowtype;
  v_left public.pharmacy_register%rowtype;
  v_right public.pharmacy_register%rowtype;
  v_left_codes text[];
  v_right_codes text[];
  v_keep uuid;
  v_drop uuid;
  v_side jsonb;
  v_sato text;
begin
  if coalesce(btrim(p_actor_hr_id), '') = '' then
    raise exception 'pharmacy_register_answer_needs_a_person';
  end if;
  perform pg_advisory_xact_lock(hashtext('pharmacy_register'));
  select * into v_q from public.pharmacy_register_questions where id = p_question for update;
  if not found then
    raise exception 'pharmacy_register_question_not_found';
  end if;
  if v_q.answer is not null then
    raise exception 'pharmacy_register_question_already_answered';
  end if;
  update public.pharmacy_register_questions
     set answer = case when p_same then 'same' else 'different' end, answered_at = now(), answered_by_hr_id = p_actor_hr_id
   where id = p_question;
  if not p_same then
    return jsonb_build_object('answer', 'different');
  end if;

  select p.* into v_left from public.pharmacy_register_codes c join public.pharmacy_register p on p.id = c.pharmacy_id
   where c.company = v_q.left_shop->>'company' and c.code_key = v_q.left_shop->>'codeKey';
  select p.* into v_right from public.pharmacy_register_codes c join public.pharmacy_register p on p.id = c.pharmacy_id
   where c.company = v_q.right_shop->>'company' and c.code_key = v_q.right_shop->>'codeKey';

  if v_left.id is distinct from v_right.id or v_left.id is null then
    v_left_codes := array[(v_q.left_shop->>'company') || '|' || (v_q.left_shop->>'codeKey')]
      || coalesce((select array_agg(c.company || '|' || c.code_key) from public.pharmacy_register_codes c where c.pharmacy_id = v_left.id), array[]::text[]);
    v_right_codes := array[(v_q.right_shop->>'company') || '|' || (v_q.right_shop->>'codeKey')]
      || coalesce((select array_agg(c.company || '|' || c.code_key) from public.pharmacy_register_codes c where c.pharmacy_id = v_right.id), array[]::text[]);
    if exists (select 1 from unnest(v_left_codes) l join unnest(v_right_codes) r on split_part(l, '|', 1) = split_part(r, '|', 1)) then
      raise exception 'pharmacy_register_two_codes_of_one_distributor';
    end if;
    if exists (
      select 1 from public.pharmacy_register_questions q
      cross join lateral (select (q.left_shop->>'company') || '|' || (q.left_shop->>'codeKey') as one, (q.right_shop->>'company') || '|' || (q.right_shop->>'codeKey') as two) k
      where q.answer = 'different'
        and ((k.one = any (v_left_codes) and k.two = any (v_right_codes)) or (k.two = any (v_left_codes) and k.one = any (v_right_codes)))
    ) then
      raise exception 'pharmacy_register_said_to_be_two';
    end if;
  end if;

  if v_left.id is null and v_right.id is null then
    v_sato := (select upper(side->>'customerCode') from unnest(array[v_q.left_shop, v_q.right_shop]) side where side->>'company' = 'DIRECTREQ' limit 1);
    insert into public.pharmacy_register (sato_code, pharmacy_name, brick_id)
    values (coalesce(v_sato, 'SATO-' || lpad(nextval('public.pharmacy_register_sato_code_seq')::text, 6, '0')), coalesce(v_q.left_shop->>'title', v_q.left_shop->>'name'), v_q.left_shop->>'brickId')
    returning id into v_keep;
  elsif v_left.id is null or v_right.id is null or v_left.id = v_right.id then
    v_keep := coalesce(v_left.id, v_right.id);
  else
    if (v_left.created_at, v_left.sato_code) <= (v_right.created_at, v_right.sato_code) then
      v_keep := v_left.id; v_drop := v_right.id;
    else
      v_keep := v_right.id; v_drop := v_left.id;
    end if;
    update public.pharmacy_register_codes set pharmacy_id = v_keep where pharmacy_id = v_drop;
    update public.pharmacy_register set merged_into_pharmacy_id = v_keep, distributor_count = 0, code_count = 0, brick_count = 0, updated_at = now()
     where id = v_drop;
    update public.pharmacy_register set merged_into_pharmacy_id = v_keep, updated_at = now() where merged_into_pharmacy_id = v_drop;
  end if;

  foreach v_side in array array[v_q.left_shop, v_q.right_shop] loop
    insert into public.pharmacy_register_codes
      (pharmacy_id, company, code_key, distributor_code, customer_code, brick_id, sheet_name, sheet_address, tied_by, likelihood, linked_by_hr_id)
    values (v_keep, v_side->>'company', v_side->>'codeKey', v_side->>'distributorCode', v_side->>'customerCode', v_side->>'brickId',
            v_side->>'name', v_side->>'address', 'confirmed by a person', 1, p_actor_hr_id)
    on conflict (company, code_key) do nothing;
  end loop;
  perform public.phx_pharmacy_register_recount(array[v_keep]);
  return (select jsonb_build_object('answer', 'same', 'pharmacyId', p.id, 'satoCode', p.sato_code, 'codes', p.code_count) from public.pharmacy_register p where p.id = v_keep);
end;
$$;
revoke execute on function public.phx_pharmacy_register_answer(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_answer(bigint, boolean, text) to service_role;

-- Takes one distributor's code off a pharmacy. What he says is kept as an answer against every other code of that
-- pharmacy, so no run joins them again. The pharmacy keeps its Sato code; the code is free to join the right one.
create or replace function public.phx_pharmacy_register_separate(p_company text, p_code_key text, p_actor_hr_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  v_code public.pharmacy_register_codes%rowtype;
  v_other public.pharmacy_register_codes%rowtype;
  v_sato text;
  v_pair text[];
  v_count integer := 0;
begin
  if coalesce(btrim(p_actor_hr_id), '') = '' then
    raise exception 'pharmacy_register_answer_needs_a_person';
  end if;
  perform pg_advisory_xact_lock(hashtext('pharmacy_register'));
  select * into v_code from public.pharmacy_register_codes where company = p_company and code_key = p_code_key for update;
  if not found then
    raise exception 'pharmacy_register_code_not_found';
  end if;
  select sato_code into v_sato from public.pharmacy_register where id = v_code.pharmacy_id;
  if v_code.company = 'DIRECTREQ' and upper(v_code.customer_code) = v_sato then
    raise exception 'pharmacy_register_own_code';
  end if;

  for v_other in select * from public.pharmacy_register_codes where pharmacy_id = v_code.pharmacy_id and id <> v_code.id loop
    v_pair := array[v_code.company || '|' || v_code.code_key, v_other.company || '|' || v_other.code_key];
    update public.pharmacy_register_questions
       set answer = 'different', answered_at = now(), answered_by_hr_id = p_actor_hr_id
     where pair_key in (v_pair[1] || '~' || v_pair[2], v_pair[2] || '~' || v_pair[1]);
    if not found then
      insert into public.pharmacy_register_questions
        (pair_key, left_shop, right_shop, brick_id, likelihood, reason, last_run_id, answer, answered_at, answered_by_hr_id)
      values (
        v_pair[1] || '~' || v_pair[2],
        jsonb_build_object('company', v_code.company, 'codeKey', v_code.code_key, 'distributorCode', v_code.distributor_code, 'customerCode', v_code.customer_code,
          'brickId', v_code.brick_id, 'name', v_code.sheet_name, 'address', v_code.sheet_address, 'title', v_code.sheet_name),
        jsonb_build_object('company', v_other.company, 'codeKey', v_other.code_key, 'distributorCode', v_other.distributor_code, 'customerCode', v_other.customer_code,
          'brickId', v_other.brick_id, 'name', v_other.sheet_name, 'address', v_other.sheet_address, 'title', v_other.sheet_name),
        v_code.brick_id, v_code.likelihood, v_code.tied_by, gen_random_uuid(), 'different', now(), p_actor_hr_id);
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    raise exception 'pharmacy_register_last_code';
  end if;
  delete from public.pharmacy_register_codes where id = v_code.id;
  perform public.phx_pharmacy_register_recount(array[v_code.pharmacy_id]);
  return jsonb_build_object('satoCode', v_sato);
end;
$$;
comment on function public.phx_pharmacy_register_separate(text, text, text) is
  'Takes one code off the pharmacy it was tied to by mistake, on the Super Admin''s word, and keeps the two apart for good.';
revoke execute on function public.phx_pharmacy_register_separate(text, text, text) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_separate(text, text, text) to service_role;

-- Every group of codes Phoenix holds as one pharmacy, for the codes asked (Potential vs sales):
--   venue      a verified direct-order pharmacy: its distributor codes, its Sato code and those of venues merged into it
--   marketing  a marketing pharmacy's distributor codes
--   register   a pharmacy of the register
--   crm        a Phoenix CRM pharmacy's distributor links
-- It only gathers; src/lib/phoenix-crm/same-shop-rules.ts decides. El Qema (QM) is masked from every sales read.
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
    select 'register', c.pharmacy_id::text, c.distributor_code, c.customer_code, c.brick_id, c.sheet_name, c.sheet_address
    from public.pharmacy_register_codes c
    union all
    -- As the distributor's own sheet writes the shop, so the place each one names can be compared.
    select 'crm', l.crm_customer_id::text, l.distributor_code, l.customer_code, m.brick_id, l.distributor_customer_name, m.address
    from public.phoenix_crm_pharmacy_distributor_links l
    left join public.source_of_sales_customer_map m
      on m.distributor_code = l.distributor_code and m.customer_code = l.customer_code and m.active
    where l.active
  ),
  -- The company whose list a distributor code is on: Ibn Sina's channels, and a tender or branch copy, number once.
  record_keys as materialized (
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
comment on function public.phx_pharmacy_record_codes(text[]) is
  'Potential vs sales: for the distributor codes in p_pairs ("DIST|code"), every group of codes Phoenix holds as one '
  'pharmacy, as [kind, group, distributor_code, customer_code, brick_id, shop_name, address, brick_name] rows in one jsonb '
  'array. It gathers only; src/lib/phoenix-crm/same-shop-rules.ts decides.';
revoke execute on function public.phx_pharmacy_record_codes(text[]) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_record_codes(text[]) to service_role;

notify pgrst, 'reload schema';

commit;
