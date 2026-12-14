---
paths:
  - "src/lib/offsite-copy/**"
  - "app/api/cron/evidence-offsite-copy/**"
  - "tests/evidence-offsite-copy*"
  - "supabase/migrations/*offsite_copy*"
---

# Module memory — Platform — the off-site copy of the evidence photos (Cloudflare R2)

**Scope:** The hourly copy of the evidence buckets from Supabase Storage into Cloudflare R2: the hand-signed R2 client, the copy job, its worker route and heartbeat, and the storage-listing function it reads.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE EVIDENCE PHOTOS ARE COPIED HOURLY TO CLOUDFLARE R2, AND NOTHING EVER DELETES THERE** (owner, 14 Dec 2026: "Cloudflare R2. An off-site copy of the evidence photos"; `docs/observability.md`, "The off-site copy of the evidence photos"). `/api/cron/evidence-offsite-copy` runs on the WORKER at :23 and copies what R2 lacks from `EVIDENCE_BUCKETS`, oldest first. Evidence only — never WhatsApp media, CVs or error screenshots. Never add a delete; never install an S3 library (R2 is signed by hand in `src/lib/offsite-copy/r2.ts`). The four `R2_*` settings live on the worker only, set by `scripts/setup-r2-evidence-copy.mjs`, which he runs himself. Pinned by `tests/evidence-offsite-copy.test.ts`.
- 🔴 **NEVER `total += await copy(file)` IN THE COPY LOOP — AWAIT INTO A CONSTANT, THEN ADD** (15 Dec 2026). The left side is read before the await, so with four copies in flight the others' sizes are overwritten: the first run reported 0.08 GB copied while R2 held 0.35 GB. `copyPending` in `src/lib/offsite-copy/evidence-offsite-copy.ts`; pinned by `tests/evidence-offsite-copy.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
