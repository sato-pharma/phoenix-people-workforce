# CLAUDE.md

**[AGENTS.md](AGENTS.md) is the source of truth for operating rules** and loads with this file, which holds the daily
commands, the two rules for every change and the protected-file gate. Full wording before the 15 Dec 2026 shrink:
`docs/agents-md-full-2026-12-15.md`.

@AGENTS.md

🛑 **The mobile app is FROZEN** — the web app is the whole scope; the rule is [AGENTS.md §4](AGENTS.md), first bullet.

## Cloud sessions — read his standing rules first

If `~/.claude/` is absent you are a cloud session: before your first substantive answer read
`.claude/cloud-context/global-standing-rules.md` (skip its machine/RAM sections). The memory notes are not in this
repository, because it is public: when a rule names a note, go by the rule and say you could not open the note.

## Commands

From the repo root; inside a worktree use `node scripts/…`, never pnpm (AGENTS.md §5).

| Task | Command |
| --- | --- |
| Dev server | `pnpm run dev` (`node scripts/dev-server.mjs --port 3000` in a worktree) |
| Contract gates + changed files' lint, ~8s | `node scripts/check-contracts.mjs` |
| CI's verdict on the pushed commit, read from GitHub | `node scripts/remote-check.mjs all` (or `typecheck`, `lint`, `test`, `build`; `--dispatch` starts a run) |
| Whole gate by hand — **only when the owner names it** | `pnpm run ci` |
| Where am I: folder, branch, status, `origin/main`, upstream, worktrees — one call | `node scripts/orient.mjs` (`--no-fetch` skips the fetch) |
| After a merge: shipped, then no new error — one background command | `node scripts/after-merge.mjs <pr>` |
| A production table's real columns, no database call | `node scripts/columns.mjs <table> [table …]` (`--like <word>` lists tables) |
| Search the saved chats, his words, answers, commands and results (`--session <id>` alone lists what he typed there) | `node scripts/chat-search.mjs "<words>" [--days 7] [--only you]` |
| Put a new memory note's line in the `MEMORY.md` inbox | `node scripts/module-memory/note-line.mjs <note>.md "<title>" ["<what to know>"]` |
| Run a `.ts` file, one test, or a line of code (alias loader, no warning noise; `--env` adds `.env.local` = PRODUCTION) | `node scripts/run-ts.mjs [--env] <file.ts> [args]` · `… tests/<name>.test.ts` · `… -e '<code>'` |

🔴 **The PR's own CI is the verdict** — `ci.yml` runs `validate` and `checks` (the two required names) on GitHub-hosted
runners. Commit, push, open the PR; run `remote-check` once with `run_in_background: true` and act on the
notification (exit 0 PASS, 1 FAIL, 2-9 NO VERDICT — never a pass). Account:
`docs/testing.md`.

## The two rules for every change

- **Domain-first.** Business logic lives in `src/lib/<domain>/`; pages and components call domain services and never
  re-implement payroll, leave, expense, outstation, HR or sales rules inline.
- **Server-side access control is the security boundary.** Hiding a link in `system-navigation.ts` is UX only;
  enforce `assertPermission(ctx, resource, action)` in the route handler, before any mutation.

**Global edit points:** brand, URLs, email defaults `src/config/system-settings.ts` · sidebar, nav, role routing
`src/config/system-navigation.ts` · design tokens `src/styles/tokens.css` + `app/globals.css` · shared UI
`src/components/ui/`. **Detail:** [docs/architecture.md](docs/architecture.md) · [docs/editing-guide.md](docs/editing-guide.md)
· [docs/security/](docs/security/) · [docs/deployment.md](docs/deployment.md) · [docs/testing.md](docs/testing.md) (a test
not registered in `tests/run-tests.ts` never runs) · [docs/needs-you.md](docs/needs-you.md).

## Protected Files — OWNER APPROVAL REQUIRED

Locked by the owner: no session edits, refactors, renames a constant, adjusts a formula or changes any value in them
without his approval of **that specific change** in the active conversation. **If a request would touch one: STOP**,
show him the exact change and why, and continue only after he approves it.

| File | What it protects |
| --- | --- |
| `src/lib/incentives/scheme-2026.ts` | 2026 incentive payout curve, achievement thresholds, semester target formula |
| `src/lib/payroll/policy.ts` | `BASIC_SALARY_RATE` (70%) and every salary derivation (base → basic → net → gross) |
| `src/components/employee-portal/identity-card.tsx` | The portal identity banner — always `PhoenixSignatureCard` |
| `src/lib/sales/office-allocation.ts` (the `GOLDEN RULE · LOCKED` region) | The Office allocation golden rule — units spread by each area's share of the line's non-Office **value** |

- **The Office golden rule is enforced mechanically** — `tests/office-golden-rule-lock.test.ts` pins it by fingerprint
  in the required CI; changing it needs the owner's password (`src/lib/sales/office-golden-rule.lock.json`). Never
  re-pin by hand, never "fix" a red lock test. 🔴 **Never run the unlock through pnpm from a worktree** (it offers to
  delete the PRIMARY's `node_modules`); from the folder holding the change run
  `node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/office-rule-unlock.ts --unlock`.
- **The other three raise a PROMPT** — `.claude/hooks/protected-file-guard.mjs` answers any edit with `ask`. The prompt
  is not the approval: ask him in plain words first; a refused prompt is his answer
  ([docs/agents-incident-history.md](docs/agents-incident-history.md)).
