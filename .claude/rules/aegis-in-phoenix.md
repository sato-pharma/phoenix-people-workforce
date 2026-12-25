---
paths:
  - "src/lib/aegis/**"
  - "app/aegis/**"
  - "app/api/aegis/**"
  - "app/api/integrations/aegis/**"
  - "src/lib/employees/aegis-staff-feed.ts"
  - "src/lib/employees/scim.ts"
  - "app/api/scim/**"
  - "tests/scim-*"
  - "docs/scim.md"
  - "src/lib/vacation/aegis-days.ts"
  - "src/lib/hr-calendar/quality-days.ts"
  - "src/components/approvals-hub/aegis-days-notice.tsx"
  - "tests/aegis-*"
  - "docs/aegis-*"
  - "supabase/migrations/*aegis*"
---

# Module memory — AEGIS inside Phoenix — the quality system's messages and the way to an AEGIS password

**Scope:** What Phoenix does for AEGIS, the separate quality system: its messages in the bell and on the phone, telling its administrators when it is down, the page /aegis, the signed ticket a person chooses an AEGIS password with, the nightly staff list AEGIS reads, what a leaver still holds in AEGIS, and its audit and training days on the HR Calendar and on a leave request.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **AEGIS'S ANSWER IS SOMEBODY ELSE'S WORDS, AND THE SHAPE IS A CONTRACT** (owner, 22 Dec 2026, "من جوه Phoenix"). `src/lib/aegis/feed.ts` asks once every five minutes with its own token, follows no redirect, and keeps a line only in the exact shape agreed; a text with a link, an e-mail address, markup or any two words with a dot between them is refused, because it reaches phones under Phoenix's name. The shape of the answer and of the ticket is matched in AEGIS (`src/lib/messages.ts`, `src/lib/phoenix-entry.ts` there): change both sides or neither. Account: `docs/aegis-in-phoenix.md`.
- 🔴 **THE MESSAGES GO BY THE BELL AND PUSH ONLY, ONCE EACH** — never e-mail, never Telegram. The key is `aegis:message:<number>:<its moment in AEGIS>`; the step runs last among the drain's sends, so an AEGIS that is down holds nobody else's notice. After 15 minutes of silence, or of answering without looking (`lookedAt`), its first administrator is told, an hour later the others, and all of them when it is back (`aegis_link`).
- 🔴 **AN URGENT MESSAGE IS NEVER LOST IN SILENCE** — a claim that was never filled in is not "told": it is freed after five minutes and sent again. For somebody with no open login, and once a day for lines left out, AEGIS's administrators get `aegis.message_unreached`. One person is shown 20 at most, what cannot wait first.
- 🔒 **CHOOSING AN AEGIS PASSWORD ASKS THE PHOENIX PASSWORD, NEVER A PASSKEY** — whoever holds an open session can add a passkey of their own to most accounts, so it proves nothing. `src/lib/aegis/entry.ts`: the person's own session only (no View as Seat, test account or preview), five tries in 15 minutes in the SAME bucket as "change my password", a required audit row BEFORE the ticket is signed, and only for whom AEGIS last said it is open. The ticket signs nobody in; Phoenix keeps the private key and AEGIS the public half only.
- 🔴 **WHAT HR SEES OF AEGIS IS ASKED LIVE AND KEPT NOWHERE, AND "NOTHING HELD" IS SAID ONLY OF SOMEBODY AEGIS NAMED** (owner, 24 Dec 2026: "AEGIS in the clearance", "AEGIS days on the HR calendar"). `src/lib/aegis/hr.ts` reads `/api/phoenix/hr`: each leaver's printed copies and open work, and the days of audits and approved training. A person missing from the answer is "Not in AEGIS", a failed read is "Not read", and ONE line of the wrong shape makes the whole answer unreadable, never one line short. In memory for a minute, a failure for 15 seconds. The shape is matched in AEGIS (`src/lib/for-phoenix.ts`): change both or neither.
- 🔒 **A LEAVE REQUEST ON AN AUDIT OR TRAINING DAY WARNS WHOEVER DECIDES IT, AND BLOCKS NOTHING** (owner, 24 Dec 2026: "warns the manager"). One sentence from `src/lib/vacation/aegis-days.ts`, on the request, the approvals list, Telegram and the notice to whoever can decide now (a sick leave's notice is also an email, so it carries none); never on one's own request, and never in `earlierWaiting`, which locks Approve. AEGIS never says why an audit is held, and Phoenix never guesses.
- **Unset is off** — `AEGIS_URL`, `AEGIS_MESSAGES_TOKEN`, `AEGIS_ENTRY_PRIVATE_KEY`: without one, that part answers nothing, and a missing `aegis_link` means the code does less, never more.
- Pinned by `tests/aegis-in-phoenix.test.ts` and `tests/aegis-for-hr.test.ts`; the nightly staff list by `tests/aegis-staff-feed.test.ts`.
- **THE STAFF LIST IN SCIM 2.0 (`GET /api/scim/v2/…`, `src/lib/employees/scim.ts`) IS READ ONLY, OFF UNTIL `SCIM_READ_TOKEN` IS SET, AND CALLS THE AEGIS FEED'S RULES, NEVER A COPY** (25 Dec 2026, item 214). Its token is its own. A filter it does not understand answers 400, never everybody. Nothing reads it today: AEGIS keeps its nightly list. `docs/scim.md`; pinned by `tests/scim-staff-list.test.ts`.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
