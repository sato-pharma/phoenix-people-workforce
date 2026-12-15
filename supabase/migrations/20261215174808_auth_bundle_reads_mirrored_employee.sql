-- auth_bundle_reads_mirrored_employee
--
-- WHAT THIS CHANGES: the login check's one database call (phx_auth_session_bundle) reads the employment
--   row of the employee a TEST ACCOUNT mirrors. Until now it looked up the test account's own hr_id, which
--   is blank by design, so the app read that employee itself in a second call on EVERY request. Only the
--   v_employee_key expression differs from 20261010140000; an ordinary account keys exactly as before.
-- WHY: on 15 Dec 2026, 16:00-17:00 Cairo, 265 of the 4,741 employees reads the live app made were this second
--   call, for one test account. The check itself is not loosened: the mirrored person is still read fresh on
--   every request (by the app itself when a remembered answer stands in for a failed login call), and a test
--   account still stops the day that person leaves.
-- SAFE IN EITHER ORDER WITH THE APP: src/lib/auth/server.ts compares the key this reports with the person it
--   settled on and reads again only when they differ, so the code already serving needs no change.
-- ROLLBACK: run the `create or replace function` of 20261010140000_phx_auth_session_bundle.sql again. The
--   second read comes back; nothing else changes. No table, row, grant or policy is touched.

begin;

-- The three-argument form was dropped on 10 Oct 2026. Said again so this file alone leaves one function.
drop function if exists public.phx_auth_session_bundle(uuid, text, text);

create or replace function public.phx_auth_session_bundle(
  p_sid uuid,
  p_login_id text
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_session  jsonb;
  v_user     jsonb;
  v_employee jsonb;
  v_employee_lookup_failed boolean := false;
  v_employee_key text;
begin
  -- Column list is byte-identical to validateAppSession()'s select in
  -- src/lib/auth/app-sessions.ts -- that function reads these and makes every expiry,
  -- revocation and mismatch decision itself, so nothing here may drop a column.
  select to_jsonb(s) into v_session
    from (
      select id, login_id, hr_id, role, session_version, created_at, last_seen_at,
             idle_expires_at, absolute_expires_at, revoked_at, revoked_reason,
             supabase_session_required, supabase_session_available
        from public.app_sessions
       where id = p_sid
    ) s;

  -- Column list is byte-identical to resolveSessionState()'s app_auth_users select.
  -- is_test_persona / test_persona_of_hr_id carry his persona feature -- ten active accounts
  -- mirror real employees by design, so dropping them would break all ten.
  select to_jsonb(u) into v_user
    from (
      select login_id, hr_id, role, is_active, session_version,
             is_test_persona, test_persona_of_hr_id
        from public.app_auth_users
       where login_id = p_login_id
    ) u;

  -- THE GATE KEY COMES FROM THE FRESH ACCOUNT ROW AND NOTHING ELSE, and it is the same person
  -- resolveSessionState() settles on as effectiveHrId: the account's own hr_id, or for a TEST
  -- ACCOUNT the employee it mirrors. The token's hr_id is deliberately never consulted.
  --
  -- This is a key, not a decision. The caller still refuses a test account with no mirror, with an
  -- hr_id of its own or with an admin-shell role, BEFORE it looks at the gate; it still compares the
  -- key reported here with the person it settled on, and reads the employee itself when they differ.
  -- No account row at all keys on nothing: the caller rejects with missing_user first.
  v_employee_key := nullif(btrim(coalesce(
    case when (v_user->>'is_test_persona')::boolean is true
         then v_user->>'test_persona_of_hr_id'
         else v_user->>'hr_id' end, '')), '');

  if v_employee_key is not null then
    begin
      select to_jsonb(e) into v_employee
        from (
          select employment_status, last_working_date
            from public.employees
           where hr_id = v_employee_key
        ) e;
    exception when others then
      -- resolveEmployeeLifecycleGate() fails CLOSED on an unexpected lookup error, and that
      -- is reported as a FLAG rather than raised, so a failure here still denies with
      -- employee_lookup_failed instead of throwing. Raising would turn one unreadable
      -- employees row into a thrown error for the whole bundle, which is the amplification
      -- that signed everyone out on 2026-10-10 (a fail-closed gate read as a resignation).
      v_employee_lookup_failed := true;
      v_employee := null;
    end;
  end if;

  -- A NULL member means "no such row", which the caller must distinguish from "not looked
  -- up": employee_key is null only when there was no hr_id to look up at all.
  return jsonb_build_object(
    'app_session', v_session,
    'auth_user', v_user,
    'employee', v_employee,
    'employee_lookup_failed', v_employee_lookup_failed,
    'employee_key', v_employee_key
  );
end;
$function$;

comment on function public.phx_auth_session_bundle(uuid, text) is
  'Resolves the auth trio (app_sessions, app_auth_users, employees lifecycle) in ONE round trip '
  'for src/lib/auth/server.ts. Returns rows, never decisions -- all policy stays in TypeScript. '
  'service_role only: the payload is session and account data for an arbitrary login_id.';

-- SECURITY BOUNDARY, unchanged: not security definer, and service_role alone may call it. `create or
-- replace` keeps the grants already there; they are stated again so a fresh database gets them.
revoke all on function public.phx_auth_session_bundle(uuid, text) from public;
revoke all on function public.phx_auth_session_bundle(uuid, text) from anon;
revoke all on function public.phx_auth_session_bundle(uuid, text) from authenticated;
grant execute on function public.phx_auth_session_bundle(uuid, text) to service_role;

commit;
