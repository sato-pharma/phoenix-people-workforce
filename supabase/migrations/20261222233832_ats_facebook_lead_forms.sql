-- ats_facebook_lead_forms
--
-- WHAT THIS CHANGES: Facebook lead forms become a way an applicant arrives.
--   * ats_inbound_intake_queue and ats_cv_intake_events accept the channel 'facebook'.
--   * ats_candidate_placements accepts placed_by 'facebook' (filed from the answers on the form).
--   * ats_workspace_filter counts 'facebook' as a source of its own, beside whatsapp, email, website and
--     interview_calendar, instead of folding it into "Added by hand". Nothing else in it changes.
-- WHY: the owner, 22 Dec 2026: "Facebook lead forms (hiring): someone who taps a hiring ad becomes a
-- candidate at once. build it".
-- ROLLBACK: re-apply ats_workspace_filter from 20261220002458_ats_workspace_answer_filter_groups.sql, then
-- put the three checks back without 'facebook' (only possible while no row carries it).
--
-- No data is written, and every row already stored passes the wider checks.

begin;

alter table public.ats_inbound_intake_queue
  drop constraint if exists ats_inbound_intake_queue_channel_check,
  add constraint ats_inbound_intake_queue_channel_check
    check (channel = any (array['whatsapp'::text, 'email'::text, 'facebook'::text]));

alter table public.ats_cv_intake_events
  drop constraint if exists ats_cv_intake_events_channel_check,
  add constraint ats_cv_intake_events_channel_check
    check (channel = any (array['email'::text, 'whatsapp'::text, 'website'::text, 'facebook'::text]));

alter table public.ats_candidate_placements
  drop constraint if exists ats_candidate_placements_placed_by_check,
  add constraint ats_candidate_placements_placed_by_check
    check (placed_by = any (array['whatsapp'::text, 'website'::text, 'facebook'::text, 'hr'::text, 'migration'::text]));

CREATE OR REPLACE FUNCTION public.ats_workspace_filter(p jsonb)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with pr as (
    select
      coalesce(array(select jsonb_array_elements_text(coalesce(p->'allowed_tabs', '[]'::jsonb))), '{}'::text[]) as allowed_tabs,
      coalesce((p->>'hide_hr_people')::boolean, false) as hide_hr_people,
      nullif(p->>'tab', '') as tab,
      nullif(p->>'region', '') as region,
      nullif(p->>'area', '') as area,
      case when jsonb_typeof(p->'statuses') = 'array' and jsonb_array_length(p->'statuses') > 0 then array(select jsonb_array_elements_text(p->'statuses')) end as statuses,
      case when jsonb_typeof(p->'exclude_statuses') = 'array' and jsonb_array_length(p->'exclude_statuses') > 0 then array(select jsonb_array_elements_text(p->'exclude_statuses')) end as exclude_statuses,
      case when jsonb_typeof(p->'sources') = 'array' and jsonb_array_length(p->'sources') > 0 then array(select jsonb_array_elements_text(p->'sources')) end as sources,
      case when jsonb_typeof(p->'exclude_sources') = 'array' and jsonb_array_length(p->'exclude_sources') > 0 then array(select jsonb_array_elements_text(p->'exclude_sources')) end as exclude_sources,
      nullif(p->>'from', '')::timestamptz as from_at,
      nullif(p->>'to', '')::timestamptz as to_at,
      case when p ? 'answers' and jsonb_typeof(p->'answers') = 'object' then p->'answers' end as answers,
      nullif(p->>'missing', '')::boolean as missing,
      case when jsonb_typeof(p->'call_results') = 'array' and jsonb_array_length(p->'call_results') > 0 then array(select jsonb_array_elements_text(p->'call_results')) end as call_results,
      case when jsonb_typeof(p->'exclude_call_results') = 'array' and jsonb_array_length(p->'exclude_call_results') > 0 then array(select jsonb_array_elements_text(p->'exclude_call_results')) end as exclude_call_results,
      nullif(p->>'returned', '')::boolean as returned,
      nullif(p->>'overdue', '')::boolean as overdue,
      coalesce(nullif(p->>'overdue_shortlist_days', '')::int, 14) as overdue_shortlist_days,
      coalesce(nullif(p->>'overdue_sent_days', '')::int, 7) as overdue_sent_days,
      case when jsonb_typeof(p->'folder_ids') = 'array' and jsonb_array_length(p->'folder_ids') > 0 then array(select jsonb_array_elements_text(p->'folder_ids'))::uuid[] end as folder_ids,
      coalesce(nullif(p->>'archived', ''), 'exclude') as archived,
      nullif(btrim(coalesce(p->>'search', '')), '') as search,
      case when jsonb_typeof(p->'search_ids') = 'array' and jsonb_array_length(p->'search_ids') > 0 then array(select jsonb_array_elements_text(p->'search_ids'))::uuid[] end as search_ids,
      case when p ? 'candidate_ids' then array(select jsonb_array_elements_text(p->'candidate_ids'))::uuid[] end as candidate_ids
  )
  select c.id
  from public.ats_candidates c
  cross join pr
  where
    -- the Talent Acquisition fence, by person
    (not pr.hide_hr_people or (
      coalesce(c.declared_role_family, '') not in ('hr_section_head', 'talent_acquisition', 'personnel', 'human_resources')
      and not exists (
        select 1 from public.ats_candidate_placements hp
        where hp.candidate_id = c.id and hp.role_tab in ('hr_section_head', 'talent_acquisition', 'personnel')
      )
    ))
    -- the tab: only a WHOLE placement files a CV (owner, 2026-11-15); without one it is Needs placing
    and (
      case
        when pr.tab is null then (
          exists (select 1 from public.ats_candidate_placements ap
                  where ap.candidate_id = c.id and ap.role_tab = any(pr.allowed_tabs)
                    and (case ap.role_tab when 'medical_rep' then nullif(btrim(coalesce(ap.region_code, '')), '') is not null and nullif(btrim(coalesce(ap.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(ap.region_code, '')), '') is not null else true end))
          or ('needs_placing' = any(pr.allowed_tabs)
              and not exists (select 1 from public.ats_candidate_placements np
                              where np.candidate_id = c.id
                                and (case np.role_tab when 'medical_rep' then nullif(btrim(coalesce(np.region_code, '')), '') is not null and nullif(btrim(coalesce(np.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(np.region_code, '')), '') is not null else true end)))
        )
        when pr.tab = 'needs_placing' then (
          'needs_placing' = any(pr.allowed_tabs)
          and not exists (select 1 from public.ats_candidate_placements np
                          where np.candidate_id = c.id
                            and (case np.role_tab when 'medical_rep' then nullif(btrim(coalesce(np.region_code, '')), '') is not null and nullif(btrim(coalesce(np.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(np.region_code, '')), '') is not null else true end))
        )
        else (
          pr.tab = any(pr.allowed_tabs)
          and exists (
            select 1 from public.ats_candidate_placements tp
            where tp.candidate_id = c.id
              and tp.role_tab = pr.tab
              and (case tp.role_tab when 'medical_rep' then nullif(btrim(coalesce(tp.region_code, '')), '') is not null and nullif(btrim(coalesce(tp.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(tp.region_code, '')), '') is not null else true end)
              and (
                pr.region is null
                or (pr.region = 'unspecified' and (
                      (tp.role_tab = 'medical_rep' and tp.area_code is null)
                      or (tp.role_tab <> 'medical_rep' and tp.region_code is null)))
                or (pr.region <> 'unspecified' and tp.region_code = pr.region
                    and (tp.role_tab <> 'medical_rep' or tp.area_code is not null))
              )
              and (pr.area is null or tp.area_code = pr.area)
          )
        )
      end
    )
    and (case pr.archived
           when 'only' then c.archived_at is not null
           when 'include' then true
           else c.archived_at is null
         end)
    and (pr.statuses is null or c.status = any(pr.statuses))
    -- hide: a candidate with no status reads as 'new', the same key ats_workspace_counts uses
    and (pr.exclude_statuses is null or coalesce(c.status, 'new') <> all(pr.exclude_statuses))
    and (pr.sources is null or (
      case
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'facebook', 'interview_calendar') then lower(c.source)
        else 'other'
      end
    ) = any(pr.sources))
    and (pr.exclude_sources is null or (
      case
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'facebook', 'interview_calendar') then lower(c.source)
        else 'other'
      end
    ) <> all(pr.exclude_sources))
    and (pr.from_at is null or c.created_at >= pr.from_at)
    and (pr.to_at is null or c.created_at < pr.to_at)
    -- an answer matches a ticked value however it was capitalised, spaced or quoted, and a salary
    -- matches its band ("band:15000_19999"), read by ats_salary_band (19 Dec 2026 walk-through)
    and (pr.answers is null or not exists (
      select 1 from jsonb_each(pr.answers) a
      cross join lateral (select public.ats_candidate_answer_value(c, a.key) as v) av
      where jsonb_typeof(a.value) = 'array'
        and jsonb_array_length(a.value) > 0
        and not (
          (av.v is null and a.value ? '__missing__')
          or (av.v is not null and exists (
            select 1 from jsonb_array_elements_text(a.value) w(x)
            where public.ats_answer_norm(w.x) = public.ats_answer_norm(av.v)
               or (w.x like 'band:%' and w.x = 'band:' || public.ats_salary_band(av.v))
          ))
        )
    ))
    and (pr.missing is null
         or (pr.missing and coalesce(cardinality(c.missing_answer_keys), 0) > 0)
         or (not pr.missing and c.missing_answer_keys is not null and cardinality(c.missing_answer_keys) = 0))
    and (pr.call_results is null or exists (
      select 1 from (
        select r.result from public.ats_candidate_call_results r
        where r.candidate_id = c.id
        order by r.created_at desc, r.id desc
        limit 1
      ) latest
      where latest.result = any(pr.call_results)
    ))
    -- hide: only the LATEST call result counts; a candidate never called stays in
    and (pr.exclude_call_results is null or not exists (
      select 1 from (
        select r.result from public.ats_candidate_call_results r
        where r.candidate_id = c.id
        order by r.created_at desc, r.id desc
        limit 1
      ) latest
      where latest.result = any(pr.exclude_call_results)
    ))
    and (pr.returned is null
         or (pr.returned = exists (select 1 from public.ats_v_candidate_returns rv where rv.candidate_id = c.id)))
    and (pr.overdue is null or pr.overdue = (
      (c.status = 'shortlisted'
        and coalesce(c.status_changed_at, c.created_at) < now() - make_interval(days => pr.overdue_shortlist_days))
      or (c.status = 'sent_to_manager'
        and coalesce(
              (select max(s.sent_at) from public.ats_candidate_manager_sends s where s.candidate_id = c.id),
              c.status_changed_at, c.created_at
            ) < now() - make_interval(days => pr.overdue_sent_days))
    ))
    and (pr.folder_ids is null or exists (
      select 1 from public.ats_cv_folder_items fi
      where fi.candidate_id = c.id and fi.folder_id = any(pr.folder_ids)
    ))
    and (pr.candidate_ids is null or c.id = any(pr.candidate_ids))
    and (pr.search is null and pr.search_ids is null
      or (pr.search is not null and (
            c.full_name ilike '%' || pr.search || '%'
            -- Arabic spelled either way: احمد finds أحمد, ى/ي and ة/ه alike (19 Dec 2026 walk-through)
            or public.phx_arabic_fold(c.full_name) like '%' || public.phx_arabic_fold(pr.search) || '%'
            or c.email_norm ilike '%' || lower(pr.search) || '%'
            or (length(regexp_replace(pr.search, '\D', '', 'g')) >= 4
                and c.phone_norm like '%' || regexp_replace(pr.search, '\D', '', 'g') || '%')
          ))
      or (pr.search_ids is not null and c.id = any(pr.search_ids)))
$function$;

revoke execute on function public.ats_workspace_filter(jsonb) from public, anon, authenticated;
grant execute on function public.ats_workspace_filter(jsonb) to service_role;

commit;
