-- WHAT: the eleven SECURITY DEFINER access helpers move from `public` (the schema the API serves) to
-- `private` (which it does not). Each leaves a SECURITY INVOKER wrapper of the same name in `public`.
-- WHY: the advisor's `authenticated_security_definer_function_executable` read 11. Its own remedy is to
-- move the function out of the exposed schema. The row level security policies follow by themselves: a
-- policy holds the function by its identity, not by its name, so all of them now read private.<helper>.
-- The wrappers keep every by-name caller working (the phase 24 to 26 real-sign-in smokes, the staging
-- harness, older SQL). They answer exactly what they answered before: who the caller is, never anybody else.
-- NO GRANT CHANGES: each moved function keeps its own (authenticated and service_role, no PUBLIC, no anon).
-- `authenticated` and `service_role` already hold USAGE on `private`; `anon` does not.
-- ROLLBACK: drop the eleven public wrappers, then `alter function private.<helper> set schema public`.

do $$
declare
  f text;
begin
  foreach f in array array[
    'current_phoenix_role()', 'current_access_role()', 'current_access_scope()', 'current_access_hr_id()',
    'current_access_is_hr()', 'current_access_is_finance()', 'current_access_is_super_admin()',
    'current_access_is_company_reader()', 'current_access_can_manage_employees()',
    'current_access_can_manage_payroll()', 'current_access_can_see_employee(text, text)'
  ] loop
    -- Already moved (a second run): what sits in public is the wrapper, and it stays.
    if to_regprocedure('private.' || f) is null then
      execute format('alter function public.%s set schema private', f);
    end if;
  end loop;
end
$$;

-- The four whose body names another helper now name it in `private`, so no policy read passes through a wrapper.
create or replace function private.current_access_is_finance()
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select private.current_phoenix_role() = 'Finance Manager';
$$;

create or replace function private.current_access_is_super_admin()
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select private.current_phoenix_role() = 'Super Admin';
$$;

create or replace function private.current_access_is_company_reader()
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select private.current_phoenix_role() in ('CEO', 'SFE Manager', 'Super Admin');
$$;

create or replace function private.current_access_can_see_employee(employee_hr_id text, employee_manager_hr_id text)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select coalesce(
    private.current_access_can_manage_employees()
    or (
      me.hr_id is not null
      and (
        lower(employee_hr_id) = me.hr_id
        or (
          private.current_access_scope() in ('TEAM', 'HIERARCHY')
          and lower(employee_manager_hr_id) = me.hr_id
        )
      )
    ),
    false
  )
  from (
    select case when btrim(coalesce(raw.hr_id, '')) = '' then null else lower(raw.hr_id) end as hr_id
    from (select private.current_access_hr_id() as hr_id) as raw
  ) as me;
$$;

-- The wrappers: SECURITY INVOKER, pinned search_path, one call each.
create or replace function public.current_phoenix_role() returns text
  language sql stable security invoker set search_path to '' as $$ select private.current_phoenix_role() $$;
create or replace function public.current_access_role() returns text
  language sql stable security invoker set search_path to '' as $$ select private.current_access_role() $$;
create or replace function public.current_access_scope() returns text
  language sql stable security invoker set search_path to '' as $$ select private.current_access_scope() $$;
create or replace function public.current_access_hr_id() returns text
  language sql stable security invoker set search_path to '' as $$ select private.current_access_hr_id() $$;
create or replace function public.current_access_is_hr() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_is_hr() $$;
create or replace function public.current_access_is_finance() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_is_finance() $$;
create or replace function public.current_access_is_super_admin() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_is_super_admin() $$;
create or replace function public.current_access_is_company_reader() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_is_company_reader() $$;
create or replace function public.current_access_can_manage_employees() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_can_manage_employees() $$;
create or replace function public.current_access_can_manage_payroll() returns boolean
  language sql stable security invoker set search_path to '' as $$ select private.current_access_can_manage_payroll() $$;
create or replace function public.current_access_can_see_employee(employee_hr_id text, employee_manager_hr_id text) returns boolean
  language sql stable security invoker set search_path to ''
  as $$ select private.current_access_can_see_employee(employee_hr_id, employee_manager_hr_id) $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'current_phoenix_role()', 'current_access_role()', 'current_access_scope()', 'current_access_hr_id()',
    'current_access_is_hr()', 'current_access_is_finance()', 'current_access_is_super_admin()',
    'current_access_is_company_reader()', 'current_access_can_manage_employees()',
    'current_access_can_manage_payroll()', 'current_access_can_see_employee(text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);

    if has_function_privilege('anon', ('public.' || f)::regprocedure, 'execute')
       or has_function_privilege('anon', ('private.' || f)::regprocedure, 'execute') then
      raise exception 'refusing: anon can execute %', f;
    end if;
    if not has_function_privilege('authenticated', ('private.' || f)::regprocedure, 'execute')
       or not has_function_privilege('service_role', ('private.' || f)::regprocedure, 'execute') then
      raise exception 'refusing: % lost a grant its policies need', f;
    end if;
    if not (select prosecdef from pg_proc where oid = ('private.' || f)::regprocedure)
       or (select prosecdef from pg_proc where oid = ('public.' || f)::regprocedure) then
      raise exception 'refusing: % is definer on the wrong side', f;
    end if;
  end loop;

  if not has_schema_privilege('authenticated', 'private', 'usage') then
    raise exception 'refusing: authenticated has no USAGE on private, so every policy would fail';
  end if;
  -- Asked of pg_depend, not of the policy text: a policy written `(select helper())` prints the helper's name
  -- again as a column label, with no schema in front of it.
  if exists (
    select 1
      from pg_depend d
      join pg_proc fn on fn.oid = d.refobjid
     where d.classid = 'pg_policy'::regclass and d.refclassid = 'pg_proc'::regclass
       and fn.pronamespace = 'public'::regnamespace
       and (fn.proname = 'current_phoenix_role' or fn.proname like 'current\_access\_%')
  ) then
    raise exception 'refusing: a policy still reads a helper through public';
  end if;

  -- No session: every shape of blank must still answer false (20261026120400).
  if public.current_access_can_see_employee(null, null) or public.current_access_can_see_employee('', '') then
    raise exception 'refusing: a caller with no HR id still matches a row with no HR id';
  end if;
end
$$;
