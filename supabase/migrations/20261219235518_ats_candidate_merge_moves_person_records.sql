-- ats_candidate_merge_moves_person_records
--
-- WHAT THIS CHANGES: public.phx_merge_ats_candidates (one transaction for every write of a
--   candidate merge) now carries eight more things that belong to the person onto the record being
--   kept, instead of leaving them to the foreign key:
--     COPIED, every column verbatim (step 4): ats_mr_hiring_step_results and
--       ats_mr_hiring_recommendations. Both are append-only (phx_ats_mr_hiring_append_only refuses an
--       UPDATE), so they cannot be re-pointed; the originals still go with the duplicate by the cascade
--       that trigger allows. Each area-manager notice about a result is pointed at the result's copy.
--     re-pointed whole (step 3): ats_mr_area_manager_notices, ats_candidate_call_results (CASCADE until
--       now, so deleted with the duplicate), ats_interview_request_items, ats_whatsapp_template_sends,
--       whatsapp_inbox_conversations (SET NULL until now, so left pointing at nobody);
--     re-linked by its own column (step 5): whatsapp_inbox_messages.saved_to_candidate_id.
--   None of the moved tables has a unique index on the candidate column, so no move can be refused.
--   Nothing else in the function changes. No table, column or row is changed by this file.
-- WHY: reviewed 19 Dec 2026 after the tab filing was found cascading away (20261219233252). The
--   Medical Rep interview result holds the rating, the comment and the area HR confirmed at the 1st
--   interview, which outranks the tab filing — a merge deleted it. The owner: "Move the 8 tables".
--   The two CV meaning-search tables stay with the foreign key on purpose: derived, one row per
--   candidate, rebuilt for the kept record by the meaning-search refresh.
-- ROLLBACK: re-apply 20261219233252_ats_candidate_merge_keeps_placements.sql (the function as it was)
--   and revert childTables / copiedVerbatimTables / linkedByOwnColumn in candidate-merge-service.ts.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create or replace function public.phx_merge_ats_candidates(
  p_survivor_id uuid,
  p_duplicate_id uuid,
  p_borrow jsonb,
  p_status_event_provenance text,
  p_comment_provenance text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  -- The ONLY columns a merge may write onto the survivor: mergeableFields (candidate-merge.ts),
  -- the three _norm twins borrowedPayload adds, and screening_extra_answers. `status`, `notes`,
  -- `source` and the rest are deliberately absent — a borrowed status would undo a decision.
  v_allowed constant text[] := array[
    'national_id', 'email', 'phone', 'whatsapp', 'linkedin_url', 'nationality', 'date_of_birth',
    'place_of_birth', 'gender', 'marital_status', 'military_status', 'address', 'governorate',
    'current_job_title', 'applied_for_job_title', 'applied_for_evidence', 'professional_summary',
    'current_employer', 'current_role_responsibilities', 'years_experience', 'expected_salary',
    'declared_expected_salary', 'declared_background', 'declared_experience', 'notice_period',
    'cv_reference_name', 'cv_external_url', 'faculty', 'university', 'degree', 'graduation_year',
    'grade', 'medical_rep_employer', 'medical_rep_experience_from', 'medical_rep_experience_to',
    'offer_id',
    'email_norm', 'phone_norm', 'national_id_norm',
    'screening_extra_answers'
  ];
  -- Exactly the characters JavaScript's String.prototype.trim() removes (WhiteSpace + LineTerminator),
  -- so a copied note is trimmed the way describeCopiedHistoryLine trimmed it.
  v_ws constant text :=
    chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) || chr(160) || chr(5760)
    || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198)
    || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233) || chr(8239)
    || chr(8287) || chr(12288) || chr(65279);
  v_first uuid;
  v_second uuid;
  v_uuid_ids uuid[];
  v_big_ids bigint[];
  v_text_ids text[];
  v_moved integer;
  v_filled integer;
  v_count integer;
  v_deduped jsonb := '{}'::jsonb;
  v_reassigned jsonb := '{}'::jsonb;
  v_copied jsonb := '{}'::jsonb;
  v_relinked jsonb := '{}'::jsonb;
  v_bad text[];
  v_set text;
  v_candidate jsonb := null;
  v_result public.ats_mr_hiring_step_results%rowtype;
  v_new_id bigint;
begin
  if p_survivor_id is null or p_duplicate_id is null then
    raise exception 'Both the candidate to keep and the duplicate are required.' using errcode = '22023';
  end if;
  if p_survivor_id = p_duplicate_id then
    raise exception 'A candidate cannot be merged into itself.' using errcode = '22023';
  end if;
  if coalesce(p_status_event_provenance, '') = '' or coalesce(p_comment_provenance, '') = '' then
    raise exception 'phx_merge_ats_candidates: both provenance lines are required' using errcode = '22023';
  end if;
  if p_borrow is not null and jsonb_typeof(p_borrow) <> 'object' then
    raise exception 'phx_merge_ats_candidates: p_borrow must be a jsonb object' using errcode = '22023';
  end if;
  select array_agg(k order by k) into v_bad
    from jsonb_object_keys(coalesce(p_borrow, '{}'::jsonb)) k
   where k <> all (v_allowed);
  if v_bad is not null then
    raise exception 'phx_merge_ats_candidates: these columns may not be written by a merge: %', v_bad
      using errcode = '22023';
  end if;

  -- ── THE LOCK — both rows, lowest id first, so two merges touching the same pair queue rather
  -- than deadlock. A row that is gone by now refuses the whole merge before anything is written.
  -- TypeScript read BOTH rows a moment before calling this, so a row missing HERE is a lost race
  -- (a concurrent merge or delete), never an unknown id: it raises its own SQLSTATE, PX409, which
  -- mergeCandidates turns into a 409 the recruiter can act on (refresh and try again).
  v_first := least(p_survivor_id, p_duplicate_id);
  v_second := greatest(p_survivor_id, p_duplicate_id);
  perform 1 from public.ats_candidates where id = v_first for update;
  if not found then
    raise exception 'phx_merge_ats_candidates: candidate % was merged or deleted by a concurrent change', v_first
      using errcode = 'PX409';
  end if;
  perform 1 from public.ats_candidates where id = v_second for update;
  if not found then
    raise exception 'phx_merge_ats_candidates: candidate % was merged or deleted by a concurrent change', v_second
      using errcode = 'PX409';
  end if;

  -- ── STEP 2 — the six tables UNIQUE on (candidate_id, key). A duplicate row whose key the
  -- survivor already holds is BLOCKED (the survivor's own row wins); every other row moves. A NULL
  -- or empty key never blocks. Mirrors dedupedChildTables / splitRowsByExistingKey exactly.

  -- ats_candidate_manager_sends — unique (candidate_id, manager_hr_id); FK cascades the blocked rows.
  select coalesce(array_agg(d.id), '{}') into v_uuid_ids
    from public.ats_candidate_manager_sends d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.manager_hr_id::text, '') <> ''
     and exists (
       select 1 from public.ats_candidate_manager_sends s
        where s.candidate_id = p_survivor_id and s.manager_hr_id = d.manager_hr_id
     );
  update public.ats_candidate_manager_sends
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and id <> all (v_uuid_ids);
  get diagnostics v_moved = row_count;
  v_deduped := v_deduped || jsonb_build_object('ats_candidate_manager_sends',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_uuid_ids)));

  -- ats_candidate_manager_folders — unique (candidate_id, manager_hr_id_norm); NO foreign key, so
  -- the blocked rows are deleted here or they outlive the duplicate as orphans.
  select coalesce(array_agg(d.id), '{}') into v_big_ids
    from public.ats_candidate_manager_folders d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.manager_hr_id_norm::text, '') <> ''
     and exists (
       select 1 from public.ats_candidate_manager_folders s
        where s.candidate_id = p_survivor_id and s.manager_hr_id_norm = d.manager_hr_id_norm
     );
  update public.ats_candidate_manager_folders
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and id <> all (v_big_ids);
  get diagnostics v_moved = row_count;
  delete from public.ats_candidate_manager_folders
   where candidate_id = p_duplicate_id and id = any (v_big_ids);
  v_deduped := v_deduped || jsonb_build_object('ats_candidate_manager_folders',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_big_ids)));

  -- ats_candidate_district_returns — PARTIAL unique (manager_hr_id, candidate_id) WHERE status =
  -- 'open': only an open row on BOTH sides can collide; a resolved return always travels.
  select coalesce(array_agg(d.id), '{}') into v_uuid_ids
    from public.ats_candidate_district_returns d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.status::text, '') = 'open'
     and coalesce(d.manager_hr_id::text, '') <> ''
     and exists (
       select 1 from public.ats_candidate_district_returns s
        where s.candidate_id = p_survivor_id
          and coalesce(s.status::text, '') = 'open'
          and s.manager_hr_id = d.manager_hr_id
     );
  update public.ats_candidate_district_returns
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and id <> all (v_uuid_ids);
  get diagnostics v_moved = row_count;
  v_deduped := v_deduped || jsonb_build_object('ats_candidate_district_returns',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_uuid_ids)));

  -- ats_candidate_views — primary key (candidate_id, viewer_hr_id), NO id column: its rows are
  -- named by viewer_hr_id. FK cascades the blocked rows.
  select coalesce(array_agg(d.viewer_hr_id), '{}') into v_text_ids
    from public.ats_candidate_views d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.viewer_hr_id::text, '') <> ''
     and exists (
       select 1 from public.ats_candidate_views s
        where s.candidate_id = p_survivor_id and s.viewer_hr_id = d.viewer_hr_id
     );
  update public.ats_candidate_views
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and viewer_hr_id <> all (v_text_ids);
  get diagnostics v_moved = row_count;
  v_deduped := v_deduped || jsonb_build_object('ats_candidate_views',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_text_ids)));

  -- ats_cv_folder_items — unique (folder_id, candidate_id); NO foreign key on candidate_id, so the
  -- blocked rows are deleted here.
  select coalesce(array_agg(d.id), '{}') into v_big_ids
    from public.ats_cv_folder_items d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.folder_id::text, '') <> ''
     and exists (
       select 1 from public.ats_cv_folder_items s
        where s.candidate_id = p_survivor_id and s.folder_id = d.folder_id
     );
  update public.ats_cv_folder_items
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and id <> all (v_big_ids);
  get diagnostics v_moved = row_count;
  delete from public.ats_cv_folder_items
   where candidate_id = p_duplicate_id and id = any (v_big_ids);
  v_deduped := v_deduped || jsonb_build_object('ats_cv_folder_items',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_big_ids)));

  -- ats_candidate_placements — unique (candidate_id, role_tab); FK cascades the blocked rows. A
  -- blocked filing is the duplicate's in a tab the kept record already holds: the kept record's own
  -- filing wins, and only its BLANK region and area are filled from the duplicate's — never a region
  -- it already has. Placed means position, region and area (placementIsComplete), so this is what
  -- keeps a merge from leaving a filed Medical Rep back in Needs placing for want of an area.
  select coalesce(array_agg(d.id), '{}') into v_uuid_ids
    from public.ats_candidate_placements d
   where d.candidate_id = p_duplicate_id
     and coalesce(d.role_tab::text, '') <> ''
     and exists (
       select 1 from public.ats_candidate_placements s
        where s.candidate_id = p_survivor_id and s.role_tab = d.role_tab
     );
  update public.ats_candidate_placements s
     set region_code = d.region_code, area_code = d.area_code, area_name = d.area_name, updated_at = now()
    from public.ats_candidate_placements d
   where s.candidate_id = p_survivor_id
     and d.candidate_id = p_duplicate_id
     and d.id = any (v_uuid_ids)
     and s.role_tab = d.role_tab
     and coalesce(btrim(d.region_code), '') <> ''
     and (
       coalesce(btrim(s.region_code), '') = ''
       or (s.region_code = d.region_code and coalesce(btrim(s.area_code), '') = '' and coalesce(btrim(d.area_code), '') <> '')
     );
  get diagnostics v_filled = row_count;
  update public.ats_candidate_placements
     set candidate_id = p_survivor_id
   where candidate_id = p_duplicate_id and id <> all (v_uuid_ids);
  get diagnostics v_moved = row_count;
  v_deduped := v_deduped || jsonb_build_object('ats_candidate_placements',
    jsonb_build_object('moved', v_moved, 'blocked', cardinality(v_uuid_ids), 'filled', v_filled));

  -- ── STEP 3 — the plain child tables, re-pointed whole. Applications first: the only one with a
  -- unique index that can still refuse (recruitment_applications_active_uidx).
  update public.ats_applications set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_applications', v_count);

  update public.ats_interview_bookings set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_interview_bookings', v_count);

  update public.ats_files set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_files', v_count);

  update public.ats_candidate_cv_extractions set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_candidate_cv_extractions', v_count);

  update public.ats_cv_intake_events set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_cv_intake_events', v_count);

  -- The person's own records (19 Dec 2026): any area-manager notice step 4 has not already pointed
  -- at its result's copy, a logged call, an interview request line, a template send and the
  -- WhatsApp chat. No unique index on candidate_id and no append-only trigger in any of them.
  update public.ats_mr_area_manager_notices set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_mr_area_manager_notices', v_count);

  update public.ats_candidate_call_results set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_candidate_call_results', v_count);

  update public.ats_interview_request_items set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_interview_request_items', v_count);

  update public.ats_whatsapp_template_sends set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('ats_whatsapp_template_sends', v_count);

  update public.whatsapp_inbox_conversations set candidate_id = p_survivor_id where candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_reassigned := v_reassigned || jsonb_build_object('whatsapp_inbox_conversations', v_count);

  -- ── STEP 4 — the two append-only tables, COPIED (their triggers refuse an UPDATE). Every column
  -- carried verbatim, oldest first, and the note column gains the provenance line. Status-event
  -- originals stay (the trigger refuses DELETE too); comment originals — exactly the rows copied —
  -- are deleted, since nothing else would ever remove them.
  with src as (
    select e.id, e.actor_hr_id, e.created_at, e.from_status, e.note, e.to_status
      from public.ats_candidate_status_events e
     where e.candidate_id = p_duplicate_id
  ), ins as (
    insert into public.ats_candidate_status_events
      (candidate_id, actor_hr_id, created_at, from_status, note, to_status)
    select p_survivor_id, src.actor_hr_id, src.created_at, src.from_status,
           case when btrim(coalesce(src.note, ''), v_ws) <> ''
                then btrim(src.note, v_ws) || ' ' || p_status_event_provenance
                else p_status_event_provenance end,
           src.to_status
      from src
     order by src.created_at, src.id
    returning 1
  )
  select count(*) into v_count from ins;
  v_copied := v_copied || jsonb_build_object('ats_candidate_status_events', v_count);

  with src as (
    select c.id, c.author_hr_id, c.author_job_title, c.author_name, c.body, c.created_at
      from public.ats_candidate_comments c
     where c.candidate_id = p_duplicate_id
  ), ins as (
    insert into public.ats_candidate_comments
      (candidate_id, author_hr_id, author_job_title, author_name, body, created_at)
    select p_survivor_id, src.author_hr_id, src.author_job_title, src.author_name,
           case when btrim(coalesce(src.body, ''), v_ws) <> ''
                then btrim(src.body, v_ws) || ' ' || p_comment_provenance
                else p_comment_provenance end,
           src.created_at
      from src
     order by src.created_at, src.id
    returning 1
  ), del as (
    delete from public.ats_candidate_comments c
     where c.id in (select src.id from src)
    returning 1
  )
  select count(*) into v_count from ins;
  v_copied := v_copied || jsonb_build_object('ats_candidate_comments', v_count);

  -- Medical Rep hiring (19 Dec 2026) — append-only, so COPIED, every column verbatim, oldest first.
  -- An area manager's notice about a result is pointed at the copy, or it would cascade away with
  -- the original when the duplicate is deleted in step 6.
  v_count := 0;
  for v_result in
    select * from public.ats_mr_hiring_step_results r
     where r.candidate_id = p_duplicate_id
     order by r.created_at, r.id
  loop
    insert into public.ats_mr_hiring_step_results
      (candidate_id, booking_id, step, result, rating, comment, decided_without_dsm, by_hr_id, created_at,
       confirmed_area_name, confirmed_line)
    values
      (p_survivor_id, v_result.booking_id, v_result.step, v_result.result, v_result.rating, v_result.comment,
       v_result.decided_without_dsm, v_result.by_hr_id, v_result.created_at, v_result.confirmed_area_name,
       v_result.confirmed_line)
    returning id into v_new_id;
    update public.ats_mr_area_manager_notices
       set candidate_id = p_survivor_id, result_id = v_new_id
     where result_id = v_result.id;
    v_count := v_count + 1;
  end loop;
  v_copied := v_copied || jsonb_build_object('ats_mr_hiring_step_results', v_count);

  with src as (
    select r.id, r.booking_id, r.recommendation, r.proposed_salary, r.proposed_joining_date, r.note,
           r.by_hr_id, r.created_at
      from public.ats_mr_hiring_recommendations r
     where r.candidate_id = p_duplicate_id
  ), ins as (
    insert into public.ats_mr_hiring_recommendations
      (candidate_id, booking_id, recommendation, proposed_salary, proposed_joining_date, note, by_hr_id, created_at)
    select p_survivor_id, src.booking_id, src.recommendation, src.proposed_salary, src.proposed_joining_date,
           src.note, src.by_hr_id, src.created_at
      from src
     order by src.created_at, src.id
    returning 1
  )
  select count(*) into v_count from ins;
  v_copied := v_copied || jsonb_build_object('ats_mr_hiring_recommendations', v_count);

  -- ── STEP 5 — the records that link by a column of their own naming.
  update public.ats_whatsapp_classification_sessions
     set applied_candidate_id = p_survivor_id
   where applied_candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_relinked := v_relinked || jsonb_build_object('ats_whatsapp_classification_sessions', v_count);

  -- The inbox attachment's saved-to link follows its file, which moved with ats_files above.
  update public.whatsapp_inbox_messages
     set saved_to_candidate_id = p_survivor_id
   where saved_to_candidate_id = p_duplicate_id;
  get diagnostics v_count = row_count;
  v_relinked := v_relinked || jsonb_build_object('whatsapp_inbox_messages', v_count);

  -- ── STEP 6 — the duplicate itself. Its email and national ID are freed here, before step 7
  -- writes them onto the survivor (both carry a partial UNIQUE index).
  delete from public.ats_candidates where id = p_duplicate_id;

  -- ── STEP 7 — the survivor's blanks, from the whitelisted columns TypeScript chose.
  if p_borrow is not null and p_borrow <> '{}'::jsonb then
    select string_agg(format('%I = r.%I', k, k), ', ' order by k) into v_set
      from jsonb_object_keys(p_borrow) k;
    execute format(
      'update public.ats_candidates c set %s, updated_at = now() '
      || 'from jsonb_populate_record(null::public.ats_candidates, $1) r '
      || 'where c.id = $2 returning to_jsonb(c)',
      v_set
    ) into v_candidate using p_borrow, p_survivor_id;
  end if;

  return jsonb_build_object(
    'deduped', v_deduped,
    'reassigned', v_reassigned,
    'copied', v_copied,
    'relinked', v_relinked,
    'candidate', v_candidate
  );
end;
$function$;

comment on function public.phx_merge_ats_candidates(uuid, uuid, jsonb, text, text) is
  'Recruitment: every database write of a candidate merge in one transaction (candidate-merge-service.ts mergeCandidates). Locks both candidate rows FOR UPDATE lowest id first; refuses if either is gone. Returns per-table moved/blocked/copied counts and, when p_borrow wrote anything, the survivor row.';

revoke execute on function public.phx_merge_ats_candidates(uuid, uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.phx_merge_ats_candidates(uuid, uuid, jsonb, text, text) to service_role;

commit;
