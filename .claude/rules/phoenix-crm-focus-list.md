---
paths:
  - "src/lib/phoenix-crm/focus-list-rules.ts"
  - "src/lib/phoenix-crm/server/focus-list.ts"
  - "src/components/phoenix-crm/focus-list-tab.tsx"
  - "app/api/phoenix-crm/focus/**"
  - "tests/phoenix-crm-focus-list*"
  - "supabase/migrations/*phoenix_crm_focus_list*"
---

# Module memory — Phoenix CRM — the Focus list

**Scope:** The PM customers a rep or his manager put in focus with a written reason, grouped by grade then brick; the manager's keep or return, and his tracking of how often, when and where each was visited in a From–To period.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Every ruling below is the owner's of 2026-11-28 unless it says otherwise. Pinned by `tests/phoenix-crm-focus-list.test.ts`.

- **Focus is a MARK, never a move: the customer stays on the rep's normal list.** Only a PM customer (active or pending) can be pushed; one open row per customer (a unique index on `returned_at is null`), so a second push answers "already on the Focus list".
- **The reason is WRITTEN AND REQUIRED (3–500 letters); the pick beside it is OPTIONAL** — High potential · Writes a competitor · Key opinion leader · Growing prescriber · New prescriber · Other. An unknown pick is no pick, never a refusal. His words: "WRITTEN REQUIREED AND OPTIOANAL PICK".
- **A rep's push WAITS for his district manager, who keeps or returns it; a manager's own push is kept at once.** On a vacant chain the waiting notice goes to SFE, never to nobody. Either the rep or the district manager may return a customer ("Rep or District Manager").
- **The rep's tab shows NO visit counts, no tracking and no sign he is checked** (Golden rule #1, `.claude/rules/phoenix-crm.md`) — the service builds no period and no tracking in rep mode, and his notices name no visit or count.
- **The manager's tracking is COUNTS over a From–To period he picks, with NO target** ("HE HAVE FILTER AND CAN EASILY CHOOSE THE FROM TO PERIOD"): visits in the period, a per-field-week strip, the weekly average, and the last visit — day, when it was saved, kind, by whom, place, address and brick. Never a future day, never over a year; default the last four field weeks.
- **A TEST- district manager login MAY keep or return a TEST- rep's push — the Focus list is the deliberate exception to the CRM rule that every test approval is the Super Admin's** (owner, 2026-11-28, asked as a choice: "it's confirmed … it go to the manager and the manager when approve it is done and the manager can pull it back"). A keep moves no money and no plan; never narrow `canDecideFocus` to the Super Admin for test pushes.
- **Who is told, never by email:** in-app, Telegram and push only (`phoenix-crm-email-block.test.ts` lists the four `focus_list_*` events); the actor is never told of his own step; a keep or return withdraws the waiting notice.
- **The table and the tracking read are the service role's alone** — RLS on, nothing granted to anon or authenticated, `phoenix_crm_focus_visits` revoked from PUBLIC; the route enforces the territory through `territoryForFocusPush` / `canDecideFocus` / `canReturnOwnFocus`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
