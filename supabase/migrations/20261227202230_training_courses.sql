-- training_courses
--
-- WHAT THIS CHANGES: five new tables and one private storage bucket. Nothing that exists is touched.
--   1. training_enrolments: one row per person per course: when it is due, when the video was finished, when the quiz
--      was passed, and when HR was told that it is late.
--   2. training_part_progress: what a person really watched of each part, in seconds, and how: skips, fast playing.
--   3. training_watch_events: the plays, pauses, skips and speeds behind it, one row each, never changed.
--   4. training_questions: the quiz, with its right answers. Filled by hand on production, never from a file: this
--      repository is public.
--   5. training_quiz_attempts: every attempt with the paper as it was asked and answered.
--   6. bucket training-videos: private, 100 MB a file, mp4 only.
-- WHY: the owner, 27 Dec 2026: everybody who joins from 1 January 2027 finishes the pharmacovigilance video and its quiz
--   within the first month. The course is a key, so another course is new rows, not new tables.
-- ROLLBACK:
--   drop table if exists public.training_quiz_attempts, public.training_watch_events, public.training_part_progress,
--     public.training_questions, public.training_enrolments;  -- SAFE: loses only the training recorded after this
--   the bucket is removed through the Storage API once it is empty.
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname like 'training\_%' and relkind = 'r';  -- five rows, all t
--   select id, public from storage.buckets where id = 'training-videos';  -- one row, false
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

create table if not exists public.training_enrolments (
  id uuid primary key default gen_random_uuid(),
  course_key text not null,
  hr_id text not null references public.employees (hr_id) on update cascade,
  -- The first day of the month they have, and its last day.
  starts_on date not null,
  due_on date not null,
  video_completed_at timestamptz,
  passed_at timestamptz,
  passed_percent smallint,
  -- When HR was told that the month ended with the training unfinished. Once.
  late_told_at timestamptz,
  created_at timestamptz not null default now(),
  constraint training_enrolments_once unique (course_key, hr_id),
  constraint training_enrolments_month check (due_on >= starts_on),
  constraint training_enrolments_pass_after_video check (passed_at is null or video_completed_at is not null)
);

create index if not exists training_enrolments_hr_id_idx on public.training_enrolments (hr_id);

create table if not exists public.training_part_progress (
  enrolment_id uuid not null references public.training_enrolments (id),
  part_no smallint not null,
  -- The seconds played at normal speed, as sorted spans that never touch: [[0, 41.5], [60, 92]].
  watched jsonb not null default '[]'::jsonb,
  watched_seconds numeric(8, 1) not null default 0,
  last_position numeric(8, 1) not null default 0,
  plays integer not null default 0,
  skips integer not null default 0,
  skipped_seconds numeric(9, 1) not null default 0,
  fast_seconds numeric(9, 1) not null default 0,
  top_speed numeric(4, 2) not null default 1,
  opened_at timestamptz not null default now(),
  last_beat_at timestamptz not null default now(),
  completed_at timestamptz,
  -- Two tabs saving at once: the second one reads again instead of writing over the first.
  version integer not null default 0,
  primary key (enrolment_id, part_no),
  constraint training_part_progress_part check (part_no between 1 and 50)
);

create table if not exists public.training_watch_events (
  id bigint generated always as identity primary key,
  enrolment_id uuid not null references public.training_enrolments (id),
  part_no smallint not null,
  kind text not null,
  from_second numeric(8, 1),
  to_second numeric(8, 1),
  speed numeric(4, 2),
  at timestamptz not null default now(),
  constraint training_watch_events_kind check (kind in ('play', 'pause', 'skip', 'speed', 'end', 'complete'))
);

create index if not exists training_watch_events_enrolment_idx on public.training_watch_events (enrolment_id, part_no, id);

create table if not exists public.training_questions (
  id uuid primary key default gen_random_uuid(),
  course_key text not null,
  question_no smallint not null,
  question text not null,
  -- True or false, as the quiz asks it.
  right_answer boolean not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint training_questions_text check (char_length(btrim(question)) between 5 and 500)
);

create unique index if not exists training_questions_active_no_idx on public.training_questions (course_key, question_no) where is_active;

create table if not exists public.training_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.training_enrolments (id),
  attempt_no smallint not null,
  -- The paper as it was asked and answered: a question changed later never changes a past attempt.
  paper jsonb not null,
  right_count smallint not null,
  asked smallint not null,
  percent smallint not null,
  pass_mark smallint not null,
  passed boolean not null,
  submitted_at timestamptz not null default now(),
  constraint training_quiz_attempts_once unique (enrolment_id, attempt_no),
  constraint training_quiz_attempts_counts check (asked > 0 and right_count between 0 and asked and percent between 0 and 100)
);

alter table public.training_enrolments enable row level security;
alter table public.training_part_progress enable row level security;
alter table public.training_watch_events enable row level security;
alter table public.training_questions enable row level security;
alter table public.training_quiz_attempts enable row level security;

revoke all on table public.training_enrolments, public.training_part_progress, public.training_watch_events,
  public.training_questions, public.training_quiz_attempts from public, anon, authenticated, service_role;
grant select, insert, update on table public.training_enrolments, public.training_part_progress, public.training_questions to service_role;
grant select, insert on table public.training_watch_events, public.training_quiz_attempts to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('training-videos', 'training-videos', false, 104857600, array['video/mp4'])
on conflict (id) do nothing;

commit;
