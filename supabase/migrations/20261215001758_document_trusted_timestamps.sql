-- document_trusted_timestamps
--
-- WHAT THIS CHANGES:
--   One new table, public.document_trusted_timestamps. Nothing existing is changed, no row is written.
--   Each row is an RFC 3161 timestamp token from an outside timestamp authority (FreeTSA, else DigiCert)
--   over the SHA-256 of one record as it stood when it was saved: an accepted offer (the joining form) or
--   a recorded resignation. `document` keeps the exact bytes that were hashed, so anyone can later prove
--   the record existed, unchanged, at `gen_time` — `openssl ts -verify` against the authority's certificate.
-- WHY: the owner, 14 Dec 2026 ("Trusted timestamps (FreeTSA, DigiCert)"), from the integrations list:
--   "Trusted timestamps on accepted offers, resignations and signed forms".
-- ROLLBACK:
--   drop table if exists public.document_trusted_timestamps;  -- SAFE: loses only the stamps made after this
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'document_trusted_timestamps';  -- one row, t
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_name = 'document_trusted_timestamps';                                          -- service_role only
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

create table if not exists public.document_trusted_timestamps (
  id uuid primary key default gen_random_uuid(),
  -- What was stamped: 'offer_acceptance' (subject_id = the offer id) or 'resignation' (the employee's HR id).
  subject_type text not null,
  subject_id text not null,
  -- The exact bytes hashed (canonical JSON, UTF-8), and their SHA-256 in hex.
  document text not null,
  sha256 text not null,
  -- 'freetsa' or 'digicert'; null while no authority answered (status 'failed').
  authority text,
  status text not null default 'stamped',
  -- The authority's own time (GeneralizedTime from the token) and serial number.
  gen_time timestamptz,
  serial_number text,
  -- The whole TimeStampToken (CMS SignedData), base64 — what a verifier needs alongside `document`.
  token_base64 text,
  error text,
  created_at timestamptz not null default now(),
  constraint document_trusted_timestamps_subject_type_check check (subject_type in ('offer_acceptance', 'resignation')),
  constraint document_trusted_timestamps_status_check check (status in ('stamped', 'failed')),
  constraint document_trusted_timestamps_sha256_shape check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint document_trusted_timestamps_stamped_has_token check (status <> 'stamped' or (token_base64 is not null and gen_time is not null and authority is not null))
);

create index if not exists document_trusted_timestamps_subject_idx
  on public.document_trusted_timestamps (subject_type, subject_id, created_at desc);

alter table public.document_trusted_timestamps enable row level security;
revoke all on table public.document_trusted_timestamps from public, anon, authenticated;
grant select, insert, update, delete on table public.document_trusted_timestamps to service_role;

commit;
