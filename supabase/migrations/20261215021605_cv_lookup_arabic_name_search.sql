-- cv_lookup_arabic_name_search
--
-- WHAT THIS CHANGES: turns on PGroonga (Supabase's `pgroonga` extension, 3.2.5, installed into
--   `extensions`); adds public.phx_arabic_fold(text) — the SQL twin of foldArabic in
--   src/lib/text/arabic-fold.ts, CAMeL Tools' Arabic normalisation (MIT, CAMeL Lab, NYU Abu Dhabi);
--   a PGroonga index on ats_candidates over the folded full_name; and
--   public.ats_search_candidate_names_folded(text, integer), the read CV Lookup calls for an Arabic query.
-- WHY: an Arabic name is typed a dozen ways — أحمد / احمد / إحمد, فاطمة / فاطمه, ليلى / ليلي, with or
--   without harakat or tatweel — and CV Lookup's plain ILIKE found only the exact spelling stored. Both
--   sides are folded to one spelling, so whatever she types finds the person. full_name is the only
--   name column ats_candidates has (cv_reference_name, manager_notified_name and the preferred_*_name
--   columns name other people and places — read from information_schema on staging, 15 Dec 2026).
-- ACCESS: the search is service role only, exactly like ats_search_candidate_cvs (SECURITY INVOKER, search_path '',
--   EXECUTE held by postgres and service_role alone — read from pg_proc on staging, 15 Dec 2026). The
--   app gates it with assertPermission(access, "cv_lookup", "read") in src/lib/recruitment/cv-lookup.ts.
-- 🔴 THE CHARACTER MAPS BELOW ARE PINNED: tests/arabic-fold.test.ts reads this file and fails if the
--   diacritics pattern or any translate() pair differs from the constants in arabic-fold.ts.
-- ROLLBACK: drop function public.ats_search_candidate_names_folded(text, integer);
--           drop index public.ats_candidates_full_name_folded_pgroonga_idx;
--           drop function public.phx_arabic_fold(text);
--           (leave the extension: dropping it is harmless only once nothing uses it.)
--   Nothing here changes or deletes a row; the index is built from the names already stored.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create extension if not exists pgroonga with schema extensions;

-- ── THE FOLD ────────────────────────────────────────────────────────────────────────────────────
--
-- CAMeL's order: NFKC, dediac_ar (U+064B–U+0652, U+0670, tatweel U+0640), normalize_alef_ar
-- (أ إ آ ٱ → ا), normalize_alef_maksura_ar (ى → ي), normalize_teh_marbuta_ar (ة → ه); then lower(),
-- whitespace collapsed, trimmed. IMMUTABLE because an index is built over it. `set search_path = ''`
-- keeps the advisor quiet (function_search_path_mutable); it stops the planner inlining the helper,
-- which costs nothing here — the index stores the folded value and the search compares against it.

create or replace function public.phx_arabic_fold(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(
    regexp_replace(
      lower(
        translate(
          translate(
            translate(
              regexp_replace(normalize(coalesce(p_text, ''), NFKC), '[\u064B-\u0652\u0670\u0640]', '', 'g'),
              U&'\0623\0625\0622\0671', U&'\0627\0627\0627\0627'),
            U&'\0649', U&'\064A'),
          U&'\0629', U&'\0647')
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

comment on function public.phx_arabic_fold(text) is
  'One spelling for an Arabic (or Latin) name: NFKC, harakat/superscript alef/tatweel removed, أ إ آ ٱ → ا, ى → ي, ة → ه, lower-cased, whitespace collapsed. CAMeL Tools normalisation (MIT, CAMeL Lab, NYU Abu Dhabi). SQL twin of foldArabic (src/lib/text/arabic-fold.ts); tests/arabic-fold.test.ts pins the two together.';

-- ── THE INDEX ───────────────────────────────────────────────────────────────────────────────────
--
-- TokenBigramSplitSymbolAlphaDigit, not PGroonga's default TokenBigram: the default keeps a run of
-- letters as ONE token, so "احم" would never find "احمد" — and part of a name is what she types.

create index if not exists ats_candidates_full_name_folded_pgroonga_idx
  on public.ats_candidates
  using pgroonga (public.phx_arabic_fold(coalesce(full_name, '')))
  with (tokenizer = 'TokenBigramSplitSymbolAlphaDigit');

-- ── THE SEARCH ──────────────────────────────────────────────────────────────────────────────────

create or replace function public.ats_search_candidate_names_folded(p_query text, p_limit integer default 200)
returns table (candidate_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id
    from public.ats_candidates c
   where public.phx_arabic_fold(p_query) <> ''
     and public.phx_arabic_fold(coalesce(c.full_name, '')) operator(extensions.&@) public.phx_arabic_fold(p_query)
   order by extensions.pgroonga_score(c.tableoid, c.ctid) desc, c.id
   limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;

comment on function public.ats_search_candidate_names_folded(text, integer) is
  'Candidates whose folded full_name contains the folded query (PGroonga &@), best first, at most 1,000. Reads only; applies no permission of its own — the caller is CV Lookup, which asserts cv_lookup:read first.';

-- ── WHO MAY CALL THEM ───────────────────────────────────────────────────────────────────────────
--
-- The grants of ats_search_candidate_cvs, copied: a function in `public` is born executable by PUBLIC,
-- which anon and authenticated inherit, so PUBLIC itself is revoked and service_role granted back.

-- 🔴 EXCEPT THE FOLD ITSELF, which stays executable by everyone: the index above evaluates it on every
-- INSERT or UPDATE of ats_candidates, and Postgres checks EXECUTE for the writing role while it does, so a
-- revoke here would make any write that is not the service role's fail with "permission denied for
-- function phx_arabic_fold". It reads no table and returns only the text it was given, so it discloses
-- nothing.
grant execute on function public.phx_arabic_fold(text) to public;

revoke execute on function public.ats_search_candidate_names_folded(text, integer) from public, anon, authenticated;
grant execute on function public.ats_search_candidate_names_folded(text, integer) to service_role;

commit;
