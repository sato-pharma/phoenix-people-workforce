-- phoenix_crm_file_and_decide_request
--
-- WHAT THIS CHANGES: one NEW function, phoenix_crm_file_and_decide_request. It files a list request and decides it
-- in one transaction, by calling the two functions that already do each half: phoenix_crm_create_request, then
-- phoenix_crm_decide_request. Neither of those is touched, and no row is written by this file.
--
-- WHY: when the SFE drops a customer, or brings one back, himself, the app filed the request in one call and decided
-- it in a second. Whatever failed in between (a timeout, a place hold, an answer lost after the filing had saved) left
-- a request waiting at the SFE step that nobody had filed for review, and his next press was refused as already
-- pending. In one transaction either both happen or neither does, so nothing is ever left waiting, there is nothing to
-- withdraw afterwards, and the rep never reads a withdrawn request he did not make (code review, 23 Dec 2026).
--
-- The seat's advisory lock both functions take is held by the transaction, so taking it twice is one lock.
--
-- ROLLBACK: ship the app without the call first, then:
--   drop function public.phoenix_crm_file_and_decide_request(jsonb);

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_file_and_decide_request(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_filed jsonb;
  v_decided jsonb;
begin
  v_filed := public.phoenix_crm_create_request(p);
  v_decided := public.phoenix_crm_decide_request(jsonb_build_object(
    'request_id', v_filed ->> 'request_id',
    'actor_hr_id', p ->> 'actor_hr_id',
    'is_test', coalesce((p ->> 'is_test')::boolean, false),
    'decision', p ->> 'decision',
    'note', p ->> 'note',
    'stage', p ->> 'stage'
  ));
  return v_filed || jsonb_build_object('status', v_decided -> 'status', 'final', v_decided -> 'final');
end;
$$;

revoke execute on function public.phoenix_crm_file_and_decide_request(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_file_and_decide_request(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
