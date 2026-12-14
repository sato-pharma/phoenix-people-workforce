---
paths:
  - "src/lib/company-activity-report/**"
  - "src/components/company-activity-report/**"
  - "app/**/company-activity-report/**"
  - "tests/company-activity-report*"
---

# Module memory — The Company Activity Report and its export

**Scope:** The Company Activity Report: each employee's day reconciled from attendance, CRM visits, leave and interviews, its outcomes, the summary, the per-person day view and the Excel export.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **EVERY INTERVIEW IS A DAILY RECORD IN THE COMPANY ACTIVITY REPORT AND ITS EXPORT — A DAY WHOSE ONLY RECORD IS AN INTERVIEW IS NEVER "NO ENTRY"** (owner, 18 Nov 2026: "the company activity report must show every record and be 100% full"; 142 recruitment-calendar bookings had never reached it). `interview-detail.ts` reads the recruitment calendar through the private calendar's own attendee rule (`interviewAttendeesFor`: the lead unless they declined, plus the panel; a shared-with manager is not an attendee) and the hand-added Phoenix CRM day interviews, shown once each. A Phoenix CRM Interviews day names itself "Interviews", never "Admin Work". A source that could not be read says so on the cover and the page, never a zero. Pinned by `tests/company-activity-report-interviews.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
