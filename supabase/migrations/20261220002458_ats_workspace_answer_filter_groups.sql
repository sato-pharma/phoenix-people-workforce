-- ats_workspace_answer_filter_groups
--
-- WHAT THIS CHANGES: the workspace's More filters answer lists. Two helper functions and one change
-- to ats_workspace_filter's answers check:
--   * public.ats_answer_norm(text) — lower case, runs of spaces made one, surrounding spaces and
--     quotes dropped. A ticked value matches every answer that reads the same under it, so
--     "Negotiable", "negotiable" and "\"negotiable\"" are one tile (the screen groups by the same rule,
--     answerFilterGroupKey in answer-chips.ts).
--   * public.ats_salary_band(text) — the band an expected salary falls in, read from its first
--     figure: Arabic digits read, "20.000" and "20,000" are 20000, "20k" and a figure under 1000
--     ("15", "16-18") are thousands; no figure reads "negotiable" when it says so, else "other".
--     The salary filter offers these bands instead of ~170 typed figures.
--   * the answers check in ats_workspace_filter uses both, reading each answer once.
-- WHY: the 19 Dec 2026 walk-through: the salary filter listed about 170 typed figures, one tile per
-- spelling, and "Negotiable" and "negotiable" were two tiles that each found only half.
-- ROLLBACK: re-apply ats_workspace_filter from 20261220002211_ats_workspace_search_folds_arabic.sql,
-- then drop function public.ats_salary_band(text) and public.ats_answer_norm(text).
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- No data is written by this migration; it adds two pure functions and replaces one.

begin;

create or replace function public.ats_answer_norm(p_text text)
 returns text
 language sql
 immutable parallel safe
 set search_path to ''
as $function$
  select lower(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'), ' "''“”'))
$function$;

create or replace function public.ats_salary_band(p_text text)
 returns text
 language sql
 immutable parallel safe
 set search_path to ''
as $function$
  with t as (
    select lower(translate(coalesce(p_text, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')) as s
  ),
  m as (
    select s, regexp_match(s, '(\d[\d,]*(?:\.\d+)?)\s*(k)?') as g from t
  ),
  n as (
    select s, g,
      case
        when g is null then null
        when g[1] ~ '^\d{1,3}(\.\d{3})+$' then replace(g[1], '.', '')::numeric
        else nullif(replace(g[1], ',', ''), '')::numeric
      end as raw
    from m
  ),
  v as (
    select s, case when raw is null then null when raw < 1000 then raw * 1000 else raw end as amount from n
  )
  select case
    when amount is null then case when s ~ '(negotiab|تفاوض|market)' then 'negotiable' else 'other' end
    when amount <= 0 then 'other'
    when amount < 10000 then 'under_10000'
    when amount < 15000 then '10000_14999'
    when amount < 20000 then '15000_19999'
    when amount < 30000 then '20000_29999'
    else '30000_plus'
  end
  from v
$function$;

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
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'interview_calendar') then lower(c.source)
        else 'other'
      end
    ) = any(pr.sources))
    and (pr.exclude_sources is null or (
      case
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'interview_calendar') then lower(c.source)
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
