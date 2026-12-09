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

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A NEW HIRE CAN NOW ARRIVE WITHOUT HR TYPING HIM — THE OFFER JOINING FORM CREATES THE RECORD THROUGH THE SAME CHAIN AS ADD EMPLOYEE** (owner, 2026-10-08): `upsertEmployee` → `provisionNewHireAccess` (the create-only HR Operations door) → CRM setup → mailbox task, in that order, seated from the offer's AU seat with the offer's hire date. A change to Add Employee's chain in `app/api/employees/route.ts` must reach `src/lib/offers/joining-form-service.ts` too — `tests/offer-joining-form.test.ts` fails when one door calls a step the other does not. `employees.personal_email` is the form's private address and is written ONLY when sent, so an HR edit never wipes it.
- 🔴 **EVERY HIRING FOLLOW-UP STEP LEAVES A LEDGER ROW AND NEVER CHANGES THE DOOR'S REPLY** (REC-027, 2026-11-13). Both doors (Add Employee and the joining form) wrap the offer link, candidate hired, login, CV, mailbox task, offer stamp and acceptance audit row in `startHireHandoff(...).run` (`src/lib/employees/hire-handoff.ts`, table `hire_handoff_steps`). The ledger re-throws what the step threw and returns what it returned; its writes are queued and a failed write is only logged. The hourly `hire-handoff-reconcile` job retries a step through an idempotent writer and gives up after 5 attempts; Needs You `hire-handoff-gaps` shows the person by name. Never unwrap a step, never let a ledger write fail a hire, and never add a retry that sends an email. Pinned by `tests/hire-handoff-steps.test.ts`; account: `docs/recruitment-offer-hire-sync.md`.
- 🔒 **THE JOINING FORM READS GENDER FROM THE ID, TAKES THE HIRING DOCUMENTS, AND A MISSING REQUIRED ONE POSTPONES THE HIRE — NO RECORD UNTIL THEY ARE IN** (owner, 9 Dec 2026). Required: qualification, birth certificate, work record, criminal record (since 10 Dec), ID photos, and the military certificate from men; the rest optional. A missing one: he picks 2, 5, 7 or a typed number of days, the offer is accepted, `offer_joining_pending` holds the answers, and the last upload completes the hire, dated (and paid from) the day the documents are complete, never before the letter's start. The insurance yes/no is required and syncs Medical Insurance. Account: `docs/recruitment-offer-joining-form.md`, "Hiring documents". Pinned by `tests/offer-joining-form.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
