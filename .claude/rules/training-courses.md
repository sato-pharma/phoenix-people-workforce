---
paths:
  - "src/lib/training-courses/**"
  - "src/components/training-courses/**"
  - "src/lib/notifications/training-channel-guard.ts"
  - "app/employee-portals/my-training/**"
  - "app/api/training/**"
  - "app/api/cron/training-reminders/**"
  - "docs/training-courses.md"
  - "tests/training-courses*"
  - "supabase/migrations/*training_courses*"
---

# Module memory — Training courses — the video, the assessment and the certificate of the first month

**Scope:** My Training: the pharmacovigilance video in parts, what counts as watched, the assessment, the certificate, the reminders and who is told, and the record the QPPV and HR read.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- **EVERYBODY WHO JOINS FROM 1 JANUARY 2027 FINISHES THE PHARMACOVIGILANCE VIDEO AND ITS ASSESSMENT WITHIN THE FIRST MONTH; SOMEBODY EARLIER ONLY WHEN THE OWNER NAMES THEM** (27 Dec 2026, field and office alike; on 28 Dec he named five). Naming one is a row in `training_enrolments`, no release: recipe in `docs/owner-operations-recipes.md`, "Put a named person on the pharmacovigilance training". It is built inside Phoenix, with no separate learning system. Another course (Phoenix guides, product knowledge, selling skills) is one more entry in `course.ts`, only on his word. `docs/training-courses.md`.
- **ONLY A SECOND PLAYED AT NORMAL SPEED COUNTS, AND THE SERVER NEVER CREDITS MORE THAN THE TIME THAT PASSED** (his "we will know if they skipped, ran through it, or played it faster"). No speed button, ever; a skip leaves a hole that has to be watched; the parts open in order. `watching.ts` is read by both sides; a video file of another length needs its new `seconds` in `course.ts`, or nobody can finish it.
- **THE QUESTIONS AND THEIR ANSWERS ARE NEVER IN A FILE** (this repository is public): they are rows of `training_questions`, and the right answers never leave the server. The assessment opens once `questions` of them are in. A question is replaced, never edited: a past attempt keeps its own paper.
- **A LATE TRAINING MEANS A WRITTEN WARNING, AND THE SALARY IS PAID ON TIME** (owner, 27 Dec 2026, after Labour Law 14 of 2025, Article 108, was put to him). Phoenix tells the Super Admin and HR Resourcing once to start it, and never holds or deducts anything.
- **ONE EMAIL A NOTICE, TO THE PERSON WITH THE OTHERS IN COPY; THE REMINDERS ARE WEEKLY, DAILY IN THE LAST WEEK, THREE A DAY IN THE LAST THREE DAYS** (his words). Copied up to the National Sales Manager, never to the CEO: so the email never carries a `subjectHrId`, which makes `enrichRecipientsWithManagerCc` copy the direct manager (27 Dec 2026: the CEO got two). The Telegram fallback is off for this module (`training-channel-guard.ts`): it would send the same email twice.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
