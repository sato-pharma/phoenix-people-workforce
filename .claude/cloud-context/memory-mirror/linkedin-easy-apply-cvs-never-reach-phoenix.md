---
name: linkedin-easy-apply-cvs-never-reach-phoenix
description: "A LinkedIn job post's Easy Apply applicants stay inside LinkedIn — hr@ only gets \"N new applicants\" notices with no CV, so Phoenix never sees them"
metadata:
  node_type: memory
  type: project
  originSessionId: c396764a-bf0b-4f60-8488-423f29982b29
  modified: 2026-12-17T12:26:17.318Z
---

Checked 17 Dec 2026 for the Personnel Specialist post (LinkedIn job live 10 Dec 2026 00:56 Cairo): LinkedIn mailed hr@ "You have 31 new applicants" at 14:36 the same day, but Phoenix logged that mail as `ignored_no_attachment` — LinkedIn sends no CV. Same day LinkedIn also mailed "candidates can't apply to your job" (09:36) and "Job Views payment failed" (8 and 13 Dec). Phoenix had 23 Personnel CVs from 10 Dec to 17 Dec (17 WhatsApp, 6 careers form); WhatsApp, email and the careers form lost nothing (intake queue all `done`, IMAP cursors fresh).

**Why:** the owner was sure CVs were lost; the loss is LinkedIn's applicant box, not a Phoenix intake fault.

**How to apply:** when he says CVs are missing after a post, read hr@'s LinkedIn notices in `ats_cv_intake_events` (`sender_identifier like '%linkedin.com'`) first. The fix is on LinkedIn (apply method = the Phoenix careers link, or download the CVs and import them). Also: a WhatsApp username sender's plain text gets no reply from the bot, so someone asking "may I send my CV?" from a username can be left unanswered. Related: [[whatsapp-intake-counts-are-not-applicant-counts]].
