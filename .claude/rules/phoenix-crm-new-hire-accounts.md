---
paths:
  - "src/lib/new-hire-accounts/**"
  - "src/components/new-hire-accounts/**"
  - "app/**/new-hire-accounts/**"
  - "tests/new-hire-accounts*"
  - "tests/starter-logins*"
---

# Module memory — Phoenix CRM — the New hire accounts page

**Scope:** The page the SFE Manager uses to send a new hire his account: who it can reach, which address it uses, and that it changes nobody's access.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm-approvals` on 2026-12-19 (the New hire accounts page — the file split, see scripts/module-memory/modules.mjs)

- 🔴 **THE SFE MANAGER SENDS NEW HIRES THEIR ACCOUNT ON THE NEW HIRE ACCOUNTS PAGE AND CAN CHANGE NOBODY'S ACCESS** (owner, 2026-11-03; `/admin/field-crm/new-hire-accounts`). One press, one person, one of Sato email, private email or WhatsApp. It reaches ONLY an active login forced to set a password, on Medical Rep or District Manager, active on the register, hired in the last 90 days or later (`isNewHireAccount`, asked again at every press), so an established account can never be taken over from here. The address is the register's, never the request's. `user_admin` and `/api/admin/users/setup-link` stay the Super Admin's. A private address is allowed for this press and for the automatic send below only: the self-service reset code goes to the Sato mailbox alone. "Last sent" reads every action the sender writes (`NEW_HIRE_SEND_ACTIONS`): a new one joins that list, or the page says "Not sent yet" and a second press replaces the password unasked. The screen never calls `router.refresh`, because the WhatsApp chat URL is the only copy of a live link. Pinned by `tests/new-hire-accounts.test.ts`. Account: `docs/phoenix-crm-offplan-exemptions.md`.
- 🔒 **PHOENIX SENDS EACH NEW STARTER THEIR LOGIN BY ITSELF, ONCE, TO THE PERSONAL EMAIL** (owner, 31 Dec 2026, "Send logins itself"). The morning job `starter-logins` (`starter-logins.ts`, the rule in `starter-login-rules.ts`) covers every role but Super Admin and CEO, from 3 days before the start date to 7 days after it, never sent a login or link before by anybody. 🔴 A second send replaces the first password, so the person is asked for again just before each send, a lease keeps two runs apart, and a failed send is reported and never retried by itself. 🔴 Production only: a developer's copy writes the production database and sends no email. The Super Admin is told, in-app and on Telegram, of each login sent, not sent (no personal email), and refused by the address. Pinned by `tests/starter-logins.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
