---
paths:
  - "src/lib/auth/{permissions,password-strength,leaked-password,change-password,password-setup,password-setup-no-script,password-setup-whatsapp,password-reset-code,temporary-password,seat-page-fences,seat-page-guard,signed-out-refusal}.ts"
  - "app/api/auth/{change-password,password-reset,password-setup}/**"
  - "tests/*{permission-matrix-cold-start,password-reset,password-setup,temporary-password,weak-password,leaked-password,seat-fence,signed-out}*"
  - "src/lib/chatgpt-connector/**"
  - "app/api/mcp/**"
  - "app/api/connector/**"
  - "app/connector/**"
  - "tests/chatgpt-connector-*"
---

# Module memory — Platform — passwords and access control

**Scope:** A password a person chooses and a reset code, the permission matrix and what it serves on a cold start, the per-seat page fences, the signed-out refusal, the retired seats, and the ChatGPT data connector that reads Phoenix as the owner or the CEO.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### The permission matrix

- 🔴 **A COLD START WITH `role_permission_overrides` UNREADABLE FAILS CLOSED — NEVER BACK TO THE COMPILED DEFAULTS** (REC-058, 13 Nov 2026). With no last-known matrix, `coldStartPermissionMatrix()` gives every role nothing except the Super Admin, who keeps the defaults to repair the table (it carries no override). Not cached, so the next readable load serves the real matrix. CI has no database, so `tests/run-tests.ts` calls `seedPermissionMatrixWithDefaultsForTests()` before every test — never from `app/` or `src/`. Pinned by `tests/permission-matrix-cold-start.test.ts`.

### Login and password reset

- 🔴 **A CHOSEN PASSWORD GOES THROUGH `passwordWeakness` — EXCEPT A TEST ACCOUNT'S, WHICH TAKES ANY NON-EMPTY PASSWORD** (REC-058, 13 Nov 2026; test accounts, owner, 17 Nov 2026: "when test account make it normally be as i want") — 8+ characters and not the person's own login id; the "too common" rule (well-known passwords, straight runs, "Phoenix2026!") was REMOVED (owner, 18 Nov 2026: "remove this security shit", "Just this rule") — never put it back unasked. Both doors call it: `changeUserPassword` (a `WeakPasswordError`, answered 400 `weak_password`) and `completePasswordSetup`, behind `chosenPasswordRulesApply` (`is_test_persona` skips the floor and this rule; audit row `leakedPasswordCheck: "test_account"`, a real account's `"switched_off"`). The 8-character floor lives in the services only — the route and form cannot tell a test account. Generated passwords never pass through it. Pinned by `tests/permission-matrix-cold-start.test.ts` and `tests/test-accounts.test.ts`.
- 🔴 **THE LEAKED-PASSWORD CHECK IS SWITCHED OFF — NEITHER DOOR CALLS `checkLeakedPassword`; NEVER SWITCH IT BACK ON UNASKED** (owner, 18 Nov 2026: "remove this security shit", then "Remove it too"; it had been on since INT-006, 13 Nov: "Refuse it when chosen"). The module is kept dormant. When it was on: `checkLeakedPassword` (`src/lib/auth/leaked-password.ts`) asks `api.pwnedpasswords.com/range/<5>` with `Add-Padding` and a 3-second deadline, after `passwordWeakness`, in both doors, BEFORE anything is written and before a set-password link is spent. Unknown means accepted with `leakedPasswordCheck: "not_checked"` on the audit row. Never check at sign-in (passwords in use are left alone, his choice), never fail closed, never add a header that names Phoenix. Account: `docs/security/second-sign-in-step.md`, "Leaked passwords". Pinned (switched off) by `tests/leaked-password.test.ts` §4.
- 🔒 **A PASSWORD RESET CODE GOES ONLY TO THE EMPLOYEE'S `work_email` ON RECORD — NEVER A PERSONAL ADDRESS, AND NEVER AN ADDRESS TAKEN FROM THE REQUEST** (owner, 2026-10-07, asked before the self-service flow shipped: *"yes, Sato work email only, never a personal address"*). Measured on production that night: 208 employees, 188 carry a `work_email` and **all 188 are `@satopharma.com`**, zero other domains — so the rule excludes nothing that exists today. But `work_email` is NULLABLE and 20 rows have none: 15 `historical_payroll_record`, 2 `system_placeholder`, 1 `resigned`, and **2 ACTIVE Medical Representatives**, who therefore cannot self-reset and need an admin reset until HR fills their address. A flow that reads the destination from the request body, or falls back to any other column, is the defect this forbids. Account: `docs/agents-owner-rules.md`, "The reset code goes to the work email".
- 🔴 **A PASSWORD SUPABASE REFUSES AS WEAK IS REPLACED THERE BY A RANDOM SECRET, AND THAT PERSON'S SUPABASE SESSION IS MINTED WITHOUT THE PASSWORD** (23 Oct 2026). Phoenix accepts 8+ characters that pass `src/lib/auth/password-strength.ts`; production GoTrue refuses leaked ones. `provisionSupabaseAuthIdentity` then writes a random secret ONCE (marked `bridge_password_replaced`; a later login refreshes metadata only) and returns `weakPasswordReplaced`, and the caller uses `createSupabaseAuthSessionWithoutPassword(loginId)` — `generateLink` + `verifyOtp`, which SENDS NOTHING. Never store the weak password, never leave the OLD Supabase password live (the anon key signs in with it), and never call the password-free mint before Phoenix has verified the person. A weak refusal still reaching the login route is of the secret itself and IS reported. Pinned by `tests/weak-password-bridge.test.ts`.

### Access control — per-seat page fences

- 🔒 **A PAGE THE OWNER LEAVES OUT OF A SEAT WHOSE KEY WOULD OPEN IT IS FENCED IN `src/lib/auth/seat-page-fences.ts` — never a new permission key, never a role check on that page** (owner, 2026-10-08, building the Talent Acquisition seat from his ticks). Four readers, all required: `navigationItemVisible` hides the row, `AppShell` sends a typed or bookmarked address to the seat’s landing page, **every fenced page calls `guardSeatPage(access, "<its route>")` itself — the layout does not re-render on in-app navigation, so AppShell alone let a followed link through** (audit, 2026-10-23), and the fenced page’s own API routes call `assertPageOpenForRole`. A command-centre tile or task that links a fenced page goes through `hrefOutsideSeatFence` (sibling page or dropped). Pinned by `tests/hr-resourcing-seat.test.ts` and `tests/access-boundaries.test.ts`.

### Access control — the signed-out refusal

- 🔒 **`assertPermission` MARKS A GUEST REFUSAL `SignedOutRefusal` AND KEEPS THE `Forbidden:` WORDING — never change the wording, never move the mark above `canAccess`** (2026-10-26). The guest context is what `resolveAccessContext` returns for a missing, expired or rejected session. The prefix keeps every `isForbiddenError` route at 403; the mark lets a module's one failure handler answer 401 "sign in again" (Phoenix CRM's `phoenixCrmFailure` does). It can never widen access: it is thrown only where the request is already refused. Per-route alternative: `unauthenticatedSessionResponse` in `src/lib/auth/api-session-response.ts`.

### Access control — retired seats

- 🔒 **A RETIRED SEAT STAYS IN `phoenixRoles` AS A DORMANT KEY — `retiredPhoenixRoles` in `src/lib/auth/permissions.ts` — and is never deleted from the union** (owner, 2026-10-08, retiring the HR Business Partner, `HR Advisory`: "no more HR business partner"; its other work "Leave it for system administrator now"). The key holds an empty matrix entry (the universal self-service floor still applies), keeps its RESTRICTIONS (salary redaction), and leaves every seat set, nav list and rank case. Every picker lists `assignablePhoenixRoles`; `upsertAccessUserCore` and `upsertRolePermissionOverride` refuse a retired key by name. Its functions move to `UNASSIGNED_HR_FUNCTIONS` (the Super Admin's), never deleted, so handing them out later is a move. Pinned by `tests/hr-advisory-module-access.test.ts`.

### The ChatGPT data connector

- 🔴 **THE CHATGPT CONNECTOR READS AS THE OWNER OR THE CEO ONLY, AND EVERY TOOL IS READ-ONLY** (owner, 17 Nov 2026: "Me + CEO", "Phoenix makes them"). `/api/mcp` takes a connector token (`oauth.ts`, stored as fingerprints), re-reads the account LIVE on every call (role, `session_version`, active, employed) and builds a website session's access context, so each tool asserts its page's own permission and scope. Never add a tool that writes, sends, approves or publishes. Screenshots, videos and films (20 Nov 2026) open the live page as that person behind a GET-only fence that fails closed (`browser/fence.ts`); a film queues a `connector_film_jobs` row and a file and changes no business data. Raw tables and the customer-list export are open to BOTH seats, every row and character (owner: "every single table … every single letter"), only credentials held back. Every call leaves a `chatgpt_connector` audit row. Kill switch, films: `docs/phoenix-intelligence/CHATGPT_DATA_CONNECTOR.md`. Pinned by `tests/chatgpt-connector-oauth.test.ts`, `tests/chatgpt-connector-films.test.ts`.
- 🔴 **A FILM'S MASKING NAMES WHAT IS SAFE, NEVER WHAT IS PRIVATE** (15 Dec 2026: 141 staff names and three faces showed in the first test film). Every picture but `/brand/` is blurred, and `connector_film_mask_names()` holds staff SHORT names too, so a new table or column that holds a person's name is added to it. Account: `docs/phoenix-intelligence/CHATGPT_DATA_CONNECTOR.md`, "Films". Pinned by `tests/chatgpt-connector-films.test.ts`.
- 🔴 **THE PERMISSION MATRIX COPY ASKS THE OVERRIDE TABLE'S SHARED VERSION AND IS MARKED STALE WHEN ANOTHER SERVER CHANGED IT — NEVER DROPPED** (REC-083 phase 2, 19 Nov 2026). A copy held past 10 s reads the newest `updated_at` and the row count of `role_permission_overrides` (one read, at most every 10 s per process; `permission-matrix-version.ts`). A moved version sets `fetchedAt: 0`, so a failed reload still serves the last-known matrix, never the cold start; an unreadable version changes nothing and the 30 s ceiling stands. Pinned by `tests/permission-matrix-shared-version.test.ts`. Account: `docs/notifications-phase-2.md`.

<!-- module-memory:rules:end -->

**Memory notes (2):** `.claude/module-notes/platform-access.md` — open it before acting on anything this module's notes may cover.
