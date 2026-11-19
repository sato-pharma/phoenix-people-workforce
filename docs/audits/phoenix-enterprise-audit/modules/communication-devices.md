# Cluster audit — Notifications, email, messaging, mailboxes and device management (prefix COM)

Baseline: `origin/main` at the audit commit, 13 November 2026. Read-only; evidence is code and migrations only.
Nothing was run against a database, a dev server or a provider.

## 1. Cluster summary

This cluster is the system's connective tissue: every approval workflow ends in a notice, and every notice
leaves through code in this cluster.

| Measure | Size |
| --- | --- |
| Domain folders (src/lib) | 15 folders, about 70,000 lines (notifications 17,657; devices 15,320; email 5,707; new-hire-mailbox 5,451; email-templates 3,646; sato-email 3,667; mailbox-offboarding 2,817; ceo-email 1,890; personal-mailbox 1,701; turbify 1,298; distribution-lists 827; whatsapp-videos 838; internal-messages 673; communication 595; conversations 563) plus nav-badge-store (287) and session-pulse-store (399) |
| Component folders | notifications, conversations, devices (7,979 lines, 12 files), mailbox-offboarding (1,407), new-hire-mailbox (1,203), email-signature, plus 16 composer/admin components in `src/components/admin` and `layout` (about 9,800 lines) |
| Admin pages | 17 under `app/(admin)/admin/` (access-communication, ceo-email, distribution-lists, email-control-center, email-notifications, email-reply-composer, email-templates, mailbox-monitor, notification-confidence, notification-recipients, notifications/{email, email-tracking, telegram, telegram/templates}, sato-email, support-requests) plus devices (3 pages and the tablet dashboard), mailbox-offboarding, new-hire-mailboxes |
| Portal pages | contact-hr-support, support-requests, email-signature (plus the topbar bell and "My email" panel, which are not pages) |
| API route handlers | notifications 12, messages 9, sato-email 1, new-hire-mailboxes 5, mailbox-offboarding 1, devices 28, webhooks 4, integrations 6, plus `app/api/admin/{ceo-email 8, sato-email 7, email-* about 20, distribution-lists 2, mailbox-monitor 4, notification-* 5}`, support 1 — about 125 handlers |
| Crons | notifications/process (drain, 5 min), notifications/daily (22+ sub-jobs), mailbox-offboarding-sweep, tablet-fleet-watch, brevo-keepalive, approval-whatsapp-reminders, whatsapp-handset-reminder, recruitment-email-intake and others |
| Biggest files | `notifications/email.ts` 2,877; `notifications/system.ts` 2,698; `components/admin/sato-email-composer.tsx` 1,770; `devices/device-register-workspace.tsx` 2,042; `new-hire-mailbox/robot/turbify-joiner.ts` 1,936; `email-templates/service.ts` 2,961; `components/mailbox-offboarding/mailbox-offboarding-workspace.tsx` 1,407 |

Overall condition: strong where an incident has already happened — the notification outbox, the drain-health
invariant, the bell reconciliation, webhook verification, the recording upload door and the Super-Admin-only
mailbox robots are carefully built and heavily commented. The weakness is structural. There is no catalogue of
notice types (event types are free strings across about 200 call sites), the in-app bell is a hand-kept category
allow-list that fails silent, several approval modules send email by their own path outside the outbox (so a
provider hiccup loses the mail), WhatsApp sits outside the notification ledger entirely, and browser-driving a
vendor console (Turbify) is inherently brittle and still has one uncalibrated step that leaves a leaver's app
passwords alive. Server-side permission checks are present on every mutation route opened; the open doors are
deliberate (webhooks, token doors, the public inline-picture route).

Totals: 25 modules, 24 findings (0 Critical, 4 High, 12 Medium, 8 Low).

## 2. Module records

Common to all: Audit status Audited unless stated. Owner-locked rules were read first in
`.claude/rules/notifications.md`, `email-composers.md`, `turbify.md`, `turbify-provisioning.md`, `devices.md`.

### COM-01 Notification core (policy, recipients, system sender)
- Location: `src/lib/notifications/{system,policy,recipients,role-recipients,settings,in-app,telegram*,push*,*-channel-guard}.ts` (60 files, 17,657 lines).
- Parent: none. Submodules: COM-02, COM-03, COM-04, COM-05, COM-08.
- Purpose: one door (`createSystemNotification`, `createSystemNotificationForRecipient(s)`) that resolves recipients by a policy row, applies per-module channel guards, writes `notification_events` and `notification_deliveries`, and fans out to in-app, email, Telegram and push.
- Primary users: system; Super Admin configures (notification-recipients, email-control-center).
- Main features: 111 policy rows (exact key or `module.*` wildcard); 17 recipient strategies; channel guards that hard-enforce "no email" (CRM, payslip, marketing SLA, early birds, attendance alert, operator watches); quiet hours; per-user preferences; deferred, Telegram and push retry queues; idempotency by `event_key` and `idempotency_key`.
- Database: `notification_events`, `notification_deliveries`, `notification_event_reads`, `notification_user_states`, `notification_preferences`, `notification_module_channel_policies`, `notification_write_outbox`.
- API: `app/api/notifications/*` (12), `app/api/admin/notification-recipients` (2).
- Connected: every domain module (vacation, outstation/expenses, marketing-requests, direct-orders, weekly-planning, probation, offers, recruitment, resignations, attendance, payroll, CRM, sales).
- Business rules: `.claude/rules/notifications.md` (26 rules): CRM never emails; one Resend and one Brevo account; a button's answer never waits for its notices; a stored notice is never rewritten after it reached somebody; notices not on the bell before their Cairo `scheduled_for` day.
- Navigation: admin hub cards "Notification recipients", "Notification confidence", "Email control center".
- Access: `admin` resource; recipients and control center through `canAccess` (Super Admin).
- Problems: F-COM-002, F-COM-009, F-COM-013, F-COM-010.
- Evidence: `src/lib/notifications/policy.ts:60-200`, `recipients.ts:33`, `system.ts:54`.

### COM-02 Notification outbox and drain
- Location: `src/lib/notifications/{email,notification-outbox,scheduled-processing,drain-health,drain-health-alert,credential-seal,step-runner}.ts`; `app/api/notifications/process/route.ts`.
- Parent: COM-01. Purpose: durable email queue with retry, plus a second queue (`notification_write_outbox`) protecting the notice and delivery rows themselves against a database restart.
- Main features: dedupe by payload digest; atomic claim; retries at 5, 15, 60, 240 minutes, 5 attempts; Retry-After honoured; stale `processing` reaper (10 min, counts the interrupted attempt); deterministic skips are terminal and do not burn retries; credential emails sealed at rest and redacted when finished; drain-health black-box invariant pings a dead-man's switch; 90-day retention; local, staging and production stamped by `originEnvironment`.
- Database: `notification_outbox` (id, dedupe_key, payload jsonb, status pending/processing/sent/failed/skipped, attempts, max_attempts=5, next_attempt_at, locked_at, provider_message_id, last_error). Migration baseline `20260711135352` lines 18577-18595; `20261109043800_notification_outbox_redact_credentials.sql`.
- API: GET (cron secret) and POST (Super Admin, `admin:update`) on `/api/notifications/process`.
- Problems: F-COM-001, F-COM-012, F-COM-015, F-COM-016.
- Evidence: `email.ts:1593-1604` (back-off), `2066-2260` (enqueue, claim, mark sent/failed/skipped), `2262-2365` (scan paging), `2366-2460` (reaper), `2460-2560` (retention), `2782-2815` (drain).

### COM-03 In-app surfaces (bell, nav badges, session pulse, daily digest, unread notices)
- Location: `src/lib/notifications/{in-app,unread,hrefs,seat-notice-filter}.ts`, `src/lib/{nav-badge-store,session-pulse-store}.ts`, `src/components/layout/in-app-notifications-bell.tsx` (526 lines), `src/components/notifications/` (4 files, 763 lines), `app/api/notifications/{in-app,daily}`.
- Purpose: the bell lists events (not deliveries) for the viewer; module chooser cards pulse for unread notices; sidebar badges read counts; both ride one 30-second session pulse, with badges refreshed once a minute.
- Main features: mark read, mark all read, archive, archive all; fail-closed visibility double check (SQL filter plus `canViewerSeeNotification` after); future-dated notices hidden until their Cairo day; `scheduled_for` fence; withdraw by event-key prefix; daily HR digest to Telegram.
- Database: `notification_events`, `notification_user_states`, `notification_event_reads`.
- Problems: F-COM-002 (category allow-list), F-COM-011.
- Evidence: `in-app.ts:436-960`, `unread.ts:56-137`, `docs/notification-bell-reconciliation.md`, `nav-badge-store.ts:1-60`.

### COM-04 Telegram
- Location: `src/lib/notifications/telegram*.ts` (admin, governance, onboarding, operations, templates, delivery-errors); `app/api/integrations/telegram/{connect,disconnect,test,webhook}`; `app/api/admin/notifications/telegram*`; page `admin/notifications/telegram` and templates.
- Purpose: employee-linked Telegram notices, the administrator's mirror of every automated email, daily HR digest, operator watches.
- Main features: connect-by-token link flow; webhook secret header; permanent-failure classification (bot blocked, chat not found) with fallback to other channels; templates with placeholders; governance (generic-only for sensitive).
- API/external: `api.telegram.org` (sendMessage, setWebhook, getWebhookInfo); webhook verified with `x-telegram-bot-api-secret-token` and constant-time compare.
- Access: `communication` resource plus `isSuperAdmin` on admin console; the webhook is a token door.
- Problems: F-COM-014. Evidence: `webhook/route.ts:33-45`, `telegram.ts:318,501`.

### COM-05 Push notifications (OneSignal)
- Location: `src/lib/notifications/{push,onesignal-client,push-identity,push-opt-in-nudge-rules,push-registration-memo}.ts`; `app/api/notifications/push/{context,nudge,register,test}`.
- Purpose: web push to subscribed browsers and the phone. Channel `push` was added to the delivery check constraint by `20260723150000_web_push_onesignal_subscriptions.sql`.
- Access: `assertPermission` on each push route. Audited; no finding beyond the shared drain.

### COM-06 Email infrastructure (providers, send, suppression, webhooks)
- Location: `src/lib/email/` (29 files, 5,707 lines), `src/emails/`, `app/api/webhooks/{resend,brevo}`, `app/api/admin/email-suppressions`, `app/api/cron/brevo-keepalive`.
- Purpose: `sendPhoenixEmail` is the one function every send path ends in: kill switch (`EMAIL_NOTIFICATIONS_ENABLED`), testing redirect (`PHOENIX_EMAIL_FORCE_TESTING`), suppression filter, recipient assurance guard, confidence gate, provider chain (Resend primary, Brevo only when Resend deterministically did not send), admin Telegram mirror.
- Main features: duplicate-safe failover (an ambiguous result never crosses providers); job offers through the real `hr@` mailbox by SMTP; per-module Resend accounts (suffix) now receive late bounces only; bounce/complaint ingestion (Resend Svix HMAC with 5-minute tolerance; Brevo bearer secret, query-string secret refused); suppression list lifted by Super Admin; engagement view; one-click unsubscribe tokens.
- Database: `email_delivery_events` (raw_event and recipients blanked after 90 days), `email_suppressions`.
- Problems: F-COM-001, F-COM-017. Evidence: `send-phoenix-email.ts:287-498`, `email-providers.ts:448-529`, `resend-webhook-events.ts:52-82`, `webhooks/brevo/route.ts:16-45`.

### COM-07 Email templates and control center
- Location: `src/lib/email-templates/` (6 files, 3,646 lines), `src/components/admin/{email-template-manager 1,255, email-body-editor 1,137, email-admin-control-center, email-control-center-dashboard, email-notification-center 434, email-suppression-panel, email-engagement-view}.tsx`; `app/api/admin/email-templates/*` (13), `email-control-center`, `email-notifications`; pages email-templates, email-control-center, email-notifications, notifications/email, notifications/email-tracking.
- Purpose: 47 admin-editable template keys (`key-resolution.ts:10-66`), with history, rollback, preview, simulate recipients, test, custom variables; the control center edits per-type email policy (9 types).
- Access: `assertPermission` on every route; control center `canAccess`.
- Problems: F-COM-009 (file sizes), F-COM-018.

### COM-08 Notification confidence gate
- Location: `src/lib/notifications/confidence-gate.ts` (937 lines); `app/api/admin/notification-confidence/*`; page notification-confidence.
- Purpose: holds an anomalous automated email (fan-out spike, risky content) for Super Admin review instead of sending; held items expire and are reminded.
- Access: domain function `assertConfidenceGateActor` requires Super Admin (`confidence-gate.ts:672`); routes add CSRF. Audited. No finding.

### COM-09 Sato Email composer
- Location: `src/lib/sato-email/` (14 files, 3,667 lines), `src/components/admin/{sato-email-composer 1,770, sato-email-list-picker 391}.tsx`, `app/api/admin/sato-email/*` (7), public `app/api/sato-email/media/[token]`.
- Purpose: Super Admin sends company-identity email to distribution lists or typed recipients, with house layout, inline pictures, attachments, AI polish, attachment-promise guard.
- Access: `canUseSatoEmail` = System Administrator workspace only; CSRF, 5/minute rate limit on send. The inline picture route is unauthenticated by construction (token, `kind='inline'` only, uniform 404).
- Problems: F-COM-009. Rules: `email-composers.md`.

### COM-10 CEO Email composer
- Location: `src/lib/ceo-email/` (8 files, 1,890 lines), `src/components/admin/ceo-email-composer.tsx` (67 lines, a variant of the Sato composer), `app/api/admin/ceo-email/*` (8), page ceo-email.
- Purpose: CEO (and Super Admin) mails a list under the CEO's signature; voice dictation with explicit language; strict/reporting guard chosen server-side.
- Access: `canUseCeoEmail`; CSRF and rate limits on every mutation. Audited, no finding.

### COM-11 Email reply composer and AI assist
- Location: `src/components/admin/email-reply-composer.tsx` (986), `app/api/admin/email-reply/send`, `app/api/admin/email-composer/*`, `email-ai/draft`, `email-aliases`.
- Access: `assertPermission` on all but `email-aliases` (CSRF + rate limit, role check inside the handler; not opened further). Partial.

### COM-12 Distribution lists
- Location: `src/lib/distribution-lists/{spec,service,access}.ts` (827 lines), `app/api/admin/distribution-lists`, page distribution-lists, `docs/distribution-lists.md`.
- Purpose: named recipient lists matched by role, line, area, department, position, region, include/exclude HR ids, external emails; empty rule matches nobody; `allEmployees` must be switched on; a list whose roles were all retired is refused, not widened.
- Source of recipients: the employee directory (`app_auth_users`, employees), not the organogram tree itself; mail-server aliases are compared for drift.
- Access: `canManageDistributionLists` / `canManageDistributionList(listKey)`.

### COM-13 Internal messages and record conversations
- Location: `src/lib/internal-messages/service.ts` (673), `src/lib/conversations/{comments,notify,route-errors}.ts` (563), `src/components/conversations/record-conversation-thread.tsx`, `app/api/messages/{route,recipients,[id]/read}`.
- Purpose: topbar person-to-person message with optional email; append-only thread behind a direct order, a marketing request or a manager plan (`conversations` storage for `direct_orders`, `marketing_requests`, `manager_plans`).
- Problems: F-COM-004, F-COM-011.

### COM-14 Personal mailbox ("My email")
- Location: `src/lib/personal-mailbox/` (7 files, 1,701 lines), `src/components/layout/personal-mailbox-panel.tsx` (1,091), `app/api/messages/mailbox/*` (6).
- Purpose: an employee connects their own Turbify mailbox with an app password, sealed with `sealSecret`; IMAP read, SMTP send, rate ceilings. No role, Super Admin included, can open another person's row; locked after one refused login.
- Access: owner only by construction (key derived from session, no id in request). Audited.

### COM-15 Mailbox monitor (page and routes only)
- Location: `app/(admin)/admin/mailbox-monitor`, `app/api/admin/mailbox-monitor/*` (4), `src/components/admin/mailbox-monitor-dashboard.tsx` (840). Domain `src/lib/mailbox-monitor/` belongs to another cluster.
- Access: `mailbox_monitor` resource, Super Admin only. Compliance reading of company mailboxes is the most sensitive surface in the app by the code's own words (`permissions.ts:872-875`). Partial (domain not opened).

### COM-16 Turbify console driver (shared)
- Location: `src/lib/turbify/` (5 files, 1,298 lines): locators, resolve, control-report, click-delivery, password-policy.
- Purpose: shared page-reading and click primitives for the headless-browser robots, with credential-safe reporting (field length, never value).
- Problems: F-COM-007, F-COM-019.

### COM-17 New-hire mailbox provisioning
- Location: `src/lib/new-hire-mailbox/` (19 files, 5,451 lines; `robot/turbify-joiner.ts` 1,936), `src/components/new-hire-mailbox/` (5 files), `app/api/new-hire-mailboxes/*` (5), page new-hire-mailboxes.
- Purpose: robot signs in to the Turbify admin console, creates the mailbox, reads the invitation, optionally mints an app password and hands it to Phoenix so "My email" works on day one; adoption of an existing mailbox (resets it) is a human, Super-Admin-only, dry-run-default action; scheduled pass is OFF by default (`PHOENIX_TURBIFY_JOINER_ENABLED`, `..._DRY_RUN`).
- Secrets (names only): `PHOENIX_TURBIFY_ADMIN_USER`, `PHOENIX_TURBIFY_ADMIN_PASSWORD`; initial password sealed on the task row, revealed only to Super Admin (`canReadInitialPassword`).
- Access: `new-hire-mailboxes` POST `assertPermission`; adopt, invite-inbox, app-password-controls, rehearsal require `canReadInitialPassword(role)` plus CSRF plus rate limit.
- Problems: F-COM-007, F-COM-019, F-COM-020.

### COM-18 Mailbox offboarding
- Location: `src/lib/mailbox-offboarding/` (10 files, 2,817 lines), `src/components/mailbox-offboarding/mailbox-offboarding-workspace.tsx` (1,407), `app/api/mailbox-offboarding`, `app/api/cron/mailbox-offboarding-sweep`, page mailbox-offboarding.
- Purpose: a register of leaver mailboxes (`mailbox_offboarding_tasks`, rows are attestations), daily sweep opens missing tasks and alerts on overdue / forwarding lapsed / password reset with app passwords left alive; robot revokes in the console (OFF by default, dry-run by default).
- Problems: F-COM-003, F-COM-007.

### COM-19 Company device register
- Location: `src/lib/devices/{service,types,bulk-import,device-identity,handover-queue,actor-names,...}.ts`, `src/components/devices/device-register-workspace.tsx` (2,042), `app/api/devices/{route,identity,import/*,action1/*}`, page `/devices`.
- Purpose: custody register (company_devices, device_assignments) with handover receipt, bulk import with dry run, Action1 confirm, identity lookup.
- Access: `company_devices` — Super Admin all; HR Operations read, create, update, export, import; CEO read and export (`permissions.ts:848-868`). Page redirects when unreadable; routes assert again.

### COM-20 Headwind MDM, rep tablets and managed Play
- Location: `src/lib/devices/headwind/` (22 files, about 8,000 lines; `configurations.ts` 1,183, `enrollment.ts` 694, `locations.ts` 507), `rep-tablets-*`, `managed-tablets`, `tablet-*`, `android-*`, `rustdesk/`, `src/components/devices/{headwind-tablet-panel 1,435, rep-tablets-console 1,219, headwind-fleet 1,046, headwind-server-settings 827}`, `app/api/devices/{headwind/*, tablets/*, managed-play/*}`, pages `/devices/tablets`, `/devices/tablets/dashboard`, `/devices/managed-play`, `app/api/cron/tablet-fleet-watch`, `docker-compose.headwind.yml`, `infra/headwind-phoenix-actions`.
- Purpose: enrol and police the company rep tablets: enrolment codes per rule set, configurations and app links, wipe, screen lock reset, remote screen id (RustDesk), location history, fleet watch alert to the Super Admin alone.
- Access: all 27 Headwind/tablet mutation routes assert `company_devices:approve` (Super Admin only in effect); every call has a 30 s deadline (upload 5 min); a timeout answers 504 saying the action may have run.
- Infra: Headwind runs on Railway (europe-west4); `docker-compose.headwind.yml` is the optional self-hosted path with RustDesk relay; `infra/` holds `headwind-phoenix-actions`, `fly-standby`, `runtime-extras`, `phoenix-mcp`, `code-backup`.
- Problems: F-COM-005, F-COM-006, F-COM-021.

### COM-21 Tablet screen recordings
- Location: `src/lib/devices/headwind/recordings.ts` (549), `app/api/devices/headwind/record`, `app/api/devices/recordings/upload`, migration `20261022170000_tablet_screen_recordings.sql`.
- Purpose: Super Admin presses Record; the tablet uploads an mp4/webm up to 256 MB to the private bucket `device-screen-recordings`; played back by signed URL (1 hour).
- Door design: per-recording token (hash only stored, single use, short window, atomic claim), Content-Length cap, per-address rate limit, slot pre-check, magic-byte check, route left out of the proxy matcher on purpose.
- Problems: F-COM-005, F-COM-006.

### COM-22 WhatsApp
- Location: `app/api/webhooks/whatsapp` (508 lines), `src/lib/whatsapp-videos/` (5 files), `src/lib/whatsapp-inbox/`, `src/lib/approvals/urgent-whatsapp*.ts`, `src/lib/auth/password-setup-whatsapp.ts`, `src/lib/phoenix-crm/forecast-whatsapp.ts`, `src/lib/dispute-center/digest.ts`, recruitment inbound (about 180 files mention it, owned by the recruitment cluster), `app/api/cron/{approval-whatsapp-reminders, whatsapp-handset-reminder}`.
- Purpose: inbound candidate and video intake through the Meta Cloud API webhook; outbound approval reminders (max 8 a tick, one per person per Cairo day, none on Friday/Saturday), password-setup link, CRM forecast, dispute digest.
- Verification: GET handshake with verify token; POST `x-hub-signature-256` HMAC with app secret (no timestamp window — Meta sends none).
- Problems: F-COM-010.

### COM-23 Support requests (portal)
- Location: `src/lib/support-requests/service.ts`, `app/api/support/requests`, portal pages contact-hr-support, support-requests, admin page support-requests.
- Problems: F-COM-022.

### COM-24 Webhooks and integrations
- Location: `app/api/webhooks/{resend,brevo,sentry,whatsapp}`, `app/api/integrations/{telegram/*, cns-line/members, ftp-videos}`.
- Verification: Resend Svix HMAC plus 5-minute tolerance and per-account secrets; Brevo bearer; Sentry HMAC-SHA256 header; WhatsApp HMAC; Telegram secret header; CNS line members on its own token with no dev bypass; ftp-videos on cron secret. All fail closed when the secret is unset (500) except Telegram in development.
- Problems: F-COM-014.

### COM-25 Notification crons
- Location: `app/api/notifications/{process,daily,birthdays,contract-renewals,holiday-confirmation}`, plus per-module crons. `daily` runs 22+ sub-jobs serially (vacation SLA, marketing SLA, recruitment, held notices, needs-you digest and weekly email, Telegram HR digest, outstation, excuses, resignation SLA, drift checks, rate-limit pruning, error pruning, closing report check, milestone notices, inactive users, probation milestone emails).
- Problems: F-COM-008, F-COM-013.

## 3. Feature list

| Feature | Module | Who uses it | Where reached | Notes |
| --- | --- | --- | --- | --- |
| In-app bell list, read, read all, archive, archive all | COM-03 | every employee | topbar; `/api/notifications/in-app` GET, PATCH | list capped 8 to 20 |
| Session pulse (bell + badges + heartbeat in one 30 s request) | COM-03 | every open tab | `/api/auth/pulse` | badges once a minute |
| Module "New for you" chooser pulse | COM-03 | employees | hub cards | `notice-badge-rules` |
| Approval badge counts | COM-03 | approvers | `/api/approvals/badge-counts` and the pulse | |
| Notification preferences and quiet hours | COM-01 | employees | `/api/notifications/settings` | |
| Notification recipients by role (editable audiences) | COM-01 | Super Admin | `/admin/notification-recipients` | |
| Email policy per type (9 types) and routing modes (10) | COM-07 | Super Admin | `/admin/email-control-center`, `/admin/email-notifications` | |
| Edit, preview, test, rollback email templates (47 keys) | COM-07 | Super Admin, HR | `/admin/email-templates` | test sends go to the actor |
| Custom template variables | COM-07 | Super Admin | `/api/admin/email-templates/custom-variables` | |
| Simulate recipients of a template | COM-07 | Super Admin | `/api/admin/email-templates/simulate-recipients` | |
| Outbox stats, terminal-failed count | COM-02 | Super Admin | `/admin/notifications/email` | no re-queue action found |
| Manual drain | COM-02 | Super Admin | POST `/api/notifications/process` | limit 1 to 50 |
| 5-minute outbox drain | COM-02 | cron-job.org | GET `/api/notifications/process?limit=50` | dead-man's switch on queue verdict |
| Drain-stranded alarm (never email) | COM-02 | Super Admin | Telegram and log | locked |
| Email delivery tracking / engagement | COM-06 | Super Admin | `/admin/notifications/email-tracking` | |
| Suppression list, lift a bounce or manual block | COM-06 | Super Admin | `/admin/notifications/email` | |
| Resend and Brevo bounce/complaint webhooks | COM-06 | providers | `/api/webhooks/resend`, `/brevo` | |
| Brevo keepalive | COM-06 | cron | `/api/cron/brevo-keepalive` | |
| Held-for-review queue, approve or discard | COM-08 | Super Admin | `/admin/notification-confidence` | |
| Held notice reminder and expiry | COM-08 | cron daily | `/api/notifications/daily` | |
| Telegram link, disconnect, test | COM-04 | employees, Super Admin | `/api/integrations/telegram/*` | |
| Telegram templates, console | COM-04 | Super Admin | `/admin/notifications/telegram` | |
| Administrator mirror of every automated email | COM-06 | Super Admin | Telegram | locked; skipped for credential emails |
| Daily HR digest on Telegram | COM-04 | HR | daily cron | |
| Web push register, test, nudge | COM-05 | employees | `/api/notifications/push/*` | |
| Sato Email composer: lists, typed recipients, pictures, attachments, AI polish, preview, send, saved templates | COM-09 | Super Admin | `/admin/sato-email` | 5 sends/minute |
| Public inline email picture | COM-09 | mail clients | `/api/sato-email/media/[token]` | anonymous by design |
| CEO Email composer, dictation, document read | COM-10 | CEO, Super Admin | `/admin/ceo-email` | |
| Email reply composer with AI draft | COM-11 | HR | `/admin/email-reply-composer` | |
| Email alias management | COM-11 | Super Admin | `/api/admin/email-aliases` | |
| Distribution lists CRUD and drift check | COM-12 | Super Admin, list managers | `/admin/distribution-lists` | |
| Send internal message, optional email | COM-13 | any signed-in user | topbar; `/api/messages` | F-COM-004 |
| Recipient search | COM-13 | any signed-in user | `/api/messages/recipients` | |
| Record conversation threads | COM-13 | order, marketing, plan parties | detail pages | |
| My email: connect, list, read, attachment, send, disconnect, unread count | COM-14 | employees | topbar panel; `/api/messages/mailbox/*` | owner only |
| Email signature maker | COM-14 | employees | `/employee-portals/email-signature` | |
| Mailbox compliance monitor | COM-15 | Super Admin | `/admin/mailbox-monitor` | |
| Create new-hire mailbox, read invitation, seal app password | COM-17 | Super Admin, HR | `/new-hire-mailboxes` | robot off by default |
| Adopt existing mailbox (reset) | COM-17 | Super Admin | `/api/new-hire-mailboxes/adopt` | dry-run default |
| Invite-inbox reader, app-password page capture, rehearsal | COM-17 | Super Admin | `/api/new-hire-mailboxes/*` | diagnostics |
| New-hire mailbox alert (in-app and Telegram, never email) | COM-17 | HR | policy `new_hire_mailbox.*` | |
| Leaver mailbox register, attestation, overdue alert | COM-18 | HR, Super Admin | `/mailbox-offboarding` | |
| Daily mailbox-offboarding sweep, departed access sweep, purge of leavers' My email | COM-18 | cron 08:15 Cairo | `/api/cron/mailbox-offboarding-sweep` | |
| Device register, handover, bulk import (dry run and confirm), template download | COM-19 | HR Operations, Super Admin | `/devices`, `/api/devices/import/*` | |
| Action1 dry run and confirm | COM-19 | Super Admin | `/api/devices/action1/*` | |
| Tablet enrolment code, IMEI, policy, USB, register, apps, configurations, users | COM-20 | Super Admin | `/devices/tablets`, `/api/devices/tablets/*`, `/headwind/*` | |
| Wipe, reset screen lock, remote screen id, locate | COM-20 | Super Admin | `/api/devices/headwind/{wipe,actions,remote-id}` | |
| Managed Google Play sign-up and callback | COM-20 | Super Admin | `/devices/managed-play` | |
| Tablet fleet watch | COM-20 | cron | `/api/cron/tablet-fleet-watch` | alerts Super Admin alone |
| Screen recording request, upload, playback | COM-21 | Super Admin | `/api/devices/headwind/record`, `/recordings/upload` | |
| WhatsApp inbound webhook (candidates, videos) | COM-22 | Meta | `/api/webhooks/whatsapp` | |
| Approval WhatsApp reminders | COM-22 | approvers | `/api/cron/approval-whatsapp-reminders` | |
| WhatsApp handset reminder | COM-22 | recruiters | `/api/cron/whatsapp-handset-reminder` | |
| Support request create and list | COM-23 | employees, HR | `/employee-portals/support-requests`, `/api/support/requests` | |
| Daily notification run (22+ sub-jobs) | COM-25 | cron | `/api/notifications/daily` | |
| Birthday, contract renewal, holiday confirmation notices | COM-25 | cron | `/api/notifications/{birthdays,contract-renewals,holiday-confirmation}` | |

## 4. Findings

### F-COM-001 · High · Reliability · LIKELY
- Files: `src/lib/vacation/email.ts:172,238,321,398,463`; `src/lib/vacation/service.ts:2361-2385`; `src/lib/offers/send.ts:325,408`; `src/lib/marketing-requests/ceo-approvals-email-service.ts:9`; `src/lib/recruitment/interview-invitations.ts`; `src/lib/recruitment/inbound/website-apply-confirmation-email.ts`.
- Description: these approval-path emails call `sendPhoenixEmail` / `sendTemplatedEmail` directly, not `createSystemNotification`. They never enter `notification_outbox`, so there is no queue row, no retry schedule and no dead-letter. An ambiguous provider answer raises `RetryableEmailError`, which no outbox row then retries.
- Evidence: vacation submit email is sent in a `.then/.catch` where the catch only inserts a `notification_failed` vacation event (`service.ts:2361-2385`). `email-providers.ts:508-511` states "The outbox retries this same provider" for the queued path only.
- Root cause: two generations of sender; the vacation, offer and CEO-approval paths predate or sidestep the outbox.
- Business impact: a Resend outage during a leave submission means the manager is never emailed and nothing re-sends; in-app and Telegram still fire so the loss is partial.
- Fix: route these through the outbox (an enqueue-then-process helper) or wrap `sendPhoenixEmail` in an enqueue-on-retryable-error adapter.
- Side effects: duplicate sends if idempotency keys differ between the two paths; keep the existing `idempotencyKey` values.
- Complexity: Medium. Acceptance: a simulated provider 503 on a leave submission leaves a pending outbox row that sends on the next drain. Tests: provider-down test per direct sender.
- Confirm: read `sendTemplatedEmail` retry handling in `email-templates/service.ts` and the notification_failed handling.

### F-COM-002 · High · Architecture · VERIFIED
- Files: `src/lib/notifications/recipients.ts:33-76`; `src/lib/notifications/policy.ts:92-200` (111 keys); `src/lib/notifications/system.ts:54-60`.
- Description: there is no registry of notice types. `eventType` and `category` are free strings across about 200 literal call sites plus constants. The bell shows an event only if its category is on `PERSONAL_BELL_CATEGORIES`, a hand-maintained list whose own comment reads "Any new category added … must land here too, or it goes nowhere". A missing policy row silently falls to `defaultPolicy` (Telegram off, email on). Both failure modes already caused real incidents (Market Awareness 3 weeks without Telegram, `policy.ts:131-137`; 215 un-renderable in-app rows, `docs/notification-bell-reconciliation.md`).
- Impact: a new notice can be recorded `sent` and reach nobody; only the 04:40 reconciliation catches it, after the fact.
- Fix: one typed registry (module, event, category, channels, recipient rule, template key) that both the sender and a compile-time test read; refuse an unregistered `eventType` in non-production.
- Complexity: High. Acceptance: a test enumerates every `createSystemNotification` call and fails on an unregistered event or a category not on the bell list. Tests: registry-completeness, bell-renderability.

### F-COM-003 · High · Security · VERIFIED
- Files: `src/lib/mailbox-offboarding/robot/clear-app-passwords.ts:58-90` (`APP_PASSWORD_CLEAR_CALIBRATED = false`, four `__UNCALIBRATED__` selectors); `src/lib/mailbox-offboarding/robot/turbify-console.ts:109`.
- Description: the step that removes a leaver's app passwords cannot run: its controls were never observed. The register already knows the state (`isHalfRevoked`) and the daily sweep alarms on it, but nothing can close it automatically.
- Business impact: a leaver whose password was reset can keep syncing company mail on a phone or Outlook through a surviving app password until a person clears it by hand in the console. This is the risk `turbify.md` names ("an app password survives a later password change").
- Fix: calibrate with the diagnostic route that already exists (`app/api/new-hire-mailboxes/app-password-controls`) and the rehearsal card, or make the manual step a tracked, escalating task with an owner and due date.
- Side effects: pressing a removal control in a live mailbox; calibration needs a test mailbox. Complexity: Medium. Acceptance: a leaver task closes only when the app-password list is read empty. Tests: driver test with a captured page fixture.

### F-COM-004 · Medium · Security · VERIFIED
- Files: `app/api/messages/route.ts:40-56`; `src/lib/internal-messages/service.ts:523-600`.
- Description: any signed-in account, any role, can message any employee and tick "send email". The handler has CSRF and session checks but no permission and no rate limit; there is no cap on messages per sender per minute or on email-bearing ones. The email carries the first 500 characters of the sender's text from the company sender address.
- Impact: an internal user (or a hijacked session) can spam colleagues or the CEO with company-branded mail, and each message also creates a bell notice and a push.
- Fix: per-sender rate limit (as the composers have), a daily cap on email-bearing messages, and consider restricting the email option to roles with a business need.
- Complexity: Low. Acceptance: the 11th message in a minute answers 429. Tests: rate-limit route test.

### F-COM-005 · Medium · Security (privacy) · LIKELY
- Files: `src/lib/devices/headwind/recordings.ts:60-62,513-517`; `supabase/migrations/20261022170000_tablet_screen_recordings.sql`; `src/lib/devices/headwind/locations.ts`.
- Description: screen recordings of company tablets are kept in a private bucket with no purge or retention rule that was found (no cron, no deletion function; the `expired` status only means an unused upload slot). Location history is read live from Headwind with no Phoenix-side retention note. A screen capture can show personal messages if a rep uses the tablet personally.
- Impact: indefinite storage of images of employees' screens; exposure on a bucket or Super Admin account compromise.
- Fix: a retention period (for example 30 or 90 days) with a Storage-API purge job (the migration says rows in `storage.objects` cannot be deleted by SQL), and a visible notice policy for tablet users.
- Complexity: Medium. Confirm: grep the live bucket for objects older than a chosen age. Acceptance: no recording older than the period remains. Tests: purge job test.

### F-COM-006 · Medium · Performance · LIKELY
- Files: `app/api/devices/recordings/upload/route.ts:70-92`.
- Description: `request.formData()` buffers the whole body (up to 256 MB plus 64 KB, `recordings.ts:62,71`) and `file.arrayBuffer()` then makes a second copy before `new Uint8Array`. The door is rate-limited per address and length-capped, but not concurrency-limited.
- Impact: a few concurrent legitimate uploads can pass 1 GB of heap on a small Railway instance and restart the web process for everyone.
- Fix: stream the file to storage or use a signed upload URL for the tablet; cap concurrent uploads.
- Complexity: Medium. Confirm: container memory limit and two simultaneous 200 MB uploads in staging.

### F-COM-007 · Medium · Reliability · VERIFIED on 19 November (UNVERIFIED at the audit)
- Files: `app/api/cron/mailbox-offboarding-sweep/route.ts:17,70-82`; `src/lib/new-hire-mailbox/robot/turbify-joiner.ts:1113-1117`.
- Description: one GET runs the departed-access sweep, personal mailbox purge, the sweep, the revocation robot and the joiner robot serially, each potentially a headless-Chromium sign-in to a vendor console, under `maxDuration = 60` and an external scheduler. Chromium runs inside the web container (`--no-sandbox`, system Chromium from the Dockerfile).
- Impact: a slow console login can make the cron time out or hold a web worker; robots are off by default today, so the risk is latent until they are enabled.
- Confirm: cron-job.org timeout for job 8350624 and real robot durations; consider a worker-only route (the process route already uses `refuseOnPageServer`).
- Fix: move robot passes to a worker service and keep the cron to the cheap sweeps. Complexity: Medium.
- **19 November 2026 — Partly fixed (#317, #354, REC-049).** The sweep now answers at once and finishes after the response (`app/api/cron/mailbox-offboarding-sweep/route.ts:79`), which cures the scheduler's 30-second cut-off. When the robot-service address is set, the two robot passes move to the robot service (`:93`); its heartbeat last succeeded 16.9 hours before the read, with no failure. Not read: whether the website has that address set and whether the robot switches are on, which is on Railway's variables screen. Severity on re-check: Low.

### F-COM-008 · Medium · Reliability · LIKELY
- Files: `app/api/notifications/daily/route.ts:1-60` (imports of 22+ jobs), `maxDuration = 300`.
- Description: one HTTP request runs every daily job in order with no step budget (unlike the drain, which uses `step-runner.ts` with a 240 s global budget). A slow early job starves the later ones (digests, held-notice expiry, closing-report check) and a platform timeout loses the run summary. Failures are individually caught and labelled, which is good.
- Fix: reuse `createStepBudget`/`runStep`, or split into three crons by theme. Complexity: Medium. Confirm: read the tail of the route for any time guard.

### F-COM-009 · Medium · Code quality · VERIFIED
- Files and sizes: `notifications/email.ts` 2,877; `notifications/system.ts` 2,698; `email-templates/service.ts` 2,961; `components/admin/sato-email-composer.tsx` 1,770; `components/devices/device-register-workspace.tsx` 2,042; `new-hire-mailbox/robot/turbify-joiner.ts` 1,936; `email-template-manager.tsx` 1,255; `headwind/configurations.ts` 1,183; `personal-mailbox-panel.tsx` 1,091.
- Description: nine files over 1,000 lines hold queueing, rendering, policy, identity guards, payslip and probation special cases in `email.ts`. Special cases for specific notification types (probation audit, payslip guard, password-reset code shape tests, attendance digest line breaks) live inside the generic sender.
- Fix: split `email.ts` into enqueue, drain, retention, identity guard and per-type renderers. Complexity: High. Acceptance: no behavioural change, existing tests green.

### F-COM-010 · Medium · Integration · VERIFIED
- Files: `src/lib/approvals/urgent-whatsapp.ts`, `src/lib/auth/password-setup-whatsapp.ts`, `src/lib/phoenix-crm/forecast-whatsapp.ts`, `src/lib/dispute-center/digest.ts`, `src/lib/whatsapp-inbox/send.ts`; channel type at `notifications/system.ts:54`.
- Description: `SystemNotificationChannel` is `in_app | email | telegram | push`. WhatsApp outbound is five or more separate senders, outside the policy table, the delivery ledger, the retry queues and the drain-health invariant. Each rolls its own idempotency and failure handling.
- Impact: a failed WhatsApp reminder is invisible to the notification reconciliation and cannot be retried by the drain.
- Fix: add `whatsapp` as a first-class channel with a delivery row and retry. Complexity: High.

### F-COM-011 · Medium · Architecture · VERIFIED
- Files: `src/lib/conversations/comments.ts:25` (module union of three), `src/lib/deductions/comments.ts`, recruitment candidate comments, `hr_reminders.comment`, private-calendar dispute messages, dispute-center messages, `internal_messages`.
- Description: at least six comment/thread stores with separate tables, notification helpers and unread logic; `conversations` unified only three. Each notifies through its own call (`conversations/notify.ts` for the three, bespoke elsewhere).
- Impact: inconsistent unread state and who-is-told rules between threads. Fix: extend `conversations` to the rest or document the intended split. Complexity: High.

### F-COM-012 · Low · Reliability · VERIFIED
- File: `src/lib/notifications/scheduled-processing.ts:33-37`. The overlap guard is a module variable (per process), so two instances can both drain. The atomic `claimNotificationOutboxRow` (status in pending/failed, `email.ts:2132`) keeps this safe, but duplicate Telegram/push retries share the same pattern; verify their claims are atomic too. Fix: a database advisory lock if a second web instance is ever run. Complexity: Low.

### F-COM-013 · Low · Code quality · VERIFIED
- Files: `app/api/notifications/process/route.ts` (comment "The Vercel cron (every ~30 min, see vercel.json)"; no `vercel.json` exists and Vercel is retired); `scheduled-processing.ts` comment says the day 30/60/75 probation emails were "Retired 2026-08-02" while `daily/route.ts` imports `processProbationMilestoneEmails`. Stale comments mislead readers on a notification path. Fix: correct them. Complexity: Low.

### F-COM-014 · Low · Security · VERIFIED
- File: `app/api/integrations/telegram/webhook/route.ts:36-40`. With `NODE_ENV=development` and no secret the webhook accepts unsigned posts; `.env.local` points at production data. A local server is not public, so exposure needs an exposed dev tunnel. Fix: require the secret whenever the database is production. Complexity: Low.

### F-COM-015 · Low · Database · VERIFIED
- File: `email.ts:2460-2560`; baseline `notification_outbox`. The whole rendered-email input is stored as `payload` (names, HR ids, candidate emails, metrics) for 90 days after send; only credential emails are redacted early. Payroll and probation metrics ride in `metrics`. Fix: redact `metrics` and addresses at "sent" for sensitive types, or shorten retention. Complexity: Low to Medium.

### F-COM-016 · Medium · Functional · LIKELY
- Files: `email.ts:1593-1597`, `1181-1215`. After five attempts (about 5 h 20 min of back-off) a row is `failed` and never picked up again (`.lt("attempts", 5)`, `email.ts:2290-2300`); it is counted as `terminalFailed` on the email admin screen, but no re-queue action or alert for a single terminal failure of an approval email was found. The in-app and Telegram twins usually reach the person, so the loss is of the email only. Fix: a Super Admin "send again" on terminal rows and a daily terminal-failed digest to Telegram. Complexity: Low. Confirm: read `email-notification-center.tsx` for action buttons.

### F-COM-017 · Low · Integration · VERIFIED on 19 November (UNVERIFIED at the audit)
- Description: delivery-event retention redacts `raw_event` and `recipients` at 90 days but keeps the row; Brevo webhook auth is a shared bearer (Brevo does not sign), so anyone with the bearer can inject suppression events. Needs confirmation that the bearer is high-entropy and rotated. Fix: rotate on schedule; verify event ids against the Brevo API for suppression-causing events. Complexity: Low.
- **19 November 2026 — Fixed for the risk that mattered (#349).** A bounce, block, spam report or unsubscribe now changes the bounce list only after Brevo's own event log confirms the address and the message (`src/lib/email/brevo-webhook-events.ts:263-318`), and the bearer is compared in constant time. A holder of the secret can still add false open, click or delivered rows, which is reporting noise only. The secret's length and last rotation were not read (secrets are out of bounds); the owner can see them on Railway's variables screen and Brevo's webhook screen. Severity on re-check: Information.

### F-COM-018 · Low · UX · VERIFIED on 19 November (UNVERIFIED at the audit)
- Description: the template editor (1,255 lines) and body editor (1,137) are large single components; the rule "a body without `{{detailsTable}}` silently drops the payload while every layer reports delivered" is a content trap in an editor that does not appear to block it (the draft validator route exists: `email-templates/validate-draft`). Confirm in a browser that the editor refuses a save of a body missing required tokens. Complexity: Low.
- **19 November 2026 — Verified, with a live case.** Neither the template validator (`src/lib/email-templates/service.ts:1375-1444`) nor the save path checks that a body still carries a payload token. In production the stored resignation template, edited on 10 September 2026, uses only the employee's name, HR number and date, while its default carries the summary, the details table and the status. In the last 60 days 155 resignation emails were sent: all had summary text and 80 had detail rows, and none of it reached the email. Severity on re-check: Medium (the register keeps the audit's Low). Owner question: should the resignation email carry the update text, status and details again?
- **19 November 2026, 02:42 Cairo — Owner answered "Bring details back"; live template restored, editor guard in PR 557.** The production resignation template carries the update text, the details table and the status again (template history version 6; recipients, subject, greeting and closing unchanged). PR 557 (open, not merged at the time of writing) makes the editor refuse a body that drops the `{{detailsTable}}` or `{{detailsSections}}` its own default carries, on save, test send, draft check and rollback, and the health card flags it. It also shows the resignation status as words ("Under review", not `under_review`). Resignation was the only live template that had lost its table. Status: the live defect is closed in production; the guard lands with PR 557.
- **19 November 2026, 03:10 Cairo — PR 557 merged and live.** Merged at 02:50 Cairo; production has served it since 02:53 (revision `9b51c4666`), `main`'s own CI for the merge passed, and the app's error table shows no new error in its first 15 minutes. Status: partly fixed — the large single-component editors, the record's other half, still hold.

### F-COM-019 · Medium · Reliability · VERIFIED
- Files: `src/lib/turbify/locators.ts`, `mailbox-offboarding/robot/turbify-console.ts:92-109`, `new-hire-mailbox/robot/turbify-joiner.ts` (1,936 lines), `.claude/rules/turbify.md` (29 rules, most from live failures, for example a six-second sign-in wait failing on 12 November 2026).
- Description: the provisioning path depends on a vendor console's HTML text and layout, with no API. The rules file records repeated breakages (two login pages with no shared selector, search that is a substring match, text glued together, coordinate clicks that report success without clicking). A console redesign would stop provisioning and revocation, and the failure shows as a refused run, not as a notice. The mitigations are good (positive proof of sign-in, dry-run default, flags OFF by default, a damage flag armed before each click, Super Admin only), but the surface remains fragile.
- Fix: a nightly read-only canary that signs in and reads the Active mailboxes list and alerts on structural change; keep the manual path documented as the fallback. The owner-locked decision that Turbify cannot issue app passwords centrally and the owner is staying stands (see section 8).
- Complexity: Medium. Acceptance: a changed console produces an alert within a day.

### F-COM-020 · Medium · Security · VERIFIED
- Files: `src/lib/new-hire-mailbox/robot/turbify-joiner.ts:1115`; `Dockerfile:121-142`. Headless Chromium is launched with `--no-sandbox --disable-setuid-sandbox` inside the same container as the web app that holds production database service keys, to open a vendor admin console that holds all mailbox credentials. A compromised page could reach the container. Only the vendor's own pages are visited, so risk is low-probability, high-impact. Fix: run robots in a separate worker container with minimal environment. Complexity: Medium.

### F-COM-021 · Low · Security · VERIFIED
- Description: every tablet mutation (wipe, record, screen lock, enrolment) requires `company_devices:approve`, which in effect only Super Admin holds; there is no second-person confirmation for a wipe of a rep's tablet and the 504-means-maybe-acted rule is documented. Confirm there is a confirm dialog and audit row on `wipe` (not opened). Fix: typed confirmation and an audit row naming device and actor. Complexity: Low. (Status: UNVERIFIED for the UI part.)

### F-COM-022 · Low · Functional · LIKELY
- Files: `app/api/support/requests/route.ts:23-37`, `src/lib/support-requests/service.ts:394-400`. Attachments are normalised to name, size and type only; no file bytes are uploaded in this route, so a user attaching a screenshot loses it unless the UI uploads elsewhere. Confirm in the portal page whether a separate upload exists. Fix: upload to storage or hide the control. Complexity: Low.

### F-COM-023 · Low · Code quality · VERIFIED
- Description: two near-identical gates, `canUseSatoEmail` and `canUseCeoEmail`, both reduce to `canAccessSystemAdministratorWorkspace`; the header comments of `sato-email/access.ts` still say the HR Business Partner may use it while the code removed that on 2026-10-08. Fix: update the comment. Complexity: Low.

### F-COM-024 · Medium · Integration · VERIFIED
- Description: modules differ in how they raise approval notices (section 5). Outstation, offers, resignations and marketing events use the shared helper; vacation mixes the helper (in-app and Telegram) with a direct email; production planning and the CEO-approval announcement send direct. Events with no notice where a comparable workflow has one: see section 6 comparison table (expense approval decisions and probation approval steps are the least visible). Fix: one `notifyApproval(module, step, decision)` wrapper over the registry from F-COM-002. Complexity: High.

## 5. Cross-module integrations

| Source → destination | Shared information | Trigger | Expected result | Implementation | Failure scenarios | Consistency risk | Authorization boundary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Any domain module → COM-01 | event type, category, recipients, action URL, email block, Telegram block | a workflow event | in-app + chosen channels, never blocking the button | `notifications/system.ts` (`createSystemNotification*`) run inside `afterResponse` | DB restart → `notification_write_outbox` replay; provider down → outbox retry | free-string types (F-COM-002) | server-side, no per-notice permission; recipients resolved by policy |
| COM-01 → COM-02 | rendered email input | `email` channel | row in `notification_outbox`, sent immediately then retried | `email.ts` `safeSendNotificationEmail` | five attempts then dead letter (F-COM-016) | direct senders bypass (F-COM-001) | system |
| COM-02 → COM-06 | prepared email | drain or inline | Resend, else Brevo only on deterministic Resend failure | `send-phoenix-email.ts`, `email-providers.ts` | ambiguous Resend answer never crosses provider | none | recipient assurance guard (HR id vs address) |
| COM-06 → COM-08 | email + origin | every send | gate holds anomalies for Super Admin | `confidence-gate.ts` | held items expire, reminders | gate bypass flag only for Super Admin approvals | Super Admin only |
| COM-06 → COM-04 | email preview | every non-credential email | Telegram mirror to the administrator | `send-phoenix-email.ts:482-495` | fire-and-forget, never throws | locked | n/a |
| Resend/Brevo → COM-06 | bounce, complaint, open | provider webhook | suppression row, engagement | `app/api/webhooks/*` | bad signature 401; DB error 503 so provider retries | late events from retired accounts still recorded | signature / bearer |
| Employee directory → COM-12 | roles, line, area, region | list send | recipients resolved at send | `distribution-lists/service.ts` | retired role → list refused | list matcher vs `phoenixRoles` | list manager rights |
| COM-12 → COM-09/COM-10 | recipient set | send | mail to list | composers | empty rule = nobody | none | composer gates |
| Offer approved → COM-17 | joining form, new-hire address | acceptance | mailbox task, alert to HR roles (in-app, Telegram) | `new-hire-mailbox/notify.ts`, `offers/joining-form-service.ts` | robot refusal shows page text | typed address vs generated | Super Admin for adoption |
| Resignation/exit → COM-18 | leaver, last day | exit workflow | mailbox task, sweep alarms | `mailbox-offboarding/service.ts`, cron | best-effort call swallowed, sweep catches | app passwords uncleared (F-COM-003) | `mailbox_offboarding` |
| COM-17 → COM-14 | sealed app password | mailbox created | hire's "My email" works day one | `connectNewHireMailbox` | password refused → needs_reconnect | none | binds to hire's own login |
| Headwind → COM-20 → COM-04 | device list | tablet-fleet-watch cron | Super Admin Telegram alert | `fleet-watch*.ts` | read failure never an alert on zero | none | cron secret |
| Tablet → COM-21 | video + token | record command | file in private bucket | `devices/recordings/upload` | token expired, wrong id | none | per-recording token |
| Meta → COM-22 | candidate message, video | webhook | candidate session, handoff | `webhooks/whatsapp` | signature 401 | WhatsApp outside ledger (F-COM-010) | HMAC |

## 6. End-to-end workflows

### 6.1 A leave request (the pattern for approvals)
1. Employee submits on the portal; `vacation/service.ts` writes the request and its events.
2. Sequential workflow: one email to the primary manager (To) with other approvers CC, sent directly via `sendVacationManagerDecisionEmail` (`service.ts:2361`), not through the outbox.
3. For each approval recipient `createSystemNotification` raises `request_submitted` on `in_app` and `telegram` (`service.ts:2393`).
4. Manager decides; `vacation_manager_decision`, `vacation_decision_result` and `next_manager_review` notices fire; employee gets templated approval or rejection email (`sendTemplatedEmail`, keys `leave_approval`/`leave_rejection`).
5. Tables: `vacation_requests`, `vacation_events`, `notification_events`, `notification_deliveries`. Approver: direct manager chain, then HR acknowledgement.
6. Failure: a failed email logs a `notification_failed` event, no retry (F-COM-001).

### 6.2 An outstation or expense request
`outstation/service.ts` `notifyOutstationSubmitted` (line 1849) and `notifyOutstationDecision` (2079) use `createSystemNotification` with category `general`, policy `outstation.*`/`expenses.*` (in-app, email, push, direct manager). Rejection raises `request_rejected`; reminders `outstation_sla_reminder`, `outstation_departure_photo_due`. Expense approval decisions live in `outstation/expense-approval-decisions.ts` which has no separate notification call found, so the decision notice appears to be the outstation decision one (LIKELY).

### 6.3 A direct order
`notifyDirectOrder` (`direct-orders/service.ts`) calls `createSystemNotification(ForRecipients)` with category `direct_order_request`; each approval rung appends the recipient's HR id to the event key (the 2026-10-23 repair). 21 event types including comment, hold, release, expiry, invoice attached, reversal. Channels in-app, email, Telegram, push; approvers resolved by `workflow_step_approver`.

### 6.4 A marketing request
`marketing-requests/service.ts` plus `ceo-approvals-email-service.ts`: assigned, submitted (requester), approved, rejected, returned, completed notices through the helper; SLA reminders in-app, Telegram, push, never email (guard `marketing-sla-channel-guard.ts`); the CEO-approval announcement is a direct `sendPhoenixEmail` to NSM, SFE Manager and Finance.

### 6.5 Probation
Day 30/60/75 emails: `probation/intelligence/milestone-emails.ts`, type `probation_milestone`, to one recipient (locked), driven from the daily route. Legacy per-manager reminders off by policy. Bell notices `reminder_due`, `workflow_updated`.

### 6.6 Resignation
`resignations/service.ts` raises `workflow_updated` and `resignation_sla_reminder` through the helper; on completion `mailbox-offboarding` opens a task (best effort, swallowed). The mailbox task then follows COM-18.

### 6.7 Offer
`offers/send.ts` sends the letter by direct `sendPhoenixEmail`, from `HR@satopharma.com` or `hr@send.satopharma.com` only (backup provider refuses to rewrite From); `offers/approval.ts` raises approval requested/approved/returned through the helper; acceptance alerts via `accepted-offer-alert.ts`; joining form creates the new-hire mailbox task.

### 6.8 Phoenix CRM plans
56 `phoenix_crm.*` policy rows; 38 event types; in-app, Telegram and push only; `PHOENIX_CRM_EMAIL_EVENT_TYPES` empty; module guard keys on the module so a Telegram failure cannot fall back to email.

### 6.9 New-hire mailbox
Offer accepted → joining form → task on the New Hire Mailboxes page → (flag on) joiner robot signs in, creates mailbox, reads the invitation inbox, optional app password → sealed on the task → hire's My email → alert to HR (in-app, Telegram). Manual fallback: HR creates in the Turbify console.

### 6.10 Device enrolment and recording
Super Admin creates an enrolment code per rules set → tablet enrols into Headwind → person confirms entry into Device Custody (never auto) → fleet watch reads the list → Record: slot row plus one-time token pushed → tablet uploads → file in bucket → playback by signed URL.

## 7. Duplicated or conflicting business rules

1. Bell visibility is decided in three places: the category list (`recipients.ts:33`), the SQL filters in `in-app.ts`, and the post-query `canViewerSeeNotification`/`noticeIsDue` (also repeated in `unread.ts`). Intended as defence in depth, but a change must be made in all.
2. "No email" is enforced in the policy row, in per-module channel guards (nine `*-channel-guard.ts` files), at the call site's explicit channels and in the CRM module guard; the policy comment itself says the row is "intent" and the filter "enforcement" (`policy.ts` early birds). Four copies of one rule.
3. Recipient resolution exists twice: the policy strategies (`policy.ts`) and `role-recipients.ts` (admin-editable role policies) plus per-module explicit recipients; precedence is only documented in comments.
4. Email gating exists in `sendPhoenixEmail`, `safeSendNotificationEmail` and `ceo`/`sato` services (each re-checks `EMAIL_NOTIFICATIONS_ENABLED`).
5. Access to the two composers is two predicates that share one implementation (F-COM-023).
6. Retry schedules differ: email outbox 5/15/60/240 min × 5; delivery queues have their own `notificationDeliveryMaxAttempts = 5` and a 5-minute claim grace (`system.ts:215,230`); Telegram permanent-failure classification is separate again.
7. Comment threads (F-COM-011).
8. Stale comments contradict code (F-COM-013).

## 8. Owner-locked — decision records

- Turbify cannot issue app passwords centrally and the owner is staying; the console robots stay. Risk noted: the fragility in F-COM-019 and the uncalibrated revoke step in F-COM-003. Rule words: "do not re-pitch a migration".
- A password reset does not revoke a Turbify mailbox; app passwords must also be deleted or the mailbox suspended. Noted risk: this is exactly what F-COM-003 leaves manual.
- Phoenix CRM sends no email, no exception since 2026-11-06. Noted: the Telegram-failure fallback to email is blocked at module level, so a rep whose Telegram link is dead and who has no push receives only in-app.
- Every automated email is mirrored to the administrator's Telegram, except credential emails. Noted risk: the mirror contains a preview of HR emails about employees; locked.
- Alarms never email (the drain alarm and operator watches). Noted: the alarm depends on Telegram and the dead-man's switch being reachable.
- A button's answer never waits for its notices (`afterResponse`). Noted: a crash between answer and notice loses the notice; the write outbox mitigates database restarts only, not process kills.
- Probation email off except Day 30/60/75 to one recipient. No risk noted.
- One Resend and one Brevo account; the per-module Resend accounts only receive late events. Noted: a single sending domain reputation for all modules.

## 9. Not inspected, and why

- The domain code of `src/lib/mailbox-monitor/` (another cluster's folder); only its page, routes and permission were read.
- Live data: outbox backlog, terminal-failed counts, bucket sizes, recording ages, bounce rates — no database or provider access is allowed. F-COM-005, 006, 007, 016 need those.
- Cron-job.org schedule and timeouts, Railway memory limits, Cloudflare Access on the tablet console — external configuration.
- Recruitment's WhatsApp, interview and CV email internals (about 180 files; owned by the recruitment cluster).
- Browser rendering of the composers, bell and device pages (no dev server): UX findings are from component code only.
- Body of `telegram-templates.ts`, `telegram-governance.ts`, `role-recipients.ts` line by line, the headwind client auth code, `rustdesk/`, and `infra/` contents beyond titles.
- The complete per-event list: 201 distinct literal `eventType` values were counted (38 CRM, 26 recruitment, 22 vacation, 21 direct orders, 10 weekly planning, 7 core, 6 attendance, 5 each private calendar, marketing, dispute center, 4 each sales, market awareness, automated payroll, notification crons, plus about 25 smaller modules); event types passed as named constants (offers, outstation decisions, probation, resignations) are not in that count, so the true total is higher. Channels per type are governed by the 111 policy keys and each call site's explicit channels. A full per-type recipient and template table needs a typed registry (F-COM-002) or a run-time enumeration of `notification_events` by `module, event_type`.

## Appendix A — Notification catalogue (literal event types by emitting module)

Counted from `eventType: "…"` literals in `src` and `app` (201 distinct; a name used by two modules is listed once). Channel and recipient
rules come from the 111-key `policy.ts` table (key `module.event` or `module.*`) and each call site's explicit channels. Template: email goes
through one of 47 template keys (`email-templates/key-resolution.ts`) or the generic `general` layout; in-app, Telegram and push use the notice
subject and Telegram templates. Policy summary:

| Policy key | Channels | Recipient strategy |
| --- | --- | --- |
| `phoenix_crm.*` (56 rows) | in-app, Telegram, push (never email) | per row |
| `marketing_requests.*` (10 rows) | in-app, Telegram, push; email on assigned, submitted, approved, rejected, returned, completed; SLA types never email | assigned approver, request owner, role-based |
| `recruitment.*` (7), `vacation.*` (2), `sales.*` (2), `retention_risk.*` (2), `probation.*` (2), `payroll.*` (2), `contract_renewal.*` (2), `attendance.*` (2) | in-app, email, push (Telegram on contract renewal and attendance digest) | employee, direct manager, permission-based, workflow approver |
| `direct_orders.*`, `excuse.*`, `market_awareness.*`, `contract_renewal.*` | in-app, email, Telegram, push | approvers and cc |
| `early_birds.*`, `hr_ops_reports.*`, `new_hire_mailbox.*`, `needs_you.*` | in-app, Telegram (push for early birds), never email | cc or role-based |
| `hr_reminders.*`, `marketing_functions.*` | in-app only | cc, direct manager |
| `expenses.*`, `outstation`, `birthday.*`, `internal_messages.*`, `employee_import.*`, `field_workforce_compliance.*` | in-app, email, push | direct manager, employee, permission-based |
| `password_reset`, `password_setup`, `offers`, `resignations`, `weekly_plans`, `system`, `telegram.*` | per row | per row |

Email notification types (`notifications/email.ts:29-40`, 9): probation, probation_milestone, contract_renewal, birthday, offer, resignation,
password_reset, user_created, general. Email recipient modes (10): hr_notifications, employee, direct_manager, manager_manager, manager_chain,
employee_and_direct_manager, candidate, same_line_selected_titles, selected_titles_all_lines, selected_titles_selected_lines.

Literal event types by module folder:
- phoenix-crm (38): activity_mirror, add_request_waiting, approval_nudge, crm_daily_digest, crm_fraud_scan, day_start_confirmed, day_start_seen, drop_request_waiting, far_visit_stuck, first_visit_submitted, forecast_sent, grade_request_waiting, manager_list_removal_decided, manager_list_removal_waiting, manager_plan_approved, manager_plan_conversation, manager_plan_edit_expired, manager_plan_edit_refused, manager_plan_edit_reopened, manager_plan_edit_waiting, manager_plan_returned, manager_plan_waiting, manager_plan_with_you, manager_single_visit_day_decided, manager_single_visit_day_expired, manager_single_visit_day_waiting, monthly_plan_waiting, plan_reminder, plan_resent, plan_waiting, recorded_visit_decided, request_answered, request_returned, restore_request_waiting, unplanned_visit_waiting, validation_not_confirmed, validation_review_waiting, visit_ask_waiting.
- recruitment (26): candidate_assigned, candidate_comment, candidate_reminder, careers_application_confirmation, interview_assigned, interview_calendar_shared, interview_email, interview_notification, interview_reminder, interview_request_created, interview_request_scheduled, recruitment_cv_intake_digest_6h, recruitment_daily_cv_digest, recruitment_inbound_cv, recruitment_inbound_intake_dead_letter, recruitment_inbound_intake_spike, recruitment_interview_declined, recruitment_manager_hold_returned, recruitment_stale_send_nudge, recruitment_stale_send_stranded, recruitment_triage_backlog, recruitment_whatsapp_intake_unhealthy, recruitment_whatsapp_text_only, recruitment_whatsapp_unreadable_cv, whatsapp_handset_echoes_off, whatsapp_handset_open_reminder.
- vacation (22): admin_created, admin_updated, approval_admin_override, closed_stranded, employee_resubmitted, evidence_reviewed, evidence_uploaded, hr_self_acknowledged_sole_admin_exception, manager_assigned, next_manager_review, notification_failed, notification_skipped, request_submitted, request_submitted_informed, sla_escalation, sla_reminder, submitted, vacation_balance_settlement, vacation_decision_result, vacation_manager_decision, vacation_manager_step_result, vacation_returned.
- direct-orders (21): approval_rung_repaired, cancelled, chain_rebuilt, direct_order_approved, direct_order_comment, direct_order_phantom_report, expired, held_decision_recorded, held_notice_sent, invoice_attach_failed, invoice_attached, invoice_slot_counted, invoice_slot_not_counted, over_cap_finalized, pharmacy_confirm_failed, rejected, released, resubmitted, reversal_submitted, revived, sales_month_set.
- weekly-planning (10): drift_alert, hr_acknowledge, manager_approve, plan_cancelled, plan_ceo_approved, plan_comment, plan_details_requested, plan_edit_requested, plan_manager_approved, plan_submitted.
- notifications core (7): daily_hr_digest, dead_telegram_link_alert, deferred_email, telegram_admin_test, telegram_connection_linked, telegram_onboarding_link, telegram_template_preview.
- attendance (6): dispute_decided, dispute_filed, early_leave, late, single_punch, week_released. Private calendar (5): decided, private_calendar_dispute_decided, private_calendar_dispute_message, private_calendar_dispute_submitted, private_calendar_gap_notice.
- marketing-requests (5): field_capture_backlog, marketing_pharmacy_code_sync_notice, marketing_request_comment, request_approved, request_assigned. Dispute center (5): refund_cancelled, refund_recommended, reopen_declined, reopen_requested, reopened.
- sales (4): closing_published, sos_monthly_closing_report, targets_uploaded, weekly_sales_uploaded. Market awareness (4): market_awareness_activity_approved, market_awareness_activity_held, market_awareness_comment, market_awareness_decision_pending. Automated payroll (4): part1_ready, part1_submitted_review, part2_ready, published. Notification crons (4): birthday_today, holiday_confirmation_reminder, push_test, renewal_reminder.
- outstation (3): outstation_departure_photo_due, outstation_sla_reminder, request_rejected. Offers (3): offer_expired, offer_joining_form_blocked, offer_letter. HR ops reports (3): report_decided, report_ready, report_submitted. Deductions (3): deduction_pushed, deduction_pushed_cc, deductions_comment.
- Two each: production-planning (production_expiry_alarm, production_reorder_alarm), internal-messages (internal_message_email_requested, internal_message_sent), hr-calendar (birthday, new_hire), excuses (excuse_sla_reminder, request_decided), payroll API (salary_upload_imported, workflow_updated).
- One each: support_request_created, resignation_sla_reminder, attendance_agent_ingestion_stalled, reminder_due (probation), payslip_available, milestone_due, marketing_functions.month_submitted, mailbox_offboarding_overdue, hr_reminders.comment, email_block_new, recommendation_pending (early birds), tablet_fleet_watch, business_card_request_created, password_reset_code_created, exception (attendance component), telegram_test, employee_import_completed, report_submitted (coaching).

Totals: 201 literal event types, 111 policy keys, 9 email notification types, 47 email template keys. Event types passed as named constants (offers approval, outstation decisions, probation, resignations) are additional.
