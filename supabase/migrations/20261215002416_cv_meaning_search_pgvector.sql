-- cv_meaning_search_pgvector
--
-- WHAT THIS CHANGES: turns on pgvector (Supabase's `vector` extension, already shipped with the
--   project, installed into `extensions`), adds public.ats_candidate_cv_embeddings — one meaning
--   vector per candidate's CV — with an HNSW cosine index, and public.ats_match_cv_embeddings, the
--   read that returns the candidates whose CV is nearest in meaning to a query vector.
-- WHY: HR searches CVs by MEANING, in Arabic and English (free-integrations list, item 30, 15 Dec
--   2026): "صيدلي خبرة مبيعات" finds a pharmacist with sales experience whose CV never uses those words.
--   The vector is built from the CV's professional content only (src/lib/recruitment/cv-meaning-search.ts)
--   — never the name, phone, e-mail, national ID or address.
-- ACCESS: service role only, like every ATS table. RLS on with no policy; anon and authenticated get
--   nothing; the function is revoked from public, anon and authenticated. The app gates it with
--   assertPermission(access, "cv_lookup", "read") in the domain service and at the route.
-- ROLLBACK: drop function public.ats_match_cv_embeddings(extensions.vector, integer);
--           drop table public.ats_candidate_cv_embeddings;
--           (leave the extension: dropping it is harmless only once nothing uses it.)
--   Nothing here changes or deletes an existing row; the table starts empty and is rebuilt from the CVs.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create extension if not exists vector with schema extensions;

create table if not exists public.ats_candidate_cv_embeddings (
  candidate_id uuid primary key references public.ats_candidates (id) on delete cascade,
  embedding extensions.vector(1536) not null,
  -- sha256 of the text the vector was built from: a CV whose text has not changed is never re-embedded.
  source_hash text not null,
  model text not null,
  embedded_at timestamptz not null default now()
);

comment on table public.ats_candidate_cv_embeddings is
  'One meaning vector per candidate CV (OpenAI text-embedding-3-small, 1536 dims), built from professional content only — never name, phone, e-mail, national ID or address. Service role only. src/lib/recruitment/cv-meaning-search.ts';

alter table public.ats_candidate_cv_embeddings enable row level security;
revoke all on table public.ats_candidate_cv_embeddings from public, anon, authenticated;
grant select, insert, update, delete on table public.ats_candidate_cv_embeddings to service_role;

create index if not exists ats_candidate_cv_embeddings_embedding_hnsw_idx
  on public.ats_candidate_cv_embeddings
  using hnsw (embedding extensions.vector_cosine_ops);

create or replace function public.ats_match_cv_embeddings(
  p_query extensions.vector,
  p_limit integer default 25
)
returns table (candidate_id uuid, similarity double precision)
language sql
stable
security invoker
set search_path = public, extensions
set statement_timeout = '10s'
as $$
  select e.candidate_id,
         1 - (e.embedding <=> p_query) as similarity
    from public.ats_candidate_cv_embeddings e
   order by e.embedding <=> p_query
   limit greatest(1, least(coalesce(p_limit, 25), 100));
$$;

comment on function public.ats_match_cv_embeddings(extensions.vector, integer) is
  'Candidates nearest in meaning to a query vector, best first, at most 100. Service role only; gated in the app by cv_lookup:read.';

revoke execute on function public.ats_match_cv_embeddings(extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.ats_match_cv_embeddings(extensions.vector, integer) to service_role;

commit;
