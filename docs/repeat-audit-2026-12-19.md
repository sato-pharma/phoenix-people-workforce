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
| 3 | Asking production which columns a table has | 855 lookups in 89 sessions (the first round's "about 70 guessed columns" was wrong: the third round measured about 250 failed queries on a wrong name, below) | `schema-answer` answers a plain `information_schema.columns` lookup from `supabase/schema/production.sql`, which is regenerated after every production migration. `node scripts/columns.mjs` prints the same. A pattern, a join, another filter, a table the baseline lacks, or a query carrying `-- live` goes to the database. |
| 4 | The long TypeScript runner line | 1,022 runs in 87 sessions, 190 piped through `grep -v ExperimentalWarning` | `node scripts/run-ts.mjs [--env] <file.ts>` holds the flags and the loader, silences node's two warnings and runs at the checkout root. `repeat-guard` R4 points to it once a session and never refuses. |
| 5 | Calling the staging Supabase server | 107 of 107 calls refused since 13 Dec ("You do not have permission to perform this action") | `staging-mcp-guard` records a permission refusal and refuses staging calls for 6 hours after it, without the round trip. After 6 hours one call goes through as a probe, and a call that works lifts the gate. |

## The next five

The owner's word on 19 Dec 2026: "Fix the next five". Same transcripts, same period.

| # | Repeat | Measured | Fix |
| --- | --- | --- | --- |
| 6 | Getting my bearings one git read at a time (`git status`, `git branch --show-current`, `git log -1`, `git worktree list`, `git rev-parse`) | 3,159 calls in 183 sessions | `node scripts/orient.mjs` prints the folder, branch, status, `origin/main`, the upstream and every worktree in one call (`--no-fetch` skips the fetch). `repeat-guard` R5 points to it once a session and never refuses. |
| 7 | Waiting in the foreground (`sleep`, `Start-Sleep`, a `for`/`while` loop of them) | 681 waits; 281 inside loops, 153 of 30 s or more | `repeat-guard` R6 refuses a foreground wait of 30 s or more, a loop's total included, and names the background route. A background command passes. |
| 8 | Hand-typing MSYS workarounds (`MSYS_NO_PATHCONV=1`, `//` prefixes) | 214 commands | `.claude/settings.json` `env` sets `MSYS2_ARG_CONV_EXCL=origin/;refs/;codex/;claude/`, so `git show origin/main:.mcp.json` and the other ref-with-a-slash shapes reach git unmangled. That one shape was the only mangling measured. |
| 9 | Settling a merge by hand (`gh pr view <n> --json state,mergedAt,mergeCommit`) | 313 reads after a `gh pr merge` | `.claude/hooks/merge-settle.mjs`, after every `gh pr merge` call, succeeded or failed, reads the PR once and prints M1: merged or not, the time in Cairo and the merge commit. Any other command costs nothing. |
| 10 | Running the verify chain by hand after a merge (`verify-shipped`, then `post-deploy-errors`, then `/api/healthz`) | 1,331 calls in 138 sessions | `node scripts/after-merge.mjs <pr>`, run in the background, runs `verify-shipped --wait` and, once shipped, `post-deploy-errors --wait`; one notification answers both. Exit 0 shipped and clean, 6 clean with main red, 1x not shipped (x is verify-shipped's code), 2x shipped but the error check is not clean (x is its code). |

Stand-downs: `PHX_WAIT_OK=1 <command>` for R6. R5, merge-settle and the MSYS setting refuse nothing.

## The third round

The owner's word on 19 Dec 2026, again: "Fix the next five". This round fixes TWO, because only two of
the candidates measured as real repeats; the list is not padded to five.

| # | Repeat | Measured | Fix |
| --- | --- | --- | --- |
| 11 | A production query naming a column or table that does not exist | 308 of 3,844 production `execute_sql` calls failed, 4-19 Dec; about 250 named a wrong column or table (59 of the 224 queries on `employees`, `e.status` 8 times) | `schema-answer` reads the query against `supabase/schema/production.sql` before it runs (`unknownNames` in `scripts/lib/schema-columns.mjs`) and turns it back with the table's real columns and the nearest names. It judges only what it can place for certain: `alias.column` on a baseline table, a bare column in a one-table query, a FROM/JOIN relation the baseline names nowhere. It is silent on a CTE, a subquery or function item, DDL, a `$` body and the catalogue schemas. Replayed over the 2,892 full queries: it catches 125 of 186 wrong-name failures and flags 0 of the 2,655 that worked. Production only, since staging can be ahead of the baseline. |
| 12 | A commit-and-push refused because something under `.claude/` was pending | 58 of the 122 C12 refusals, 20 Nov - 19 Dec 2026, about ten a day by the end | C12's rewrite now takes that shape too: `scripts/check-cloud-mirror.mjs` (C20's own question: live memory against the mirror in HEAD) runs after the commit and before the scan, a drifted mirror stops the chain with the commit local, and C20 stands down for that one command. A checkout without the script is still refused. Building it found an older gap: the pending test read `git status` through a helper that trims, so a modified tracked `.claude/` file listed first was missed and the command was rewritten with no mirror check at all; it now reads the path whatever the trim left. |

Looked at and left, with the reason: free-RAM reads (504, but only 26 a separate call, so seconds and not
steps); ToolSearch loads (1,450, but there is no per-tool always-load and the server-wide one would put
about 30 Supabase tools in every request); recursive-grep refusals (already falling on their own, 94 on
12 Dec to 1 on 19 Dec); `TaskStop`, error-table SQL (11 of 135 failed), `remote-check` repeats (47) and
hand-typed ssh and railway calls (too few, or no clear fix).

## Why staging is refused

Read live on 19 Dec 2026: the token in `.mcp.json` (`SUPABASE_PROD_TOKEN`, used by both servers) sees one
project. `list_projects` returns only Phoenix HR (`ozucdzovmcqvepbozvqf`), not staging
(`cifwmndunmlxjhyjugxa`). The last staging calls that worked were on 7 Dec. The fix that brings staging
back is an account change, making the token's account able to reach the staging project again. That
change belongs to the owner. The guard only stops the wasted calls in the meantime, and it lifts by itself
once access returns. While this holds, the project table in `AGENTS.md` §3 describes what `list_projects`
used to return, not what it returns now.

The Management API says why: `GET /v1/profile` with that token answers "This endpoint requires a
user-scoped access token", `GET /v1/organizations` answers "Missing required permission(s):
organizations_read", and `GET /v1/projects/cifwmndunmlxjhyjugxa` answers 403. The token is a scoped one,
limited to production. `.mcp.json` itself has not changed since 17 Sep 2026.

**The owner's decision, 19 Dec 2026: staging gets a token of its own.** `.mcp.json`'s `supabase-staging`
entry now reads `${SUPABASE_STAGING_TOKEN}`, and production's entry keeps `${SUPABASE_PROD_TOKEN}` unchanged.
The owner creates the staging token in his Supabase account and saves it as the Windows user variable
`SUPABASE_STAGING_TOKEN`. A session started after the app restarts picks it up. Until then the staging
server has no token and refuses as before, and the guard keeps those refusals cheap.

## The first weekly audit, the same evening

The weekly audit (`~/.claude/scripts/repeat-audit/weekly.mjs --days 7`, 13-19 Dec) found two new
repeats. The owner's word: "Fix the top 2".

| # | Repeat | Measured | Fix |
| --- | --- | --- | --- |
| 13 | Python crashing on Arabic output (`UnicodeEncodeError: 'charmap' codec`) | 68 crashes in 27 sessions, 72 of 78 in Phoenix; `PYTHONIOENCODING=utf-8` typed by hand 354 times in 28 sessions | `.claude/settings.json` `env` sets `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8`, so a new Phoenix session prints Arabic without the prefix. `PYTHONIOENCODING` is also a Windows user variable now, which reaches every folder once Claude restarts. |
| - | "pdftoppm is not installed" when reading a PDF's pages | 20 in 16 sessions | Already fixed, nothing changed: poppler was installed through scoop on 16 Dec at 05:16 Cairo, and every real failure came before that. The 19 Dec hits were the audit's own text quoting the message. A page read of a PDF works. |

## The weekly audit of 26 December

The owner's word: "Fix the top 3". 291 transcripts, 19-26 Dec, each call counted once: a forked chat carries
a copy of the old one, so `weekly.mjs`'s own totals read about a third too high.

| # | Repeat | Measured | Fix |
| --- | --- | --- | --- |
| 14 | A script written from scratch to read saved chats | 643 in 140 sessions; the app's own chat search was used 36 times | `node scripts/chat-search.mjs "<words>"` prints who said or ran it, the Cairo time and the chat, a forked copy once, keys masked. `--session <id>` with no words lists what the owner typed there. `repeat-guard` R7 refuses the hand-written script once a session and names the command; the same script sent again passes. |
| 15 | A merge refused because one GitHub read failed | 73 refusals (C21 56, C22 17) in 37 sessions on 46 PRs; the same merge was sent again every time | `lib/gh-retry.mjs`: a read that FAILED is asked up to three times, inside 25 s from the first read, because a hook that runs past its 90 s lets the merge through. An answer is never asked again, so red, running and missing checks refuse as before, and so does a read that never answers. The refusal now carries gh's own error, which "Command failed: gh pr view …" had hidden. |
| 16 | A script written by hand to put a note's line in the `MEMORY.md` inbox | 96 in 58 sessions | `node scripts/module-memory/note-line.mjs <note>.md "<title>" ["<what to know>"]`: today's Cairo date, newest first, one line per note, 200 characters at most, a lock because several sessions write the file. `repeat-guard` R8 refuses the hand-written one once a session. |

**The four that were not holding.** The owner's word, the same day: "fix the four repeats that are not
holding". Each was read case by case from the week's own commands, and the new rules replayed over them.

| Repeat | Why it did not hold | Fix |
| --- | --- | --- |
| R1, a running job's output read again (315 refusals) | 221 were a look inside a command that did other work, so the refusal threw the work away to save nothing | Only a command that does nothing but look is refused: 68 of the 315 in the replay. The refusal carries the job's last line. A job whose output ends `[exited with code N]` is over and passes, even before its notice arrives. |
| R2, the same PR's checks again (177) | 88 did other work too; 95 came within five calls of a merge, because the `ship` skill asked for one more read | The same test: 46 of the 177. A push, a re-run or a new PR starts the count again. `ship` now says to read once: the merge reads every check itself (C21). |
| R4, the long TypeScript line (965 typed) | `run-ts.mjs` could not run a test, a line of code or one more loader, and the pointer refused nothing | `run-ts.mjs tests/<name>.test.ts` runs the test and prints PASS or FAIL (a file that exports no test fails), `-e '<code>'` and `--import` work, and R4 is refused once a session. Two skills that taught the long line teach the short one. |
| R6, waiting in the foreground | A 30 s limit on one command taught sessions to wait 25 to 29 s again and again (115 of the 287 that got through); a wait in quotes for `ssh` or another shell was not read; and no other folder had the rule | Waits of 10 s or more add up over five minutes; quoted waits are read; `~/.claude/hooks/repeat-guard-elsewhere.mjs` runs R1, R2 and R6 for every other folder. In the replay: 564 more waits refused, about 13 hours of them. |

R7 and R8 refuse once rather than point, because the two pointers did not hold: the long TypeScript line was
typed 965 times that week after R4, and `git status --short` ran 3,164 times against 34 runs of `orient.mjs`.

One search over a week of every chat reads more than 10 GB. The first version decoded each line and took
5 min 17 s; scanning whole blocks and decoding only the lines that hold the words took 1 min 17 s on the same
full laptop.

## Stand-downs

- `PHX_POLL_OK=1 <command>`: R1 and R2, when the owner asks to look now.
- `PHX_SHELL_READ_OK=1 <command>`: R3.
- `-- live` anywhere in the query: `schema-answer`, both the column answer and the pre-flight.
- `PHX_MIRROR_OK=1` in the command: the mirror check C12 puts in a commit-and-push, the same stand-down as C20.
- `PHX_WAIT_OK=1 <command>`: R6.
- R7 and R8 need none: each is said once a session, and the same command sent again passes.
- The staging gate has no stand-down. It lifts by itself after 6 hours, or at once when a call works.

## Not changed

These repeats are required by standing rules, so they stay: the task-list updates (6,854), browser
screenshots and 375px resizes, `check-contracts`, and the module-memory build. `sed -i` and patch scripts
are also left alone, because a bulk edit across many files is legitimate work.
