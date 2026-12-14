---
paths:
  - "src/lib/badges/**"
  - "app/badges/**"
  - "app/api/public/badges/**"
  - "tests/*open-badges*"
  - "supabase/migrations/*open_badges*"
---

# Module memory — Open Badges — the signed badge a completed field coaching earns

**Scope:** Open Badges 3.0 credentials: what earns one, how it is signed (the owner's Ed25519 key), the public check page and the issuer profile.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- **A field coaching earns its coached rep ONE Open Badge, when the second line completes the chain — never earlier, never twice** (owner, 15 Dec 2026, "Open Badges 3.0", earned by "Coaching completed"). `issueBadge` runs after the reply from the `second-line-acknowledge` step of `src/lib/coaching/rep-development/service.ts`; `employee_open_badges` is unique on (achievement, source, employee). A badge never carries the HR id or the work email (only a salted hash of it). Pinned by `tests/open-badges.test.ts`.
- **The signing key is the OWNER'S — he makes it and sets `OPEN_BADGES_SIGNING_KEY` on Railway himself; never generate, paste or store it** (owner, 15 Dec 2026, "I make it myself"). Ed25519, PKCS#8 PEM. Unset = no badge is issued and nothing fails. Badges signed before a key change stop checking on `/badges/<id>`.
- **"Training passed" has no source yet** — Phoenix records no training or exam result (checked 15 Dec 2026); add the achievement only with the record it hangs on.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
