---
paths:
  - "src/lib/badges/**"
  - "app/badges/**"
  - "app/api/public/badges/**"
  - "app/api/employees/training-passes/**"
  - "app/(admin)/admin/training-passes/**"
  - "src/components/admin/training-passes/**"
  - "scripts/issue-pv-training-badges*"
  - "tests/*open-badges*"
  - "tests/training-badges*"
  - "supabase/migrations/*open_badges*"
  - "supabase/migrations/*training_passes*"
---

# Module memory — Open Badges — the signed badges a field coaching and a training earn

**Scope:** Open Badges 3.0 credentials: what earns one (a completed field coaching, an HR-recorded training pass, a signed PV training sheet), how it is signed (the owner's Ed25519 key), the public check page and the issuer profile.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- **A field coaching earns its coached rep ONE Open Badge, when the second line completes the chain — never earlier, never twice** (owner, 15 Dec 2026, "Open Badges 3.0", earned by "Coaching completed"). `issueBadge` runs after the reply from the `second-line-acknowledge` step of `src/lib/coaching/rep-development/service.ts`; `employee_open_badges` is unique on (achievement, source, employee). A badge never carries the HR id or the work email (only a salted hash of it). Pinned by `tests/open-badges.test.ts`.
- **The signing key was made on the owner's word on 15 Dec 2026 ("make the badge signing key") and set as `OPEN_BADGES_SIGNING_KEY` on Railway; the only copy is `~/.phoenix-secrets` on his laptop — never make a second, never paste it anywhere** (Ed25519, PKCS#8 PEM). Unset = no badge is issued and nothing fails. Badges signed before a key change stop checking on `/badges/<id>`.
- **"Training passed" has TWO sources — HR records a pass on `/admin/training-passes`, and the signed PV training sheets** (owner, 15 Dec 2026, "both"). A pass is (person, training, day), once; recording needs `employees:update`, reading `employees:read`; nothing is emailed. A PV sheet is ATTENDANCE, so it earns `pv-training-completed` ("completed", never "passed"), one per person per session serial, only for a name matched to an HR id; issued by `scripts/issue-pv-training-badges.ts --apply` on production (180 issued 15 Dec 2026). The screen's list shows both, the PV ones read-only with the source "Signed PV training sheet" and the sheet's day; a revoked badge never shows. Pinned by `tests/training-badges.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
