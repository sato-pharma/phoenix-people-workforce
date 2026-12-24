-- pharmacy_register
--
-- WHAT THIS CHANGES (the pharmacy register, owner 2026-12-24):
--   1. pharmacy_register: one row to a pharmacy that two or more distributors sell to, with its own Sato code.
--   2. pharmacy_register_codes: every distributor code of that pharmacy, and why it was tied to it.
--   3. pharmacy_register_questions: the pairs Phoenix is not certain of, and the Super Admin's answers.
--   4. Three writers: phx_pharmacy_register_save, phx_pharmacy_register_ask, phx_pharmacy_register_answer.
--   5. phx_pharmacy_record_codes(pairs): the read behind Potential vs sales, from the register and the records people
--      made. It takes over from phx_same_shop_codes, which tied codes by a name found once in a brick.
--
-- WHY:
--   His words: "deep audit all distributors' pharmacy names, separate by region, area and brick, and suspected same name
--   do the linkage … and when we combine the same pharmacy from different distributors save this pharmacy and auto
--   generate a code for it, for this pharmacy to have a Sato code linking its distributor codes".
--
--   Which codes are one pharmacy is decided in src/lib/pharmacy-register, where the rules are tested. These functions
--   only write what they are given, all or nothing.
--
--   🔴 A Sato code is never taken back or given to another pharmacy. Two records that turn out to be one keep the older
--   code; the other stays, marked merged_into_pharmacy_id, so its code still finds the pharmacy.
--
--   A pharmacy that already had a Sato code from Direct Orders keeps that one.
--
-- phx_same_shop_codes, phx_shop_name_key and the index sos_customer_map_shop_key_idx are left in place: the running
-- release still reads them until this one is live.
--
-- ROLLBACK:
--   drop function if exists public.phx_pharmacy_record_codes(text[]);
--   drop function if exists public.phx_pharmacy_register_answer(bigint, boolean, text);
--   drop function if exists public.phx_pharmacy_register_ask(uuid, jsonb, boolean);
--   drop function if exists public.phx_pharmacy_register_save(jsonb, jsonb, jsonb);
--   drop function if exists public.phx_pharmacy_register_recount(uuid[]);
--   drop table if exists public.pharmacy_register_questions, public.pharmacy_register_codes, public.pharmacy_register;
--   drop sequence if exists public.pharmacy_register_sato_code_seq;
--   Dropping the tables loses the Sato codes given out and his answers: export them first.
--
-- Nothing here touches an existing row.

begin;

set local lock_timeout = '10s';

create sequence if not exists public.pharmacy_register_sato_code_seq as bigint start with 1;

create table if not exists public.pharmacy_register (
  id uuid primary key default gen_random_uuid(),
  sato_code text not null unique
    check (sato_code ~ '^(SATO-[0-9]{6}|DOP-[0-9]{6}|PHX-M[PT]-[A-Z0-9]{1,10}(-[2-9])?)$'),
  pharmacy_name text not null check (btrim(pharmacy_name) <> ''),
  brick_id text not null references public.source_of_sales_bricks (brick_id) on update cascade,
  distributor_count smallint not null default 0,
  code_count smallint not null default 0,
  -- More than one when two distributors file the same pharmacy under different bricks.
  brick_count smallint not null default 0,
  merged_into_pharmacy_id uuid references public.pharmacy_register (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pharmacy_register_not_merged_into_itself check (merged_into_pharmacy_id is distinct from id)
);
create index if not exists pharmacy_register_brick_idx on public.pharmacy_register (brick_id);
create index if not exists pharmacy_register_merged_idx on public.pharmacy_register (merged_into_pharmacy_id);

create table if not exists public.pharmacy_register_codes (
  id bigint generated always as identity primary key,
  pharmacy_id uuid not null references public.pharmacy_register (id),
  -- The company whose list the code is on. Ibn Sina's three channels number their customers once.
  company text not null check (company in ('DIRECTREQ', 'IS', 'PS', 'RM', 'SF', 'EG', 'EP', 'EPPHS', 'MC', 'EZB')),
  code_key text not null check (code_key <> ''),
  distributor_code text not null,
  customer_code text not null,
  brick_id text not null references public.source_of_sales_bricks (brick_id) on update cascade,
  sheet_name text,
  sheet_address text,
  tied_by text not null,
  likelihood numeric(5, 4) not null check (likelihood > 0 and likelihood <= 1),
  linked_at timestamptz not null default now(),
  -- Null when Phoenix tied it by itself.
  linked_by_hr_id text,
  constraint pharmacy_register_codes_one_pharmacy unique (company, code_key)
);
create index if not exists pharmacy_register_codes_pharmacy_idx on public.pharmacy_register_codes (pharmacy_id);
create index if not exists pharmacy_register_codes_brick_idx on public.pharmacy_register_codes (brick_id);
create index if not exists pharmacy_register_codes_key_idx on public.pharmacy_register_codes (code_key);

create table if not exists public.pharmacy_register_questions (
  id bigint generated always as identity primary key,
  -- "IS|12345~PS|67890", the two in order, so a pair is asked once for ever.
  pair_key text not null unique,
  -- Each side as {company, codeKey, distributorCode, customerCode, brickId, name, address, title}.
  left_shop jsonb not null,
  right_shop jsonb not null,
  brick_id text not null references public.source_of_sales_bricks (brick_id) on update cascade,
  likelihood numeric(5, 4) not null check (likelihood > 0 and likelihood <= 1),
  reason text not null,
  last_run_id uuid not null,
  -- Set when a run no longer asks: the pair was tied, or a better one took its place.
  closed_at timestamptz,
  answer text check (answer in ('same', 'different')),
  answered_at timestamptz,
  answered_by_hr_id text,
  created_at timestamptz not null default now(),
  constraint pharmacy_register_questions_answer_is_signed
    check ((answer is null and answered_at is null and answered_by_hr_id is null)
        or (answer is not null and answered_at is not null and answered_by_hr_id is not null))
);
create index if not exists pharmacy_register_questions_open_idx
  on public.pharmacy_register_questions (likelihood desc, id) where answer is null and closed_at is null;
create index if not exists pharmacy_register_questions_brick_idx on public.pharmacy_register_questions (brick_id);

comment on table public.pharmacy_register is
  'One pharmacy to a row, for every pharmacy two or more distributors sell to, with its Sato code (owner, 24 Dec 2026). '
  'Written by phx_pharmacy_register_save and phx_pharmacy_register_answer only; the rules are in src/lib/pharmacy-register.';
comment on table public.pharmacy_register_codes is
  'The distributor codes of each registered pharmacy and why each was tied. A code belongs to one pharmacy.';
comment on table public.pharmacy_register_questions is
  'Pairs of distributor codes Phoenix is not certain are one pharmacy, and the Super Admin''s answers, which are final.';

alter table public.pharmacy_register enable row level security;
alter table public.pharmacy_register_codes enable row level security;
alter table public.pharmacy_register_questions enable row level security;
revoke all on public.pharmacy_register, public.pharmacy_register_codes, public.pharmacy_register_questions from public, anon, authenticated;
revoke all on sequence public.pharmacy_register_sato_code_seq from public, anon, authenticated;
grant select, insert, update on public.pharmacy_register, public.pharmacy_register_codes, public.pharmacy_register_questions to service_role;
grant usage, select on sequence public.pharmacy_register_sato_code_seq to service_role;

create or replace function public.phx_pharmacy_register_recount(p_pharmacies uuid[])
returns void
language sql
volatile
security definer
set search_path to 'public'
as $$
  update public.pharmacy_register p
     set distributor_count = t.companies, code_count = t.codes, brick_count = t.bricks, updated_at = now()
    from (
      select c.pharmacy_id, count(distinct c.company) as companies, count(*) as codes, count(distinct c.brick_id) as bricks
      from public.pharmacy_register_codes c
      where c.pharmacy_id = any (p_pharmacies)
      group by c.pharmacy_id
    ) t
   where p.id = t.pharmacy_id
     and (p.distributor_count, p.code_count, p.brick_count) is distinct from (t.companies::smallint, t.codes::smallint, t.bricks::smallint);
$$;
revoke execute on function public.phx_pharmacy_register_recount(uuid[]) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_recount(uuid[]) to service_role;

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
  select (p.value->>'pharmacyId')::uuid, c->>'company', c->>'codeKey', c->>'distributorCode', c->>'customerCode', c->>'brickId',
         c->>'name', c->>'address', c->>'reason', (c->>'likelihood')::numeric
  from jsonb_array_elements(v_codes) p, jsonb_array_elements(p.value->'codes') c
  on conflict (company, code_key) do update
    set sheet_name = excluded.sheet_name, sheet_address = excluded.sheet_address, brick_id = excluded.brick_id
    where (held.sheet_name, held.sheet_address, held.brick_id) is distinct from (excluded.sheet_name, excluded.sheet_address, excluded.brick_id);
  get diagnostics v_linked = row_count;

  -- A pharmacy created for codes that another run had already filed would stand empty: refuse the whole save instead.
  if exists (
    select 1 from public.pharmacy_register p
    where p.id = any (v_touched) and not exists (select 1 from public.pharmacy_register_codes c where c.pharmacy_id = p.id)
  ) then
    raise exception 'pharmacy_register_changed_meanwhile';
  end if;

  update public.pharmacy_register p
     set pharmacy_name = r.name, brick_id = r.brick, updated_at = now()
    from (select (value->>'pharmacyId')::uuid as id, value->>'name' as name, value->>'brickId' as brick from jsonb_array_elements(coalesce(p_refresh, '[]'::jsonb))) r
   where p.id = r.id and (p.pharmacy_name, p.brick_id) is distinct from (r.name, r.brick);
  get diagnostics v_rows = row_count;

  select v_touched || coalesce(array_agg((value->>'pharmacyId')::uuid), array[]::uuid[]) into v_touched
  from jsonb_array_elements(coalesce(p_add, '[]'::jsonb));
  perform public.phx_pharmacy_register_recount(v_touched);
  return jsonb_build_object('created', v_created, 'codes', v_linked, 'refreshed', v_rows);
end;
$$;
comment on function public.phx_pharmacy_register_save(jsonb, jsonb, jsonb) is
  'Writes one part of a pharmacy register run: new pharmacies with their next Sato code, codes added to pharmacies already '
  'registered, and names or bricks brought up to date. It never moves a code from one pharmacy to another.';
revoke execute on function public.phx_pharmacy_register_save(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_save(jsonb, jsonb, jsonb) to service_role;

-- One part of a run's questions. The last part closes the open ones this run no longer asks. An answered pair is never
-- asked again.
create or replace function public.phx_pharmacy_register_ask(p_run uuid, p_questions jsonb, p_last boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $$
declare
  v_asked integer;
  v_closed integer := 0;
begin
  insert into public.pharmacy_register_questions as q (pair_key, left_shop, right_shop, brick_id, likelihood, reason, last_run_id)
  select value->>'pairKey', value->'left', value->'right', value->>'brickId', (value->>'likelihood')::numeric, value->>'reason', p_run
  from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb))
  on conflict (pair_key) do update
    set left_shop = excluded.left_shop, right_shop = excluded.right_shop, brick_id = excluded.brick_id,
        likelihood = excluded.likelihood, reason = excluded.reason, last_run_id = excluded.last_run_id, closed_at = null
    where q.answer is null;
  get diagnostics v_asked = row_count;
  if p_last then
    update public.pharmacy_register_questions
       set closed_at = now()
     where answer is null and closed_at is null and last_run_id is distinct from p_run;
    get diagnostics v_closed = row_count;
  end if;
  return jsonb_build_object('asked', v_asked, 'closed', v_closed);
end;
$$;
revoke execute on function public.phx_pharmacy_register_ask(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_ask(uuid, jsonb, boolean) to service_role;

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
  v_keep uuid;
  v_drop uuid;
  v_side jsonb;
  v_sato text;
begin
  if coalesce(btrim(p_actor_hr_id), '') = '' then
    raise exception 'pharmacy_register_answer_needs_a_person';
  end if;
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

-- Every group of codes Phoenix holds as one pharmacy, for the codes asked (Potential vs sales):
--   venue      a verified direct-order pharmacy: its distributor codes, its Sato code and those of venues merged into it
--   marketing  a marketing pharmacy's distributor codes
--   register   a pharmacy of the register
--   crm        a Phoenix CRM pharmacy's distributor links
--   place      sheet shops standing at one Google place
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
    union all
    select 'place', l.google_place_id, l.distributor_code, l.customer_code, l.brick_id, l.sheet_name, l.sheet_address
    from public.distributor_shop_locations l
    where l.verdict = 'located' and l.google_place_id is not null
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
