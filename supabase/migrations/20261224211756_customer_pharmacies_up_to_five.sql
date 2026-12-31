-- customer_pharmacies_up_to_five
--
-- WHAT THIS CHANGES: phoenix_crm_pharmacy_links_cap(), the trigger function that holds how many pharmacies one PM
--   customer can have, refuses the SIXTH instead of the fifth. Nothing else in it changes, no row is touched.
-- WHY: owner, 24 Dec 2026, "Allow a fifth": 19 customers already held four pharmacies, every one farther than 500 m,
--   while a pharmacy stood within 500 m of the clinic. The app's own number is PHARMACY_LINKS_MAX
--   (src/lib/phoenix-crm/customer-potential-rules.ts); the two always say the same.
-- ROLLBACK: run this function again with 4 in place of 5 and "four" in its detail. A customer who holds five keeps them.

begin;

create or replace function public.phoenix_crm_pharmacy_links_cap()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_active integer;
begin
  if new.removed_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.removed_at is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('phoenix_crm_pharmacy_links:' || new.customer_id::text));
  select count(*) into v_active
    from public.phoenix_crm_customer_pharmacy_links
   where customer_id = new.customer_id
     and removed_at is null
     and id <> new.id;
  if v_active >= 5 then
    raise exception 'phoenix_crm_pharmacy_links_full' using errcode = 'P0001',
      detail = 'A customer holds at most five linked pharmacies.';
  end if;
  return new;
end;
$$;

revoke execute on function public.phoenix_crm_pharmacy_links_cap() from public, anon, authenticated;
grant execute on function public.phoenix_crm_pharmacy_links_cap() to service_role;

comment on table public.phoenix_crm_customer_pharmacy_links is
  'Up to five pharmacies within 1,500 m of a PM customer''s clinic (owner, 13 Dec 2026; five since 24 Dec 2026). Linked by the rep; removed (soft) only by the System Administrator. A direct-order pharmacy carries its Sato code once found or written by the rep''s manager.';

commit;
