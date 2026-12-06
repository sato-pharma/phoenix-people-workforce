-- private_calendar_unlogged_visit_claims
--
-- WHAT THIS CHANGES:
--   1. public.dispute_explanations takes a fifth reason, 'unlogged_visits' ("Visits I did not log on
--      Phoenix"): the two check constraints that name the reasons are replaced with ones that also allow
--      it. Like "Something else" it names no confirmer, waits for nobody and covers the whole day.
--   2. New table public.private_calendar_visit_claims — one row per doctor (or pharmacy) a person says he
--      visited on that day and did not log: the customer picked from HIS OWN Phoenix CRM list, why it was
--      not logged (a ready-made answer, required), the follow-up answer when the reason was "No network"
--      (why the visit was not saved offline), his optional comment, and the Super Admin's decision on
--      that ONE visit with his optional reply.
--   Additive apart from the two replaced constraints, which only widen: every existing row still passes.
--
-- WHY:
--   Owner, 5 Dec 2026: "with every doctor the rep writes in the calendar dispute, he must clarify why
--   didn't he do this visit or submit it on Phoenix, and if he tell that for example no network ...
--   tell him why didn't you use the offline app ... make him choose ready-made answers, and this is a
--   must ... optional to write a comment, and the approval is per visit, and I can select and multiple
--   respond on approval or rejection of visits, and my response is written optional." He chose a new
--   reason picked from the person's own list, four ready-made answers (no "it did not show", which must
--   never happen), the offline follow-up, and that the visits decide the day: an approved visit is
--   entered at once, and the request closes when its last visit is decided.
--
-- ROLLBACK:
--   drop table if exists public.private_calendar_visit_claims;
--   (then, only once no explanation row carries 'unlogged_visits', put the two constraints back as
--   20261116234054_dispute_explanations_reason_list.sql wrote them.)
--   Dropping the table loses the per-visit answers and decisions written since; the visits already
--   entered stay on the record as the Super Admin's own entries.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;
set local lock_timeout = '5s';

alter table public.dispute_explanations
    drop constraint if exists dispute_explanations_reason_check;
alter table public.dispute_explanations
    add constraint dispute_explanations_reason_check
        check (reason_code in ('training', 'meeting', 'double_visit', 'other', 'unlogged_visits'));

-- "Something else" and "Visits I did not log on Phoenix" have no confirmer and are whole-day; every other
-- reason names one.
alter table public.dispute_explanations
    drop constraint if exists dispute_explanations_confirmer_shape_check;
alter table public.dispute_explanations
    add constraint dispute_explanations_confirmer_shape_check
        check (
            (reason_code in ('other', 'unlogged_visits') and confirmer_hr_id is null and confirmation_status = 'not_needed' and day_part = 'whole')
            or (reason_code not in ('other', 'unlogged_visits') and confirmer_hr_id is not null and confirmation_status <> 'not_needed')
        );

create table if not exists public.private_calendar_visit_claims (
    id uuid primary key default gen_random_uuid(),
    -- The calendar review request the visit is claimed on. The request names the person and the day.
    dispute_id uuid not null references public.private_calendar_data_disputes (id) on delete cascade,
    -- The customer on his own Phoenix CRM list: a rep customer's id, or c:<id> / m:<id> on a manager's.
    customer_key text not null,
    -- The name and speciality as his list read when he sent it, so the request still reads true if the
    -- customer is renamed or dropped later.
    customer_name text not null,
    customer_speciality text,
    -- On the plan he had sent for that day.
    on_plan boolean not null default false,
    -- Why it was not logged on Phoenix: no network · Phoenix showed a message and did not save it ·
    -- I forgot to log it · something else (his comment then required).
    why_code text not null,
    -- Only when why_code is no_network: why the visit was not saved offline (Phoenix keeps a visit
    -- without network and sends it when the signal returns) — I didn't know it works without network ·
    -- I tried and it did not save · Phoenix was not on my phone · something else (comment required).
    offline_code text,
    comment text not null default '',
    status text not null default 'pending',
    decision_note text,
    decided_by_hr_id text,
    decided_at timestamptz,
    -- What entering the approved visit found: entered, or it was already on the record that day.
    entry_note text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint private_calendar_visit_claims_why_check
        check (why_code in ('no_network', 'not_saved', 'forgot', 'other')),
    constraint private_calendar_visit_claims_offline_check
        check (offline_code is null or offline_code in ('did_not_know', 'tried_not_saved', 'not_installed', 'other')),
    -- The offline question is asked exactly when the answer was "No network".
    constraint private_calendar_visit_claims_offline_shape_check
        check ((why_code = 'no_network') = (offline_code is not null)),
    -- "Something else", on either question, says what it was.
    constraint private_calendar_visit_claims_comment_check
        check (
            length(comment) <= 1000
            and ((why_code <> 'other' and coalesce(offline_code, '') <> 'other') or length(btrim(comment)) > 0)
        ),
    constraint private_calendar_visit_claims_status_check
        check (status in ('pending', 'approved', 'rejected')),
    constraint private_calendar_visit_claims_decided_check
        check ((status = 'pending') = (decided_at is null)),
    constraint private_calendar_visit_claims_note_length_check
        check (decision_note is null or length(decision_note) <= 1000),
    -- One claim per customer per request. It leads with dispute_id, so it also covers the foreign key.
    constraint private_calendar_visit_claims_dispute_customer_uidx unique (dispute_id, customer_key)
);

comment on table public.private_calendar_visit_claims is
    'A visit a person says he made on a calendar day and did not log on Phoenix CRM: the customer from his own list, why it was not logged (ready-made, required), the offline follow-up for "No network", his optional comment, and the Super Admin''s decision on that one visit. An approved visit is entered as the Super Admin''s own entry; the request closes when its last visit is decided.';

-- The Super Admin's queue: every visit still waiting, oldest first.
create index if not exists private_calendar_visit_claims_pending_idx
    on public.private_calendar_visit_claims (created_at)
    where status = 'pending';

-- Service role only: row security on, no policy, no grant to either browser role.
alter table public.private_calendar_visit_claims enable row level security;
revoke all on table public.private_calendar_visit_claims from public, anon, authenticated;
grant select, insert, update, delete on table public.private_calendar_visit_claims to service_role;

commit;

-- Timestamp 20261205225851 was minted to sort after every migration already on main.
