-- WHAT: `source_of_sales_import_batches.file_sha256_members` — for a batch read from SEVERAL files, the
--       fingerprint of each file on its own, beside the combined `file_sha256` (23 Dec 2026).
-- WHY:  a batch of several sheets stores one combined fingerprint (sha256 of the sorted digests), which
--       no single sheet of it matches. So a sheet first uploaded in a group and sent again alone, or in
--       another group, under another month was not recognised as the same bytes by the duplicate guard
--       (src/lib/sales/import-duplicate-guard.ts), and its sales were counted twice. Nullable: a batch
--       read from one file needs none (its fingerprint already is that file's), and nothing is invented
--       for a batch stored before today.
-- ROLLBACK: alter table public.source_of_sales_import_batches drop column if exists file_sha256_members;
--           (the column holds only fingerprints; dropping it loses nothing else. Ship the code that
--           stops reading it FIRST: PostgREST fails a whole read that names a missing column.)

alter table public.source_of_sales_import_batches
  add column if not exists file_sha256_members text[];

comment on column public.source_of_sales_import_batches.file_sha256_members is
  'Each file''s own SHA-256 fingerprint, for a batch read from several files; null for a batch read from one file or stored before 23 Dec 2026. Read by the duplicate-upload guard beside file_sha256.';
