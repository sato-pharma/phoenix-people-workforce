---
paths:
  - "src/lib/report-it/**"
  - "src/components/report-it/**"
  - "app/**/{report-it,pharmacovigilance}/**"
  - "tests/*report-it*"
---

# Module memory — Report It (pharmacovigilance — patient data)

**Scope:** Adverse-event reports (patient data, not HR), the pharmacovigilance desk and its export.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **Every read of a report leaves a `report_it_audit_logs` row, or it is refused** (owner brief, 2026-11-13, REC-051) — `logReportRead` runs inside `getReport` and `listReports` and throws `Unavailable:` (503) when the insert fails. Never make it best-effort; a zero-row list writes nothing on purpose. Pinned by `tests/report-it-read-log.test.ts`.
- 🔴 **The read-all list is changed only through `phx_report_it_set_dashboard_access`** — the grant and its audit row are one transaction, service_role only. Managed by `report_it:export` holders (Super Admin, CEO, Finance Manager — owner, 2026-11-13) from the panel on `/admin/report-it`; only a current employee can be added. Never write `report_it_dashboard_access` directly.
- 🔴 **The owner of every new report is whoever holds `report_it_dashboard_access` — the QPPV today** (owner, 2026-11-13, REC-033). `readReportItOwners` (`src/lib/report-it/notify.ts`) reads the table at each notice; never hard-code a person, an HR id or an address. A `report_it:export` role reads every report but is NOT an owner and is not told. She follows open reports on her Report It desk (`ReportItDueDesk`, oldest due first) — never the Needs-you board. Pinned by `tests/report-it-lifecycle.test.ts`.
- 🔴 **The new-report notice carries NO patient data — reference, Cairo time and the desk link only** (owner, 2026-11-13). No patient name or initials, reaction, medicine, seriousness, outcome or submitter, in the email (durable outbox, one per report per owner) or the in-app notice; both run in `afterResponse`, and a failure is logged, never thrown to the submitter. `buildNewReportEmail` takes only those three facts.
- **A report is received → under assessment → closed, one step forward, no reopen** (owner, 2026-11-13). `report_it_reports_status_check` allows only those three; the old `submitted` became `received`. Due: 15 calendar days if serious, 90 otherwise (`REPORT_IT_DUE_DAYS`, nothing in the repo stated a rule). Only a read-all viewer moves a report, through `phx_report_it_set_status`, which writes the `status_changed` audit row in the same transaction.
- **A report is shape-checked before it is stored** (`reportPayloadRefusal`, 200 KB cap, 413 at the route) and a list read is capped at 100 rows (`boundedReportPage`). Every Report It route answers errors through `src/lib/report-it/http.ts`.
<!-- module-memory:rules:end -->

**Memory notes (2):** `.claude/module-notes/report-it.md` — open it before acting on anything this module's notes may cover.
