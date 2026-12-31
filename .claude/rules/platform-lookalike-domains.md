---
paths:
  - "src/lib/security/lookalike-*.ts"
  - "src/lib/security/company-address.ts"
  - "app/api/cron/lookalike-domains/**"
  - "tests/lookalike-domains*"
  - "supabase/migrations/*lookalike_domains*"
---

# Module memory — Platform — web addresses that look like satopharma.com

**Scope:** The weekly check that asks which web addresses spelled almost like satopharma.com are registered: the spellings, the name services it asks, the list it remembers and the one notice to the Super Admin, and the day satopharma.com itself runs out.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A WEB ADDRESS SPELLED ALMOST LIKE satopharma.com IS TOLD TO THE SUPER ADMIN ONCE, NEVER BY EMAIL, AND IS NEVER CALLED A FRAUD** (owner, 26 Dec 2026, "BUILD 210"). `phoenix-lookalike-domains`, Sunday 09:29 Cairo, asks two public name services about 179 spellings (`src/lib/security/lookalike-domains.ts`), stores a new one in `lookalike_domains`, and sends one notice: in-app, Telegram, push. A known one that becomes able to receive email is told again. Most belong to ordinary companies and nobody can see who owns them: the notice says so, and Phoenix writes to none of them. Pinned by `tests/lookalike-domains.test.ts`.
- **ASK FOR THE NAME SERVERS (NS), NEVER THE WEBSITE — AND ASK ABOUT satopharma.com ITSELF FIRST** (26 Dec 2026). `sitopharma.com` receives email and has no website, so a check of websites counted nine where there are ten. Our own address is the control: a service that cannot find it would call every lookalike free, so the run stops and turns red. "0 ." in an MX answer means it takes no email.
- **THE SAME WEEKLY RUN ASKS WHEN satopharma.com ITSELF RUNS OUT, AND TELLS THE SUPER ADMIN EVERY SUNDAY FROM 28 DAYS BEFORE — NEVER BY EMAIL** (31 Dec 2026). `src/lib/security/company-address.ts` reads the .com registry. 28 days, because the registry last changed the name 29 days before its end day: a renewed year stays silent. "Client hold", "redemption period" and their like are told at once, whatever the day says, because the registry adds a year by itself when the end passes. An end day that could not be read is a red run, never "nothing to do". Pinned by `tests/lookalike-domains.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
