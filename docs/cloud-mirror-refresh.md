# The nightly cloud-mirror refresh

> **24 December 2026: the memory notes left this repository.** The owner's words: "Take the notes out". The repository
> is public (his decision, for free CI), and the notes name employees, hospitals and sales amounts. Since then:
>
> - `.claude/cloud-context/memory-mirror/` is git-ignored and nothing writes to it. The refresh carries the standing
>   rules, the pinned hooks and the names of new notes.
> - The notes live on the laptop, with a nightly backup in a private repository
>   (`~/.claude/scripts/memory-notes-backup.mjs`, Windows task "Phoenix memory notes private backup", 04:20 Cairo). It
>   asks GitHub whether the target is private before every push and refuses anything else.
> - bash-guard C20 is reversed: it refuses a push whose commits carry a note, where it used to demand a fresh copy.
> - A cloud session has no notes. It reads `global-standing-rules.md` and `.claude/rules/`.
> - What was published before that day is still in the git history.
>
> The text below describes the refresh as it was built; read "the mirror" as the standing rules and the hooks.

The account behind `scripts/cloud-mirror/`. The rule is one line in `.claude/rules/sessions.md`; this
file holds the evidence, the choices and what to do when a run goes wrong.

## What the mirror is, and why its freshness is the whole point

A **cloud** session is an isolated git clone. It gets the repository and its prompt and nothing else —
no `~/.claude/CLAUDE.md`, no auto-memory. Both are mirrored into the repo so it is not Phoenix-blind:

- `.claude/cloud-context/memory-mirror/` — the laptop's memory index and every note
- `.claude/cloud-context/global-standing-rules.md` — the owner's standing rules
- `.claude/cloud-context/laptop-hooks/` — the handful of `~/.claude/hooks/*.mjs` a repo test pins, and
  `session-recall.mjs`, the one a cloud session runs (below)

A cloud session reads the mirror **as of the commit it clones**, so the mirror is only ever as fresh as
its last *merged* refresh. Until 23 October 2026 refreshing it was something a person had to remember:
the SessionStart banner measured the drift and said so, and the fix was a hand-run
`node scripts/sync-cloud-context.mjs` plus a PR. On 23 October the banner read **9 files behind** — 2
stale, 7 missing — and every one was a fact a cloud session would have answered with, wrongly and
confidently: the merge-burst deploy `failure` rows, the stale Auto-fix head, the `pg_stat_statements`
marker trap, the event-loop stall alert, the `CRON_SECRET` realignment, the system-audit ledger
exceptions.

The owner's instruction that day: *"widen 6337 with an automatic nightly mirror refresh"*.

## What runs, and when

| Piece | What it is |
| --- | --- |
| `scripts/cloud-mirror/refresh.mjs` | the job: mirror, prove healthy, scan, commit, push, open **or update** one PR |
| `scripts/cloud-mirror/run-refresh.mjs` | the scheduled launcher, copied to `~/.claude/scripts/cloud-mirror-run.mjs` |
| `scripts/cloud-mirror/install-task.ps1` | registers the Windows task **Phoenix nightly cloud mirror refresh** |
| `~/.claude/scripts/cloud-mirror-task.log` | every run's own record, in Cairo time |

Install or move it:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\cloud-mirror\install-task.ps1
```

**04:07 Cairo, daily.** Clear of every other scheduled job on this laptop — the memory fold's
09:00/15:00/21:00, the CRM field day's 21:00, the weekly dependency refresh's Sunday 10:00, the 06:36
Needs You digest — and the quietest hour on a box where free RAM is what binds. Daily on purpose,
Sunday included, because a cloud session started on a Sunday reads the same mirror as any other day.
`-WakeToRun` and `-StartWhenAvailable` mean a shut lid is a late run, not a silent miss, and
`-MultipleInstances IgnoreNew` means a slow run is never overlapped.

Rehearse it without touching GitHub:

```bash
node scripts/cloud-mirror/refresh.mjs --dry-run
```

## Why a laptop task and not a workflow cron

Two independent reasons, either one enough:

1. **The source is not in any repository.** It is `~/.claude/projects/<slug>/memory/` and
   `~/.claude/CLAUDE.md` on this laptop. A GitHub runner has neither.
2. **A pull request opened by a workflow's `GITHUB_TOKEN` starts no CI.** Its required `validate` and
   `checks` would never report, so it could never merge. `scripts/deps-refresh/install-task.ps1` carries
   the same reasoning for the weekly dependency refresh, and this job is that one's sibling by design —
   same launcher shape, same bounded fetch retry, same task settings.

## How it relates to `bash-guard.mjs` C20 — they cover different halves

C20 refuses a **push that touches `.claude/`** unless that push carries a mirror refresh (owner,
2026-10-23: *"make it mechanical"*). It is the better of the two mechanisms, because the refresh then
rides a PR that is going to merge anyway. What it cannot cover is the quiet stretch: when nobody pushes
a `.claude/` file for days, the mirror drifts and nothing opens anything — which is how it reached 9
files behind. This job covers exactly that stretch, and neither replaces the other. **Do not "fix"
either one into the other**, and do not read a nightly refresh PR as licence to skip C20 on your own
push: an unmerged refresh PR leaves `main`'s mirror exactly as stale as it was.

## The four things it refuses

- **A second refresh PR while one is open.** It rebuilds the open one on today's `main` instead (next
  section). The owner is never handed two of the same PR, and a `.claude`-only PR is never put to him at all (AGENTS.md §6) — the
  refresh PR lands by being rolled up with real work, or on his own word.
- **An unhealthy module-memory tree.** `node scripts/module-memory/build.mjs --check` must print
  `module memory: healthy` before anything is pushed. A PR that cannot go green would also block every
  later night on the one-open-PR guard.
- **Key material.** The laptop's gitleaks guard (`bash-guard.mjs` C12) reads *bash* commands, and this
  job pushes from node, so nothing else stands between a credential a memory note happened to quote and
  a public branch. The staged text is scanned for six shapes — an OpenAI-style key, a JWT, a GitHub
  token, a Supabase access token, a private-key block, an AWS key id — and deliberately not for prose
  like "service-role", which eleven mirrored notes legitimately discuss.
- **A night that moved nothing.** Nothing is committed and nothing is pushed. A refresh PR still open then
  has nothing left to bring, because `main` got it from another PR, and the run closes it.

## 🔴 Why an open PR is rebuilt, never added to (16 December 2026)

The owner: "the memory is lost, it forgets a lot". Of the twenty or so refresh PRs opened since 4 November,
five merged. The rest were closed by hand, because the job stacked each night's commit on its old branch and
never took `main` in. C20 above makes every push that touches `.claude/` carry the mirror too, so some other
PR nearly always reached `main` first with the same files: the refresh PR conflicted, a conflicting PR gets
no checks at all, and it could never merge. The memory fold had the same jam (`docs/module-memory.md`).

What both jobs commit is generated, so two copies are never merged. `scripts/lib/generated-pr.mjs` builds the
commit again on today's `main` and records the old branch head as its second parent: the files are tonight's,
the push is a plain fast-forward, and the PR merges. A branch that carries a commit somebody made by hand is
never rebuilt over. `tests/cloud-mirror-refresh.test.ts` replays the jam in a real repository.

## 🔴 The commit carries three paths, always

`sync-cloud-context.mjs` mirrors the notes **and** runs `module-memory/build.mjs --file-new`, which
files every new slug in `scripts/module-memory/assignments.json` and rebuilds each module's generated
notes block. So a refresh commit stages all three of:

- `.claude/cloud-context`
- `.claude/rules`
- `scripts/module-memory/assignments.json`

Staging the mirror alone ships notes no module claims — an **orphan** — and `build.mjs --check` is
inside the required `validate` job. That is not theoretical: PR #5182's refresh on 2 October 2026
carried four new notes and no assignments change, `main` failed CI on three consecutive commits
(`8b2921549`, `3c83db4e9`, `be32d06dc`), and because the deploy is gated on that suite all three merges
were **withheld** from production. The cure was one commit filing the four slugs. The job stages through
`STAGE_PATHS`, and `tests/cloud-mirror-refresh.test.ts` pins the list so the three cannot drift apart.

## When a run goes wrong

| What you see | What it means |
| --- | --- |
| `NOCHANGE` in the log | the mirror already matched the laptop — the normal quiet night |
| `pushed onto #N` | a refresh PR was already open; it was rebuilt on today's `main` with this night's drift |
| `closed #N — main already holds all of it` | another PR carried the mirror first, so the open one had nothing left |
| `REFUSED — module memory is not healthy` | fix the orphan or stale block by hand, then rerun the job |
| `REFUSED — the refresh carries …` | a memory note quotes key material: redact it on the laptop, then rerun |
| `WAITING — origin/main has no …` | the PR carrying the job has not merged yet (the task is installed the day the job is written, because a cadence in a doc is not an installed job). After the merge, the same line means the script was renamed or removed |
| `FAILED — …` | the launcher's own line, with the reason and the last lines of output |
| nothing in the log at all | the task did not run: `Get-ScheduledTaskInfo -TaskName "Phoenix nightly cloud mirror refresh"` |

A manual run is always available from any local checkout:

```bash
node scripts/cloud-mirror/refresh.mjs
```

The SessionStart banner remains the independent reading — it measures the mirror against live memory and
owes nothing to this job, so a banner that still says the mirror is stale after a night means the
refresh PR has not **merged** yet, which is the one part no automation here will do.

## The hook a cloud session runs from the mirror (16 December 2026)

The owner, 16 Dec 2026: asked something in the middle of a session, Claude answers as if it were its first
time on the project. Measured on the laptop that night: 385 compactions in four days, each turning about
300,000 tokens into a summary of about 9,000 characters; the module and trap hooks counted a rule as
"already read" after the compaction had dropped it; and 8 of 84 Egyptian-Arabic messages reached a module
against 355 of 988 English ones.

`~/.claude/hooks/session-recall.mjs` answers all three on the laptop. A cloud session has no
`~/.claude`, so `.claude/hooks/session-recall-cloud.mjs` runs the mirrored copy there, and does nothing
on the laptop:

- **after a compaction** it clears the "already read" marks and saves the session's story: every message
  the owner typed and what was answered; his next message brings it back with the transcript's path;
- **with any message** it names the modules, rules and notes it is about, Arabic included
  (`lib/recall-glossary.mjs`), read from this repo's `.claude/rules/` and `memory-mirror/`.

**It must not bring up rules that are off the subject.** Two shared words used to be enough. On 427 lines
from his real messages, marked by hand without seeing which version had produced them, 310 of the 431
lines shown were off the subject; the version here shows 29 of those. Three things decide: how much of
the message an entry shares, whether a shared word is in the entry's own name, and whether that word
belongs to one module ("receipt") or is everywhere ("card"). A merge or a worktree clean-up asks nothing.

Change the engine on the laptop, never the copy here: the next mirror refresh carries it over. Off:
`PHX_RECALL_OFF=1`. What a message would bring up: `node ~/.claude/hooks/session-recall.mjs --explain
"<message>"`. Pinned by `tests/session-recall-cloud.test.ts`.

### Observed in a real cloud session (16 December 2026)

Until then it had passed only on the laptop and in its test. A cloud session on `main` at `0a8d4064`
(#1222) measured it end to end, with `CLAUDE_CODE_REMOTE=true` and Claude Code 2.1.348:

- **First message:** the context held `WHAT YOUR MEMORY ALREADY HOLDS ABOUT THIS MESSAGE`, and
  `~/.claude/state/recall/<session id>.json` was written (`"n":1`, empty story: nothing compacted yet).
  `CLAUDE_PROJECT_DIR` is empty in the session's own shell; the hook still resolves, because the
  harness sets it for the hook.
- **Engine self-check:** `--selftest` ended `0 failed`.
- **A real compaction**, in a second `claude -p` session in the same container: two messages (a code word,
  then a file read), then `/compact`. The transcript got a `compact_boundary` (`"trigger":"manual"`), and
  the state turned `"pending":true` with a story naming both messages. Asked afterwards for the code word
  and the next request, it answered both correctly.
- **Where the story travels:** it is in the transcript as the SessionStart `compact` hook's
  `additionalContext`, right after the boundary and before the next question. The next message's own
  hook adds only `MID-SESSION: this is message 3 … Grep <transcript> before you say you do not know` and
  marks the story delivered, because the engine hands it over once ("handed over once: the transcript
  shows it arrived"). That is by design: do not move the story onto the next message.
- **Egyptian Arabic** ("المرتبات بتاعت نوفمبر اتقفلت ولا لسه، وخصم الاجازات اتحسب؟") brought up the
  `payroll` and `time-off` modules, `leave-balance`, `payroll-disputes` and `payroll` rules, and four payroll
  notes; every path it named exists in the clone.
- **Harmless warning:** a nested `claude -p` says `Ignoring 152 permissions.allow entries … workspace has not
  been trusted`. That drops permissions only; the hooks still run.
