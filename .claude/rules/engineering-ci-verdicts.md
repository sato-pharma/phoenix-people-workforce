---
paths:
  - "scripts/{remote-check,remote-check-plan,check-required-checks}.mjs"
  - "tests/remote-check*"
---

# Module memory — Engineering — reading a pull request's CI verdict

**Scope:** Whether a pull request's CI answer is real: a conflicted PR that runs nothing, a closed PR or an Auto-fix event naming a stale head, check states that lag, a run cancelled by a rebase, the checks a PR never runs, a PR graded on its merge with main, and remote-check's verdict lines and exit codes.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

_No module rules yet. Add one here, in the PR that teaches it._
<!-- module-memory:rules:end -->

**Memory notes (15):** `.claude/module-notes/engineering-ci-verdicts.md` — open it before acting on anything this module's notes may cover.
