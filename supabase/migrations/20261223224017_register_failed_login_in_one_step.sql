-- WHAT: phx_register_failed_login(login, window, max, lock) — counts one wrong password on an account
--   and sets its lock, in a single UPDATE. Returns the new count, or null when no such account exists.
-- WHY: registerFailedLoginAttempt (src/lib/auth/audit.ts) read the count, added one and wrote it back.
--   Wrong passwords sent at the same moment all read the same count, so together they counted as one
--   and the 30-minute lock was never set. One UPDATE waits for the row and adds to what it finds there.
--   The limits stay in src/lib/auth/login-throttle-policy.ts and are passed in; none is written here.
-- ROLLBACK: drop function public.phx_register_failed_login(text, integer, integer, integer);
--   (the app then logs the failure; the per-attempt rows in auth_login_attempts still refuse the account)

create or replace function public.phx_register_failed_login(
  p_login_id text,
  p_window_minutes integer,
  p_max_failures integer,
  p_lock_minutes integer
)
returns integer
language sql
security invoker
set search_path to ''
as $$
  update public.app_auth_users as u
  set
    failed_login_attempts = case
      when u.last_failed_login_at >= now() - make_interval(mins => p_window_minutes)
        then u.failed_login_attempts + 1
      else 1
    end,
    last_failed_login_at = now(),
    locked_until = case
      when (
        case
          when u.last_failed_login_at >= now() - make_interval(mins => p_window_minutes)
            then u.failed_login_attempts + 1
          else 1
        end
      ) >= p_max_failures
        then now() + make_interval(mins => p_lock_minutes)
      else u.locked_until
    end
  where lower(u.login_id) = lower(p_login_id)
  returning u.failed_login_attempts;
$$;

revoke execute on function public.phx_register_failed_login(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.phx_register_failed_login(text, integer, integer, integer) to service_role;
