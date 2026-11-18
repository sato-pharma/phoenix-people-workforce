# Cluster audit — Recruitment, offers, hiring and company documents (prefix `RCT`)

Baseline: `origin/main` worktree `_wt-enterprise-audit`, audit date 13 November 2026 (Africa/Cairo). Read-only: no code, query,
test or build was run. All UX statements are code-based observations (no browser look).

## 1. Cluster summary

What it is: everything between "a stranger sends a CV" and "a named employee has a record, a login and a mailbox", plus the paper
the company prints for people (offer letters, HR papers, business cards, email signatures, Spotlight sheets).

Size (counted from the tree):

| Part | Count |
| --- | --- |
| Domain folders (`src/lib/…`) | 14 folders, 570 files, about 146,000 lines (recruitment alone 353 files, 89,866 lines; hiring-pack 88 files, 28,667; offers 48 files, 10,915) |
| Component folders (`src/components/…`) | recruitment 118 files / 47,651 lines; hiring-pack 13 / 11,018; offers 9 / 6,514; hiring-documents 4 / 2,878; whatsapp-inbox 7 / 2,015; spotlight 3 / 1,677; business-cards 3 / 1,097; cv 1 / 826 |
| Pages | `(admin)/recruitment` 18, `(admin)/hiring-pack` 2, `(admin)/spotlight` 2, portal recruitment 3, portal vacancies 2, portal spotlight 1, `join` 1, `print` 3, `share/interview-calendar` 1, `whatsapp-connect` 1, plus `admin/recruitment-hiring`, `admin/business-card-requests`, `admin/mailbox-monitor`, `admin/field-crm/new-hire-accounts` |
| API handlers | 216 route files in the named groups: recruitment 154, offers 16, hiring-pack 14, hiring-documents 8, whatsapp-inbox 9, whatsapp 1, spotlight 7, business-cards 2, email-signature 1, new-hire-accounts 1, public 3 |
| Recruitment sub-groups (154) | interview-calendar 41, candidates 39, hiring-manager 15, applications 12, mr-hiring 7, workspace 6, job-posts 5, cv-folders 4, requisitions 4, job-post-channels 3, manager-engagement 3, whatsapp-templates 3, intake 2, cv-lookup 2, and one each for cv-lifecycle, district-returns, files, interviews, pool-column-layout, whatsapp-applicants, whatsapp-cv-archive, whatsapp |
| Crons | 11: recruitment-email-intake, inbound-intake, recruitment-cv-digest, recruitment-manager-cv-reminders, recruitment-requisition-autopilot, recruitment-archive-rejections, recruitment-whatsapp-reask, interview-reminders, cv-lifecycle-rotate-sheet-token, whatsapp-handset-reminder, mailbox-offboarding-sweep |

Condition: mature and heavily defended. Every public surface found is rate limited or credential-bound; every mutating handler in the 154 recruitment routes carries a same-origin (CSRF) check (162 call sites across the 216 files; the
other groups were not individually checked for it); the single shared AI door is
used; webhook signatures are HMAC-verified in constant time. The routes are thin (the 154 recruitment handlers total 8,841 lines, average
57, longest 183), so the count is granularity, not duplicated logic. The weak spots are structural: a few very large files, a second
hand-rolled Chromium launcher beside the shared one, a hand-off chain from the joining form to the employee, offer, candidate and
mailbox whose steps after the employee insert are logged but never reconciled, multi-table candidate merge without a transaction, and
Zoom calls with no timeout. No Critical finding. One High (file size), nine Medium, six Low.

## 2. Module records

Common to all: Audit status is "Audited" unless stated; the rules files are `.claude/rules/recruitment*.md` and `hiring-documents.md`.

**RCT-01 — Candidate workspace and pool (ATS core).** Location: `src/lib/recruitment/{candidates,workspace/,candidate-*,applications,selection}.ts`,
`src/components/recruitment/{workspace/,recruitment-workspace.tsx,candidate-*}`, `app/(admin)/recruitment/{page,previous,candidate,candidates}`,
`app/api/recruitment/{candidates,applications,workspace,cv-folders,files}`. Purpose: one table of every applicant, role tabs from the
applicant's own WhatsApp reply, decisions with a 10-second undo, merge, delete, archive after 30 days. Users: HR Manager, Talent
Acquisition (fenced from HR applicants), CEO read-only. Features: see section 3. Database: `ats_candidates`, `ats_candidate_placements`,
`ats_candidate_status_events` (append-only, no FK by design), `ats_files`, `ats_applications`, `ats_candidate_comments`,
`ats_cv_folder_items`, `ats_candidate_manager_folders`; RPCs `ats_workspace_page`, `ats_workspace_counts`, `ats_bulk_set_candidate_status`,
`ats_revert_candidate_status`, `ats_search_candidate_cvs`. API: 39 + 12 + 6 + 4 + 1 handlers. Connected: RCT-02, 03, 05, 10. Shared:
`recruitment-premium.tsx` kit, `fence.ts`. Rules: `recruitment.md` (workspace, fence, undo, archive, table). Navigation: rail section Recruitment.
Access: `requireRecruitmentAccess(…, "candidates", …)` + `assertWorkspaceWorker` + `assertCandidateVisible`; manage list is the Super Admin
alone. Problems: F-RCT-001, 005, 013. Evidence: `app/api/recruitment/candidates/ask-again/route.ts:23-34`, `candidates.ts` (2,406 lines),
`candidate-merge-service.ts:575-625`.

**RCT-02 — Inbound intake (email, WhatsApp bot, careers form, forwarded imports).** Location: `src/lib/recruitment/inbound/` (40 files),
`app/api/{webhooks/whatsapp,public/apply,cron/recruitment-email-intake,cron/inbound-intake}`, `app/api/recruitment/intake`. Purpose: turn a
message or email into a candidate and drive the question flow. Users: system, applicants. Database: `ats_cv_intake_events`,
`ats_whatsapp_classification_sessions`, `ats_whatsapp_screening_questions`, `ats_whatsapp_auto_replies`, `ats_whatsapp_question_prompts`,
`ats_whatsapp_template_sends`, `ats_recruitment_settings`; RPCs `ats_merge_screening_answer`, `ats_set_answer_mark`. External: Meta
WhatsApp Cloud API, IMAP mailboxes, reCAPTCHA, the shared AI door. Rules: `recruitment-inbound.md`. Navigation: none (system) plus
Intake Health and Screening Questions pages. Access: webhook = HMAC `x-hub-signature-256` (`whatsapp-webhook-events.ts:17-24`); apply = reCAPTCHA
(fail closed) + 10 per hour per address (`public/apply/route.ts:93-124`); cron = `assertCronAuthorized`. Problems: F-RCT-007, 012. Evidence as cited.

**RCT-03 — CV reading (`cv/`, `cv-extraction`, `cv-ocr`, `rule-extraction/`).** Text layer in a worker thread (384 MB heap, 30 s), free
OCR with a 60 s deadline (tesseract, no network), a rule pass (`rule-extraction/`), then the model read through `createOpenAiResponseText`
(`cv-extraction.ts:29,887,930`). Without a key the read ends as "unconfigured" and the OCR/rule results remain (`cv-extraction.ts:756,887`).
Public-form model reads capped at 100 a day (`inbound/public-apply-ai-budget.ts:19`). Database: `ats_candidate_cv_extractions`. Rules:
`recruitment-cv-reading.md`. Problems: none found beyond F-RCT-001 (cv-extraction.ts 1,290 lines).

**RCT-04 — Screening and hiring-manager folders.** `screening-workspace.ts` (941 lines), `manager-*`, `app/api/recruitment/hiring-manager/*` (15),
`district-returns`, `manager-engagement`. A person sends a CV to a manager; 45-day return, hourly in-app reminders, call-claim gate on
downloads. Users: HR, DM/RSM/NSM. Database: `ats_candidate_manager_sends`, `ats_candidate_district_returns`, `ats_candidate_call_actions`,
`ats_candidate_views`. Rules: `recruitment.md` (manager hold, call claims, shelves). Problems: none found (read the file route's
call-claim gate only).

**RCT-05 — Interview calendar.** `interview-calendar*.ts` (3,372-line core + ics, export, links, week, zoom-extras), 41 handlers,
`app/share/interview-calendar/[token]`, `app/api/recruitment/interview-calendar/ics/[token]`. Database: `ats_interview_bookings`, `_sessions`,
`_requests`, `_request_items`, `_invitations`, `_scorecards`, `_zoom_polls`, `_poll_sets`, `_zoom_insights`, `_booking_changes`,
`_booking_comments`, `ats_interview_calendar_links`. External: Zoom, email, WhatsApp invitations. Rules: `recruitment-interviews.md`.
Access: domain `requireCalendarAccess` through `interviewCalendarCaller` (not in the route files); calendar owner, editors, viewers, link
guests, per-booking shares. Problems: F-RCT-001, 003, 004, 009, 014.

**RCT-06 — Medical Rep hiring workflow (8 Nov 2026).** `mr-hiring/` (17 files), 7 handlers, `app/(admin)/recruitment/mr-hiring`. Derived
stage, 1st interview area/line confirmation, DSM feedback, proposed salary redacted server-side. Database: `ats_mr_*` fact tables
(`mr-hiring/facts-db.ts`, 14 calls). Rules: `recruitment-mr-hiring.md`. Problems: F-RCT-011 (permission checks sit in the domain, not the route).

**RCT-07 — Requisitions, seats and vacancies.** `requisitions.ts`, `requisition-autopilot.ts`, `requisition-match.ts`, `vacancy-*`, 4 handlers,
hourly cron. Two vacancy models: `position_vacancies` (what is being recruited) and `au.*` seats (who sits where) — see section 6 and 7.
Rules: `recruitment.md` (autopilot). Problems: F-RCT-015.

**RCT-08 — Job posts and careers publishing.** `job-posts/` (service, render, templates 1,073 lines, website, website-cards), 5 + 3 handlers.
Picture rendered through shared Chromium (`job-posts/render.ts:21`); publish is a Super Admin press. Rules: `recruitment-job-posts.md`.

**RCT-09 — WhatsApp inbox, templates and applicant archive.** `whatsapp-inbox/` (11 files), `whatsapp-templates/`, 9 + 3 + 2 handlers,
`app/(admin)/recruitment/{whatsapp-inbox,whatsapp-replies,whatsapp-applicants,whatsapp-templates}`, `app/whatsapp-connect`,
`app/api/whatsapp/embedded-signup/exchange`. Database: `whatsapp_inbox_*` tables, RPCs `whatsapp_inbox_waiting_chats`,
`whatsapp_inbox_link_chats_by_phone`, `whatsapp_inbox_apply_status`; `ats_whatsapp_cv_archive(_files)`. Access: the exchange route is
unauthenticated by design and rate limited per address (`exchange/route.ts:40-60`).

**RCT-10 — Offers and the joining form.** `offers/` (48 files, `service.ts` 1,297, `render.ts` 1,036), 16 handlers,
`app/join/[token]`, `app/api/public/offer-acceptance/[token]`, `src/components/offers` (offer-composer 2,307, joining-form-page 1,511).
Five designs (four frozen), `offer_templates` rows, approval before send, SMTP sender lock. Token: HMAC-SHA256, constant-time compare,
expiry from the start date plus 14 days or 60 days fallback (`offers/accept-token.ts:30-69`). Database: `offers`, `offer_acceptances`,
`offer_templates`, `offer_job_titles`, `employees`, `position_vacancies`. Rules: `recruitment-offers.md`. Problems: F-RCT-002, 008, 010.

**RCT-11 — Hiring pack (HR papers, contract, forms).** `hiring-pack/` (88 files, `service.ts` 1,713), 14 handlers, pages
`(admin)/hiring-pack`; components hiring-pack-manager 3,223 and paper-editor 3,116 lines. Contract text kept in four versions
(`contract-text-v1…v4`); government forms printed as issued. Database: `employee_hiring_profile`, `employee_offboarding_profile`,
`employee_documents`. Access: `employee_documents` permission or the printable-paper seats (`assertMaySaveEmployeeFacts`,
`hiring-pack/[hrId]/facts/route.ts:55-57`). Rules: `hiring-documents.md`. Problems: F-RCT-001, 006.

**RCT-12 — Hiring documents (scans and filing).** `hiring-documents/` (17 files), 8 handlers. Uploads allow-listed to JPEG/PNG/WEBP/PDF, 15 MB
(`hiring-documents/file-storage.ts:17-24,78`); scans normalised to JPEG by sharp (`document-scan.ts:64`). Problems: F-RCT-012.

**RCT-13 — Business cards.** `business-cards/`, 2 handlers, `admin/business-card-requests`; pdf-lib composes a stored template, dates fixed so
the same card prints identically (`render-pdf.ts:74`). Storage uses `hrIdForStorage` (rule in `hiring-documents.md`).

**RCT-14 — Email signature.** `email-signature/` (5 files), 1 public handler `api/email-signature/[token]/signature.png`. Sealed token carries the
HR id (`signature-token.ts:8-43`). Problems: F-RCT-016.

**RCT-15 — Spotlight.** `spotlight/` (15 files), 7 handlers, pages `(admin)/spotlight`, portal spotlight; PDF sheet and award cheques through
shared Chromium (`spotlight/pdf.ts:94`). Fills are an owner-approved exemption. Audit status: Partial (read PDF entry points only).

**RCT-16 — Shared document engines (`pdf/`, `export/`).** `pdf/chromium.ts` (292 lines: binary location, driver load, slot limiter),
`export/` (12 files: workbook styling, CSV safety). See F-RCT-002 and section 7.

**RCT-17 — New hire accounts and mailboxes.** `new-hire-accounts/` (service 214, rules 145), 1 handler, `admin/field-crm/new-hire-accounts`.
Super Admin and SFE Manager only (`service.ts:55-60`); the joining form calls `provisionNewHireAccess` and
`openAndAnnounceNewHireMailboxes`.

**RCT-18 — Mailbox monitor.** `mailbox-monitor/` (6 files), `admin/mailbox-monitor`; IMAP with 20 s socket timeout, logout in `finally`
(`imap-client.ts:34-56`).

**RCT-19 — Zoom client.** `zoom/meetings.ts` (475 lines): server-to-server token cached per process, create/update/delete meeting, polls,
insights. Problems: F-RCT-003.

**RCT-20 — Recruitment crons.** The 11 listed above; all route through `assertCronAuthorized` (checked on the email-intake route); the email
intake cron also hosts the daily CV digest and the WhatsApp health check by design (`recruitment-email-intake/route.ts` header).

## 3. Feature list

| Feature | Module | Who | Where | Notes |
| --- | --- | --- | --- | --- |
| Candidate table by role tab, filters, decided toggle | RCT-01 | HR, TA, CEO read | `/recruitment`, `/api/recruitment/workspace/*` | one SQL filter for rows and counts |
| Open CV with answers, take-aways (download, print) | RCT-01 | HR, TA | `/api/recruitment/candidates/[id]/application`, `/print/candidate-application` | one builder |
| Status change, bulk status, bulk reject, revert (undo) | RCT-01 | HR, TA | `candidates/[id]/status`, `bulk-status`, `bulk-reject`, `revert-status` | 10 s undo |
| Place a candidate (Needs placing form) | RCT-01 | HR, TA | `PUT candidates/[id]/answers`, `placement` | one save |
| Rating, notes, comments, call result, background review | RCT-01 | HR | `candidates/[id]/{rating,notes,call-result,background}` | |
| Merge duplicate candidates, contact review | RCT-01 | HR Manager | `candidates/[id]/merge`, `candidates/contact-review` | F-RCT-005 |
| Delete candidate (+ storage bytes) | RCT-01 | HR Manager | `DELETE candidates/[id]` | |
| Reject archive after 30 days, search archive | RCT-01 | system, HR | `cron/recruitment-archive-rejections`, workspace archive | |
| Import candidates, import template, CV search | RCT-01 | HR | `candidates/import`, `candidates/template`, `candidates/cv-search`, `cv-lookup/*` | |
| Careers-site application with CV | RCT-02 | public | `POST /api/public/apply` | reCAPTCHA, rate limit |
| Careers form schema and applicant counts | RCT-02 | website | `GET /api/public/apply`, `/api/public/apply/counts` | counts only, origin allow-list |
| WhatsApp bot (role menu, questions, auto replies) | RCT-02 | applicant | `/api/webhooks/whatsapp` | answers reach the record at once |
| Email CV intake (IMAP poll, junk folder), 6-hour and daily digests | RCT-02 | system | `cron/recruitment-email-intake`, `recruitment-cv-digest`, `inbound-intake` | in-app and Telegram |
| Intake health, re-ask (window and template) | RCT-02 | Super Admin, HR | `/recruitment/intake-health`, `cron/recruitment-whatsapp-reask`, `candidates/ask-again` | re-ask off until switched on |
| Screening questions editor, auto-reply wording editor | RCT-02 | Super Admin | Screening Questions screen | |
| CV re-read, bulk CV extraction, extraction review board | RCT-03 | HR | `candidates/[id]/cv-extract` | |
| Send CV to manager, recall, hold return, manager reminders | RCT-04 | HR, managers | `candidates/[id]/{notify-manager,recall-from-manager,district-return}`, `cron/recruitment-manager-cv-reminders` | in-app only |
| Manager's candidate list, decision, comments, call, hide | RCT-04 | managers | `/api/recruitment/hiring-manager/*` | |
| Manager engagement report and workbook | RCT-04 | HR | `/recruitment/manager-engagement` | |
| Book, move, cancel, outcome, scorecard, comments | RCT-05 | owner, editors | `interview-calendar/bookings/*` | |
| Interview request inbox and scheduling | RCT-05 | TA, managers | `interview-calendar/requests/*` | |
| Sessions with Zoom polls, poll sets | RCT-05 | owner | `sessions/*`, `poll-sets/*`, `polls/*` | |
| Share links (Viewer, Commenter, Editor), per-interview shares, shares | RCT-05 | owner | `links/*`, `interview-shares`, `shares/*`, `/share/interview-calendar/[token]` | no expiry |
| Calendar subscription feed (.ics) | RCT-05 | employees | `interview-calendar/ics/[token]`, `my-calendar-feed` | rate limited |
| Calendar export, reminders cron | RCT-05 | owner, system | `interview-calendar/export`, `cron/interview-reminders` | |
| MR hiring journey, book, result, recommendation, polish words | RCT-06 | HR, DSM, NSM | `/recruitment/mr-hiring`, `/api/recruitment/mr-hiring/*` | |
| Requisitions list, attach CV, autopilot open/close | RCT-07 | HR, system | `/api/recruitment/requisitions/*`, `cron/recruitment-requisition-autopilot` | |
| Job post builder, picture render, publish to careers page, channels | RCT-08 | Super Admin, HR | `/recruitment/job-posts`, `job-posts/*`, `job-post-channels/*` | |
| WhatsApp inbox, send, templates, link by phone | RCT-09 | HR | `/recruitment/whatsapp-inbox`, `/api/whatsapp-inbox/*` | |
| WhatsApp applicants list, application sheet and print, CV archive | RCT-09 | HR | `/recruitment/whatsapp-applicants`, `/print/whatsapp-application` | |
| Embedded signup (coexistence connect) | RCT-09 | owner | `/whatsapp-connect`, `/api/whatsapp/embedded-signup/exchange` | public |
| Offer composer, templates, approval, send, update, resend | RCT-10 | TA, Super Admin | `/admin/offers` area, `/api/offers/*` (16) | TA parks for approval |
| Joining form (the acceptance) | RCT-10 | candidate | `/join/[token]`, `POST /api/public/offer-acceptance/[token]` | creates the employee |
| Hiring pack: profiles, facts, papers, bulk print, filing | RCT-11 | HR, hiring desk | `/hiring-pack`, `/api/hiring-pack/*` | |
| Hiring documents: definitions, joiners, leavers, files, export | RCT-12 | HR | `/api/hiring-documents/*` | |
| Business card request, print | RCT-13 | HR, Office Coordinator seat | `/admin/business-card-requests`, `/api/business-cards/*` | |
| Email signature picture and builder | RCT-14 | employees | `/api/email-signature/[token]/signature.png` | public image |
| Spotlight sheet, cheques, preview, export, my sheet | RCT-15 | HR, employees | `/spotlight`, `/api/spotlight/*` | |
| New hire account link send | RCT-17 | Super Admin, SFE Manager | `/admin/field-crm/new-hire-accounts`, `/api/new-hire-accounts` | |
| Mailbox monitor, offboarding sweep | RCT-18 | Super Admin | `/admin/mailbox-monitor`, `cron/mailbox-offboarding-sweep` | |
| Live CV sheet links and token rotation | RCT-01 | HR Manager | `cv-lifecycle/share-links`, `cron/cv-lifecycle-rotate-sheet-token` | 90-day default, 365 max |
| Handset reminder | RCT-02 | owner | `cron/whatsapp-handset-reminder` | |

## 4. Findings

Format note: "Fix" is a recommendation only. No finding below touches an owner-locked rule; the ones that sit beside one are in section 8.

### F-RCT-001 — High — Code quality — VERIFIED — oversized core files
Files: `src/lib/recruitment/interview-calendar.ts` (3,372 lines), `candidates.ts` (2,406), `hiring-pack/service.ts` (1,713),
`inbound/whatsapp-classify-session.ts` (1,554), `hiring-pack/hr-paper-text.ts` (1,324), `offers/service.ts` (1,297), `cv-extraction.ts` (1,290),
`hiring-pack/render-contract.ts` (1,193); components `recruitment-workspace.tsx` (6,457), `hiring-pack-manager.tsx` (3,223),
`paper-editor.tsx` (3,116), `offer-composer.tsx` (2,307), `screening-workstation.tsx` (1,762), `interview-calendar-view.tsx` (1,753),
`joining-form-page.tsx` (1,511). Description: the interview calendar domain file holds permissions, booking, hydration, redaction, CV upload,
sessions and week reads together. Evidence: line counts above; `interview-calendar.ts` mixes `hydrate` (941), `hydrateSessions` (1100),
CV upload validation (1713-1738) and the caller/role logic (407-440). Root cause: growth by addition; the module-memory pointer rules force
splits in the rules files but not in code. Impact: review and test cost, merge conflicts between parallel sessions. Fix: split
`interview-calendar.ts` into access, reads, writes, cv-upload; split `candidates.ts` into reads, writes, delete/merge. Side effects: import
paths; tests pin by path. Complexity: High. Acceptance: no file over about 1,500 lines in these folders with behaviour unchanged. Tests: existing
suites must pass untouched; add a size ratchet. Note: `recruitment-workspace.tsx` is the pool kept at `/recruitment/previous` until his Release 2
(section 8) and goes with it.

### F-RCT-002 — Medium — Architecture — VERIFIED — a second Chromium launcher beside the shared one
Files: `src/lib/offers/pdf.ts:73-96` (`resolveChromiumPath`), `:140-150` (dynamic `puppeteer-core` load), `:197-205` (`puppeteer.launch` with its own args);
the shared copies are `src/lib/pdf/chromium.ts:154` (`resolveChromiumPath`), `:220` (`loadPuppeteer`), `:260` (`withChromiumPage`). The header of
`chromium.ts` says the plumbing is "One copy, for every document that needs one" and that a second copy is the failure it is placed to avoid; the
offer letter imports only the slot limiter (`offers/pdf.ts:8`) and keeps its own path search and launch. The other Chromium callers (job posts,
hiring-pack `paper-pdf.ts:49`, Spotlight `pdf.ts:94`, WhatsApp application `whatsapp-application-pdf.ts:37`) use the shared helper. Impact: the
next Alpine binary rename or flag change must be made twice; the offer letter is the one document nobody exercises daily, so it would break
quietly. Fix: make `renderOfferPdf` call `withChromiumPage` and keep its own `page.pdf()` options (the pattern `chromium.ts` documents).
Side effects: header/footer templates and `emulateMediaType` order must be preserved. Complexity: Low. Acceptance: one function resolves the binary;
offer PDF byte-for-byte layout unchanged in the existing render tests. Tests: an assertion that no file outside `pdf/chromium.ts` calls
`puppeteer.launch`.

### F-RCT-003 — Medium — Reliability — VERIFIED — Zoom requests have no timeout
Files: `src/lib/zoom/meetings.ts:90` (token POST), `:147-152` (create meeting), `:188-201`, `:224`. No `AbortSignal`, no timeout anywhere in the file
(the only matches for "timeout" are none; Graph calls elsewhere use `AbortSignal.timeout`, e.g. `inbound/whatsapp-reply.ts:59`,
`whatsapp-embedded-signup exchange/route.ts:19-24`). Description: booking an interview with Zoom, or opening the calendar's Zoom insights,
awaits Zoom indefinitely. Impact: a hung Zoom call holds the booking request open and the HR user sees a spinner; the booking row has
`zoom_status`/`zoom_error` columns that suggest failures are meant to degrade, but a hang never reaches them. Fix: `AbortSignal.timeout(15000)` in
one wrapper. Side effects: a slow-but-successful create could now be recorded as failed; use the idempotent update path. Complexity: Low. Tests:
inject a never-resolving `fetchImpl` and expect `ZoomRequestError`.

### F-RCT-004 — Medium — Security — VERIFIED — interview calendar copy links never expire and the token lookup is not rate limited
Files: `src/lib/recruitment/interview-calendar-links.ts:88-99` (insert has no expiry column), `:148-165` (`openInterviewCalendarLink` counts visits only),
`interview-calendar.ts:407-418` (`interviewCalendarCaller` loads the row by token on every API call), `app/share/interview-calendar/[token]/page.tsx:34-50`.
The token itself is strong (256 random bits, `interview-calendar-links.ts:47`). Contrast: the CV sheet link has a 90-day default and 365-day cap
(`cv-lifecycle-share-links.ts:48-49,122-129`), and the `.ics` feed is rate limited per address and per token (`ics/[token]/route.ts:31-32`). An
anonymous holder only views (candidate phone and email are redacted for guests, `interview-calendar.ts:1016-1040`), a signed-in holder gets the level
set on the link. Impact: a link posted once in a chat stays live until someone remembers to switch it off; no volume limit on guessing or scraping.
Fix: optional expiry (default 90 days, as for the CV sheet) and the same two rate-limit buckets as the `.ics` route. Possible side effect: a link he
meant to keep forever. Complexity: Medium (one migration column). Confidence that the "no expiry" is intended: see section 8.

### F-RCT-005 — Medium — Database — VERIFIED — candidate merge is a sequence of separate writes
File: `src/lib/recruitment/candidate-merge-service.ts:575-625` (step 2 deduped moves, step 3 `reassign` loop, step 4 append-only copies, step 5 relinks,
step 6 delete the duplicate, then the survivor update), with `moveDeduped` dropping a row when the survivor already has its own (`:419-432`,
reported in the summary text). No RPC, no transaction. Impact: a failure after step 3 leaves some children on the survivor and some on the
duplicate; a retry is possible because the duplicate still exists, but the half-state is visible meanwhile and "dropped" rows are gone for good. The
code's ordering note shows the author knew; delete has the same shape (`candidates.ts:2067-2088`, filings, shelves, record, storage, comments in
sequence, with the storage step explicitly non-fatal). Fix: one SQL function doing steps 2-6 in a transaction, TypeScript keeps the prediction and
the report. Complexity: High. Acceptance: forced failure at each step leaves both candidates unchanged. Tests: a failing-client fixture per step.

### F-RCT-006 — Medium — Architecture — LIKELY — five separate document engines with no shared document base
Description: documents are produced by (a) shared Chromium helper (job posts `render.ts`, hiring papers `paper-pdf.ts`, Spotlight `pdf.ts`, WhatsApp
application sheet), (b) a private Chromium launcher (offers, F-RCT-002), (c) pdf-lib composition on a stored template (business cards
`render-pdf.ts:8-17,142`), (d) pdf-lib post-processing of Chromium output (page numbering and merging in `hiring-pack/paper-pdf.ts:136,249`, job posts
`render.ts:19`, application sheet), (e) a `.docx` writer for the bank letter (`bank-account-letter-docx.ts`), and Excel workbooks in `src/lib/export/`
(house table workbook and palette). `pdfmake` is a dependency, and `hiring-pack/render-shared.ts:6` and `offers/pdf.ts:19` record why it is not used
here, while other clusters use it (business review, double-visit report). The shared base is only Chromium location and a slot limiter; page
setup, fonts, asset inlining (`inlineLocalAssets`, `phoenix-pdf-assets.ts`) and print CSS are per document. Impact: font and asset fixes need
repeating; house identity applied per file. Not a defect in the look (locked). Recommendation: only the plumbing: one `renderHtmlToPdf(html, options)`
facade over `withChromiumPage`, one asset inliner. Confidence LIKELY because only entry points of each engine were read. Complexity: Medium.

### F-RCT-007 — Medium — Reliability — LIKELY — the careers form and joining form size gates rely on headers or downstream checks
Files: `app/api/public/apply/route.ts:110,128,158` (the multipart is parsed in full, the CV is copied into a Buffer, and the size cap
`maxInboundCvBytes()` is applied later inside `submitWebsiteApplication`, advertised only as `maxBytes` in the schema, `website-apply.ts:444`);
`app/api/public/offer-acceptance/[token]/route.ts:55` (413 only from the declared `content-length`, comment says the proxy cuts at 10 MB). The
proxy cap makes this safe in production (stated in the route comment), so the exposure is a path that bypasses the proxy and the rate limit being
the only guard (10 applications an hour per address; 10 per link and 30 per address an hour for the joining form). Confirm by: reading
`proxy.ts` body-limit matcher for `/api/public/apply`. Fix: refuse by `content-length` before `formData()` in the apply route as the joining route does.
Complexity: Low.

### F-RCT-008 — Medium — Integration — VERIFIED — hand-off after the employee insert is best-effort with no reconciler
Files: `offers/joining-form-service.ts:718-775`, `app/api/public/offer-acceptance/[token]/route.ts:81-87`, `recruitment/offer-outcome-sync.ts:122-160`.
Sequence: claim the offer (`:623`), insert the employee via HR's own chain (`:690`), then file ID photos, stamp the offer accepted (`:725`), insert the
`offer_acceptances` audit row (`:739`), provision the login (`:763`), open mailboxes (`:774`), and (in the route) mark the offer hired and move the
candidate to hired (`recordHireFromOfferLetter`, errors logged as `offer_hire_sync_failed`, returning `candidate: "error"`). Each step catches
its own error and logs; none is retried and a repo search finds no sweep that re-runs them (the only reference to `offer_hire_sync_failed` is the
logger). Impact: an employee exists while the offer still reads "sent" (claim held, stamp missing), the candidate stays in an earlier status, or the
acceptance audit row (with the IP hash and the typed values) is missing; a failure to open the mailbox is announced by the mailbox helper only. HR
finds out from logs. Fix: a daily reconciliation check (the repo already has `reconciliation/checks/recruitment.ts`) listing offers with an
`employee_hr_id` and no accepted stamp, accepted offers with no `offer_acceptances` row, and candidates of hired offers not hired. Complexity: Medium.
Acceptance: each of the three disagreements appears in the existing check output. Tests: seed each disagreement.

### F-RCT-009 — Medium — Functional — VERIFIED — interview CV upload trusts the declared type and uses its own size number
File: `interview-calendar.ts:1715` (`CV_UPLOAD_LIMIT_BYTES` = 10 MB), `:1730-1738` (accepts a known MIME or falls back to the file extension, no content
sniff). The same module family elsewhere uses `maxInboundCvBytes()` (15 MB), the careers form advertises that number, and `hiring-documents/file-storage.ts:17`
sets 15 MB again. Impact: a 12 MB CV that the WhatsApp bot and careers form accept is refused when booked from the calendar; a renamed file is stored
(opened later in a worker thread with a 384 MB ceiling, which limits damage). Fix: use `maxInboundCvBytes()` and share the type check with
`detectCvFileKind` (`cv-file-kind.ts:8`). Complexity: Low.

### F-RCT-010 — Medium — Functional — LIKELY — acceptance can be blocked by the two vacancy models disagreeing
File: `offers/joining-form-service.ts:244-258,586-590`: the form needs an open `position_vacancies` row and the seat's organogram state to be open, otherwise the
submit stops and HR is told with `announceJoiningFormBlocked`; the candidate is shown a refusal. `docs/area-unification/vacancy-models.md` says the two
models were once out of step for three weeks and a drift reconciler exists (`au.f_line_area_occupancy_drift`). Impact: a candidate who has accepted by
email meets a "could not complete" screen if the seat state lags; HR must repair data before the candidate can proceed. Confirm by: a production count of
offers `sent` whose vacancy is open but whose seat reads occupied. Fix: surface the exact blocker to HR on the offer row (not only a notification) and
offer "retry the form now" after repair. Complexity: Medium.

### F-RCT-011 — Medium — Security — LIKELY — 34 mutating handlers have no permission call in the route file
List (all POST/PUT/PATCH/DELETE with no `requireRecruitmentAccess`, `assertPermission`, workspace or paper gate in the file): 26 interview-calendar routes
(bookings and sub-routes, links, interview-shares, poll-sets, polls, requests, sessions, shares), 4 `mr-hiring/[candidateId]` routes (book, polish,
recommendation, result), `cv-lifecycle/share-links`, `hiring-pack/[hrId]/facts`, `public/apply`, `public/offer-acceptance/[token]`,
`whatsapp/embedded-signup/exchange`. I opened five and each delegates correctly: `bookings/route.ts` through `interviewCalendarCaller`
and `requireCalendarAccess` (`interview-calendar.ts:407,428-440`), `cv-lifecycle/share-links/route.ts:20,38` with `assertPageOpenForRole` and the
domain's `recruitment:export` check, `hiring-pack/[hrId]/facts/route.ts:55-57` with `assertMaySaveEmployeeFacts`, `mr-hiring/.../book/route.ts` with
`assertCandidateVisible` plus `bookMrInterview`'s own gate, and the three public ones with credentials. The other 21 interview-calendar and 3 mr-hiring
routes were not each traced to their domain call. Impact: the pattern is sound but a future route can omit the gate and nothing local shows it. Fix:
name the gate in each route (a one-line `assertCalendarAccess(caller, need)` call) and add a test that every mutating route imports a recognised
gate. Complexity: Medium.

### F-RCT-012 — Low — Security — LIKELY — uploaded file type checks are declared-type only for hiring photos
Files: `offer-acceptance/[token]/route.ts:20` (`entry.type` taken as the content type), `joining-form-service.ts:492,546` (extension from declared type),
`hiring-documents/file-storage.ts:22-24` (allow-list on declared type). The scan pipeline decodes images with sharp (`document-scan.ts`), which rejects
non-images. Impact: low (private bucket, decoded by sharp for filed copies). Fix: a magic-byte sniff in the one storage function. Complexity: Low.

### F-RCT-013 — Low — Code quality — VERIFIED — two import paths and two error shapes in the recruitment API
`app/api/recruitment/_lib/http.ts` provides `recruitmentApiError`, `assertSameOriginMutation`, `readJsonObject` and is used by 151 of 154 handlers (3 do not:
`candidates/[id]/cv-extract/route.ts`, `cv-lifecycle/share-links/route.ts:23-27,42-49` re-implements the `toApiError`/403 mapping inline,
`interview-calendar/ics/[token]/route.ts`); `share-links` also imports `assertSameOriginMutation` from `@/lib/security/api-csrf` while the others import it through
`_lib/http`. Impact: error bodies differ (`error: "forbidden"` vs the shared shape). Fix: use the shared helper. Complexity: Low.

### F-RCT-014 — Low — Architecture — LIKELY — near-duplicate handler families
Observed families that could take one parameterised route (not recommended unless a handler is next touched): single versus bulk pairs
(`candidates/ask-again` vs `candidates/[id]/ask-again`, `notify-manager` pair, `status`/`bulk-status`/`revert-status`/`bulk-reject`), the four poll families
(`bookings/[id]/polls`, `sessions/[id]/polls`, `poll-sets`, `polls/[id]`), two Zoom routes (`bookings/[id]/zoom`, `sessions/[id]/zoom`), two invitation
routes (`invitation` and `invitations`) and two insights routes, `applications/[id]/offer-letter` and `candidates/[id]/offer-letter`. Honest verdict on the 154:
the size is justified. Handlers average 57 lines and delegate to domain functions; the singular/bulk pairs differ in validation and the 50-per-press
ceiling (`candidates/ask-again/route.ts:19-34`). The only real redundancy is in naming. Complexity of merging: Medium, benefit small.

### F-RCT-015 — Low — Functional — VERIFIED on 19 November (UNVERIFIED at the audit) — vacancy model difference is not stated on screens
Recruitment reads open seats from `position_vacancies` (`vacancy-options.ts:6,198`) and org shape from `au_v_org_tree` (`:112`); the autopilot opens one
requisition per seat (`requisition-autopilot.ts:32`). I found no screen text explaining that "open vacancy" (recruitment) and "vacant seat" (organogram) are
two records. Confirm by: a browser look at the vacancy picker and the organogram vacancy rows.
- **19 November 2026 — Verified by data; still holds.** Production has 23 vacant seats and 23 open vacancies, but they do not pair up: 2 open vacancies have no seat, and 2 vacant Medical Representative seats have no open vacancy. The recruiter's picker reads only open vacancies (`src/lib/recruitment/vacancy-options.ts:200`), so those two seats cannot be chosen when a CV is sent, and both screens say “Open Vacancy” (`org-chart.tsx:359`), so the difference cannot be seen. Severity on re-check: Medium (the register keeps the audit's Low). Owner question: should the two seats be recruited for, and do the two unlinked vacancies belong to a seat? The browser look is still not done.

### F-RCT-016 — Low — Security — VERIFIED — email signature address is permanent and unmetered
`email-signature/signature-token.ts:38-43`: the sealed token is deterministic per person (nonce derived from the id), so it can never be revoked or rotated
except by changing `PHOENIX_AUTH_SECRET`, and `signature.png/route.ts:16-27` renders on every request with no rate limit or cache header read. Exposure is
what a signature says to every recipient anyway (comment in the route); the cost is CPU per request. Fix: cache the rendered picture and add an address bucket.
Complexity: Low.

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Actual implementation | Failure scenarios | Consistency risks | Authorization boundary |
| --- | --- | --- | --- | --- | --- | --- |
| Inbound intake → ATS | name, phone, email, CV file, answers | WhatsApp webhook, IMAP poll, careers POST | `inbound/cv-intake-service.ts`, `website-apply.ts`, `whatsapp-answer-sync.ts` | duplicate or forwarder collapse (handled by CV-first identity), dead-letter | placement only from the applicant's own reply | signature, captcha, cron secret |
| ATS → Interview calendar | candidate identity, CV, job title | booking from workspace or MR page | `createInterviewBooking`, `bookMrInterview` | Zoom failure (no timeout, F-RCT-003) | candidate merge moves bookings (F-RCT-005) | calendar role, candidate fence |
| Calendar → Zoom → email/WhatsApp | meeting, invitation | booking save | `zoom/meetings.ts`, `interview-invitations.ts` | Zoom down; email/WhatsApp send failure | `zoom_status` column holds result | owner/editor |
| ATS → Offers | candidate to letter, pointer on the letter | Offer composer | `candidate-offer-link.ts`, `offer-letter-bridge.ts` | candidate found only by pointer | merge strands a second offer pointer (flagged in code) | `offers` permissions |
| Offers → Employee Master | all joining-form answers | Submit on `/join` | `joining-form-service.ts` through `upsertEmployee` | seat not open, existing ID/mobile, photo missing | F-RCT-008, F-RCT-010 | signed token only |
| Joining form → Candidate | hired status | after employee insert | `recordHireFromOfferLetter` | error logged only | candidate and offer drift | none (system) |
| Joining form → Login and mailbox | hr id | after employee insert | `provisionNewHireAccess`, `openAndAnnounceNewHireMailboxes` | each swallows own failure | employee without login | create-only HR Operations door |
| Resignations → Recruitment | open vacancy | resignation | `phx_resign_employee_and_open_vacancy`, autopilot | vacancy model drift | two models | database |
| Hiring pack → Employee | profile, facts (writes `employees`) | HR edits | `saveHiringPackEmployeeFacts` | salary-blind seat's salary dropped server-side | none found | `employee_documents` |

## 6. End-to-end workflows

**Candidate pipeline (intake to employee).**
1. Intake. Careers form: public, `POST /api/public/apply` (captcha, 10 an hour), question schema from `websiteApplyFormFor`, creates candidate and files the CV;
   WhatsApp: webhook verifies HMAC, bot classifies role/region/area and asks the role's questions (every answer saved at once); email: cron polls IMAP
   (inbox and junk), allow-listed forwarders only; manual: HR import or Add. All stored in `ats_candidates`, `ats_files`, `ats_cv_intake_events`.
2. CV reading: text (worker thread), OCR for scans, rule pass, model read through the one AI door; high-confidence fields auto-apply as gap-fill; empty read means "not a CV".
   AI unavailable: `hasAiApiKey()` false gives an unconfigured outcome and the rule/OCR output stays (`cv-extraction.ts:887`).
3. Placement: tab from the applicant's reply (`ats_candidate_placements`); no reply means Needs placing; HR fills it by hand in one save.
4. Screening: HR decides with a 10-second undo; CV may be sent to a manager (in-app only); managers call, decide, comment.
5. Interview: HR/TA book on the calendar (or MR page for medical reps), Zoom created, invitation sent, reminders by cron, outcome settled from the record or typed.
6. Offer: TA composes, parks for the HR Manager's approval, the Super Admin approves, email from the one sender; the candidate receives one Accept button.
7. Acceptance: the candidate types ID, address, photos on `/join/[token]`; Submit creates the employee (HR id minted from the seat's line), files photos,
   stamps the offer, writes the audit row, creates the login, opens the company mailbox and tells HR; the candidate is marked hired.
8. Hand-off: automatic from step 7. Manual: "Mark as hired" from the workspace (opens Add Employee with the candidate id) and Add Employee from a letter. Re-typing:
   the candidate re-types identity data once on the joining form (nothing prefilled from the CV beyond the name and the proposed mailbox address, `joining-form-service.ts:319-335`);
   HR then types nothing for that hire. The old HR-typed path still exists for the other two doors. Failure handling of steps after the insert: F-RCT-008.

**Interview with Zoom.** HR books → `createInterviewBooking` (calendar rules, clash check) → Zoom meeting create (no timeout) → invitation to candidate and interviewer
→ reminders → outcome panel → candidate status sync. Tables: `ats_interview_bookings`, `_invitations`, `_booking_changes`.

**Offer approval.** TA Send → status `pending_approval` → Super Admin approves (offers:approve) → email from `hr@satopharma.com` through Turbify SMTP (no fallback) → Owner blind copy → candidate Accept → joining form.

**Hiring papers.** HR opens the employee in Hiring Pack → facts/profile → paper editor (fields on artwork) → PDF through shared Chromium → filing with scan upload (`hiring-documents`).

**Public token surfaces.** Offer acceptance token (HMAC, expiring, rate limited per link and address); interview calendar link (random, no expiry, view-only unless signed in, F-RCT-004);
CV sheet link (random, 90-day default, revocable); `.ics` feed (rate limited, ties to a live login); email signature address (sealed, permanent, F-RCT-016);
print pages under `app/print` are session-gated through the application route access (not individually opened).

## 7. Duplicated or conflicting business rules

- CV size limit stated three times: 15 MB (`maxInboundCvBytes`), 10 MB (`interview-calendar.ts:1715`), 15 MB hiring documents (`file-storage.ts:17`). F-RCT-009.
- Chromium path search written twice (`pdf/chromium.ts:154` and `offers/pdf.ts:73`). F-RCT-002.
- Job-title to family map: the careers route list is a deliberate copy of the website's `ROLE_ROUTES` (`recruitment-job-posts.md`); the aggregate counts route keeps a third regex table
  (`public/apply/counts/route.ts:ROLE_MATCHERS`) "the regex form of the SQL's ILIKE patterns" — a fourth place a new role must be added. Not owner-locked. Low.
- Vacancy: `position_vacancies` versus `au` seat state; documented, reconciler exists (`vacancy-models.md`).
- Three recruitment role lists (managers, work, alert) are deliberate (rules file); the interview-calendar owner list is a fourth (`isInterviewCalendarOwner`).
- Hire marking has five doors (rules file `recruitment-offers.md`), each pointing the letter and candidate; kept in step by code, not a constraint.

## 8. Owner-locked — decision records

- **Old pool kept at `/recruitment/previous` until Release 2** (`recruitment.md`, 2026-10-20). Carries `recruitment-workspace.tsx` (6,457 lines) and its back ends. Risk noted: dead weight and a
  second pool screen; the rule says the old page is deleted in Release 2, after he has worked in the new one.
- **Interview calendar copy link with no password, "exactly as Google Sheets"** (owner, 2026-09-18, per the page comment `share/interview-calendar/[token]/page.tsx:25-31`). Its stated controls are the off switch and
  delete. F-RCT-004 records the absence of expiry and rate limiting as a hardening question and does not propose removing the link or adding a password.
- **No company seal on hiring documents; offer letter designs frozen; document identity** (`hiring-documents.md`, `recruitment-offers.md`). Not assessed as defects. The existence of two ways to draw documents (F-RCT-006) is plumbing only.
- **A rejection notice is never sent automatically** and the planner was removed (`recruitment.md`): the audit found no auto-send path.
- **Offer email through Turbify with no fallback and owner blind copy** (`recruitment-offers.md`): a Turbify outage stops all offer mail by design.
- **Talent Acquisition fenced from HR applicants** (`recruitment.md`): pinned by test; routes returning candidates call the fence (`assertCandidateVisible` 67 uses).

## 9. Not inspected, and why

- Runtime behaviour, row counts, production migrations applied, and real performance (read-only audit, no database or server access): F-RCT-010 and F-RCT-015 need data or a browser.
- 21 interview-calendar and 3 MR-hiring mutating routes were counted, not each traced to the domain permission call (F-RCT-011).
- `src/lib/spotlight` internals, `business-cards` layout, `export/` workbooks, `new-hire-accounts/rules.ts`: entry points only.
- The 153 recruitment-related migrations in `supabase/migrations/` were counted, not read; constraint and RLS statements for `ats_*` tables not verified.
- UX: all statements from component code and rules files, no browser look at 375px or desktop; individual table layouts in `src/components/recruitment/workspace/` not measured.
- Print pages under `app/print/*` access fencing, `app/api/offers/*` (16) routes, `app/api/whatsapp-inbox/*` (9), and `app/(admin)/admin/recruitment-hiring` page: not opened beyond permission-vocabulary counts.
- The Drive CV mirror (`drive-cv-mirror.ts`, `drive-storage.ts`) and the Meta template submission flow: not read.
