---
paths:
  - "src/lib/documents/**"
  - "app/api/public/offer-acceptance/**"
  - "app/api/employees/*/resign/**"
  - "tests/*trusted-timestamp*"
  - "supabase/migrations/*trusted_timestamp*"
---

# Module memory — Trusted timestamps — accepted offers and resignations sealed by FreeTSA or DigiCert

**Scope:** The RFC 3161 stamp on an accepted offer and a recorded resignation: what is hashed, the two authorities, where the token is kept and how anyone verifies it.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- **An accepted offer and a recorded resignation each get a trusted timestamp, after the reply, and the stamp never fails the save** (owner, 14 Dec 2026, "Trusted timestamps (FreeTSA, DigiCert)"). `stampRecord` in `src/lib/documents/trusted-timestamp.ts` hashes the record as canonical JSON (the offer: answers exactly as sent, each ID photo by SHA-256 only, pending acceptances too; the resignation: what was entered and who entered it), asks FreeTSA, then DigiCert, and keeps the token and the hashed bytes in `document_trusted_timestamps` (service role only). Neither answering is a `failed` row and a `trusted_timestamp_failed` log, never an error to the candidate or HR. Pinned by `tests/trusted-timestamp.test.ts`.
- **A stamp is proven outside Phoenix, with openssl** — save `document` as the data file and `token_base64` decoded as the token: `openssl ts -verify -data <document> -in <token> -token_in -CAfile <the authority CA>`. A token for another hash or another nonce, or a refused status, is never saved as a stamp.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
