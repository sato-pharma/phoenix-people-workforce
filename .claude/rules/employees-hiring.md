---
paths:
  - "src/lib/employees/{hire-handoff,hire-handoff-reconciler,access-provisioning}.ts"
  - "src/lib/offers/joining-form-service.ts"
  - "app/api/employees/route.ts"
  - "app/api/employees/hire-handoff/**"
  - "app/api/cron/hire-handoff-reconcile/**"
  - "app/api/public/offer-acceptance/**"
  - "tests/{hire-handoff-steps,offer-joining-form,employee-access-provisioning}*"
---

# Module memory — Employees — hiring a person: the two doors and the hand-off

**Scope:** HR's Add Employee and the candidate's offer joining form, the follow-up chain both run (offer link, candidate hired, login, CV, mailbox task, offer stamp, audit row), the hire hand-off ledger and its hourly retry.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A NEW HIRE CAN NOW ARRIVE WITHOUT HR TYPING HIM — THE OFFER JOINING FORM CREATES THE RECORD THROUGH THE SAME CHAIN AS ADD EMPLOYEE** (owner, 2026-10-08): `upsertEmployee` → `provisionNewHireAccess` (the create-only HR Operations door) → CRM setup → mailbox task, in that order, seated from the offer's AU seat with the offer's hire date. A change to Add Employee's chain in `app/api/employees/route.ts` must reach `src/lib/offers/joining-form-service.ts` too — `tests/offer-joining-form.test.ts` fails when one door calls a step the other does not. `employees.personal_email` is the form's private address and is written ONLY when sent, so an HR edit never wipes it.
- 🔴 **EVERY HIRING FOLLOW-UP STEP LEAVES A LEDGER ROW AND NEVER CHANGES THE DOOR'S REPLY** (REC-027, 2026-11-13). Both doors (Add Employee and the joining form) wrap the offer link, candidate hired, login, CV, mailbox task, offer stamp and acceptance audit row in `startHireHandoff(...).run` (`src/lib/employees/hire-handoff.ts`, table `hire_handoff_steps`). The ledger re-throws what the step threw and returns what it returned; its writes are queued and a failed write is only logged. The hourly `hire-handoff-reconcile` job retries a step through an idempotent writer and gives up after 5 attempts; Needs You `hire-handoff-gaps` shows the person by name. Never unwrap a step, never let a ledger write fail a hire, and never add a retry that sends an email. Pinned by `tests/hire-handoff-steps.test.ts`; account: `docs/recruitment-offer-hire-sync.md`.
- 🔒 **THE JOINING FORM READS GENDER FROM THE ID, TAKES THE HIRING DOCUMENTS, AND A MISSING REQUIRED ONE POSTPONES THE HIRE — NO RECORD UNTIL THEY ARE IN** (owner, 9 Dec 2026). Required: qualification, birth certificate, work record, criminal record (since 10 Dec), ID photos, and the military certificate from men; the rest optional. A missing one: he picks 2, 5, 7 or a typed number of days, the offer is accepted, `offer_joining_pending` holds the answers, and the last upload completes the hire, dated (and paid from) the day the documents are complete, never before the letter's start. 🔴 The work record ALONE (owner, 17 Dec 2026: "only for Kaab El Amal") may instead be given an upload day, at most 15 days after the hiring date: he is hired without it, the day is its deadline on Hiring Documents, and the same link takes it later — never give another document a day. The insurance yes/no is required and syncs Medical Insurance. Account: `docs/recruitment-offer-joining-form.md`, "Hiring documents". Pinned by `tests/offer-joining-form.test.ts`.
- 🔴 **THE JOINING FORM SETS THE TEAM FROM THE SEAT: THE ONE ACTIVE TEAM ON THE PERSON'S OWN AREA THAT CARRIES THEIR REGION'S NAME** (owner, 2026-12-31, "Fix the joining form"). It had left `team_id` empty on everybody it hired, and the nightly manager check then reported each new district manager. The rule is `regionTeamIdFor` in `src/lib/employees/region-team.ts`; on 31 Dec it matched all 123 active people who hold a team. The area alone or the name alone picks a wrong team: an area holds several, and reps' areas carry region-named ones. A team belongs to a region and serves every line, so its area's own `line_id` says nothing. No single answer, or an unreadable list, never stops the hire: the record is made without a team and the error log says so. In Add Employee a person still picks it. Pinned by `tests/joining-form-team.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
