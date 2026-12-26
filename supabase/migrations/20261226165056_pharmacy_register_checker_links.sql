-- pharmacy_register_checker_links
--
-- WHAT THIS CHANGES (the pharmacy register, owner 2026-12-26):
--   1. pharmacy_register_questions.left_open_at: when a person read the pair and left it open. Set now on the 5,984 pairs
--      that were read one by one that day and not linked.
--   2. phx_pharmacy_register_link_surest: links the pairs the checker is surest of, at the end of a nightly run.
--   3. phx_pharmacy_register_join, phx_pharmacy_register_codes_beside: the joining of two sides, taken out of
--      phx_pharmacy_register_answer so that both writers join in one way. An answer does what it did.
--
-- WHY:
--   Asked whether Phoenix may link its surest pairs by itself, he answered "Yes, link them": 0.97 and over is linked each
--   night, everything below still waits.
--
--   🔴 The checker agrees with the reading 99.6% of the time from 0.97 on pairs nobody has read. The pairs still open that
--   day HAD been read, and its only two wrong marks of 454 stood among them. So a pair a person left open is never linked
--   by the checker, nor is any other pair of the same two pharmacies.
--
-- ROLLBACK:
--   drop function if exists public.phx_pharmacy_register_link_surest(text[], integer);
--   Put back phx_pharmacy_register_answer from 20261224170757_pharmacy_register_corrections.sql, then
--   drop function if exists public.phx_pharmacy_register_join(bigint, text, numeric, text);
--   drop function if exists public.phx_pharmacy_register_codes_beside(jsonb);
--   alter table public.pharmacy_register_questions drop column left_open_at;
--   What the checker linked is every row with answered_by_hr_id = 'phoenix-checker'; "Not this pharmacy" takes a code off.
--
-- No code, no pharmacy and no answer is changed by applying it.

begin;

set local lock_timeout = '10s';

alter table public.pharmacy_register_questions add column if not exists left_open_at timestamptz;
comment on column public.pharmacy_register_questions.left_open_at is
  'When a person read this pair and left it open. The checker never links these two pharmacies; the Super Admin''s answer still does.';
comment on column public.pharmacy_register_questions.checker_mark is
  'The chance, 0 to 1, that reading this pair ends in "one pharmacy" (src/lib/pharmacy-register/pair-checker.ts). It sorts the list, and the nightly run links the surest by phx_pharmacy_register_link_surest.';

-- The 10,024 pairs open at midday on 26 Dec 2026 were read; 4,040 were answered. These are the others: still open, or
-- closed since because a link settled them.
update public.pharmacy_register_questions
   set left_open_at = '2026-12-26 13:14:00+00'
 where answer is null and left_open_at is null
   and created_at < '2026-12-26 12:00:00+00'
   and (closed_at is null or closed_at >= '2026-12-26 12:00:00+00');

-- A shop's own code and every code of the pharmacy that holds it, each as "COMPANY|code key".
create or replace function public.phx_pharmacy_register_codes_beside(p_shop jsonb)
returns text[]
language sql
stable
security definer
set search_path to 'public'
as $$
  select array[(p_shop->>'company') || '|' || (p_shop->>'codeKey')]
    || coalesce((
      select array_agg(beside.company || '|' || beside.code_key)
      from public.pharmacy_register_codes own
      join public.pharmacy_register_codes beside on beside.pharmacy_id = own.pharmacy_id
      where own.company = p_shop->>'company' and own.code_key = p_shop->>'codeKey'
    ), array[]::text[]);
$$;
revoke execute on function public.phx_pharmacy_register_codes_beside(jsonb) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_codes_beside(jsonb) to service_role;

-- Makes the two sides of a question one pharmacy and returns it. It refuses two codes of one distributor and two sides a
-- person said are two. The caller holds the register's lock and signs the question.
create or replace function public.phx_pharmacy_register_join(p_question bigint, p_tied_by text, p_likelihood numeric, p_linked_by_hr_id text)
returns uuid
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
  select * into v_q from public.pharmacy_register_questions where id = p_question;
  if not found then
    raise exception 'pharmacy_register_question_not_found';
  end if;
  select p.* into v_left from public.pharmacy_register_codes c join public.pharmacy_register p on p.id = c.pharmacy_id
   where c.company = v_q.left_shop->>'company' and c.code_key = v_q.left_shop->>'codeKey';
  select p.* into v_right from public.pharmacy_register_codes c join public.pharmacy_register p on p.id = c.pharmacy_id
   where c.company = v_q.right_shop->>'company' and c.code_key = v_q.right_shop->>'codeKey';

  if v_left.id is distinct from v_right.id or v_left.id is null then
    v_left_codes := public.phx_pharmacy_register_codes_beside(v_q.left_shop);
    v_right_codes := public.phx_pharmacy_register_codes_beside(v_q.right_shop);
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
            v_side->>'name', v_side->>'address', p_tied_by, p_likelihood, p_linked_by_hr_id)
    on conflict (company, code_key) do nothing;
  end loop;
  perform public.phx_pharmacy_register_recount(array[v_keep]);
  return v_keep;
end;
$$;
revoke execute on function public.phx_pharmacy_register_join(bigint, text, numeric, text) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_join(bigint, text, numeric, text) to service_role;

create or replace function public.phx_pharmacy_register_answer(p_question bigint, p_same boolean, p_actor_hr_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $$
declare
  v_q public.pharmacy_register_questions%rowtype;
  v_keep uuid;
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
  v_keep := public.phx_pharmacy_register_join(p_question, 'confirmed by a person', 1, p_actor_hr_id);
  return (select jsonb_build_object('answer', 'same', 'pharmacyId', p.id, 'satoCode', p.sato_code, 'codes', p.code_count) from public.pharmacy_register p where p.id = v_keep);
end;
$$;
revoke execute on function public.phx_pharmacy_register_answer(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_answer(bigint, boolean, text) to service_role;

-- Links the pairs a run marked as one pharmacy, the surest first, p_most at most. A pair stays open when a person read it
-- and left it so, when a pharmacy of it was already linked in this call (the next run marks it again as it then stands),
-- when a code of it is held under another brick, and when an answer of "one pharmacy" would be refused.
create or replace function public.phx_pharmacy_register_link_surest(p_pairs text[], p_most integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $$
declare
  v_pair text;
  v_q public.pharmacy_register_questions%rowtype;
  v_left_codes text[];
  v_right_codes text[];
  v_linked_now text[] := array[]::text[];
  v_linked integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('pharmacy_register'));
  foreach v_pair in array coalesce(p_pairs, array[]::text[]) loop
    exit when v_linked >= p_most;
    select * into v_q from public.pharmacy_register_questions
     where pair_key = v_pair and answer is null and closed_at is null and checker_says = 'one'
     for update;
    continue when not found;
    v_left_codes := public.phx_pharmacy_register_codes_beside(v_q.left_shop);
    v_right_codes := public.phx_pharmacy_register_codes_beside(v_q.right_shop);
    continue when (v_left_codes || v_right_codes) && v_linked_now;
    continue when exists (
      select 1 from unnest(array[v_q.left_shop, v_q.right_shop]) side
      join public.pharmacy_register_codes c on c.company = side->>'company' and c.code_key = side->>'codeKey'
      where c.brick_id is distinct from side->>'brickId'
    );
    continue when exists (
      select 1 from public.pharmacy_register_questions q
      cross join lateral (select (q.left_shop->>'company') || '|' || (q.left_shop->>'codeKey') as one, (q.right_shop->>'company') || '|' || (q.right_shop->>'codeKey') as two) k
      where q.left_open_at is not null
        and ((k.one = any (v_left_codes) and k.two = any (v_right_codes)) or (k.two = any (v_left_codes) and k.one = any (v_right_codes)))
    );
    begin
      perform public.phx_pharmacy_register_join(v_q.id, 'linked by the checker', v_q.checker_mark, null);
    exception when raise_exception then
      continue;
    end;
    update public.pharmacy_register_questions
       set answer = 'same', answered_at = now(), answered_by_hr_id = 'phoenix-checker'
     where id = v_q.id;
    v_linked := v_linked + 1;
    v_linked_now := v_linked_now || v_left_codes || v_right_codes;
  end loop;
  return jsonb_build_object('linked', v_linked);
end;
$$;
revoke execute on function public.phx_pharmacy_register_link_surest(text[], integer) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_link_surest(text[], integer) to service_role;

comment on function public.phx_pharmacy_register_link_surest(text[], integer) is
  'The nightly run''s own answer (owner, 26 Dec 2026): links the pairs its checker marks 0.97 and over, signed phoenix-checker. Never a pair a person read and left open.';

notify pgrst, 'reload schema';

commit;
