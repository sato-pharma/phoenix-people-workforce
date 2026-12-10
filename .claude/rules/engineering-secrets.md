---
paths:
  - ".github/workflows/**"
  - "scripts/*"
  - "tests/scripts/**"
  - "tests/workflow-secrets-need-environment.test.ts"
  - "tests/postgres-connections-use-tls.test.ts"
  - "docs/security/secret-rotation.md"
  - "scripts/secret-scan/**"
  - "tests/secret-scan-baseline.test.ts"
  - ".gitleaks-baseline"
  - ".gitleaksignore"
  - ".gitleaks.toml"
---

# Module memory — Engineering — Actions secrets, their environments and encrypted database connections

**Scope:** Where the GitHub Actions secrets live (the main-only main-secrets environment and urgent-deploy), what stays repository-wide, how a secret is set or moved, and the TLS every script's own Postgres connection asks for.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A JOB THAT READS A PRODUCTION SECRET DECLARES `environment: main-secrets`, WHICH ONLY `main` MAY USE — urgent-deploy.yml uses `urgent-deploy`** (credentials audit, finding 1; owner, 18 Nov 2026: "Fix 1, 3, 4 in one PR"; 19 Nov: "fix those"). Only browser-visible values and `EXPO_TOKEN` stay repository-wide: they are listed in `REPOSITORY_WIDE` in `tests/workflow-secrets-need-environment.test.ts`. The one-time copy workflow was retired 27 Nov 2026 ("Retire it"), and no workflow may read `toJSON(secrets)`. ci.yml `validate` stands in main-secrets only on `main` (the staging key and the Telegram pair) and signs with the CI-only literal; deploy-failure-alert.yml hands its message to a `send` job on main, because a Railway deployment's ref is a sha. A job without the environment reads its secret as EMPTY and fails as if the value were wrong. A script that stores a secret runs `gh secret set NAME --env main-secrets`. Account: `docs/security/secret-rotation.md`, "Where the secrets live".
- 🔴 **EVERY `postgres()` CALL IN `scripts/` AND `tests/scripts/` NAMES `ssl: "require"`** (credentials audit, finding 2, 19 Nov 2026). postgres.js connects in plain text otherwise (it ignores PGSSLMODE, and none of our database URLs carries `sslmode`), and the database refuses plain text: SSL enforcement is on since 19 Nov 2026, 02:04 Cairo. An options object declared in the same file counts. psql and pg_dump use libpq, whose `prefer` negotiates TLS; the release gate sets `PGSSLMODE: require`. Pinned by `tests/postgres-connections-use-tls.test.ts`. Account: `docs/security/secret-rotation.md`, "Script database connections ask for TLS".
- 🔴 **THE SECRET SCAN'S HISTORY BASELINE IS `.gitleaks-baseline`, KEYED BY CONTENT (`<sha256 of the value>  <rule>  <file>`) — NEVER A LINE IN `.gitleaksignore`, WHICH STAYS EMPTY** (10 Dec 2026). A commit-keyed ignore line dies with any history rewrite: the 27 Nov force-push that scrubbed one spreadsheet re-numbered every commit and the nightly scan cried wolf for 12 nights on six known-harmless values. `security-scan.yml` writes the raw report to `$RUNNER_TEMP` (the repo is public — never print or upload it) and `scripts/secret-scan/apply-baseline.mjs` filters it; `--print-lines` prints a line to paste after the finding is READ. A test value in the tree carries an inline `gitleaks:allow`. The digest goes FIRST: written last, after a path holding `credential`/`token`, gitleaks flags the baseline itself. Pinned by `tests/secret-scan-baseline.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (2)

- `github-holds-a-workflow-that-reads-every-secret-as-malicious` — A workflow that reads toJSON(secrets) and writes the values out is held by GitHub as "may be malicious" — every run ends action_required with zero jobs until the owner clicks Approve and run, PER RUN; the API lags the page.
- `production-database-refuses-unencrypted-connections` — Production Postgres has SSL enforcement ON since 19 Nov 2026 02:04 Cairo — a script connection without TLS is refused; a checkout older than PR 550 has scripts that will be refused.
<!-- module-memory:notes:end -->
