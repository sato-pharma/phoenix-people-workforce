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

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A JOB THAT READS A PRODUCTION SECRET DECLARES `environment: main-secrets`, WHICH ONLY `main` MAY USE — urgent-deploy.yml uses `urgent-deploy`** (credentials audit, finding 1; owner, 18 Nov 2026: "Fix 1, 3, 4 in one PR"; 19 Nov: "fix those"). Only browser-visible values and `EXPO_TOKEN` stay repository-wide: they are listed in `REPOSITORY_WIDE` in `tests/workflow-secrets-need-environment.test.ts`. The one-time copy workflow was retired 27 Nov 2026 ("Retire it"), and no workflow may read `toJSON(secrets)`. ci.yml `validate` stands in main-secrets only on `main` (the staging key and the Telegram pair) and signs with the CI-only literal; deploy-failure-alert.yml hands its message to a `send` job on main, because a Railway deployment's ref is a sha. A job without the environment reads its secret as EMPTY and fails as if the value were wrong. A script that stores a secret runs `gh secret set NAME --env main-secrets`. Account: `docs/security/secret-rotation.md`, "Where the secrets live".
- 🔴 **EVERY `postgres()` CALL IN `scripts/` AND `tests/scripts/` NAMES `ssl: "require"`** (credentials audit, finding 2, 19 Nov 2026). postgres.js connects in plain text otherwise (it ignores PGSSLMODE, and none of our database URLs carries `sslmode`), and the database refuses plain text: SSL enforcement is on since 19 Nov 2026, 02:04 Cairo. An options object declared in the same file counts. psql and pg_dump use libpq, whose `prefer` negotiates TLS; the release gate sets `PGSSLMODE: require`. Pinned by `tests/postgres-connections-use-tls.test.ts`. Account: `docs/security/secret-rotation.md`, "Script database connections ask for TLS".
- 🔴 **THE SECRET SCAN'S HISTORY BASELINE IS `.gitleaks-baseline`, KEYED BY CONTENT (`<sha256 of the value>  <rule>  <file>`) — NEVER A LINE IN `.gitleaksignore`, WHICH STAYS EMPTY** (10 Dec 2026). A commit-keyed ignore line dies with any history rewrite: the 27 Nov force-push that scrubbed one spreadsheet re-numbered every commit and the nightly scan cried wolf for 12 nights on six known-harmless values. `security-scan.yml` writes the raw report to `$RUNNER_TEMP` (the repo is public — never print or upload it) and `scripts/secret-scan/apply-baseline.mjs` filters it; `--print-lines` prints a line to paste after the finding is READ. A test value in the tree carries an inline `gitleaks:allow`. The digest goes FIRST: written last, after a path holding `credential`/`token`, gitleaks flags the baseline itself. Pinned by `tests/secret-scan-baseline.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (2):** `.claude/module-notes/engineering-secrets.md` — open it before acting on anything this module's notes may cover.
