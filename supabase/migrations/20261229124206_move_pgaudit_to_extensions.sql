-- move_pgaudit_to_extensions
--
-- WHAT THIS CHANGES:
--   Moves the pgaudit extension from `public` to `extensions` (Supabase's schema for extensions).
--   Its two event-trigger functions move with it; the event triggers stay bound to them by OID.
-- WHY:
--   pgaudit was installed on 15 Dec 2026 without an explicit schema, so it landed in `public`.
--   That caused three advisor failures the daily Migration Drift Check has been reporting since:
--   `extension_in_public` (+1) and `authenticated_security_definer_function_executable` (+2, the two
--   pgaudit event-trigger functions, which are exposed as PostgREST RPCs while in `public`).
--   The Supabase advisor also warned `anon_security_definer_function_executable` for the same two.
--   Moving the extension out of `public` fixes the placement instead of raising the baseline.
--   Nothing in the codebase calls these two functions directly; Postgres runs them from the event
--   triggers. `pgaudit.log` and `log_relation` on role `postgres` are unaffected.
-- STAGING: pgaudit is in `public` there too; the same move applies cleanly and was checked first.
-- ROLLBACK: `alter extension pgaudit set schema public;`
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- Nothing here is either: no row is read, written or deleted.

begin;

create schema if not exists extensions;

alter extension pgaudit set schema extensions;

-- Refuse to commit a half-done move: pgaudit must be in `extensions`, none of its functions may be
-- left in `public`, and both event triggers must still point at pgaudit's own functions.
do $$
begin
  if (select extnamespace::regnamespace::text from pg_extension where extname = 'pgaudit') is distinct from 'extensions' then
    raise exception 'pgaudit did not move to the extensions schema';
  end if;
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'pgaudit%'
  ) then
    raise exception 'a pgaudit function is still in public';
  end if;
  if (
    select count(*)
    from pg_event_trigger ev
    join pg_proc p on p.oid = ev.evtfoid
    join pg_namespace n on n.oid = p.pronamespace
    where ev.evtname in ('pgaudit_ddl_command_end', 'pgaudit_sql_drop')
      and n.nspname = 'extensions'
  ) <> 2 then
    raise exception 'the pgaudit event triggers did not follow the extension to extensions';
  end if;
end
$$;

commit;
