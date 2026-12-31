---
paths:
  - "src/lib/badges/**"
  - "app/badges/**"
  - "app/api/public/badges/**"
  - "app/api/employees/training-passes/**"
  - "app/(admin)/admin/training-passes/**"
  - "src/components/admin/training-passes/**"
  - "scripts/issue-pv-training-badges*"
  - "src/lib/pv-training/**"
  - "app/employee-portals/pv-training-evidence/**"
  - "tests/pv-training-evidence*"
  - "supabase/migrations/*pv_training_evidence*"
  - "src/components/badges/**"
  - "tests/my-badges*"
  - "tests/*open-badges*"
  - "tests/training-badges*"
  - "supabase/migrations/*open_badges*"
  - "supabase/migrations/*training_passes*"
  - "supabase/migrations/*project_badges*"
---

# Module memory — Open Badges — the signed badges a field coaching and a training earn

**Scope:** Open Badges 3.0 credentials: what earns one (a completed field coaching, an HR-recorded training pass, a signed PV training sheet), how it is signed (the owner's Ed25519 key), the public check page and the issuer profile.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- **A field coaching earns its coached rep ONE Open Badge, when the second line completes the chain — never earlier, never twice** (owner, 15 Dec 2026, "Open Badges 3.0", earned by "Coaching completed"). `issueBadge` runs after the reply from the `second-line-acknowledge` step of `src/lib/coaching/rep-development/service.ts`; `employee_open_badges` is unique on (achievement, source, employee). A badge never carries the HR id or the work email (only a salted hash of it). Pinned by `tests/open-badges.test.ts`.
- **The signing key was made on the owner's word on 15 Dec 2026 ("make the badge signing key") and set as `OPEN_BADGES_SIGNING_KEY` on Railway; the only copy is `~/.phoenix-secrets` on his laptop — never make a second, never paste it anywhere** (Ed25519, PKCS#8 PEM). Unset = no badge is issued and nothing fails. Badges signed before a key change stop checking on `/badges/<id>`.
- **"Training passed" has THREE sources — HR records a pass on `/admin/training-passes`, a new joiner passes the video course's assessment (recorded by nobody, `docs/training-courses.md`), and the signed PV training sheets** (owner, 15 and 27 Dec 2026). A pass is (person, training, day), once; recording needs `employees:update`, reading `employees:read`; nothing is emailed. A PV sheet is ATTENDANCE, so it earns `pv-training-completed` ("completed", never "passed"), one per person per session serial, only for a name matched to an HR id; issued by `scripts/issue-pv-training-badges.ts --apply` on production (180 issued 15 Dec 2026). The screen's list shows both, the PV ones read-only with the source "Signed PV training sheet" and the sheet's day; a revoked badge never shows. Pinned by `tests/training-badges.test.ts`. The signed sheets' scans and names are in the private bucket `pv-training-evidence`, never in this public repository (owner, 31 Dec 2026); `src/lib/pv-training/training-sheets.ts` holds the sessions alone. A new sheet: `docs/owner-operations-recipes.md`, "Add a signed pharmacovigilance training sheet".
- **A PERSON SEES THEIR OWN BADGES ON THEIR OWN PROFILE PAGE, PORTAL AND ADMIN, EACH WITH "ADD TO LINKEDIN" — AND PHOENIX SENDS LINKEDIN NOTHING** (owner, 26 Dec 2026, "BUILD 128": 92 people here held one and nobody had told them). `loadMyBadges` (`src/lib/badges/my-badges.ts`) reads the signed-in person's own HR ID, skips a revoked badge, and throws on a failed read, so the card says it could not load, never "none"; with no badge there is no card. The button is a link to LinkedIn's own form carrying only what `/badges/<id>` already shows, never the HR ID or an email; the person presses Save there. `organizationName`, not the company page's number: LinkedIn does not give that number to a script. Showing it told nobody: a notice to the holders needs his word. Pinned by `tests/my-badges.test.ts`.
- **THE BADGE'S PUBLIC PAGE IS A SATO PHARMA CERTIFICATE — `src/components/badges/badge-certificate.tsx`: WHITE PAPER ON NIGHT NAVY, LINE AND TYPE ONLY, ONE FLAT GOLD** (owner, 26 Dec 2026, "MORE GODMODE PREMIUM POLISH CLASSY"): engraved frame, Arabic watermark (never cropped), the name in Pinyon Script, and a gold seal drawn from the badge's own signature (`rosette.ts`, `badge-seal.tsx`), small on the profile card. Gold is never a gradient. The scan code prints, never shows. Paper is one landscape A4 (`badge-sheet.css`) with its OWN frame file: a browser prints a repeated border soft. The frame's small lettering is SHAPES, never `<text>`: real Chrome left the text out while headless drew it. People outside open it, so no Phoenix picture and no company seal. `BadgeCertificate` is drawn only after the signature checks; a missing, withdrawn or unchecked badge gets `BadgeNotice`, with no name. On the card the training's own name leads (`splitBadgeTitle`). Pinned by `tests/my-badges.test.ts`.
- **A FINISHED PROJECT EARNS "PROJECT COMPLETED", AND ONLY THE SUPER ADMIN AWARDS IT — ON THE SAME SCREEN, `/admin/training-passes`, "BADGES" IN THE MENU** (owner, 26 Dec 2026, "Badges for projects"). The route refuses anybody else before anything is saved; HR keeps recording trainings. An award is (person, project, day), once, in `employee_project_awards`; active employees only; it tells nobody. On his word from the code: `recordTrainingPasses({ kind: "project", trainingTitle, passedOn, hrIds }, "B-10")`, run on production, where the signing key is. Pinned by `tests/training-badges.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
