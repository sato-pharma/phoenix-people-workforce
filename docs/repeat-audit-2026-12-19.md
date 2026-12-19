# The repeat audit of 19 December 2026

The owner asked for a deep audit of everything sessions do over and over, then said "Fix the top five".
This is the account behind `.claude/hooks/repeat-guard.mjs`, `.claude/hooks/schema-answer.mjs`,
`.claude/hooks/staging-mcp-guard.mjs`, `scripts/columns.mjs` and `scripts/run-ts.mjs`. All five are
pinned by `tests/repeat-guards.test.ts`.

## How it was measured

Every saved session transcript on the owner's laptop from 4 to 19 December 2026 was read: 224 sessions,
76,922 tool calls and 3,050 failed calls, from the Phoenix, SOS, AEGIS, Source of Sales and Satoslim folders.
Each call was reduced to a tool name and its main input, and the repeats were counted. Every figure below is
a count from that table.

**Correction to the first report.** The first report said a session re-read a background job's output
2,941 times. That was every read of an output file. Re-reads were 906: 2,957 reads of 2,051 files, and
1,462 of those files were read exactly once, normally after the job's end notification.

## The five repeats and what now stops them

| # | Repeat | Measured | Fix |
| --- | --- | --- | --- |
| 1 | Re-reading a background job's output before the job ended | 906 re-reads; 126 foreground waits refused by C16 | `repeat-guard` R1 refuses a second read of `…/tasks/<id>.output` until the transcript holds that task's end notification (`<task-id><id></task-id>`). The first read and every read after the notification pass. |
| 1 | Reading the same PR's checks again and again | 1,504 repeat reads after the first, per session and PR | `repeat-guard` R2 refuses the same PR's or run's checks within 120 s, and any foreground `gh pr checks --watch` / `gh run watch`. Merges and `--log` / `--log-failed` pass. |
| 2 | Reading one source file through the shell, then having Edit refuse | 1,043 single-file shell reads; 120 of the 124 "file has not been read yet" refusals came after one | `repeat-guard` R3 refuses `cat F`, `sed -n 'a,bp' F`, `head` / `tail`, `Get-Content F` of one source file and names the exact Read call (path, offset, limit). Several files in one command, pipelines, logs, task output and data files pass. |
| 3 | Asking production which columns a table has | 855 lookups in 89 sessions; about 70 guessed columns that do not exist | `schema-answer` answers a plain `information_schema.columns` lookup from `supabase/schema/production.sql`, which is regenerated after every production migration. `node scripts/columns.mjs` prints the same. A pattern, a join, another filter, a table the baseline lacks, or a query carrying `-- live` goes to the database. |
| 4 | The long TypeScript runner line | 1,022 runs in 87 sessions, 190 piped through `grep -v ExperimentalWarning` | `node scripts/run-ts.mjs [--env] <file.ts>` holds the flags and the loader, silences node's two warnings and runs at the checkout root. `repeat-guard` R4 points to it once a session and never refuses. |
| 5 | Calling the staging Supabase server | 107 of 107 calls refused since 13 Dec ("You do not have permission to perform this action") | `staging-mcp-guard` records a permission refusal and refuses staging calls for 6 hours after it, without the round trip. After 6 hours one call goes through as a probe, and a call that works lifts the gate. |

## Why staging is refused

Read live on 19 Dec 2026: the token in `.mcp.json` (`SUPABASE_PROD_TOKEN`, used by both servers) sees one
project. `list_projects` returns only Phoenix HR (`ozucdzovmcqvepbozvqf`), not staging
(`cifwmndunmlxjhyjugxa`). The last staging calls that worked were on 7 Dec. The fix that brings staging
back is an account change, making the token's account able to reach the staging project again. That
change belongs to the owner. The guard only stops the wasted calls in the meantime, and it lifts by itself
once access returns. While this holds, the project table in `AGENTS.md` §3 describes what `list_projects`
used to return, not what it returns now.

## Stand-downs

- `PHX_POLL_OK=1 <command>`: R1 and R2, when the owner asks to look now.
- `PHX_SHELL_READ_OK=1 <command>`: R3.
- `-- live` anywhere in the query: `schema-answer`.
- The staging gate has no stand-down. It lifts by itself after 6 hours, or at once when a call works.

## Not changed

These repeats are required by standing rules, so they stay: the task-list updates (6,854), browser
screenshots and 375px resizes, `check-contracts`, and the module-memory build. `sed -i` and patch scripts
are also left alone, because a bulk edit across many files is legitimate work.
