# Platform, authentication, authorization, security, cron and shared infrastructure — module audit record

Cluster prefix `PLT`. Baseline: `origin/main` at the audit baseline commit (worktree `_wt-enterprise-audit`). Read-only audit: no application file was changed. The effective default matrix was printed by importing `permissionMatrix` in a one-off read-only script; it touched no database and wrote nothing in the repository.

---

## 1. Cluster summary

**What it is.** The shell every other module stands on: the request proxy (`proxy.ts`), the session and sign-in stack (`src/lib/auth/`, 62 files, ~13,400 lines), the role and permission model (`permissions.ts`, 2,943 lines, plus `hr-functions.ts`, `seat-page-fences.ts`, `seat-view*.ts`, `test-persona*.ts`), the API access registry (`src/lib/security/access-registry.ts`, 2,770 lines, 1,008 session entries and 103 token/machine/cron/webhook entries), CSRF / CSP / rate limiting / client-address handling (`src/lib/security/`, 15 files, ~4,400 lines), cron and background work (50 `app/api/cron/*` routes plus 4 `app/api/notifications/*` cron-style routes, `src/lib/platform/`, `src/lib/background-jobs/`, `src/lib/cron-control/`), observability (`src/lib/observability/` 35 files ~5,200 lines, `src/lib/error-monitor/` 24 files ~3,100 lines), the System Audit board (`src/lib/system-audit/`, 35 files, ~11,600 lines), share links and public/token routes, imports/uploads, the AI door and the Supabase client wrappers.

**Size.** In-scope API groups: auth 15, cron 50, webhooks 4, integrations 6, public 3, health/healthz/readyz 3, errors 3, telemetry 1, dev-auth 3, share 8, exports 2, imports 3, navigation 2, mcp-source 1 = 104 handlers, plus 182 handlers under `app/api/admin/` (of which 48 are platform, see section 9). Pages in scope: `app/login`, `app/password-reset`, `app/password-setup/[token]`, `app/join/[token]`, 3 `app/share/*` pages, and ~25 platform admin pages under `app/(admin)/admin/`. Whole-app context: 1,256 route files, 833 of them with a mutating handler.

**Overall condition.** Strong for a system of this size. Every one of the 1,256 route files carries some recognisable guard (session context, permission, cron secret, token, signature or dev-only gate) except 15 that were each read and are deliberately open (health probes, public counts, token feeds, signature webhooks). All 50 cron routes call `assertCronAuthorized`; all five provider webhooks verify a signature or a constant-time shared secret; dev-auth is unreachable unless `NODE_ENV=development` and the request is loopback; sessions are HMAC-signed with a timing-safe compare; CSRF is enforced centrally in the proxy for every `/api/` mutation and re-asserted inside the large-body routes the matcher excludes. No route was found that mutates without a server-side check (no Critical). The weaknesses are structural rather than holes: authorization correctness for 24% of mutating routes rests on domain services that the registry test cannot see into (F-PLT-002); the service-role client is used at 2,671 call sites with only 7 user-client sites, so row-level security is not a second line (F-PLT-003); and one public endpoint reads whole candidate tables on every unauthenticated call (F-PLT-001).

**Findings:** 0 Critical, 0 High, 3 Medium, 9 Low (section 4).

---

## 2. Module records

### PLT-01 · Request proxy and security headers
- **Location:** `proxy.ts` (582 lines), `next.config.ts` (headers block lines ~180-240, matcher exclusions), `src/lib/security/{csrf,api-csrf,origins,content-security-policy,csp-nonce,page-cache-control,client-address}.ts`.
- **Parent / submodules:** root of cluster / CSRF layer, page CSP nonce, `/hr` namespace rewrite, signed-out redirect, test-dry-run marker.
- **Purpose:** strips forgeable internal headers on every matched request, mints a per-request CSP nonce for pages, refuses cross-site mutations on `/api/` (Origin or Referer must match an allowed Phoenix origin), redirects signed-out page requests to `/login` with a return address, rewrites `/hr/<x>` onto `/<x>`.
- **Primary users:** every request. **Main features:** CSRF exemptions only for nine named webhook/token paths (`proxy.ts` list around lines 296-330) and the non-browser client header (no cookie, custom header); matcher excludes by exact path the routes that accept bodies over 10 MB (documented rule in `.claude/rules/platform.md`); HSTS preload in production, `X-Frame-Options: DENY`, `nosniff`, strict referrer, camera/mic/geolocation limited to self; page CSP is nonce + `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`.
- **Database / API dependencies:** none (HMAC check only). **Connected modules:** all.
- **Business rules:** `.claude/rules/platform.md` (body-over-10MB rule, `/hr` rewrite, `phoenix_app_shell`).
- **Navigation entry:** none. **Access restrictions:** n/a.
- **Current problems:** F-PLT-010 (inert preview wall), F-PLT-011 (CSP `style-src 'unsafe-inline'`). **Audit status:** Audited. **Evidence:** `proxy.ts:285-370, 392-465`; `next.config.ts:180-240`.

### PLT-02 · Authentication, sessions and password lifecycle
- **Location:** `src/lib/auth/{session,session-token,app-sessions,server,session-bundle-cache,session-heartbeat,session-lifecycle,credentials,change-password,password-setup*,password-reset-code,temporary-password,login-throttle-policy,ip-blocklist,staging-test-sign-in,webauthn}.ts`; `app/api/auth/*` (15 handlers); pages `app/login`, `app/password-reset`, `app/password-setup/[token]`, `app/join/[token]`.
- **Purpose:** sign in with login id and password (bcrypt hash), mint an HMAC-signed `phoenix_session` cookie (httpOnly, sameSite lax, secure in production) bound to a session row (`sid`, version), refresh via heartbeat/pulse, sign out, change password, one-time password setup links, emailed 6-digit reset code (HMAC-hashed, bound to login id, attempt-limited), WebAuthn biometric sign-in.
- **Primary users:** all employees. **Main features:** login throttle (10 failures / 15 min per account, 15 per address scaled by accounts seen, 30-minute lockout, address blocklist that fails closed); session absolute lifetime from env with a 15-minute floor, no separate idle window (owner decision, comment in `session-token.ts:62-69`); last-accepted-session recall for ten minutes on a failed check (read-only requests only); every rejected session request keeps its own audit row (locked rule); temporary password opens only the choose-password screen (locked rule).
- **Database:** `app_auth_users`, `app_sessions`, `audit_logs`, login-attempt and rate-limit tables, `password_reset_codes`, WebAuthn credential table, Supabase Auth (bridge). **API:** `/api/auth/{login,logout,heartbeat,pulse,web-session,change-password,password-reset/*,password-setup/[token],biometric/*,native-token}`.
- **Connected modules:** every module via `resolveAccessContext`. **Business rules:** `.claude/rules/platform-sessions.md`, `platform.md` (reset code only to `work_email`; weak-password bridge replacement; staging test sign-in).
- **Access restrictions:** public-token entries in the registry for login/logout/heartbeat/reset (credential bootstrap), session for the rest.
- **Current problems:** F-PLT-009 (8-character minimum only). **Audit status:** Audited (login route read at the guard points, not line by line). **Evidence:** `session-token.ts:20-105`, `app/api/auth/login/route.ts:97, 212-300, 655-697`, `login-throttle-policy.ts`, `password-reset-code.ts:35-103`.

### PLT-03 · Roles, permission matrix, scopes and overrides
- **Location:** `src/lib/auth/permissions.ts` (roles 17-52, resources 126-446, hard boundaries 880-1060, default matrix 1071-1900, scope 2086-2123, overrides 2190-2290, `canAccess` 2292, `assertPermission` 2757), `hr-functions.ts` (939 lines; HR seats are bundles of functions), `seat-page-fences.ts`, `portal-shell-roles.ts`, `admin-shell-roles.ts`.
- **Purpose:** the single permission vocabulary. 19 roles (18 assignable plus the retired `HR Advisory`), 70 permission resources, 7 actions (read, create, update, delete, approve, export, import), 7 access scopes (self, team, hierarchy, line, company, none, system), a database override table `role_permission_overrides` merged over the compiled defaults with a 30-second per-process cache, hard boundaries that strip grants the owner has made impossible, and portal minimum permissions that an override can never remove.
- **Primary users:** all. **Main features:** guests resolve to scope `none`; `Super Admin` resolves to scope `company` (not `system`), so the Super Admin is bound by the matrix, by overrides and by module locks; `scope: "system"` exists only on `systemAccessContext`, used by internal jobs (33 files).
- **Database:** `role_permission_overrides`, module-lock table. **API:** `/api/admin/permissions`, `/api/admin/module-locks`, `/api/admin/users*`.
- **Business rules:** retired-seat rule (locked), per-seat fences (locked), signed-out refusal marking (locked), role coverage in the Super Admin deep audit (locked).
- **Navigation entry:** `/admin/access`, `/admin/module-locks`. **Access restrictions:** `user_admin`, `permission_admin`, `admin_access` (Super Admin only).
- **Current problems:** F-PLT-004, F-PLT-010. **Audit status:** Audited. Matrix in section 3.1. **Evidence:** `permissions.ts:2292-2306, 2246-2285, 880-940`.

### PLT-04 · Seat fences, View as Seat and test personas
- **Location:** `seat-page-fences.ts` (161 lines), `seat-view*.ts` (≈450 lines), `test-persona*.ts`, `test-dry-run*.ts`, `app/api/admin/{seat-view,test-accounts}/*`.
- **Purpose:** (a) fence pages from two HR seats (HR Resourcing 19 paths, HR Administration 11) even though their permission keys would open them; (b) Super Admin read-only "view as seat" via a signed `sv1` token bound to the owner's login and session; (c) `TEST-` accounts whose writes outside Phoenix CRM run fully and save nothing (proxy marks them, a fetch fence enforces).
- **Access restrictions:** seat view starts only from a real Super Admin session with no test persona or seat view active (`seat-view-service.ts:assertSeatViewOwner`); test accounts managed by `assertTestAccountAdmin`.
- **Current problems:** none beyond the decision record in section 8. **Audit status:** Audited. All 32 fenced pages call `guardSeatPage` (Grep: 32 files) and 13 API routes call `assertPageOpenForRole`.

### PLT-05 · Access registry and route guards
- **Location:** `src/lib/security/access-registry.ts`, `tests/access-registry-coverage.test.ts`, `tests/csrf-route-coverage.test.ts`, `tests/cron-control-registry.test.ts`, `src/lib/auth/server.ts` (`resolveAccessContext`, `isForbiddenError`).
- **Purpose:** declares for every API route its auth mode (`session`, `public-token`, `webhook-secret`, `cron-secret`, `machine-token`, `dev-only`), CSRF requirement, permission requirement, service-role allowance and audit class. The coverage test walks `app/api`, requires an entry per route and method, and checks by regular expression that the source contains a session guard and a permission guard (`access-registry-coverage.test.ts:62-66, 144-191`).
- **Counts:** 1,008 `sessionApi` entries; 103 `tokenApi` (54 cron-secret, 5 webhook-secret, 35 public-token, 7 machine-token, 1 dev-only plus one-off forms).
- **Current problems:** F-PLT-002. **Audit status:** Audited.

### PLT-06 · Cron, background jobs and in-process timers
- **Location:** `app/api/cron/*` (50), `app/api/notifications/{birthdays,contract-renewals,holiday-confirmation,daily,process}`, `src/lib/security/cron-auth.ts`, `src/lib/observability/{dead-mans-switch,job-heartbeat,job-schedule,job-refire}.ts`, `src/lib/platform/{job-lease,process-role,in-process-host,write-outbox}.ts`, `src/lib/background-jobs/{service,worker}.ts`, `src/lib/cron-control/job-registry.ts`.
- **Purpose:** scheduled work. The scheduler is cron-job.org calling each route with the shared bearer secret; each route calls `assertCronAuthorized(request, job)` (50 of 50 verified), which fails closed when the secret is unset except under `NODE_ENV=development`, logs every refusal, and honours a time-boxed previous secret. Heavy routes refuse the page server (`PHOENIX_PROCESS_ROLE=web`). In-process timers (Early Birds close, CRM housekeeping, process-health, database-host sampler, write-outbox drain) start only on the worker, in a production build, on the production Railway environment and with the opt-in flag.
- **Current problems:** F-PLT-005, F-PLT-010, F-PLT-012. **Audit status:** Audited (all 50 cron route files read for guard, methods and heartbeat; job bodies are other modules' scope).

### PLT-07 · Observability, error monitor, System Audit and health
- **Location:** `src/lib/observability/*`, `src/lib/error-monitor/*`, `src/lib/system-audit/*`, `src/lib/synthetic-journeys/`, `app/api/{healthz,readyz,health/email,errors/*,telemetry/page-timing,admin/system-audit/*,admin/synthetic-journeys/*,admin/sentry-check}`, `instrumentation.ts`, pages `/admin/system-audit`, `/admin/synthetic-journeys`, `/admin/sentry-check`.
- **Purpose:** structured logs, Sentry on production only, durable error events, a screenshot of what the employee saw on a block or crash (private bucket, 5-minute signed URLs, every view audited), the daily System Audit message, synthetic journeys, release-gate-aware readiness (`/api/readyz` answers booleans only), liveness (`/api/healthz` revision only).
- **Business rules:** `.claude/rules/platform-observability.md` (22 rules), `platform-system-audit.md` (all locked items respected: board starts 23 Oct 2026 16:22 Cairo, unmasked screenshot, one audit row per screenshot view).
- **Current problems:** F-PLT-012, F-PLT-014, F-PLT-015. **Audit status:** Audited at route/guard level; detectors and the 11,600-line System Audit library were not read line by line.

### PLT-08 · Share links, public and token routes
- **Location:** `app/api/share/*` (8), `app/api/public/*` (3), `app/api/integrations/*` (6), `app/api/email/unsubscribe/[token]`, `app/api/email-signature/[token]`, `app/api/sato-email/media/[token]`, `src/lib/share-links/*`, `src/lib/share/*`, pages `app/share/*`, `app/join/[token]`.
- **Purpose:** unauthenticated-by-design doors: Google-Sheet feeds (256-bit random token, per-link revoke, dead-token polling counter that only updates a row that exists), direct-order live view (two rate limits, optional scrypt passcode), territory map, joiner form (signed token, 10/hour limit), careers application (reCAPTCHA + per-address limit, CORS allow-list), CNS line member hashes (bearer plus HMAC key, 503 when unset), telegram connect.
- **Current problems:** F-PLT-001, F-PLT-007, F-PLT-008. **Audit status:** Audited.

### PLT-09 · Webhooks
- **Location:** `app/api/webhooks/{brevo,resend,sentry,whatsapp}`, `app/api/integrations/{telegram/webhook,ftp-videos}`, `app/api/mcp-source/authorize`, `app/api/admin/synthetic-journeys/ingest`, `app/api/attendance/raw-punches`.
- **Verification found:** Resend (HMAC signature, up to four account secrets, `timingSafeEqual` in `resend-webhook-events.ts`); Sentry (HMAC-SHA256 of raw body, `sentry-alert-webhook.ts`); WhatsApp (`x-hub-signature-256` plus handshake verify token, `whatsapp-webhook-events.ts`); Brevo (Bearer secret only; `?token=` refused, `brevo-webhook-events.ts`); Telegram (`x-telegram-bot-api-secret-token`, constant-time, 500 if unset outside development, `webhook/route.ts:33-46`); FTP videos, MCP source, synthetic ingest and raw punches (`requiredTokenAuthorized`, 500 when unset, never a dev bypass). **Audit status:** Audited. No defect.

### PLT-10 · Imports, uploads and exports
- **Location:** `src/lib/imports/` (employee import pipeline, 16 files, ~4,400 lines), `src/lib/uploads/{spreadsheets,exceljs-rows,private-file-cache}.ts`, `src/lib/export/table-workbook.ts`, `app/api/{imports,exports}/*`, `src/lib/http/*`.
- **Purpose:** spreadsheet validation (4 MB inline, 20 MB via Storage; extension or MIME), employee import dry-run/confirm/fix-list, generic table workbook export (any signed-in user posts columns/rows; row cap, body cap, rate limit; strings written as text cells).
- **Current problems:** F-PLT-006. **Audit status:** Partial (76 `formData()` routes surveyed by pattern, 12 read).

### PLT-11 · AI door
- **Location:** `src/lib/ai/{openai-client,anthropic-fallback,groq-transcription,parse-ai-json,provider-hosts}.ts` (1,772 lines), `tests/ai-one-door.test.ts`.
- **Purpose:** one shared call (`createOpenAiResponseText`) with fail-over to two Anthropic accounts on quota or auth failure; speech through Groq; out-of-credit alarm per account; `hasAiApiKey()` is the availability test. No module posts to a provider itself (locked rule, test-pinned). **Audit status:** Audited at rule level (`.claude/rules/platform.md`); code read for structure only. No finding.

### PLT-12 · Supabase client layer and service-role use
- **Location:** `src/lib/supabase/{server,rls-server,paginated,row-cap-watch,search-filter,errors}.ts`.
- **Facts:** `getSupabaseAdmin()` caches one service-role client per URL+key (`server.ts:308-322`; a custom timeout builds a fresh client each call); `getSupabaseUserClient()` builds a fresh anon client; `getSupabaseRlsClient()` hydrates a per-request user session from cookies (`rls-server.ts:11-36`). Call sites by Grep count: **2,671** `getSupabaseAdmin(` against **7** `getSupabaseUserClient(`/RLS-client sites (5 in `outstation`, `payroll`, `dashboard`, `early-birds` components, 2 in the wrappers). Top folders: phoenix-crm 409, sales 273, crm 135, direct-orders 130, marketing-requests 116, notifications 106, automated-payroll 77, vacation 76, outstation 73, auth 67, deductions 66, probation 61, attendance 53; `app/api` itself 36. **Current problems:** F-PLT-003. **Audit status:** Audited by count.

### PLT-13 · Platform administration APIs and pages
- **Location:** 48 platform handlers under `app/api/admin/` (users 5, permissions 1, module-locks 1, seat-view 2, system-audit 8, system-cleanup 2, data-backup 4, synthetic-journeys 4, sentry-check 1, logs 1, workflow-control 7, workflow-registry 2, test-accounts 2, activity 4, scope-visibility 1, profile 1, notification-confidence 4 counted with notifications below is handed off); pages under `app/(admin)/admin/`: access, access-communication, activity-control, data-backup, logs, module-locks, scope-visibility, sentry-check, synthetic-journeys, system-audit (+ redirect stubs data-health, error-monitor, monitoring, system-issues), system-cleanup, test-accounts, view-as-seat, workflow-control, dev-preview, admin-tools, needs-you.
- **Access:** every page in this list performs a server check (`resolveAccessContextFromPage` then `canAccess`/`assert*`/`canAccessSystemAdministratorWorkspace`); the data-reset is switched off by a constant (locked rule, `RESET_SWITCHED_OFF_REASON`); system cleanup requires Super Admin and `system_cleanup:delete` (`system-cleanup.ts:287-295`). **Audit status:** Audited at guard level.

---

## 3. Feature list

| Feature | Module | Who uses it | Where reached | Notes |
|---|---|---|---|---|
| Sign in with login id and password | PLT-02 | everyone | `/login`, `POST /api/auth/login` | throttle, address blocklist, audit row awaited before reply |
| Sign out | PLT-02 | everyone | `POST /api/auth/logout` | |
| Session heartbeat and pulse (badges, notices) | PLT-02 | every open tab | `POST/GET /api/auth/{heartbeat,pulse}` | outage answers 503 never 401 |
| Web session handoff | PLT-02 | signed-in users | `/api/auth/web-session` | |
| Change own password | PLT-02 | everyone | `POST /api/auth/change-password` | 8+ characters |
| Self-service password reset by emailed code | PLT-02 | employees with a work email | `/password-reset`, `/api/auth/password-reset/{request-code,verify-code}` | code only to `work_email` on record (locked) |
| Choose-your-password link / temporary password | PLT-02 | new accounts | `/password-setup/[token]`, `/api/auth/password-setup/[token]` | 15-minute setup token |
| Biometric (WebAuthn) sign-in: register, list, delete, login | PLT-02 | enrolled users | `/api/auth/biometric/*` | relying party derived from an allow-listed origin |
| Non-browser client token exchange | PLT-02 | non-browser clients | `/api/auth/native-token` | not assessed (client scope) |
| Per-role permission matrix with database overrides | PLT-03 | Super Admin edits | `/admin/access`, `/api/admin/permissions` | 30 s cache |
| Create, edit, bulk-edit, deactivate users and roles | PLT-03/13 | Super Admin | `/admin/access`, `/api/admin/users*` | retired role refused |
| Temporary module locks per account | PLT-03/13 | Super Admin | `/admin/module-locks`, `/api/admin/module-locks` | fails open if the lock table is unreadable |
| Scope visibility settings | PLT-13 | Super Admin | `/admin/scope-visibility`, `/api/admin/scope-visibility` | |
| View as Seat (read-only) | PLT-04 | Super Admin | `/admin/view-as-seat`, `/api/admin/seat-view/{start,exit}` | signed token, mutations refused |
| Test accounts and dry-run saves | PLT-04 | Super Admin, testers | `/admin/test-accounts`, `/api/admin/test-accounts*` | |
| Dev preview / dev-auth role login | PLT-02/04 | developer on loopback | `/api/dev-auth*`, `/admin/dev-preview` | dev only |
| Page fences for two HR seats | PLT-04 | HR Resourcing, HR Administration | 32 pages | |
| CSRF origin check on all `/api/` mutations | PLT-01 | system | `proxy.ts` | |
| Security headers, per-request CSP nonce | PLT-01 | system | `proxy.ts`, `next.config.ts` | |
| Signed-out redirect with return address | PLT-01 | system | `proxy.ts` | |
| `/hr/...` namespace rewrite | PLT-01 | HR seats | `proxy.ts` | |
| Cron jobs (50 routes) | PLT-06 | cron-job.org | `/api/cron/*` | list in section 6.4 |
| Daily/birthday/contract/holiday notification crons | PLT-06 | cron-job.org | `/api/notifications/{daily,birthdays,contract-renewals,holiday-confirmation,process}` | |
| Background job queue (exports and imports) with stale recovery | PLT-06 | Super Admin, system | `/api/cron/background-jobs` | 3 attempts, 60-minute stale window |
| Dead-man's-switch and heartbeat sweep | PLT-06/07 | system | `withDeadMansSwitch`, `/api/cron/job-heartbeat-sweep` | 20 slugs at Healthchecks |
| GitHub workflow watch, code-backup verify, tablet-fleet watch | PLT-06/07 | system | `/api/cron/{github-workflow-watch,code-backup-verify,tablet-fleet-watch}` | |
| In-process timers (Early Birds close, CRM housekeeping, process health, DB host sampler) | PLT-06 | worker only | `instrumentation.ts:111-150` | |
| Write outbox (retry then queue) | PLT-06 | system | `src/lib/platform/write-outbox.ts` | |
| Structured logging, Sentry (production only) | PLT-07 | system | `src/lib/observability/log.ts`, `instrumentation.ts` | |
| Client error intake, screen and crash screenshots | PLT-07 | every browser | `/api/errors/{client,client/screenshot,screen}` | 64 KB cap, 30/min, signed-in tickets only for pictures |
| System Audit board, daily message, role coverage audit | PLT-07 | Super Admin | `/admin/system-audit`, `/api/admin/system-audit/*`, `/api/cron/system-audit-sweep` | |
| Synthetic journeys (run, ingest, board) | PLT-07 | Super Admin, system | `/admin/synthetic-journeys`, `/api/cron/run-synthetic-journeys`, `/api/admin/synthetic-journeys/*` | ingest by bearer token |
| Page-timing beacon | PLT-07 | every browser | `POST /api/telemetry/page-timing` | in-process limiter |
| Liveness, readiness (release gate), email health | PLT-07 | monitors | `/api/{healthz,readyz,health/email}` | |
| Sentry alert webhook, Sentry check page | PLT-07 | system, Super Admin | `/api/webhooks/sentry`, `/admin/sentry-check` | |
| Live-sheet feeds (direct orders, marketing, CV lifecycle) | PLT-08 | Google Sheets | `/api/share/{direct-orders,marketing-requests,cv-lifecycle}/[token]/feed` | token is the credential |
| Direct-order share file and live view | PLT-08 | recipients | `/api/share/direct-orders/[token]/{file,live}`, `/share/direct-orders/[token]` | passcode optional |
| Territory share map and filters | PLT-08 | recipients | `/api/share/territory/[token]/*`, `/share/territory/[token]` | |
| Interview calendar share page | PLT-08 | candidates | `/share/interview-calendar/[token]` | |
| Joiner form and offer acceptance | PLT-08 | accepted candidates | `/join/[token]`, `/api/public/offer-acceptance/[token]` | signed token, 10/hour |
| Careers application intake and counts | PLT-08 | public website | `/api/public/apply`, `/api/public/apply/counts` | reCAPTCHA; counts unthrottled (F-PLT-001) |
| Email unsubscribe, signature image, media token | PLT-08 | recipients | `/api/email/unsubscribe/[token]`, `/api/email-signature/[token]`, `/api/sato-email/media/[token]` | signed tokens |
| Telegram connect, disconnect, test, webhook | PLT-08/09 | employees | `/api/integrations/telegram/*` | |
| CNS line members (hashed emails) | PLT-08 | partner service | `/api/integrations/cns-line/members` | bearer plus HMAC key |
| FTP video handoff, MCP source authorise | PLT-09 | servers | `/api/integrations/ftp-videos`, `/api/mcp-source/authorize` | |
| Provider webhooks | PLT-09 | Resend, Brevo, WhatsApp, Sentry | `/api/webhooks/*` | |
| Employee import dry-run, confirm, fix-list | PLT-10 | HR | `/api/imports/employees/*` | |
| Generic table export to Excel | PLT-10 | any signed-in user | `POST /api/exports/table` | |
| Navigation layout (company and personal) | PLT-13 | Super Admin, everyone | `/api/navigation/{company-layout,personal-layout}` | |
| Data backup page and download | PLT-13 | Super Admin | `/admin/data-backup`, `/api/admin/data-backup*` | reset switched off (locked) |
| System cleanup centre | PLT-13 | Super Admin | `/admin/system-cleanup`, `/api/admin/system-cleanup/*` | |
| Activity control, force logout, live and timeline | PLT-13 | Super Admin | `/admin/activity-control`, `/api/admin/activity/*` | `user_activity` permission |
| Workflow control centre (drafts, compare, publish, rollback) | PLT-13 | Super Admin | `/admin/workflow-control`, `/api/admin/workflow-control/*` | edit flag off, draft editor on |
| Audit log viewer | PLT-13 | Super Admin | `/admin/logs`, `/api/admin/logs` | |
| AI calls with provider fail-over | PLT-11 | all AI features | `src/lib/ai/` | |
| Cron-control page (redirect only) | PLT-06 | none | `/admin/cron-control` | redirects to notification recipients |

### 3.1 Role by resource matrix (effective defaults)

Source: `permissionMatrix` (the compiled default matrix after hard boundaries, HR-function composition and portal minimums). It does not include rows from `role_permission_overrides` (a live table not read here). Letters: R read, C create, U update, D delete, A approve, X export, I import. Empty cell means no grant. Roles: Emp Employee, MR Medical Rep, DM District Manager, RM Regional Manager, NSM National Sales Manager, PM Product Manager, GPM Group Product Manager, SFE SFE Manager, Trn Training Manager, Mkt Marketing Manager, Fin Finance Manager, FA Financial Advisor, HRAdv HR Advisory (retired), HROp HR Operations, HRRes HR Resourcing (shown as Talent Acquisition), HRAd HR Administration (shown as HR Operations Specialist), Mgr Manager, CEO, SA Super Admin. Scopes (`scopeForRole`): company = Super Admin, CEO, Finance Manager, HR Operations; team = District Manager, Manager; hierarchy = Regional Manager; line = National Sales Manager, Product Manager, Group Product Manager, Marketing Manager; self = all other roles.

Facts read from the matrix: Super Admin holds 67 of 70 resources (not `spotlight_self`, `performance_card_self`, `account_activation`) and `delete` only on Super Admin rows plus SFE Manager on `leave`; ten resources are Super Admin only (`admin`, `communication`, `admin_access`, `system_cleanup`, `permission_admin`, `mailbox_monitor`, `user_admin`, `user_activity`, `synthetic_journeys`, `customer_identity`); `account_activation` is granted to nobody (F-PLT-010); the retired HR Advisory holds only the self-service create on support and business-card requests; CEO holds 43 resources, all a subset of Super Admin's; `approve` is held outside Super Admin and CEO on 12 resources.

| Resource | Emp | MR | DM | RM | NSM | PM | GPM | SFE | Trn | Mkt | Fin | FA | HRAdv | HROp | HRRes | HRAd | Mgr | CEO | SA |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| spotlight |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |  |  | RX | RX |
| spotlight_self |  | RX | RX |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| performance_card_self |  | X |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| incentive | R | R | R | R | R | R | R | R | R | R | R | R |  | R | R | R | R | R | R |
| milestones |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |  |  |  | RX |
| customer_identity |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RUX |
| overview |  |  |  |  |  |  |  | R |  |  |  |  |  | R | R | R |  | R | R |
| admin_access |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |
| system_cleanup |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| imports |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R | RCUDAXI |
| sales | RX | RX | RX | RX | RX | RX | RX | RIX |  | RX | RX |  |  |  |  |  | RX | RX | RCUDAXI |
| weekly_sales |  | RX | RX | RX | RX | RX | RX | RCUDAXI |  | RX |  |  |  |  |  |  |  | RX | RCUDAXI |
| direct_orders |  |  | RCUAX | RCUAX | RCUAX | RCUX | RCUX | RXA |  |  | RX |  |  |  |  |  |  | RAX | RCUDAXI |
| payroll | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX |  |  | RX |  |  | RX | RX | RCUDAXI |
| deductions |  |  |  |  |  |  |  |  |  |  | RX |  |  | R |  |  |  | RX | RCUDAXI |
| double_visit_analytics |  |  | RX | RX | RX | RX | RX | RX | RX | RX |  |  |  |  |  |  | RX | RX | RCUDAXI |
| rep_product_achievement |  |  |  |  |  |  |  |  | RX |  |  |  |  |  |  |  |  |  | RX |
| field_absence |  |  |  |  | R |  |  | R |  |  |  |  |  |  |  |  |  | R | R |
| weekly_plans |  |  | RCUA | RCUA | RCU | RCU | RCU | RCU | RCU | RCU | RX |  |  | R | R | R | RA | RAX | RCUDAXI |
| expenses | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | R |  |  |  |  |  | RX | RX | RCUDAXI |
| market_awareness |  |  |  |  | RAX | RCX | RCAX | RX |  | RCAX | RUX |  |  |  |  |  |  | RAX | RCUDAXI |
| marketing_functions |  |  |  |  |  | RCUX | RAX |  |  | RAX |  |  |  |  |  |  |  | RX | RCUDAXI |
| marketing_field_feedback |  |  |  |  | R | RCU | RX |  |  | RX |  |  |  |  |  |  |  | RX | RCUDAXI |
| employees |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUXI |  | RUXI |  |  | RCUDAXI |
| team |  |  | RX | RX | RX |  |  |  | R |  |  |  |  |  |  |  | RX | RX | RCUDAXI |
| offers |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RCUDAXI |
| probation | R | R | RX | RX | RX | R | R | R | RX | R |  |  |  | R | R |  | R | R | RCUDAXI |
| resignations |  |  |  |  |  |  |  |  |  |  | R |  |  | RCUX |  | RU |  | RX | RCUDAXI |
| contracts |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  | RU |  | RX | RCUDAXI |
| coaching | R | R | R | R | R | RCU | RCU | R | RCU | R |  |  |  | R |  |  | R | R | RCUDAXI |
| coaching_skills_survey |  |  | RCU | R | R |  |  | R | RU |  |  |  |  |  |  |  |  | R | RCU |
| communication |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| user_admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| permission_admin |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| workflow_registry |  |  |  |  |  |  |  |  |  |  | R |  |  |  |  |  |  | R | RCUDAXI |
| employee_documents |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  | RCUX |  |  | RCUDAXI |
| employee_profile | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU | RU |  | RU | RU | RU | RU | RUX | RCUDAXI |
| vacancies |  |  | RX | RX | RX | R | R |  | R | R |  |  |  | RC | RX | R |  | RX | RCUDAXI |
| organogram |  |  | R | R | R | R | R | R | R | R | R |  |  | R | R | R | R | RX | RCUDAXI |
| hr_calendar |  |  |  |  |  |  |  | R |  |  |  |  |  | R | R | R |  |  | RCUDAXI |
| payslips | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX | RX |  | RX | RX | RX | RX | RX | RCUDAXI |
| outstation | RC | RC | RCX | RCX | RCX | RC | RC | RC | RC | RC |  |  |  |  |  |  | RC | RX | RCUDAXI |
| leave | RCU | RCU | RCAX | RCAX | RCAX | RCAU | RCAU | RCUDAXI | RCAX | RCAU | RCXUA | RC |  | RCUX | RC | RC | RCAX | RCAX | RCUDAXI |
| support_requests | C | C | C | C | C | C | C | C | C | C | C | C | C | RCUX | RCUX | C | C | C | RCUX |
| business_card_requests | C | C | C | C | C | C | C | C | C | C | C | C | C | RCUX | RCUX | C | C | C | RCUX |
| recruitment |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUAXI |  |  |  | RCUDAXI |
| candidates |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDXI |  |  |  | RCUDAXI |
| cv_lookup |  |  |  |  |  |  |  |  |  |  |  |  |  | R | R |  |  |  | R |
| account_activation |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| hiring_interviews |  |  | RU | RU | RU | RU | RU |  |  | RU |  |  |  |  | RU |  | RU | RU | RCUDAXI |
| report_it | RC | RC | RC | RC | RC | RC | RC | RC | RC | RC | RCX | RC |  | RC | RC | RC | RC | RCX | RCUDAXI |
| attendance | R | R | RCUDX | RCUDX | RCUDX | R | R | RCUDX | R | R | RX | R |  | RCUX | R | R | RCUDX | RX | RCUDAXI |
| crm_visits | R | R | R | R | R | RU | RU | RU | R | RU | R | R |  |  | R |  | R | R | RU |
| crm_plans |  |  | RA | RA |  |  |  |  |  |  |  |  |  |  |  |  |  | R | RA |
| crm_visit_entry |  | RCD | RCDA | RA | RA |  |  |  |  |  |  |  |  |  |  |  |  |  | RU |
| crm_contact_lists |  | RC | RA | RA | RA |  |  | RU |  |  |  |  |  |  |  |  |  |  | RU |
| early_birds |  | R | RA | R | R | R | R | R | R | R |  |  |  |  | R |  |  | R | RA |
| user_activity |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX |
| synthetic_journeys |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |
| mailbox_monitor |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUDAXI |
| mailbox_offboarding |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RX | RCUDAXI |
| retention |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RX | RCUDAXI |
| territory |  |  | R | R | R |  |  | R |  |  |  |  |  |  |  |  |  | R | RCUDAXI |
| company_devices |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUX |  |  |  | RX | RCUDAXI |
| phoenix_crm |  | RC | RCA | RA | RA | R | R | RA | R | R |  |  |  |  |  |  |  | R | RCUA |
| visual_aids |  | R | R | R | R |  | RCU |  |  | RCU |  |  |  |  |  |  |  |  | RCU |
| production_planning |  |  |  |  |  |  |  |  |  |  | RX |  |  |  |  |  |  | RCUX | RCUX |
| hr_reminders |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD | RCUD | RCUD |  |  | RCUD |
| hr_ops_reports |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RU |  |  | RUA |


### 3.2 Authorization sample (route handlers checked)

Method: a census plus a hand sample. Census (Grep over `app/api`): of 833 route files with a mutating handler, 665 call `resolveAccessContext`/`resolveSessionAccessContext` (or an equivalent), 168 do not, and of those 168 every one was classified (50 cron, 4 notification crons, 5 webhooks and 5 token machine routes, 5 credential/reset routes, 13 biometric/auth, 6 workflow-control routes that call `requireWorkflowControlAdmin`, 5 coaching routes that call `requireCoaching*Permission`, 6 whatsapp-inbox routes that call `requireRecruitmentAccess`, 85 recruitment routes that call `requireRecruitmentAccess` or an equivalent, 3 public token routes). Of the 665 that resolve a context, 199 have no assertion-shaped call in the route file itself and delegate to a domain function (F-PLT-002). Sample below: every ninth mutating route outside `cron` (74 routes), "ctx" is the line of the first awaited session/context call, "perm" the line of the first permission assertion in the route file, "write" the first line that reads the body or writes. Rows marked `domain` have the permission inside a service; those marked verified were opened and the assertion line is given. In all 74 the guard line precedes the first body read or write.

| Route | Methods | Context line | Permission line | First body/write | Guard found |
|---|---|---|---|---|---|
| admin/ceo-email/assist | POST | 46 | role predicate `canUseCeoEmail` 47 | 58 | CSRF 43, predicate (verified) |
| admin/crm/region-mapping/import | POST | 49 | predicate `canUseAdminCrmWorkspace` 50 | 57 | predicate (verified) |
| admin/data-backup | POST | 37 | 42 | 115 | assertSystemAdministratorWorkspaceAccess |
| admin/distribution-lists/[listKey] | POST | 42 | predicate 43 and per-list 55 | 61 | predicate (verified) |
| admin/email-templates/[templateKey]/rollback | POST | 23 | 24 | 26 | assertPermission |
| admin/mailbox-monitor/[id] | PATCH,DELETE | 27 | 28 | 75 | assertPermission |
| admin/outstation/[id]/journey-stop | POST | 56 | domain | 63 | domain, not read |
| admin/outstation/expenses/reports/[id] | DELETE,PUT | 30,80 | 31 | 84 | assertPermission |
| admin/phoenix-crm/integrity/settle | POST | 23 | 24 | 26 | assertPermission |
| admin/sato-email/send | POST | 30 | predicate `canUseSatoEmail` 31 | 42 | predicate (verified) |
| admin/synthetic-journeys/ingest | POST | none | bearer token 25 | 34 | requiredTokenAuthorized |
| admin/users | POST,PATCH | 56 | 58 | 72 | assertPermission |
| admin/workflow-control/rollback | POST | 25 | 25 | none | requireWorkflowControlAdmin |
| attendance/disputes/[lineId]/review | POST | 17 | 18 | 28 | assertPermission |
| attendance/weekly-review/lines/[lineId]/mark | POST | 21 | 22 | 32 | assertPermission |
| auth/login | POST | none | credentials | 97 | public by design, throttled |
| automated-payroll/non-employee-recurring | POST | 31 | domain: `assertAutomatedPayrollHrActor` (`non-employee-recurring.ts:127`) | 32 | domain (verified) |
| automated-payroll/runs/[runId]/part1/confirm | POST | 17 | domain: `confirmPart1` (`run-service.ts:1551-1552`) | 21 | domain (verified) |
| business-card-requests | POST | 32 | domain | 49 | domain, not read |
| coaching/reports/[id]/submit | POST | 96 | 96 | none | requireCoachingPermission |
| crm/native-visits/vacation-day-requests | POST | 32 | 33 | 47 | assertPermission |
| devices/headwind/apps | POST | 29 | 30 | 32 | assertPermission |
| devices/headwind/users | POST | 27 | 28 | 45 | assertPermission |
| devices/tablets/enrollment | POST | 28 | 29 | 31 | assertPermission |
| direct-orders/[id]/invoice | POST | 21 | domain: `assertPermission` (`order-invoice.ts:243`) | 23 | domain (verified) |
| direct-orders/held/notify | POST | 17 | domain | 18 | domain, not read |
| direct-orders/pharmacy-validations | POST | 19 | domain | 41 | domain, not read |
| dispute-center/cases/[kind]/[ref]/reopen | POST | 22 | domain | 26 | domain, not read |
| employees/[hrId]/resign | POST | 64 | 65 | 69 | assertPermission |
| excuses/[id]/resubmit | POST | 19 | domain | 20 | domain, not read |
| hiring-pack/[hrId]/facts | PUT | 60 | helper `assertMaySaveEmployeeFacts` 62 | 66 | helper (verified) |
| hiring-pack/signature | PUT,DELETE | 49 | 37 | none | assertPermission |
| imports/employees/dry-run | POST | 57 | 61 | 63 | assertPermission |
| market-awareness/[activityId]/comment | POST | 14 | domain | 31 | domain, not read |
| marketing-functions/items | PUT | 22 | 23 | none | assertPermission |
| marketing-requests/[id]/resubmit | POST | 20 | domain | 21 | domain, not read |
| marketing-requests/direct-order-offset | POST,DELETE | 23 | domain | 38 | domain, not read |
| marketing-requests/roi-tracking/presets | POST,DELETE | 36 | domain | 50 | domain, not read |
| messages/[id]/read | PATCH | 19 | domain (own message) | none | domain, not read |
| navigation/company-layout | PUT,DELETE | 52 | domain | 82 | domain, not read |
| notifications/contract-renewals | POST | none | `assertCronAuthorized` | none | cron secret |
| notifications/test | POST | 22 | 23 | 33 | assertPermission |
| offers/preview | POST | 41 | 42 | 44 | assertPermission |
| outstation/[id]/ticket | POST | 60 | 61 | 72 | assertPermission |
| outstation/ticket-scan | POST | 32 | 33 | 39 | assertPermission |
| payroll/copilot/[runId]/materialize | POST | 25 | 26 | none | assertPermission |
| phoenix-crm/day-interviews/remove | POST | 19 | 20 | 22 | assertPermission |
| phoenix-crm/list/archive/bring-back | POST | 20 | 21 | 23 | assertPermission |
| phoenix-crm/list/places/signboard | POST | 19 | 20 | 22 | assertPermission |
| phoenix-crm/list/requests/withdraw | POST | 18 | 19 | 21 | assertPermission |
| phoenix-crm/manager-plans/customers | POST | 19 | 20 | 39 | assertPermission |
| phoenix-crm/master-list/decision | POST | 20 | 21 | 23 | assertPermission |
| phoenix-crm/place-notes | POST | 25 | 26 | 28 | assertPermission |
| phoenix-crm/recording/admin | POST | 19 | 20 | 22 | assertPermission |
| phoenix-crm/validation-reviews/approve | POST | 20 | 21 | 23 | assertPermission |
| phoenix-crm/visit-asks/cancel | POST | 21 | 22 | 24 | assertPermission |
| phoenix-crm/voice/sign | POST | 20 | 21 | 23 | assertPermission |
| probation/cases/[caseId]/assessments/sfe | POST | 31 | 32 | 34 | assertPermission |
| production-planning/fx | POST | 22 | domain: `assertWrite` (`service.ts:2359`) | 23 | domain (verified) |
| production-planning/stock/move | POST | 16 | domain: `assertWrite` (`service.ts:1865`) | 17 | domain (verified) |
| recruitment/applications/[id]/offer | POST | 26 | 26 | none | requireRecruitmentAccess |
| recruitment/candidates/[id]/status | PATCH | 29 | 29 | none | requireRecruitmentAccess |
| recruitment/intake/retry | POST | 16 | 16 | none | requireRecruitmentAccess + page fence |
| recruitment/interview-calendar/bookings/[id]/zoom | POST | 16 | domain | none | domain, not read |
| recruitment/job-post-channels/[id] | PATCH | 24 | 24 | none | requireRecruitmentAccess |
| recruitment/whatsapp-templates | POST | 41 | 41 | none | requireRecruitmentAccess |
| sales/customer-mapping/export | POST | 17 | 24 | 27 | assertPermission |
| sales/database-mapping/weekly-profile | POST | 33 | 34 | 46 | assertPermission |
| sales/mapping-database/customer-map | POST | 36 | 37 | 59 | assertPermission |
| sales/monthly-import/accept-mappings | POST | 28 | 29 | 32 | assertPermission |
| sales/monthly-import/missing | POST | 18 | 19 | 21 | assertPermission |
| sales/monthly-sales/office/preview | POST | 16 | 17 | 20 | assertPermission |
| sales/normalizer/mappings/auto-map | POST | 28 | 32 | 34 | assertPermission |
| sales/sales-upload/commit | POST | 24 | 25 | none | assertPermission |

Plus the 50 cron routes (each: `assertCronAuthorized` appears twice in the file, import plus call; methods GET and POST or GET only), the 5 webhooks and the 8 large-body or token routes checked individually in sections 6.2 and 6.3. Additional routes opened beyond the sample: `admin/system-cleanup/actions` (Super Admin and `system_cleanup:delete` inside `executeCleanupAction`, `system-cleanup.ts:816-820`), `admin/profile` PATCH (own display name only; email field ignored, `admin/profile/route.ts:56-83`), `exports/table` (session required, rate limited, row and body caps), `marketing-requests/bulk-upload` (Super Admin gate inside `buildBulkImportPreview`, `bulk-import.ts:759`), `admin/activity/force-logout` (`user_activity:export`), `whatsapp/embedded-signup/exchange` (no session by documented design, F-PLT-008). **Result: no mutating route without a server-side check was found.**

---

## 4. Findings

### F-PLT-001 · Medium · Performance / Security · VERIFIED
**Files:** `app/api/public/apply/counts/route.ts:100-130` (reads), `:75-97` (CORS, no cache header).
**Description:** `GET /api/public/apply/counts` is public, takes no session and no token, has no rate limit and no cache, and on every call reads every row of the candidates, requisitions and applications tables through `fetchAllRows` (paged by id) before aggregating.
**Evidence:** `Promise.all` of three `fetchAll` calls at lines 119-125; the file contains no `assertApiRateLimit`, no memoisation and no `Cache-Control`. Compare the sibling `POST /api/public/apply`, which has reCAPTCHA and a per-address limit.
**Root cause:** the endpoint was written as aggregate-only and "harmless", but aggregate output still costs full-table reads.
**Business impact:** an unauthenticated caller (or a misbehaving website embed) can drive repeated whole-pool reads against the production database; the pool grows with every applicant. Slows recruitment and every other module on the same Supabase project.
**Recommended fix:** cache the aggregate in process for a few minutes (the data changes slowly), add a per-address limiter with the existing `assertApiRateLimit`, and push the aggregation into SQL.
**Possible side effects:** the website's counts lag by the cache window.
**Complexity:** Low. **Acceptance:** repeated calls inside the window cause no table reads; a burst from one address answers 429; counts identical to today within the window.
**Regression tests needed:** route test with a stubbed reader counting calls; limiter test.

### F-PLT-002 · Medium · Architecture / Security · VERIFIED
**Files:** `tests/access-registry-coverage.test.ts:62-66, 144-191`; census of `app/api` (199 of 833 mutating route files have no assertion call in the file).
**Description:** the registry coverage test proves each route is declared and that its source contains, somewhere, a text match for a session guard and a permission guard (a regular expression over the file text, with `domain-helper` entries exempt from the permission match). It does not check that the guard runs before the first write, that the call is not in dead code, or that the domain function a thin route delegates to actually asserts. For 199 mutating routes (24%) the route file holds no permission call at all (examples: all of `automated-payroll/runs/*`, `direct-orders/[id]/*`, `marketing-requests/[id]/*`, `production-planning/*`, `weekly-plans/[id]/*`, `vacations/requests/[id]/*`), so correctness rests on the service function.
**Evidence:** hand check of 14 such routes found the assertion in the service every time (list in section 3.2); the other ~185 were not opened.
**Business impact:** a future route or service edit that drops an assertion in a delegating module passes CI and ships to production within minutes, with money-moving routes (payroll runs, deductions, direct orders) among the delegating ones.
**Recommended fix:** a second contract test that, for every `domain-helper` registry entry, resolves the called service function and requires an assertion in its first statements (or an explicit `@guard` annotation checked by the test), plus a break-the-fix check.
**Possible side effects:** annotating ~200 service functions.
**Complexity:** Medium. **Acceptance:** removing the assertion from any one delegated service fails CI. **Regression tests needed:** the new contract test and a planted-breach case.
- **19 November 2026 — every delegating route traced.** The continuation followed all 352 mutating route files with no permission call in the file to their first write (the count is wider than 199 because it counts only explicit permission calls): 242 check a permission or role first, 24 limit the write to the caller's own record, 82 verify a secret or token first, 4 check something other than what the registry declares, and none is unguarded or checks after the write (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 6). That closes the coverage gap for today's code, not the finding: nothing yet fails CI when a delegated check is removed, so the status and the fix are unchanged. The census found F-CRM-016 and F-PLT-013.

### F-PLT-003 · Medium · Architecture / Security · VERIFIED (documented accepted state)
**Files:** `src/lib/supabase/server.ts:308-335`; Grep counts (section PLT-12).
**Description:** the service-role client (bypasses row-level security) is obtained at 2,671 call sites across `src` and `app`, including 36 inside route handlers themselves; the user-scoped or RLS-cookie clients appear at 7 sites. Visibility is therefore application-scoped, as `AGENTS.md` §8 states. This audit records the scale: every one of those sites is an authorization boundary with no database-level backstop.
**Evidence:** counts by folder; `getSupabaseRlsClient` is defined (`rls-server.ts`) but used almost nowhere.
**Business impact:** any unguarded read or mutation, anywhere, exposes payroll, salary and personal data; combined with F-PLT-002 a single missed assertion has no second line.
**Recommended fix:** do not attempt to migrate 2,671 sites. Add a thin defence for the highest-risk tables (salaries, payslips, documents, sessions): restrictive RLS that service-role-only writes satisfy, plus an inventory test listing which route may touch which sensitive table. Treat this as a decision for the owner, not a defect to chase.
**Possible side effects:** RLS changes interact with the Supabase bridge sessions.
**Complexity:** High. **Acceptance:** documented table-by-table boundary and a test pinning it. **Regression tests needed:** access-boundary tests per sensitive table.

### F-PLT-004 · Low · Security · VERIFIED (cold start) / LIKELY (multi-instance)
**Files:** `src/lib/auth/permissions.ts:2246-2272`, `:2157`.
**Description:** when the override table cannot be read, the code keeps the last-known matrix, but on a cold start with no prior matrix it falls back to the compiled defaults, which silently re-grant anything an administrator revoked through an override. The cache is per process (30 seconds, `clearPermissionMatrixCache` only clears the local copy), so an override change takes up to 30 seconds to reach every instance if more than one runs.
**Business impact:** a database blip during a deploy could briefly widen access to the default level; a revoke is not instantaneous on a second instance.
**Recommended fix:** on a cold-start load failure, answer 503 for permission-dependent requests (as the session layer does) instead of serving defaults, or persist the last matrix to disk; document the 30 s window.
**Complexity:** Low. **Acceptance:** a simulated failed first load never grants beyond the last stored matrix. **Regression tests needed:** cold-start failure test.

### F-PLT-005 · Low · Reliability · VERIFIED
**Files:** `app/api/cron/attendance-weekly-digest/route.ts`, `app/api/cron/marketing-assignment-backfill/route.ts` (no heartbeat or dead-man ping in the route or the job-schedule list); `src/lib/cron-control/job-registry.ts:1-60` (6 entries, header says "9 live cron routes"); `app/(admin)/admin/cron-control/page.tsx:25-27`.
**Description:** of 50 cron routes, 2 neither ping the dead-man's-switch nor record a heartbeat (probation-milestones, code-backup-verify and marketing-pharmacy-code-sync use other documented paths), so a stopped run of those two goes unseen; the manifest comment states 9 routes while the file lists 6 and 54 cron-secret routes exist (the registry test covers all of them, the manifest does not).
**Business impact:** a silently paused weekly attendance digest or assignment backfill is not alarmed.
**Recommended fix:** add both to `JOB_SCHEDULES` with a grace period and wrap them like their siblings; correct the stale comment.
**Complexity:** Low. **Acceptance:** both appear in the heartbeat sweep. **Regression tests needed:** the existing job-schedule/doc table parity test.

### F-PLT-006 · Low · Security · LIKELY
**Files:** `src/lib/uploads/spreadsheets.ts:85-120`; `app/api/recruitment/candidates/import/route.ts:20-28`; `app/api/marketing-requests/bulk-upload/route.ts:56-80`.
**Description:** (a) spreadsheet type validation passes when the extension OR the MIME type is allowed (`extensionAllowed || mimeAllowed`), with no signature check of the file bytes; (b) 25 of 76 `formData()` routes show no size or type token in the route file (many delegate to a service, only 12 were opened); (c) `marketing-requests/bulk-upload` parses the uploaded workbook before the Super Admin check, which lives inside the service, so any signed-in user can make the server parse a file of up to the proxy ceiling (10 MB) before being refused.
**Confirm by:** reading the 13 remaining unlabelled routes' services for a size check.
**Business impact:** modest resource abuse by a signed-in user; no data exposure found.
**Recommended fix:** check the role before parsing, require extension AND MIME, and check the zip signature for `.xlsx`.
**Complexity:** Low. **Regression tests needed:** upload validation unit tests.

### F-PLT-007 · Low · Security · VERIFIED
**Files:** `src/lib/share-links/passcode-hash.ts:31-33, 55-59`.
**Description:** share-link passcodes created before the scrypt format still verify with an unsalted-by-row SHA-256 of `token:passcode`. New links use scrypt with a random salt.
**Business impact:** an old link whose database row leaks lets the passcode be brute-forced offline quickly.
**Recommended fix:** re-hash on first successful use, then retire the legacy branch.
**Complexity:** Low. **Acceptance:** after the migration no `passcode_hash` lacks the scrypt prefix.

### F-PLT-008 · Low · Security · LIKELY
**Files:** `app/api/whatsapp/embedded-signup/exchange/route.ts:36-90`.
**Description:** an unauthenticated POST takes a one-time code and a `wabaId` and, using the server's app secret, exchanges the code and subscribes this application to that account's webhooks. The route documents why (the code is only valid for this app and issued to app role holders; the side effect is idempotent). Protection is a per-address limit of 10 a minute with an in-memory fallback.
**Confirm by:** checking that an attacker with any valid code cannot make the app subscribe to an unrelated account (Meta-side behaviour).
**Business impact:** low; the worst case is a webhook subscription to an account the caller controls.
**Recommended fix:** require a signed-in system administrator, or bind the request to a server-minted state parameter.
**Complexity:** Low.

### F-PLT-009 · Low · Security · VERIFIED
**Files:** `src/lib/auth/change-password.ts:93`, `src/lib/auth/password-setup.ts:832`.
**Description:** the only password rule is 8 or more characters (no breach or common-password check on the Phoenix side; production GoTrue refuses leaked ones and the code then replaces the password there, per `platform.md`). Mitigations present: bcrypt hashing, per-account and per-address throttling, lockout, blocklist.
**Recommended fix:** a local common-password list and a length of 10 for privileged roles; owner decision.
**Complexity:** Low.

### F-PLT-010 · Low · Code quality · VERIFIED
**Files:** `proxy.ts:55-107` (preview read-only wall, builder preview login exemption; inert unless `APP_ENV=preview` and `PHOENIX_PREVIEW_READ_ONLY=true`, which the code itself calls unused on Railway); `app/employee-portals/account-activation/page.tsx:21-25` and resource `account_activation` (granted to no role; the only role that held it is retired); `src/lib/cron-control/job-registry.ts`.
**Description:** three pieces of inert or dead code in the security path. The retired seat itself stays by locked rule; its now-unreachable page and resource are separate.
**Recommended fix:** delete the preview wall and the dead page in a cleanup PR with their tests; keep the retired role key.
**Complexity:** Low.

### F-PLT-011 · Low · Security · VERIFIED
**Files:** `src/lib/security/content-security-policy.ts` (`style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: https:`).
**Description:** scripts are nonce plus `strict-dynamic`, which is strong; styles allow inline and images allow any https source, which permits injected-markup exfiltration through image URLs if an HTML injection ever occurs.
**Recommended fix:** none urgent; consider a style nonce and an image allow-list once the inline styles are measured.
**Complexity:** Medium.

### F-PLT-012 · Low · Reliability · VERIFIED
**Files:** `app/api/telemetry/page-timing/route.ts:30-47`, `src/lib/security/api-rate-limit.ts:12-14, 87-95`.
**Description:** the beacon and the optional memory-fallback limiter keep their counters in process memory, so limits are per instance and reset at every deploy; bounded maps prevent unbounded growth (audit 2026-10-26 points 21-23 are fixed).
**Business impact:** negligible for the beacon; for the fallback it only matters where a route opted into `onStoreError: "memory"` (two routes).
**Recommended fix:** none needed; record as known.

### F-PLT-013 · Low · Security / Documentation · VERIFIED
*Found 19 November 2026, in the guard census of the continuation (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 6).*
**Files:** `src/lib/security/access-registry.ts` (entries at 891, 900, 958, 964, 1354, 1470, 1491, 1521, 1538, 2597-2598, 2751); `app/api/exports/table/route.ts:70-90`; `app/api/errors/client/route.ts:34-92`; `app/api/direct-orders/report/export/route.ts:25-30`; `app/api/admin/question-prompts/route.ts:86`; `app/api/sales/weekly/normalizer/mappings/template/route.ts:30`.
**Description:** the access registry is read by contract tests only; nothing applies it when a request arrives. The census traced 352 mutating routes and found the registry wrong in both directions.
- **Stricter than the code** (the route allows more than the registry says):
  - `exports/table` declares `overview:read` and checks sign-in only. It builds a workbook from posted rows and reads and writes nothing.
  - `errors/client` is declared as a signed-in route and accepts guests. It is a crash beacon, open by design.
  - `direct-orders/report/export` declares `direct_orders:export` and checks `direct_orders:read`. Today every role that holds read also holds export.
  - The screening-question routes also accept `admin:update` in place of `recruitment:update`.
  - The weekly mapping template lets the CEO through outside the registry.
  - The Early Birds decision (F-CRM-016).
- **Looser than the code** (the code is safer than the registry says):
  - Vacations declares `leave:read` for every method.
  - Automated payroll declares no permission while the code requires Super Admin or Finance.
  - Eleven marketing-request routes have no entry of their own and fall to a catch-all declaring `expenses:read`.
  - Contact lists, the vacation-day requests and area consolidation declare no permission while the code checks one.

A reader of the registry, or a reviewer of a pull request, cannot tell what a route really requires.
**Recommended fix:** drive REC-080's refusal harness from the registry, so a route that allows more than its entry fails a test. Correct the entries above.
**Complexity:** Low. **Answered by:** REC-080.

### F-PLT-014 · Medium · Performance · VERIFIED
*Found 19 November 2026, in production's own record of page times (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 15).*
**Files:** production's `page_timings` table (read with SELECT, 5 to 19 November 2026); `src/lib/observability/page-timing-intake.ts`; `supabase/migrations/20261101233000_page_timings.sql`.
**Description:** full page loads of the portal miss the usual first-byte and page-ready lines for more than half of loads; one in ten waits 8 to 11 seconds.
- **Portal, larger devices** (4,126 full loads): first byte 1.7 seconds at the median and 5.1 at the 90th percentile; page looks ready at 3.1 and 7.6.
- **Portal, phones** (3,988 full loads): first byte 2.0 and 5.5; looks ready 3.3 and 8.8.
- **The worst busy pages at the 90th percentile:** the portal overview 7.0 seconds for the first byte and 10.7 to look ready; direct orders 12.8 to look ready.
- **Taps inside the app:** 0.12 to 0.32 seconds at the median on every busy page.

The usual lines for a good page are a first byte within 0.8 seconds and a page ready within 2.5. The first byte is half of the page-ready time at the median, and phones are barely slower than larger devices, so the cost is the server's work for each page (F-DB-003; the overview's poor overlap, continuation section 14.4).
**Recommended fix:** time the server's work, read by read, on the five busiest portal pages; cut the full-table reads behind them (REC-042); stream the slow parts; set a budget per page and read it from the same record.
**Complexity:** Medium. **Answered by:** REC-045.

### F-PLT-015 · Low · Observability · VERIFIED
*Found 19 November 2026, with F-PLT-014.*
**Files:** `src/lib/observability/page-timing-intake.ts:24`; `supabase/migrations/20261101233000_page_timings.sql:31`.
**Description:** the page-time record keeps a page only when its address starts with `/employee-portals` or `/admin` and has at most four parts; the table's own check refuses anything else. Of the 533 pages in the build on `main` at `9b51c4666`, 173 are never timed, 106 of them office pages (sales 34, the workspace 20, recruitment 18, attendance 11, coaching 9, leave 5, customer 360 5, probation 4). Seven deeper portal and admin pages are also left out, and a section whose name holds a digit is filed as an id (employee 360 is recorded as `/employee-portals/:id`).
**Recommended fix:** widen the pattern and the table's check to every signed-in page, allow one more level, and recognise an id by its shape. Keep the no-names rule.
**Complexity:** Low. **Answered by:** REC-045.
**Status (19 November, 04:10 Cairo):** fixed in PR 564, merged 03:48 and served in production from 03:52 (revision `5c2b95b67`), no new error; the table's check is widened on staging and production (migration `20261119033509`, read back from `pg_constraint`). Closed once an office page appears in `page_timings`, due after the first busy hour, about 10:00 Cairo (continuation, section 16.2).

---

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Expected result | Implementation | Failure scenarios | Consistency risk | Authorization boundary |
|---|---|---|---|---|---|---|---|
| Auth → every module | `AccessContext` (hrId, loginId, role, scope, testPersona, seatView) | each request | one identity per request | `resolveAccessContext` in `src/lib/auth/server.ts` | session read fails: recent-copy recall for reads only, else 503 | seat view layered by hand in the pulse route | server-side only |
| Permissions → every module | matrix lookup | `assertPermission` / `canAccess` | refusal as `Forbidden:` 403 (guest marked, locked module worded) | `permissions.ts:2292, 2757` | matrix load failure (F-PLT-004) | per-process 30 s cache | the security boundary |
| Permissions → navigation | lookup map | page render | row hidden, seat fences, fenced pages redirect | `buildPermissionLookup`, `seat-page-fences.ts` | hidden is UX only; page and API still assert | fence is page-grain | page guard plus API |
| HR functions → permissions | HR seat bundles composed into matrix | module load | seat gets union of functions | `hr-functions.ts` | an unassigned function lands on Super Admin | tests pin dead grants | n/a |
| Cron-job.org → cron routes | bearer secret | schedule | job runs once | `assertCronAuthorized` | secret rotation (documented, previous-secret window); stuck job re-fire list | route idempotency varies per job | secret |
| Cron routes → notifications / email | outbox rows | job body | notices and mail | other clusters | provider outage | outbox retry | n/a |
| Error monitor → System Audit | `app_error_events`, screenshots | nightly sweep, watermarks | board folds new errors forward only | `src/lib/system-audit/sweep.ts` | capped removals raise a board issue (locked) | board starts 23 Oct 2026 16:22 Cairo (locked) | Super Admin only |
| Webhooks → recruitment / email / sentry | signed payloads | provider POST | state recorded | `app/api/webhooks/*` | provider retries on 5xx | idempotent record functions | signature |
| Release gate → deploy | CI verdict row | deploy readiness | container answers readyz 503 until recorded | `src/lib/platform/release-gate*.ts` | red CI keeps old version | documented | writer role |
| Share links → Sheets | CSV feeds | sheet timer | live sheet | `app/api/share/*/feed` | revoked token polled forever (counter exists) | rotation pauses on two live links | token |
| AI door → modules | prompts, JSON | module call | answer with fail-over | `src/lib/ai/` | both providers out of credit | leg status `failed_over` | server key |

## 6. End-to-end workflows

### 6.1 Sign in
Employee opens `/login` (page, no session needed) → form posts to `POST /api/auth/login` (proxy: same-origin check, then route) → forwarded-origin check, address blocklist and account lockout read at once (blocklist fails closed) → bcrypt compare in `credentials.ts` → temporary-password gate (`temporary-password.ts`) if the account is on a temporary password: 303 to choose-password, no cookie → else session row created (`app_sessions`), signed cookie set (httpOnly, lax, secure in production), "Login succeeded" audit row awaited before the reply → redirect by role (`landing.ts`). Tables written: `app_sessions`, `audit_logs`, login-attempt table, Supabase bridge identity. Notices: none. Approver: none.

### 6.2 Password reset
`/password-reset` → `POST /api/auth/password-reset/request-code` (rate limited; destination is the employee's `work_email` on record, never the request) → 6-digit code HMAC-hashed with the login id, emailed → `verify-code` (attempt counter, expiry) → a one-time setup token → `/password-setup/[token]` → `POST /api/auth/password-setup/[token]` writes the new bcrypt hash, revokes sessions. Tables: `password_reset_codes`, `app_auth_users`, `audit_logs`.

### 6.3 A mutating API call
Browser → proxy (strips forged headers, CSRF origin check for `POST/PUT/PATCH/DELETE` under `/api/`) → route handler: `assertSameOriginMutation` again where the route is excluded from the matcher → `resolveAccessContext` → `assertPermission(ctx, resource, action)` or a domain `require*` helper → body read → domain function → service-role write → `writeAuditLog` (or the audit outbox) → JSON answer; slow notices run inside `afterResponse`.

### 6.4 Scheduled job
cron-job.org → `GET|POST /api/cron/<job>` with the bearer secret → `assertCronAuthorized` (constant-time compare, refusal logged as `cron_unauthorized`) → for heavy jobs `refuseOnPageServer` (503 on the web role) → job body, usually wrapped in `withDeadMansSwitch` (Healthchecks ping) and writing `job_heartbeats` → results to logs. Stranded morning jobs are re-fired only for slugs in `JOB_REFIRE_POLICIES`. The 50 routes by purpose: approvals (WhatsApp reminders), attendance weekly digest, background job drain, Brevo keepalive, brick-move drain, code-backup verify, CV-lifecycle token rotation, database health snapshot, direct-orders (expire held, probation, token rotation), distributor upload nudge, expense-claims refresh, GitHub workflow watch, inbound intake, interview reminders, job-heartbeat sweep, mailbox offboarding sweep, mapping-guard notify, marketing (assignment backfill, field-capture nudge, invoice overdue nudge, list check, pharmacy-code sync, requests token rotation), Phoenix CRM (approval nudge, daily digest, fraud scan, integrity sweep, plan reminder, visit rollup), private-calendar gap notice, probation milestones, production planning (FX, reorder), reconciliation check, recruitment (archive rejections, CV digest, email intake, manager CV reminders, requisition autopilot, WhatsApp re-ask), rep ranks, retention risk (pre-payroll, sweep), run synthetic journeys, system-audit sweep, tablet fleet watch, territory restamp, WhatsApp handset reminder.

### 6.5 Error and System Audit
Browser error or refused request → `reportClientError` (benign disconnects dropped) → `POST /api/errors/client` (64 KB, 30/min per address) and, for a signed-in reporter, a picture through a short-lived ticket to `/api/errors/client/screenshot` (private bucket) → `app_error_events` → nightly `/api/cron/system-audit-sweep` folds events, runs detectors, sends one daily message per Super Admin → Super Admin opens `/admin/system-audit`; opening a picture writes an audit row first.

### 6.6 Role change
Super Admin → `/admin/access` → `POST/PATCH /api/admin/users` or `/api/admin/permissions` (`user_admin` / `permission_admin`) → `upsertAccessUserCore` / `upsertRolePermissionOverride` (retired role refused) → `app_auth_users` / `role_permission_overrides` → audit row → effective within 30 s per instance.

## 7. Duplicated or conflicting business rules

1. **Role-name gates versus permission keys.** Many routes gate on a role predicate rather than `assertPermission` (`canUseCeoEmail`, `canUseSatoEmail`, `canUseAdminCrmWorkspace`, `canManageDistributionLists`, `WORKFLOW_CONTROL_ACCESS_ROLES`, `systemAdministratorRoles`, `companyVacationReportReaderRoles`, `outstationApprovalReviewRoles`, `READ_ROLES` in `admin/pm-products`). A role change in the access screen does not move these; a deny override on the matching key does nothing. This is the repo's declared convention for org-wide reports (`permissions.ts:2100-2108`) but means two policy surfaces.
2. **Session lifetime in two places:** `sessionIdleTimeoutSecondsForRole` simply returns the absolute timeout (`session-token.ts:70`), and `sessionAbsoluteTimeoutSecondsForRole` ignores its role argument (`app-sessions.ts:61-67`); the per-role signatures suggest a policy that no longer exists.
3. **Same-origin check implemented twice** (`csrf.ts` for `NextRequest`, `api-csrf.ts` for plain `Request`) with the same origin set logic.
4. **Cron manifests:** `job-registry.ts` (6 routes), `job-schedule.ts` (59 slugs) and the access registry (54 cron-secret entries) describe overlapping sets with different completeness (F-PLT-005).
5. **Two token-compare helpers:** `bearerSecretMatches`/`secretMatches` (constant-time) and the older per-feature `timingSafeEqual` calls in 12 files; behaviour is equivalent.

## 8. Owner-locked — decision records

- **Seat page fences are page-grain.** Rule: "a page the owner leaves out of a seat whose key would open it is fenced … never a new permission key" (`platform.md`). Risk noted, not a defect: only 13 API routes call `assertPageOpenForRole`; for data pages whose API is shared with a page the seat does hold (for example attendance or probation reads), a hand-made request with the seat's key still reaches the data. The fence hides the screen, not every data path.
- **No separate idle window for sessions** (owner decision in the code comment, 23 Jul 2026): a session lives up to its absolute lifetime. Risk: an abandoned logged-in device stays valid for that whole period.
- **Local dev always points at production** (owner, 7 Nov 2026) and dev-auth mints any role: gated only by `NODE_ENV=development` plus loopback headers (`dev-preview.ts:84-104`, `server.ts:107`). Risk: correctness depends on a hosted instance never running a development build; the loopback test also trusts a caller-supplied `Host` when no forwarding headers are present.
- **Every rejected session request keeps its own audit row** (locked): large table growth is intended.
- **Module-data reset switched off, crash screenshots unmasked, board starts at 23 Oct 2026, one audit row per screenshot view** (locked in `platform-system-audit.md` and `platform.md`): respected as designed.
- **A retired seat key stays in the role union** (`HR Advisory`): intended; see F-PLT-010 only for its dead page.
- **Login audit row awaited before the reply** and **a copy of an accepted session may stand in for ten minutes on read-only requests** (locked): the second is a deliberate trade of staleness for availability.

## 9. Not inspected, and why

- **Handed off by name (182 admin handlers, 48 platform audited here):** outstation (28), deductions (15), daily-deductions (6), email-templates (11), email-composer (3), email-control-center (2), email-aliases, email-ai, email-reply, email-suppressions, email-notifications (1 each), sato-email (7), ceo-email (8), distribution-lists (2), notification-confidence (4), notification-recipients (2), notifications (2), whatsapp-auto-replies (1), mailbox-monitor (4) → email, notifications and communications cluster; crm (8), phoenix-crm (5), field-workforce-compliance (6), field-activity (3), double-visit-analytics (2), pharmacy-search (4), visits-report (1) → CRM and field clusters; screening-questions (2), question-prompts (1) → recruitment cluster; salary-flags (1), pm-products (1), support-requests (1), business-card-requests (1) → HR and people clusters. Their guards were sampled only where they fell in the 74-route sample.
- **Not read line by line:** the System Audit library detectors (~11,600 lines), the error-monitor capture code, the employee import pipeline, `hr-functions.ts` beyond its structure, WebAuthn verification internals, and the body of each cron job (other modules).
- **199 delegating routes** whose service functions were not opened beyond the 14 listed (F-PLT-002).
- **Live database:** actual `role_permission_overrides` rows, Supabase RLS policies and grants, advisor output; would need read access to production and staging (forbidden for this audit).
- **Runtime behaviour:** real headers served in production, whether `PHOENIX_PROCESS_ROLE` is `web` on the page service, cron-job.org schedule contents, Healthchecks state.
- **Secrets:** environment files were not read; names only appear where the code names them.
- **`/api/auth/native-token`:** belongs to the frozen client scope; listed, not assessed.
- **Tests:** not run (README rule); counts and coverage claims come from reading the test files only.
