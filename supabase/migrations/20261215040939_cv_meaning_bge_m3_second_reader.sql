-- cv_meaning_bge_m3_second_reader
--
-- WHAT THIS CHANGES: adds public.ats_candidate_cv_embeddings_bge_m3 — one meaning vector per candidate's
--   CV in Cloudflare Workers AI's bge-m3 space (1,024 numbers) — with an HNSW cosine index, and
--   public.ats_match_cv_embeddings_bge_m3, the read that returns the candidates nearest in meaning to a
--   bge-m3 query vector. The twin of 20261215002416_cv_meaning_search_pgvector, in the second model's space.
-- WHY: CV Lookup's meaning search could read the typed words only through OpenAI, so an OpenAI account out
--   of credit switched the vector half off. Workers AI is the second reader (free-integrations list, item 15,
--   owner 15 Dec 2026). A bge-m3 vector can only be compared with other bge-m3 vectors, never with OpenAI's
--   1,536-number ones, so every CV is kept in both spaces (src/lib/recruitment/cv-meaning-vectors.ts). The
--   vector is built from the CV's professional content only — never the name, phone, e-mail, national ID
--   or address.
-- ACCESS: service role only, like every ATS table. RLS on with no policy; anon and authenticated get
--   nothing; the function is revoked from public, anon and authenticated. The app gates it with
--   assertPermission(access, "cv_lookup", "read") in the domain service and at the route.
-- ROLLBACK: drop function public.ats_match_cv_embeddings_bge_m3(extensions.vector, integer);
--           drop table public.ats_candidate_cv_embeddings_bge_m3;
--   Nothing here changes or deletes an existing row; the table starts empty and is rebuilt from the CVs.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create extension if not exists vector with schema extensions;

create table if not exists public.ats_candidate_cv_embeddings_bge_m3 (
  candidate_id uuid primary key references public.ats_candidates (id) on delete cascade,
  embedding extensions.vector(1024) not null,
  -- sha256 of the model name and the text the vector was built from: an unchanged CV is never re-read.
  source_hash text not null,
  model text not null,
  embedded_at timestamptz not null default now()
);

comment on table public.ats_candidate_cv_embeddings_bge_m3 is
  'One meaning vector per candidate CV in Cloudflare Workers AI bge-m3 space (1024 dims), the second reader behind OpenAI. Built from professional content only — never name, phone, e-mail, national ID or address. Service role only. src/lib/recruitment/cv-meaning-vectors.ts';

alter table public.ats_candidate_cv_embeddings_bge_m3 enable row level security;
revoke all on table public.ats_candidate_cv_embeddings_bge_m3 from public, anon, authenticated;
grant select, insert, update, delete on table public.ats_candidate_cv_embeddings_bge_m3 to service_role;

create index if not exists ats_candidate_cv_embeddings_bge_m3_embedding_hnsw_idx
  on public.ats_candidate_cv_embeddings_bge_m3
  using hnsw (embedding extensions.vector_cosine_ops);

create or replace function public.ats_match_cv_embeddings_bge_m3(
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
    from public.ats_candidate_cv_embeddings_bge_m3 e
   order by e.embedding <=> p_query
   limit greatest(1, least(coalesce(p_limit, 25), 100));
$$;

comment on function public.ats_match_cv_embeddings_bge_m3(extensions.vector, integer) is
  'Candidates nearest in meaning to a bge-m3 query vector, best first, at most 100. Service role only; gated in the app by cv_lookup:read.';

revoke execute on function public.ats_match_cv_embeddings_bge_m3(extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.ats_match_cv_embeddings_bge_m3(extensions.vector, integer) to service_role;

commit;
