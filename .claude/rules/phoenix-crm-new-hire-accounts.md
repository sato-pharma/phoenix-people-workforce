---
paths:
  - "src/lib/new-hire-accounts/**"
  - "src/components/new-hire-accounts/**"
  - "app/**/new-hire-accounts/**"
  - "tests/new-hire-accounts*"
---

# Module memory — Phoenix CRM — the New hire accounts page

**Scope:** The page the SFE Manager uses to send a new hire his account: who it can reach, which address it uses, and that it changes nobody's access.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm-approvals` on 2026-12-19 (the New hire accounts page — the file split, see scripts/module-memory/modules.mjs)

- 🔴 **THE SFE MANAGER SENDS NEW HIRES THEIR ACCOUNT ON THE NEW HIRE ACCOUNTS PAGE AND CAN CHANGE NOBODY'S ACCESS** (owner, 2026-11-03; `/admin/field-crm/new-hire-accounts`). One press, one person, one of Sato email, private email or WhatsApp. It reaches ONLY an active login forced to set a password, on Medical Rep or District Manager, active on the register, hired in the last 90 days or later (`isNewHireAccount`, asked again at every press), so an established account can never be taken over from here. The address is the register's, never the request's. `user_admin` and `/api/admin/users/setup-link` stay the Super Admin's. A private address is allowed for this person-pressed link only: the self-service reset code still goes to the Sato mailbox alone. "Last sent" reads every action the sender writes (`NEW_HIRE_SEND_ACTIONS`): a new one joins that list, or the page says "Not sent yet" and a second press replaces the password unasked. The screen never calls `router.refresh`, because the WhatsApp chat URL is the only copy of a live link. Pinned by `tests/new-hire-accounts.test.ts`. Account: `docs/phoenix-crm-offplan-exemptions.md`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
