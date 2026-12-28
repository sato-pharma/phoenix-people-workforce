-- WHAT: phx_search_direct_order_requests(pattern, order id, requester HR ids) answers the direct orders a typed search
--       matches: by product name or code, by the pharmacy's name or Phoenix code, by the order's own id, or by who
--       raised it. It returns whole order rows, so the caller still scopes, filters, orders, counts and pages them
--       through PostgREST exactly as it does the table.
-- WHY:  The Orders list resolved a search to pharmacy ids and HR ids and wrote them all into the request address. On
--       28 Dec 2026 the letter "h" matched 208 pharmacies, the address reached 16,150 characters, and the page did not
--       open for the Finance Manager (UND_ERR_HEADERS_OVERFLOW). "p" matched all 437 and was refused by a 400 limit.
--       A match by any of four things, in one order with one count, cannot be split into batches. Read only.
-- ROLLBACK: first put back a release whose Orders search does not call it, then
--       drop function public.phx_search_direct_order_requests(text, uuid, text[]);

create or replace function public.phx_search_direct_order_requests(
  p_pattern text,
  p_order_id uuid,
  p_requester_hr_ids text[]
)
returns setof public.direct_order_requests
language sql
stable
security invoker
set search_path = ''
as $$
  select r.*
  from public.direct_order_requests r
  where r.product_name ilike p_pattern
     or r.product_code ilike p_pattern
     or r.id = p_order_id
     or r.requester_hr_id = any(p_requester_hr_ids)
     or r.pharmacy_id in (
       select p.id
       from public.direct_order_pharmacies p
       where p.pharmacy_name ilike p_pattern
          or p.phoenix_pharmacy_code ilike p_pattern
     )
$$;

comment on function public.phx_search_direct_order_requests(text, uuid, text[]) is
  'The direct orders a typed search matches: product, pharmacy, order id or requester. An absent argument matches nothing. The caller applies who may see them. Read by listDirectOrderOperationalPage (src/lib/direct-orders/service.ts).';

revoke all on function public.phx_search_direct_order_requests(text, uuid, text[]) from public, anon, authenticated;
grant execute on function public.phx_search_direct_order_requests(text, uuid, text[]) to service_role;
