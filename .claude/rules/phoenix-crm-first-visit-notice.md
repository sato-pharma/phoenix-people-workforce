---
paths:
  - "src/lib/phoenix-crm/server/{notifications,visits}.ts"
  - "src/components/employee-portal/dashboards/crm-first-visit-board.tsx"
  - "tests/phoenix-crm-first-visit*"
---

# Module memory — Phoenix CRM — the rep's first-visit notice

**Scope:** The notice that a rep submitted his first visit ever: who is told (every occupied manager seat above him and the SFE managers, never the rep), by which channels, once per rep, what counts as his own submission, and the customer's name isolated in the message.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm` on 2026-12-19 (the first-visit notice — the file split, see scripts/module-memory/modules.mjs)

- 🔒 **A REP'S FIRST VISIT EVER IS TOLD (IN-APP, TELEGRAM, PHONE — NO EMAIL SINCE 2026-10-13) TO EVERY OCCUPIED MANAGER SEAT ABOVE HIM AND TO THE SFE MANAGERS, ONCE PER REP, AND NEVER TO THE REP** (owner, 2026-10-03: "every rep submit visit on Phoenix CRM … only the first visit for each medical rep … his district manager, his national sales manager and the SFE goes to them an email and Omar in the BCC. Example: Aya Ibrahim submitted her first visit at the account and its name and the time the visit was submitted in" — then, the same day, "add the Pedia RSM to the first-visit email"). It was the module's fifth email and its only non-step one; 🔴 **Phoenix CRM sends no email at all (since 2026-10-13; the last exception ended 2026-11-06)**, so this notice is the same people and the same once-per-rep key by the other channels. 🔴 **The line is the TIER, not three named people: `managerChain` entire** — his district manager, a REGIONAL manager where his line has one, and his national sales manager.
- 🔴 **"Submitted" means the REP HIMSELF** — a manager's double visit and a Super Admin entry for a rep who missed logging are not his first submission (`enteredAs === "rep"`), and the notice is keyed on the **REP**, not the visit, so a retried save can never send a second. A failed first-visit read answers NO, because the email cannot be taken back.
- 🔴 **THE CUSTOMER'S NAME IS BIDI-ISOLATED IN THE MESSAGE, AND IT IS THE ONLY RUN THAT IS** (owner, 2026-10-03) — every Phoenix CRM customer name is ARABIC (12 of 12 sampled on one real seat), so this sentence always mixes an RTL run into LTR text and the neutral punctuation beside it can display on the wrong side. `renderEmailParagraphs` already isolates each LINE, which is right for a single-language line and does NOTHING for a run inside one; so `bidiIsolate` is applied where the name is interpolated — the only place that knows which substring is the name — and the nested isolate is legal and intended. It goes in the shared message, not an email-only layer, because the bell, Telegram and the phone have the same problem. `firstVisitDeliveries` + `isFirstVisitSubmittedBy`, pinned by `tests/phoenix-crm-first-visit.test.ts`. Account: `docs/agents-owner-rules.md`, "A rep's first Phoenix CRM visit".
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
