-- Restore copy of the six functions dropped by
-- supabase/migrations/20261216082510_drop_dead_job_offer_and_audit_count_functions.sql.
-- NOT A MIGRATION and never run by anything. Read from production on 16 Dec 2026, just before the drop.
-- They fail when called until public.job_offers, public.job_offer_audit_logs and
-- public.v_unified_audit_logs exist again, which is why body checking is off below.

begin;
set local check_function_bodies = off;

-- private.phx_approve_accepted_offer_v2: md5(prosrc) on production 3e9320fe0a96cef788a34c66b9e292e2
CREATE OR REPLACE FUNCTION private.phx_approve_accepted_offer_v2(p_offer_id uuid, p_approved_by_hr_id text DEFAULT NULL::text, p_employee_hr_id text DEFAULT NULL::text, p_gross_salary numeric DEFAULT NULL::numeric, p_fuel_allowance numeric DEFAULT NULL::numeric, p_extra_cost_of_living numeric DEFAULT NULL::numeric, p_base_salary numeric DEFAULT NULL::numeric, p_basic_salary numeric DEFAULT NULL::numeric, p_net_salary numeric DEFAULT NULL::numeric, p_social_insurance numeric DEFAULT NULL::numeric, p_taxes numeric DEFAULT NULL::numeric, p_compensation_lines jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_offer public.job_offers%rowtype;
  v_employee_hr_id text;
  v_prefix text := 'PH';
  v_line_name text;
  v_line_code text;
  v_candidate integer;
  v_attempt integer := 0;
  v_matching_vacancy_id bigint;
  v_base_salary numeric;
  v_basic_salary numeric;
  v_gross_salary numeric;
  v_net_salary numeric;
  v_fuel_allowance numeric;
  v_extra_cost_of_living numeric;
  v_social_insurance numeric;
  v_taxes numeric;
  v_legacy_match_count integer := 0;
  v_compensation_lines jsonb := '[]'::jsonb;
  v_custom_earnings numeric := 0;
  v_custom_deductions numeric := 0;
begin
  perform pg_advisory_xact_lock(hashtext('phx_offer_hire_approval'));

  select *
    into v_offer
  from public.job_offers
  where id = p_offer_id
  for update;

  if not found then
    raise exception 'Offer not found.';
  end if;

  if v_offer.status = 'hired' and nullif(trim(coalesce(v_offer.employee_hr_id, '')), '') is not null then
    return jsonb_build_object(
      'already_hired', true,
      'employee_hr_id', v_offer.employee_hr_id,
      'offer_id', v_offer.id,
      'vacancy_id', v_offer.vacancy_id
    );
  end if;

  if v_offer.status <> 'accepted' then
    raise exception 'Only accepted offers can be approved.';
  end if;

  if coalesce(trim(v_offer.candidate_name), '') = '' then
    raise exception 'Cannot approve offer without candidate name.';
  end if;

  if coalesce(trim(v_offer.candidate_email), '') = '' then
    raise exception 'Cannot approve offer without candidate email.';
  end if;

  if v_offer.start_date is null then
    raise exception 'Cannot approve offer without hiring date.';
  end if;

  if v_offer.department_id is null then
    raise exception 'Cannot approve offer without department assignment.';
  end if;

  if v_offer.position_id is null then
    raise exception 'Cannot approve offer without position assignment.';
  end if;

  if v_offer.line_id is null then
    raise exception 'Cannot approve offer without line assignment.';
  end if;

  if v_offer.area_id is null then
    raise exception 'Cannot approve offer without area assignment.';
  end if;

  if coalesce(trim(v_offer.manager_hr_id), '') = '' then
    raise exception 'Cannot approve offer without manager HR ID.';
  end if;

  with normalized as (
    select
      coalesce(nullif(trim(line ->> 'id'), ''), 'offer-line-' || row_number() over ()) as id,
      case when lower(coalesce(line ->> 'category', 'earning')) = 'deduction' then 'deduction' else 'earning' end as category,
      left(trim(coalesce(line ->> 'label', '')), 120) as label,
      nullif(trim(coalesce(line ->> 'notes', '')), '') as notes,
      case
        when coalesce(line ->> 'value', '') ~ '^[0-9]+(\.[0-9]+)?$'
          then round(((line ->> 'value')::numeric), 2)
        else null
      end as amount
    from jsonb_array_elements(coalesce(p_compensation_lines, v_offer.compensation_lines, '[]'::jsonb)) as source(line)
  ),
  valid as (
    select *
    from normalized
    where amount is not null
      and amount > 0
      and label <> ''
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', id,
      'label', label,
      'category', category,
      'valueType', 'amount',
      'value', amount::text,
      'notes', notes
    ) order by id), '[]'::jsonb),
    coalesce(sum(case when category = 'earning' then amount else 0 end), 0),
    coalesce(sum(case when category = 'deduction' then amount else 0 end), 0)
  into v_compensation_lines, v_custom_earnings, v_custom_deductions
  from valid;

  v_base_salary := coalesce(p_base_salary, v_offer.base_salary);
  v_basic_salary := coalesce(p_basic_salary, v_offer.basic_salary, round(coalesce(v_base_salary, 0) * 0.7, 2));
  v_fuel_allowance := coalesce(p_fuel_allowance, v_offer.fuel_allowance, 0);
  v_extra_cost_of_living := coalesce(p_extra_cost_of_living, v_offer.extra_cost_of_living, 0);
  v_social_insurance := coalesce(p_social_insurance, v_offer.social_insurance, 0);
  v_taxes := coalesce(p_taxes, v_offer.taxes, 0);
  v_gross_salary := coalesce(p_gross_salary, v_offer.gross_salary, coalesce(v_base_salary, 0) + v_social_insurance + v_taxes);
  v_net_salary := greatest(0, coalesce(v_base_salary, 0) + v_extra_cost_of_living + v_fuel_allowance + v_custom_earnings - v_custom_deductions);

  if coalesce(v_base_salary, 0) <= 0 then
    raise exception 'Cannot approve offer without base salary.';
  end if;

  if v_offer.vacancy_id is not null then
    select pv.id
      into v_matching_vacancy_id
    from public.position_vacancies pv
    where pv.id = v_offer.vacancy_id
      and pv.status = 'open'
      and pv.department_id = v_offer.department_id
      and pv.position_id = v_offer.position_id
      and pv.line_id = v_offer.line_id
      and pv.area_id = v_offer.area_id
    limit 1
    for update;

    if v_matching_vacancy_id is null then
      raise exception 'Selected vacancy is no longer open or no longer matches this offer.';
    end if;
  else
    select count(*), max(pv.id)
      into v_legacy_match_count, v_matching_vacancy_id
    from public.position_vacancies pv
    where pv.status = 'open'
      and pv.department_id = v_offer.department_id
      and pv.position_id = v_offer.position_id
      and pv.line_id = v_offer.line_id
      and pv.area_id = v_offer.area_id
      and (
        pv.manager_hr_id = v_offer.manager_hr_id
        or pv.manager_hr_id is null
      );

    if v_legacy_match_count > 1 then
      raise exception 'Ambiguous vacancy match. Select an explicit vacancy before approving this offer.';
    end if;
  end if;

  v_employee_hr_id := nullif(trim(coalesce(p_employee_hr_id, v_offer.reserved_employee_hr_id, v_offer.employee_hr_id, '')), '');

  if v_employee_hr_id is null then
    select coalesce(name, ''), coalesce(code, '')
      into v_line_name, v_line_code
    from public.lines
    where id = v_offer.line_id;

    if position('anti' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'AI';
    elsif position('pedia' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'PD';
    elsif position('cns' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'CN';
    elsif position('office' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'OF';
    end if;

    loop
      v_attempt := v_attempt + 1;
      if v_attempt > 10 then
        raise exception 'Failed to generate a unique HR_ID for prefix %.', v_prefix;
      end if;

      select coalesce(max(candidate), 0) + 1
        into v_candidate
      from (
        select nullif(substring(upper(hr_id) from ('^' || v_prefix || '-([0-9]+)$')), '')::integer as candidate
        from public.employees
        where upper(hr_id) like v_prefix || '-%'
        union all
        select nullif(substring(upper(reserved_employee_hr_id) from ('^' || v_prefix || '-([0-9]+)$')), '')::integer as candidate
        from public.job_offers
        where reserved_employee_hr_id is not null
          and upper(reserved_employee_hr_id) like v_prefix || '-%'
      ) ids
      where candidate is not null;

      v_employee_hr_id := v_prefix || '-' || lpad(v_candidate::text, 4, '0');

      begin
        insert into public.employees (
          hr_id, full_name, work_email, mobile_number, job_title, hire_date,
          employment_status, manager_hr_id, department_id, line_id, area_id,
          position_id, base_salary, basic_salary, gross_salary, net_salary,
          fuel_allowance, extra_cost_of_living, social_insurance, taxes,
          payment_mode, created_at, updated_at
        ) values (
          v_employee_hr_id, v_offer.candidate_name, v_offer.candidate_email,
          v_offer.candidate_phone, v_offer.job_title, v_offer.start_date,
          'active', v_offer.manager_hr_id, v_offer.department_id, v_offer.line_id,
          v_offer.area_id, v_offer.position_id, v_base_salary, v_basic_salary,
          v_gross_salary, v_net_salary, v_fuel_allowance, v_extra_cost_of_living,
          v_social_insurance, v_taxes, 'two_parts', now(), now()
        );
        exit;
      exception
        when unique_violation then
          v_employee_hr_id := null;
      end;
    end loop;
  else
    if exists (
      select 1
      from public.employees
      where hr_id = v_employee_hr_id
        and hr_id <> coalesce(v_offer.employee_hr_id, '')
    ) then
      raise exception 'HR_ID % is already in use.', v_employee_hr_id;
    end if;

    insert into public.employees (
      hr_id, full_name, work_email, mobile_number, job_title, hire_date,
      employment_status, manager_hr_id, department_id, line_id, area_id,
      position_id, base_salary, basic_salary, gross_salary, net_salary,
      fuel_allowance, extra_cost_of_living, social_insurance, taxes,
      payment_mode, created_at, updated_at
    ) values (
      v_employee_hr_id, v_offer.candidate_name, v_offer.candidate_email,
      v_offer.candidate_phone, v_offer.job_title, v_offer.start_date,
      'active', v_offer.manager_hr_id, v_offer.department_id, v_offer.line_id,
      v_offer.area_id, v_offer.position_id, v_base_salary, v_basic_salary,
      v_gross_salary, v_net_salary, v_fuel_allowance, v_extra_cost_of_living,
      v_social_insurance, v_taxes, 'two_parts', now(), now()
    )
    on conflict (hr_id) do update
    set
      full_name = excluded.full_name,
      work_email = excluded.work_email,
      mobile_number = excluded.mobile_number,
      job_title = excluded.job_title,
      hire_date = excluded.hire_date,
      employment_status = excluded.employment_status,
      manager_hr_id = excluded.manager_hr_id,
      department_id = excluded.department_id,
      line_id = excluded.line_id,
      area_id = excluded.area_id,
      position_id = excluded.position_id,
      base_salary = excluded.base_salary,
      basic_salary = excluded.basic_salary,
      gross_salary = excluded.gross_salary,
      net_salary = excluded.net_salary,
      fuel_allowance = excluded.fuel_allowance,
      extra_cost_of_living = excluded.extra_cost_of_living,
      social_insurance = excluded.social_insurance,
      taxes = excluded.taxes,
      payment_mode = excluded.payment_mode,
      updated_at = now();
  end if;

  insert into public.employee_compensation (
    employee_hr_id, net_salary, comprehensive_wage, fuel_allowance,
    extra_cost_of_living, gross_salary, social_insurance, taxes,
    salary_details, payment_mode, updated_at
  ) values (
    v_employee_hr_id, v_net_salary, v_base_salary, v_fuel_allowance,
    v_extra_cost_of_living, v_gross_salary, v_social_insurance, v_taxes,
    v_compensation_lines, 'two_parts', now()
  )
  on conflict (employee_hr_id) do update
  set
    net_salary = excluded.net_salary,
    comprehensive_wage = excluded.comprehensive_wage,
    fuel_allowance = excluded.fuel_allowance,
    extra_cost_of_living = excluded.extra_cost_of_living,
    gross_salary = excluded.gross_salary,
    social_insurance = excluded.social_insurance,
    taxes = excluded.taxes,
    salary_details = excluded.salary_details,
    payment_mode = excluded.payment_mode,
    updated_at = now();

  if v_matching_vacancy_id is not null then
    update public.position_vacancies
    set status = 'filled',
        filled_by_hr_id = v_employee_hr_id,
        filled_at = now(),
        replacement_for_hr_id = null,
        note = 'Auto-closed by atomic offer approval for ' || v_employee_hr_id || '.',
        updated_at = now()
    where id = v_matching_vacancy_id;
  end if;

  update public.job_offers
  set employee_hr_id = v_employee_hr_id,
      reserved_employee_hr_id = v_employee_hr_id,
      onboarding_status = 'approved_hired',
      status = 'hired',
      base_salary = v_base_salary,
      basic_salary = v_basic_salary,
      gross_salary = v_gross_salary,
      net_salary = v_net_salary,
      salary_amount = v_net_salary,
      fuel_allowance = v_fuel_allowance,
      extra_cost_of_living = v_extra_cost_of_living,
      social_insurance = v_social_insurance,
      taxes = v_taxes,
      compensation_lines = v_compensation_lines,
      accepted_terms_snapshot = coalesce(
        accepted_terms_snapshot,
        jsonb_build_object(
          'candidateName', v_offer.candidate_name,
          'candidateEmail', v_offer.candidate_email,
          'jobTitle', v_offer.job_title,
          'startDate', v_offer.start_date,
          'departmentId', v_offer.department_id,
          'positionId', v_offer.position_id,
          'lineId', v_offer.line_id,
          'areaId', v_offer.area_id,
          'vacancyId', coalesce(v_offer.vacancy_id, v_matching_vacancy_id),
          'baseSalary', v_base_salary,
          'basicSalary', v_basic_salary,
          'grossSalary', v_gross_salary,
          'netSalary', v_net_salary,
          'fuelAllowance', v_fuel_allowance,
          'extraCostOfLiving', v_extra_cost_of_living,
          'socialInsurance', v_social_insurance,
          'taxes', v_taxes,
          'compensationLines', v_compensation_lines,
          'acceptedAt', v_offer.accepted_at,
          'approvedAt', now()
        )
      ),
      approval_repair_status = 'pending_post_approval',
      approval_repair_error = null,
      updated_at = now()
  where id = v_offer.id;

  insert into public.job_offer_audit_logs (
    offer_id, action, actor_type, actor_reference, details
  ) values (
    v_offer.id,
    'hire_approved',
    'hr',
    p_approved_by_hr_id,
    jsonb_build_object(
      'employeeHrId', v_employee_hr_id,
      'vacancyId', v_matching_vacancy_id,
      'status', 'hired',
      'customEarnings', v_custom_earnings,
      'customDeductions', v_custom_deductions,
      'atomic', true
    )
  );

  return jsonb_build_object(
    'already_hired', false,
    'employee_hr_id', v_employee_hr_id,
    'offer_id', v_offer.id,
    'vacancy_id', v_matching_vacancy_id
  );
end;
$function$;
revoke execute on function private.phx_approve_accepted_offer_v2(p_offer_id uuid, p_approved_by_hr_id text, p_employee_hr_id text, p_gross_salary numeric, p_fuel_allowance numeric, p_extra_cost_of_living numeric, p_base_salary numeric, p_basic_salary numeric, p_net_salary numeric, p_social_insurance numeric, p_taxes numeric, p_compensation_lines jsonb) from public, anon, authenticated;
grant execute on function private.phx_approve_accepted_offer_v2(p_offer_id uuid, p_approved_by_hr_id text, p_employee_hr_id text, p_gross_salary numeric, p_fuel_allowance numeric, p_extra_cost_of_living numeric, p_base_salary numeric, p_basic_salary numeric, p_net_salary numeric, p_social_insurance numeric, p_taxes numeric, p_compensation_lines jsonb) to service_role;

-- private.phx_reserve_offer_employee_hr_id_v2: md5(prosrc) on production 38d8de12f9a21c41140644505b0f3ca1
CREATE OR REPLACE FUNCTION private.phx_reserve_offer_employee_hr_id_v2(p_offer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_offer public.job_offers%rowtype;
  v_prefix text := 'PH';
  v_line_name text;
  v_line_code text;
  v_candidate integer;
  v_employee_hr_id text;
  v_attempt integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('phx_offer_hr_id_generation'));

  select *
    into v_offer
  from public.job_offers
  where id = p_offer_id
  for update;

  if not found then
    raise exception 'Offer not found.';
  end if;

  v_employee_hr_id := nullif(trim(coalesce(v_offer.reserved_employee_hr_id, v_offer.employee_hr_id, '')), '');

  if v_employee_hr_id is not null then
    return jsonb_build_object(
      'employee_hr_id', v_employee_hr_id,
      'offer_id', v_offer.id
    );
  end if;

  if v_offer.status not in ('sent', 'accepted') then
    raise exception 'Only sent or accepted offers can reserve an employee HR ID.';
  end if;

  if v_offer.line_id is not null then
    select coalesce(name, ''), coalesce(code, '')
      into v_line_name, v_line_code
    from public.lines
    where id = v_offer.line_id;

    if position('anti' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'AI';
    elsif position('pedia' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'PD';
    elsif position('cns' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'CN';
    elsif position('office' in lower(v_line_name || ' ' || v_line_code)) > 0 then
      v_prefix := 'OF';
    end if;
  end if;

  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 10 then
      raise exception 'Failed to reserve a unique HR_ID for prefix %.', v_prefix;
    end if;

    select coalesce(max(candidate), 0) + 1
      into v_candidate
    from (
      select nullif(substring(upper(hr_id) from ('^' || v_prefix || '-([0-9]+)$')), '')::integer as candidate
      from public.employees
      where upper(hr_id) like v_prefix || '-%'
      union all
      select nullif(substring(upper(reserved_employee_hr_id) from ('^' || v_prefix || '-([0-9]+)$')), '')::integer as candidate
      from public.job_offers
      where reserved_employee_hr_id is not null
        and upper(reserved_employee_hr_id) like v_prefix || '-%'
      union all
      select nullif(substring(upper(employee_hr_id) from ('^' || v_prefix || '-([0-9]+)$')), '')::integer as candidate
      from public.job_offers
      where employee_hr_id is not null
        and upper(employee_hr_id) like v_prefix || '-%'
    ) ids
    where candidate is not null;

    v_employee_hr_id := v_prefix || '-' || lpad(v_candidate::text, 4, '0');

    begin
      update public.job_offers
      set reserved_employee_hr_id = v_employee_hr_id,
          updated_at = now()
      where id = v_offer.id;
      exit;
    exception
      when unique_violation then
        v_employee_hr_id := null;
    end;
  end loop;

  insert into public.job_offer_audit_logs (
    offer_id, action, actor_type, actor_reference, details
  ) values (
    v_offer.id,
    'employee_hr_id_reserved',
    'system',
    null,
    jsonb_build_object('employeeHrId', v_employee_hr_id)
  );

  return jsonb_build_object(
    'employee_hr_id', v_employee_hr_id,
    'offer_id', v_offer.id
  );
end;
$function$;
revoke execute on function private.phx_reserve_offer_employee_hr_id_v2(p_offer_id uuid) from public, anon, authenticated;
grant execute on function private.phx_reserve_offer_employee_hr_id_v2(p_offer_id uuid) to service_role;

-- public.phx_approve_accepted_offer: md5(prosrc) on production 5852ad6ec9b7d85d1241b9378d2046be
CREATE OR REPLACE FUNCTION public.phx_approve_accepted_offer(p_offer_id uuid, p_approved_by_hr_id text DEFAULT NULL::text, p_employee_hr_id text DEFAULT NULL::text, p_gross_salary numeric DEFAULT NULL::numeric, p_fuel_allowance numeric DEFAULT NULL::numeric, p_extra_cost_of_living numeric DEFAULT NULL::numeric, p_base_salary numeric DEFAULT NULL::numeric, p_basic_salary numeric DEFAULT NULL::numeric, p_net_salary numeric DEFAULT NULL::numeric, p_social_insurance numeric DEFAULT NULL::numeric, p_taxes numeric DEFAULT NULL::numeric, p_compensation_lines jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'private'
AS $function$
  select private.phx_approve_accepted_offer_v2(
    p_offer_id,
    p_approved_by_hr_id,
    p_employee_hr_id,
    p_gross_salary,
    p_fuel_allowance,
    p_extra_cost_of_living,
    p_base_salary,
    p_basic_salary,
    p_net_salary,
    p_social_insurance,
    p_taxes,
    p_compensation_lines
  );
$function$;
revoke execute on function public.phx_approve_accepted_offer(p_offer_id uuid, p_approved_by_hr_id text, p_employee_hr_id text, p_gross_salary numeric, p_fuel_allowance numeric, p_extra_cost_of_living numeric, p_base_salary numeric, p_basic_salary numeric, p_net_salary numeric, p_social_insurance numeric, p_taxes numeric, p_compensation_lines jsonb) from public, anon, authenticated;
grant execute on function public.phx_approve_accepted_offer(p_offer_id uuid, p_approved_by_hr_id text, p_employee_hr_id text, p_gross_salary numeric, p_fuel_allowance numeric, p_extra_cost_of_living numeric, p_base_salary numeric, p_basic_salary numeric, p_net_salary numeric, p_social_insurance numeric, p_taxes numeric, p_compensation_lines jsonb) to service_role;

-- public.phx_reserve_offer_employee_hr_id: md5(prosrc) on production 1793ac4190c1b954365e4a9e4990e884
CREATE OR REPLACE FUNCTION public.phx_reserve_offer_employee_hr_id(p_offer_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'private'
AS $function$
  select private.phx_reserve_offer_employee_hr_id_v2(p_offer_id);
$function$;
revoke execute on function public.phx_reserve_offer_employee_hr_id(p_offer_id uuid) from public, anon, authenticated;
grant execute on function public.phx_reserve_offer_employee_hr_id(p_offer_id uuid) to service_role;

-- public.accept_offer_and_create_employee: md5(prosrc) on production f19dfdf341c443c988d872025bc4dfc2
CREATE OR REPLACE FUNCTION public.accept_offer_and_create_employee(p_offer_id uuid, p_hr_id text, p_hire_date date DEFAULT NULL::date, p_birth_date date DEFAULT NULL::date, p_contract_start_date date DEFAULT NULL::date, p_contract_renewal_date date DEFAULT NULL::date, p_probation_end_date date DEFAULT NULL::date)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o record;
  v_hire_date date;
  v_hr_id text;
begin
  select * into o
  from public.job_offers
  where id = p_offer_id;

  if not found then
    raise exception 'Offer % not found', p_offer_id;
  end if;

  if o.status not in ('sent','accepted') then
    raise exception 'Offer % is not in a valid status for acceptance. Current status: %', p_offer_id, o.status;
  end if;

  v_hr_id := trim(p_hr_id);
  if v_hr_id is null or v_hr_id = '' then
    raise exception 'HR_ID is required';
  end if;

  if exists (select 1 from public.employees where hr_id = v_hr_id)
     and coalesce(o.employee_hr_id, '') <> v_hr_id then
    raise exception 'HR_ID % already exists in employees', v_hr_id;
  end if;

  v_hire_date := coalesce(p_hire_date, o.start_date, (now() at time zone 'Africa/Cairo')::date);

  insert into public.employees (
    hr_id,
    full_name,
    work_email,
    mobile_number,
    job_title,
    hire_date,
    employment_status,
    manager_hr_id,
    department_id,
    line_id,
    area_id,
    position_id,
    birth_date,
    contract_start_date,
    contract_renewal_date,
    probation_end_date,
    onboarding_source,
    onboarding_status,
    payroll_eligible,
    organogram_visible,
    created_at,
    updated_at
  )
  values (
    v_hr_id,
    o.candidate_name,
    o.candidate_email,
    o.candidate_phone,
    o.job_title,
    v_hire_date,
    'active',
    o.manager_hr_id,
    o.department_id,
    o.line_id,
    o.area_id,
    o.position_id,
    p_birth_date,
    coalesce(p_contract_start_date, v_hire_date),
    p_contract_renewal_date,
    p_probation_end_date,
    'job_offer',
    'active',
    true,
    true,
    now(),
    now()
  )
  on conflict (hr_id) do update
  set
    full_name = excluded.full_name,
    work_email = excluded.work_email,
    mobile_number = excluded.mobile_number,
    job_title = excluded.job_title,
    hire_date = excluded.hire_date,
    employment_status = 'active',
    manager_hr_id = excluded.manager_hr_id,
    department_id = excluded.department_id,
    line_id = excluded.line_id,
    area_id = excluded.area_id,
    position_id = excluded.position_id,
    birth_date = coalesce(excluded.birth_date, public.employees.birth_date),
    contract_start_date = coalesce(excluded.contract_start_date, public.employees.contract_start_date),
    contract_renewal_date = coalesce(excluded.contract_renewal_date, public.employees.contract_renewal_date),
    probation_end_date = coalesce(excluded.probation_end_date, public.employees.probation_end_date),
    onboarding_source = 'job_offer',
    onboarding_status = 'active',
    payroll_eligible = true,
    organogram_visible = true,
    updated_at = now();

  insert into public.employee_compensation (
    employee_hr_id,
    gross_salary,
    net_salary,
    created_at,
    updated_at
  )
  values (
    v_hr_id,
    o.salary_amount,
    o.salary_amount,
    now(),
    now()
  )
  on conflict (employee_hr_id) do update
  set
    gross_salary = coalesce(excluded.gross_salary, public.employee_compensation.gross_salary),
    net_salary = coalesce(excluded.net_salary, public.employee_compensation.net_salary),
    updated_at = now();

  insert into public.employee_history (
    employee_hr_id,
    event_type,
    effective_from,
    department_id,
    line_id,
    area_id,
    position_id,
    note,
    created_at
  )
  values (
    v_hr_id,
    'hired_from_offer',
    v_hire_date,
    o.department_id,
    o.line_id,
    o.area_id,
    o.position_id,
    'Created from accepted job offer ' || coalesce(o.offer_code, o.id::text),
    now()
  );

  update public.job_offers
  set
    status = 'accepted',
    accepted_at = coalesce(accepted_at, now()),
    employee_hr_id = v_hr_id,
    onboarding_status = 'employee_created',
    updated_at = now()
  where id = p_offer_id;

  insert into public.job_offer_audit_logs (offer_id, action, actor_type, actor_reference, details, created_at)
  values (
    p_offer_id,
    'employee_created',
    'system',
    v_hr_id,
    jsonb_build_object('hr_id', v_hr_id, 'hire_date', v_hire_date),
    now()
  );

  perform public.generate_employee_lifecycle_notifications(v_hr_id);

  return v_hr_id;
end;
$function$;
revoke execute on function public.accept_offer_and_create_employee(p_offer_id uuid, p_hr_id text, p_hire_date date, p_birth_date date, p_contract_start_date date, p_contract_renewal_date date, p_probation_end_date date) from public, anon, authenticated;
grant execute on function public.accept_offer_and_create_employee(p_offer_id uuid, p_hr_id text, p_hire_date date, p_birth_date date, p_contract_start_date date, p_contract_renewal_date date, p_probation_end_date date) to service_role;

-- public.fn_get_audit_module_counts: md5(prosrc) on production d640086dff28873eb483976ed94e629e
CREATE OR REPLACE FUNCTION public.fn_get_audit_module_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'total', count(*),
    'auth', count(*) filter (where module = 'auth'),
    'access', count(*) filter (where module = 'access'),
    'coaching', count(*) filter (where module = 'coaching'),
    'recruitment', count(*) filter (where module = 'recruitment'),
    'outstation', count(*) filter (where module = 'outstation'),
    'sales', count(*) filter (where module = 'sales'),
    'governance', count(*) filter (where module = 'governance')
  ) into v_result
  from public.v_unified_audit_logs;
  
  return v_result;
end;
$function$;
revoke execute on function public.fn_get_audit_module_counts() from public, anon, authenticated;
grant execute on function public.fn_get_audit_module_counts() to authenticated, service_role;

commit;
