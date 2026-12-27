-- fino
--
-- WHAT THIS CHANGES: three new tables. Nothing that exists is touched.
--   1. fino_people: one row per person who uses Fino: the questions they saved, the figures of the last day they opened
--      Phoenix (ids and counts, no name and no amount), that day's news, and the day the news and the birthday were shown.
--   2. fino_ratings: the stars a person gave an answer, and the reason when they chose to give one. One row per person,
--      question and day: pressing another star the same day changes the row.
--   3. fino_missed_questions: a question he had no answer to, kept only when the person pressed Enter on it.
-- WHY: the owner, 27 Dec 2026: Fino answers from each account's own data, with stars under every answer, an optional
--   "why" box, and news of what changed since yesterday.
-- ROLLBACK:
--   drop table if exists public.fino_missed_questions, public.fino_ratings, public.fino_people;  -- SAFE: loses only what
--   people told Fino; no page of Phoenix reads these tables
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname like 'fino\_%' and relkind = 'r';  -- three rows, all t
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

create table if not exists public.fino_people (
  hr_id text primary key references public.employees (hr_id) on update cascade,
  saved_questions text[] not null default '{}',
  -- The figures of `figures_on`, compared with the next day's.
  figures jsonb not null default '{}'::jsonb,
  figures_on date,
  -- The lines worked out on `figures_on`, and the earlier day they were compared with (null on the first day).
  news jsonb not null default '[]'::jsonb,
  news_since date,
  news_seen_on date,
  birthday_seen_on date,
  updated_at timestamptz not null default now(),
  constraint fino_people_saved check (cardinality(saved_questions) <= 40),
  constraint fino_people_since check (news_since is null or news_since < figures_on)
);

create table if not exists public.fino_ratings (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null references public.employees (hr_id) on update cascade,
  question text not null,
  rated_on date not null,
  stars smallint not null,
  -- 1 = the figure is wrong, 2 = this is not what I asked, 3 = it is hard to understand.
  reasons smallint[] not null default '{}',
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fino_ratings_once unique (hr_id, question, rated_on),
  constraint fino_ratings_stars check (stars between 1 and 5),
  constraint fino_ratings_reasons check (reasons <@ array[1, 2, 3]::smallint[] and cardinality(reasons) <= 3),
  constraint fino_ratings_question check (char_length(question) between 1 and 40),
  constraint fino_ratings_comment check (comment is null or char_length(comment) between 1 and 500)
);

create table if not exists public.fino_missed_questions (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null references public.employees (hr_id) on update cascade,
  asked text not null,
  created_at timestamptz not null default now(),
  constraint fino_missed_questions_text check (char_length(btrim(asked)) between 2 and 300)
);

create index if not exists fino_missed_questions_hr_id_idx on public.fino_missed_questions (hr_id, created_at desc);

alter table public.fino_people enable row level security;
alter table public.fino_ratings enable row level security;
alter table public.fino_missed_questions enable row level security;

revoke all on table public.fino_people, public.fino_ratings, public.fino_missed_questions
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.fino_people, public.fino_ratings, public.fino_missed_questions to service_role;

commit;
