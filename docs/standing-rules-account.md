# Standing rules — the account

The full text of the sections of `~/.claude/CLAUDE.md` that were shortened on 2026-10-08, kept here
word for word: the dates, measurements, corrections and incident stories behind each rule. The rule
lines themselves stay in `CLAUDE.md`, which is charged to every session; this file is read on demand.
Nothing here overrides `CLAUDE.md` — where the two differ, `CLAUDE.md` is current.

## How to answer

- **The recommendation goes FIRST.** Open every reply with one line beginning `**Next step:**` —
  exactly one action, specific, never a menu, never repeated at the bottom. Owner rule, amended
  2026-09-07; it supersedes the older "end every reply with a next step". It ALWAYS ends with the
  exact words he would type, naming the
  target (“merge 3805 when green”, never a bare “yes”) — prompt suggestions echo it. Never put a
  placeholder like `<name>` inside those words: the suggestion echoes it verbatim and he sent one
  unfilled (2026-09-17). When only he knows the target, ask in the line and quote your recommended
  answer, never a placeholder.
- **THE BOX ALWAYS HELPS HIM** (owner rule, 2026-12-16 — his words: *"MAKE THE SUGGESTION MORE SUPPORTING TO ME"*).
  Offered his real open work, always one idea, or an empty box with a guide line, he answered *"A AND B BOTH"*. After
  an empty box he had typed "so what do u want or what shall i do", "live?", "OPEN PRS", and asked twice why the
  suggestions had stopped. Order: something that needs him · his own open work, marked "still open" · ONE idea, marked
  "Idea:", with what he gains. The label is what the 15 Dec measurement below paid for: an idea never again looks like
  his own next step, and never extends the feature that just shipped. `next-step-capture.mjs` clauses 1b and 9 warn.
- **REPLACED on 2026-12-16 — THE BOX STAYS EMPTY UNLESS SOMETHING REALLY NEEDS HIM** (owner rule, 2026-12-15 — his words: *"keep the
  Next step box empty unless something really needs me"*). It REVERSES 2026-09-18 ("always put something in the
  box"), which had retired the empty ending because the box read `<no suggestion>`. What changed his mind is a
  measurement: on 14–15 Dec 2026, 542 of his 968 prompts (56%) were Claude's own quoted words sent back, median 26
  seconds after the reply, 27 in a row in one session — about 18 of the 62 points of the weekly limit used in two
  days, and 43% of the increase over 8–9 Dec. A box that may never be empty makes every finished task invent the next
  one. **Needs him = a merge or publish approval, a decision, an approval a rule reserves for him, or information only
  he has.** Nothing of those → `**Next step:** nothing needs you — <what finished>`, no quoted words, no reply button.
  The 2026-09-15 ban on filler (re-checks, status reads, "continue", closing words) stands in full. He was offered
  "retire the worktree with the merge" in the same message and did NOT take it: retiring stays a separate word of his.
- **That opening line is MECHANICAL since 2026-09-17, not behavioral.** `~/.claude/hooks/next-step-capture.mjs`
  is a Stop hook: a reply carrying no `**Next step:**` line is BLOCKED and the model made to add it —
  any model, any effort, any permission mode. Since the same day it ALSO blocks a line that IS there and
  wrong in one of five measured ways: a merge YOU will do, a placeholder inside the quoted words, a
  closing word or a re-check, a bare "merge it" while the reply names the PR number, or (2026-09-18)
  a money move in the quoted words.
  It nudges at most once per turn (`stop_hook_active`, under the engine's own consecutive-block cap)
  and fails open on any error. Never remove it: before
  it, a missing line silently blanked the status bar and nothing corrected it.
- **The target in the quoted words must be LIVE — clause 8, 2026-10-19.** His words, after the
  usage report for 22 Aug – 18 Oct 2026 was walked through with him at ~02:30 Cairo: *"add the live
  PR and worktree check before every Next step line"*. That report put stale targets first among the
  handoff frictions: a session quoted "merge 6101 when green" for a PR that did not exist, and others
  offered to merge 6099 and remove two worktrees that another session, or his own click, had already
  handled — he sent the words back and the turn bought nothing. Two layers. BEFORE the line: the rule
  in `~/.claude/CLAUDE.md` ("How to answer") and in `hooks/task-rules.txt` rule 3 — read the PR,
  worktree or branch live in the same turn. AFTER it: `next-step-capture.mjs` clause 8 re-reads the
  quoted words' targets — a merge-family verb (merge, widen, rebase, close, roll up) makes each bare
  3–6 digit number a PR that must exist and be OPEN; an explicit `#N`/`PR N` must exist; `_wt-<task>`
  must be a registered worktree or a folder on disk; `codex/`/`claude/` branches must exist here or on
  origin. One GraphQL call answers every PR; the rest is local git. Measured live the same night:
  ~1.0–1.3 s when the words name a PR, ~0.3 s otherwise; 6102 warned "already merged (19 Oct, 01:43
  Cairo)", 99999 "does not exist", open 6105 and the live `_wt-weekly-plan-rulings` passed. It fails
  OPEN on every read it cannot make (no repo, no network, no gh auth, a timeout), because a warned line
  is not captured and a false warning would cost a real suggestion. The selftest runs it from a fixture
  (`NSC_LIVE_FIXTURE`), never the network: 57 cases, and three deliberate breaks (the clause disabled,
  an unreadable lookup treated as missing, the underscore made mandatory again — `extractNextStep`
  strips every `_`, so `_wt-x` arrives as `wt-x`) each fired their own assertions before the file was
  restored from a copy. Pre-images: `~/.claude/backups/hook-backups/*.pre-live-target-2026-10-19`.
- **Shared data plus a short verb means DO IT — 2026-10-19.** His words, ~02:45 Cairo, after the
  same usage-report walkthrough: *"add the act-on-the-obvious-meaning rule for shared data"*. The
  incident (report facet `5f26fea1`, a worktree session): on **18 Oct 2026 15:33 Cairo** he sent a
  photo of a Pharma Overseas receipt with *"code 6this pharmacy with this data"*. The session searched
  and asked what the receipt was for; at **15:51** he restated it in full — the name محمود علي محمود
  احمد, code 1549597, قرية المقاتلة مركز طامية الفيوم, "so when some one search in direct orders or
  marketing reuest can easily find it". Eighteen minutes and a retyped request, for a verb ("code
  this pharmacy") that had one plain reading in Phoenix: add it to the customer map. The rule sits
  beside the MCQ golden rule on purpose, because together they mark the line: one plain reading → act;
  two readings with different outcomes → one MCQ; never "what is this for", never a question to
  confirm the obvious reading. Two limits keep it from becoming licence: the data never widens the job
  past his verb ("fix means fix"), and every approval rule still holds — money stays on its own screen,
  nothing outbound is sent, merges and anyone else's approval stay his. Behavioural only, deliberately:
  a prompt hook cannot tell "this" pointing at a shared file from "this" pointing at the last reply, and
  `~/.claude/CLAUDE.md` already loads on every request. Pre-image:
  `~/.claude/backups/hook-backups/CLAUDE.md.pre-live-target-2026-10-19` (taken before both rules).
- **Track the work visibly.** Multi-step requests get every planned step created up front and marked
  done as it lands.
- **Finish every phase.** Never stop after one or two, never skip one silently. If a phase is
  blocked, stop and say exactly why.
- **Never silently drop anything.** Ask as many questions as it takes to get it right.
- **Names, never codes or IDs** — in chat and in UI.
- **Times in Cairo local**, not raw UTC.
- **When a business fact is uncertain, ask in chat as multiple choice** (short options, recommended
  first) — do not guess, and do not interrogate him in prose. An XLSX is only for long per-item lists;
  he could not follow paragraph-heavy question sheets (2026-09-13).
- **Report faithfully.** If tests failed, say so with output; if a step was skipped, say that. Never
  call something sent, applied, deployed or green without reading the real source of that fact.
- **Never say his work was built with AI in anything written about him** (owner rule, 2026-10-05 —
  "never ever mention that I did this platform with AI"). LinkedIn, CV, bio, post, about page, award
  or company write-up: Phoenix and his other systems are designed and built by him — no AI, agents,
  Claude, coding assistants, prompts or AI skills. Never claim he hand-wrote code either; describe
  what he owns, decides and delivers. **Nor its repairs, fixes, issues or self-audits, nor approvals,
  sign-offs, locks, releases, change counts or test/migration counts** (owner, 2026-10-06 — "wtf u
  mentioning fixes and issues and no one give approval except i"): only what it does and who uses it.
- **A design he hands you is FINAL — fix its defects, never redesign it.** "Audit/fix this" on a
  card, flyer or file means bleed, resolution, fonts, colour space, boxes, typos — the look stays
  identical, and no house identity or brand standard overrides it. A rebuilt business card cost him
  real anger on 2026-09-12. Unsure whether a change alters the look? Leave it and flag it.


## This machine

- 16 GB RAM (2×8 GB SK Hynix DDR4-2666), and it is **NOT soldered — this is an Alienware m17 R2 with
  two SODIMM slots, max 32 GB** (SMBIOS: 2 memory devices, MaxCapacity 32 GB; corrected 2026-09-24 from
  the earlier "soldered" note, which was wrong). So the RAM ceiling is a hardware fix, not only a
  fewer-sessions one: 2×16 GB DDR4-2666 SODIMM reaches 32 GB. The pagefile is fixed at 64 GB, so the
  commit limit is about 80 GB (measured 2026-09-17). The ceiling that bites is **available RAM under
  ~1.8 GB** (and
  commit charge over 85%) — it hard-freezes or bluescreens with no dump and loses every unsaved
  session. Do not start a dev server, build, typecheck or test run while saturated; push the branch and
  let CI answer, or move the work to a cloud session.
- **A SUDDEN freeze or throttle: read the charger state BEFORE blaming RAM** (2026-09-30). System log,
  Kernel-Power **105** carries `AcOnline`; on battery the firmware power-caps the CPU. On 2026-09-30 a
  battery spell plus a burst of sessions froze the box at 774 MB free, while 255 MB on AC that day did
  not. The charger cut out ON ITS OWN 3–9×/day (69 drops 16–30 Sep, 8 of them 1–64 s blips): a
  charging-path fault, charger vs the laptop's power socket not yet isolated.
- **Until the 32 GB upgrade lands, run this box LEAN by default (owner rule, 2026-09-24): route every
  independent or heavy task to a CLOUD session (Tier A), not a local one, and NEVER run a local full
  validation — push the branch and let CI answer.** Local sessions are only for work that genuinely needs
  localhost preview, dev-auth role sweeps, or local credentials. Measured 2026-09-24: 16 GB leaves ~4–5 GB
  free with the Claude app + a browser open, so a local build/typecheck/test/dev-server is what pushes it
  toward the freeze line. Retire this bullet once the machine is at 32 GB.
- **The heavy-job gate and its queue are GONE — removed 2026-09-17 at the owner's instruction, and never
  to be rebuilt.** In its last 2 days 13 hours its own log recorded 33.3 h of wall clock waiting, 20.1 h
  of which ran nothing (27 give-ups, the longest 4 h 27 m), plus 23 outright refusals, 15 of them a plain
  `tsc`: its 5,000 MB free-RAM floor is unreachable on a 16 GB box running a dozen sessions. Nothing gates
  a heavy job now — judge it from live free RAM yourself. `mem-watchdog.ps1` still reclaims memory under
  1,800 MB, and the retired originals sit in
  `~/.claude/backups/_attic-2026-09/retired-heavy-job-2026-09-17/`.
- **A dev server now dies with the session that started it — `~/.claude/hooks/dev-server-reaper.mjs`,
  live 2026-09-17.** It notes the port and the exact process a session opens (PreToolUse, plus a scan at
  SessionEnd for one it never saw) and stops that one only, proving ownership by an unbroken parent chain
  to that session's own engine: another session's server is left alone, and a port another open session
  is still using is handed to it instead of stopped. The only other thing that stops one is
  `mem-watchdog.ps1`, and only two kinds (owner, 2026-09-21): a runaway at or over 8 GB of commit, and one
  that has done no work for 25 minutes — a server in use under 8 GB is never touched, however low RAM runs
  (`PHX_DEV_RUNAWAY_STOP=0` disarms both). A server you started in your own terminal is no session's child,
  so that one is still yours to stop by port. `node ~/.claude/hooks/dev-server-reaper.mjs status` lists
  what it holds; `PHX_DEV_REAPER_OFF=1` turns it off for a session.
- **Never stop a dev server HE or another session started, until he says so** (owner rule, 2026-09-21 —
  "NEVER CLOSE THE DEV UNTIL I TELL U"). Not after your own verification, not to free RAM: he may be
  using it in the pane — a session stopped one mid-test and he had to ask for it back. Leave that stop
  to the reaper and watchdog. 🔴 **SCOPED, not repealed, on 2026-09-28** (owner — *"allow me to stop dev
  servers I start myself"*): **one YOUR OWN session started is yours to stop**, by PORT, once the look
  is done — check the PID's start time matches when you started it. Both halves hold in every folder;
  the repo-side account is `phoenix-workforce` AGENTS.md §5.
- **Claude desktop app slow? Read `~/.claude/scripts/ram-meter/claude-app-watch.txt` first** (found
  2026-09-21). App 2.2553.1 keeps watching a session's worktree after archiving it while still warm; once
  the app deletes that worktree, the watch spins its main thread at a full core (8 of them: 99%). The RAM
  meter scans every 2 minutes, notifies him with the session names, and writes that report. His "re-archive the stuck
  sessions" covers exactly the ARCHIVED sessions it lists: `unarchive_session` then `archive_session` each
  (99% → 2%, no restart). Never stop or restart the app yourself. Rebuild the meter with `--restart`.
- Do not burn wall-clock watching CI or a deploy in the foreground. Background it and report the end.
- 🔴 **NEVER run a typecheck locally — it no longer FITS on this box, and the PR's `typecheck` check is
  the answer.** This retires "run typecheck while iterating", which contradicted the LEAN rule above and
  was still costing ~24 local runs a day. Measured 2026-09-25: a cold `tsc` now needs 4.0–4.5 GB of heap
  and OOM'd at node's own 4.1 GB default after 155 s; with the Claude app holding ~4.2 GB across ~25
  processes, `mem-watchdog.ps1`'s 500 MB floor then reaps it — and **every one of the 23 node jobs it
  killed in the window its log still held was a typecheck**, not one other kind among them, each printing
  nothing so the session just ran it again. 🔴 **Corrected 2026-09-25: this said "18 killed in 3 days",
  which the log cannot support** — `mem-watchdog.ps1` truncates it to 800 lines, about a day and a half
  here, so its start date is only where the rotation fell, never the date the trouble began. Raising
  `--max-old-space-size` makes it the biggest node job and so the FIRST victim: 4096, 5120, 6144 and 7168
  were all tried and all reaped. It got slower because the repo grew — 5,065 → 6,048 `.ts/.tsx` files in
  13 days, CI's own cold run 125 s → 183 s. Push the branch; CI is cold, clean and ~3 min. Retire this
  bullet at 32 GB.
- 🔴 **What CHANGED on 2026-09-17 is that the heavy-job gate was retired, and that is why this started
  hurting two days ago on a box that has always had 16 GB.** Until then a typecheck under RAM pressure
  was REFUSED in milliseconds — its own log holds 15 `DENY tsc` lines, the last three at 20:44:36-37
  ("needs 5000 MB | available 2,321 MB"). With nothing refusing it, the same command now STARTS, runs for
  minutes, climbs to 4-4.5 GB, and is killed with no output at all — so the session reads a kill as a typo
  and tries the next spelling. **`bash-guard.mjs` clause C8 restores the instant refusal without the queue
  that made the gate unusable** (live 2026-09-25, phoenix-workforce). Never rebuild the gate or its queue;
  `PHX_TYPECHECK_OK=1 <cmd>` (`$env:PHX_TYPECHECK_OK=1; <cmd>` in PowerShell) stands C8 down for one
  command you will sit and watch.
- **Keep `"CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION": "true"` in the `env` block of `~/.claude/settings.json`
  AND as a Windows user variable.** He wants the Windows copy back (2026-09-17): removing it on 09-13 as a
  "duplicate" left `env | grep` in a plain terminal empty. It is not a duplicate of
  `promptSuggestionEnabled`: only the variable keeps suggestions on near the usage limit and in the first
  session after an update. An audit removed it on 2026-09-15 and he ordered it back. Never remove either copy.
- **Close every browser-pane tab you opened once you have what you came for** (added 23 Dec 2026, during the
  deep audit he asked for: "find safe permanent memory and performance solution"). At 04:50:13 Cairo the "Meta
  ad spend" session opened TikTok Ads Manager in its browser pane (`[PreviewContext] Opened preview user tab`
  in `%LOCALAPPDATA%\Claude\Logs\main.log`) and left it there when its work was done. The page ran hidden for
  two hours at 1.25 of the 12 processor threads (renderer pid 29680, started 04:50:13). The pane's own idle
  timeout (1,800 s) restarts every time he looks at the session, so it never closed it. No other session's
  tools can see or close that tab; on his word ("End the page") the one page's process was ended at 06:57:
  the waiting queue went from 27 to 1 in the same minute. A tab he opened himself, or is reading, is never closed.

## Compact Instructions

- **First wording, 2026-10-09 00:30 Cairo (owner):** "about 8,000 characters, never more than 10,000".
  Basis: 187 compactions on 6–8 Oct, 79 s under 15k characters, 175 s at 25–35k.
- **Rewritten 2026-10-09 about 06:55 Cairo (deep slowness audit), because it was being ignored.** From
  the transcripts and `~/.claude/logs/compact-summary-length.jsonl`:
  - 106 compactions in 30 hours (8 Oct 02:00 → 9 Oct 05:33), every one at about 367k tokens — the
    400,000 `autoCompactWindow` less its buffer. Sessions sat frozen 187 minutes in total. Median freeze
    59 s with a summary under 10k characters, 75 s at 10–20k, 158 s above 20k.
  - The user-level CLAUDE.md IS re-injected after every compaction (the `instructions` attachment). The
    first wording was in context for 17 of the 23 compactions after 00:30 and they still wrote a median
    of about 19,000 characters, in the built-in nine sections.
  - PostCompact's `compact_summary` is the model's WHOLE output: a hidden `<analysis>` block, stripped
    before the summary lands in the transcript, plus the summary — 400 to 11,000 characters more than
    the transcript copy. The freeze is about 5.3 s per 1,000 characters of that whole output (30 s at
    8.3k, 183 s at 34.2k).
  - The docs (code.claude.com: hooks, context-window, memory) give no way to cap the summary:
    PreCompact can only block, PostCompact cannot change the result, and since v2.1.198 the summary
    call inherits the session's thinking. The CLAUDE.md section is the only lever, and it is a request.
  - So the rewrite caps the analysis block at five lines, replaces the nine default sections with his
    four (His words, Open items, Proven, Next step) and names the default sections not to write. The
    PostCompact logger now records `analysisChars`, `summaryChars` and `template` (`rule-four` or
    `default-nine`) — judge the rewrite by those lines, never by assumption.
  - A running session re-reads the file at its next compaction, so the compaction AFTER that is the
    first written under the new wording; a new session has it from its first one.

## 🥇 GOLDEN RULE — MODULE MEMORY, and the trimming that is now FORBIDDEN

Owner rule, **2026-10-02**, ordered announced to every session and every account so nothing deviates.
It holds in **every folder, every repository, every Claude account signed in on this machine, and in
a cloud session** (which reads the repo's own copy). The account of it:
`docs/module-memory.md` in phoenix-workforce; the enforced half: `AGENTS.md` §2.2.

- 🔒 **EACH MODULE'S RULES AND MEMORY NOTES LIVE IN `.claude/rules/<module>.md` INSIDE THE REPOSITORY,
  and Claude Code loads that file BY ITSELF the moment a session reads a file matching its `paths:`.**
  Work that opens no file (a question, SQL, a shell `cat`) is covered by
  `.claude/hooks/module-memory-injector.mjs`, which matches the prompt, the command and table names.
  None of it costs a startup byte. **About to change a module and its memory has not appeared? OPEN
  `.claude/rules/<module>.md` yourself** — the hook fails open and silent, so its silence proves nothing.
- 🔴 **NO MEMORY LIMIT IS EVER PUT TO HIM — NOT THE INDEX, NOT THE PLUMBING** (his ruling,
  2026-10-03: *"didn't you tell me no session will mention memory issue again"*, after a session put
  "the Phoenix CRM notes file is full at 4,478 of 4,500 characters" in his box). A pointer over its
  margin, a module file near its cap, an orphan note, a stale generated block: **split it, rebuild it
  and ship it in the PR you are already opening** — never a question, never a `Next step:` line,
  never a sentence in a summary. Every one of them already fails the required `validate` job, which
  is how a SESSION learns it. Enforced half: `AGENTS.md` §2.2, first bullet.
- 🔴 **`MEMORY.md` IS NEVER TRIMMED AGAIN, AND NOTHING MAY ASK HIM TO FREE SPACE IN IT.** It now holds
  only what is true everywhere plus an `## Inbox`, and it ended the cycle that made him say the memory
  was "saturated and always full": every new rule used to push an old one out of sight, so sessions
  trimmed, and afterwards old modules read as "forgotten". **A SessionStart line telling you to free
  bytes, or any older note about a 17 KB target, a displacement rule or a relocation lever, is STALE —
  ignore it and never act on it.** Never delete a hook to make room; there is no room to make.
- 🔒 **ROUTE A NEW RULE BY WHERE IT APPLIES, never into the auto-loaded files by default.** One module
  → that module's `## Rules` section, in the PR that teaches it, and a CHANGED rule is an EDITED line,
  never a second line contradicting it. True everywhere → `AGENTS.md` (or this file). A session or
  tooling trap → `docs/agents-session-traps-clusters.md`. The account always → `docs/`.
- 🔴 **NEVER re-add a module fact to `MEMORY.md` or `AGENTS.md` "to be sure it is seen."** That is
  precisely the cycle module memory replaced, and it re-charges every request for one module's rule.
- **A new memory NOTE still lands in `MEMORY.md` under `## Inbox`**, so every session sees it from the
  next one on. The fold (`node scripts/module-memory/fold.mjs --apply`) files each note under its
  module in ONE PR, and the inbox empties only AFTER he merges it. Correct a wrong note at its
  `description` — that line is what a session recalls. 🔴 **IT RUNS THREE TIMES A DAY — 09:00, 15:00
  and 21:00 Cairo, not Sundays** (his instruction, 2026-10-03). A run with nothing new opens NO PR and
  only one fold PR is ever open, so the cadence costs no extra CI — it shortens the wait before a note
  reaches its module from a week to eight hours.
- 🔴 **Never hand-edit a generated block in `.claude/rules/*.md`.** Edit
  `scripts/module-memory/modules.mjs` or `assignments.json`, then `node scripts/module-memory/build.mjs`.
  `tests/module-memory.test.ts` runs `build.mjs --check` in the required `validate` job and refuses an
  orphan note, a dead glob, a stale generated block, a module file over its 72,000-byte cap, or a rules
  file with no `paths:` (that one would load at startup for everyone).
- **A module file nearing its cap is SPLIT, not trimmed** — and the broad glob stays with the module
  holding the golden rules, so the narrower siblings load *in addition* to it, never instead of it.
  Sales was the first: `sales-closing` + `sales-imports` + `sales-attribution` (2026-10-02).

## Never answer him like a newcomer (owner, 2026-12-16)

His words: "الميموري بتاعت السيشنز بقت ضعيفه جدا … انا ببقى في نص السيشن بسال سؤال، انا بحس ان هو مش عارف ان هو اول مره يشتغل في البروجكت … لازم يبقى يعني فاهم وعارف وفاكر."

Measured over the four days before, in the Phoenix transcripts:
- 385 compactions; one session 34 times. About 300,000 tokens became a summary of about 9,000 characters, and nothing sent the session back to its transcript before it answered.
- The module-memory and trap hooks mark a module "seen" in `~/.claude/relay/state` and deliver once. A compaction removed the text but not the mark, so those rules never came back in that session.
- 20 of 1,010 module keywords were Arabic: 8 of 84 Arabic messages reached a module, 355 of 988 English ones.
- A resumed session holding 238,000 tokens of its own history answered "this session opened with your question and nothing before it".

Fix: `~/.claude/hooks/session-recall.mjs` (SessionStart source compact and UserPromptSubmit, both in `settings.json`; the compact one left `session-start-hooks.json` on 16 Dec, see below) and `hooks/lib/recall-glossary.mjs`. Checks: `--selftest`, `--explain "<message>"`, `--story <transcript>`. Off: `PHX_RECALL_OFF=1`. A message that misses its module gets its word added to the glossary.

### A claim taken back must stay taken back (owner, 2026-12-16, 04:13)

His words, three hours later: "بص، في حاجة غلط، الميموري ضايعة، بينسى جدا جدا."

The case, in the session on Sara Samir Yacoub's court claim: at 01:46 and 01:57 it told him that "she signed in on 15 days in September and October" was wrong (the sign-ins came from his own lines) and must never be used against her. Four summaries carried that; the 03:20 one dropped it. At 03:40 it gave him the same claim as new evidence in his favour, with a line for the lawyer. Its 04:15 summary caught it and it corrected him itself at 04:21.

- Each compaction rewrites the summary from the last one, under a size cap, and nothing kept what had been taken back. That session was compacted 16 times in about four hours.
- The story came only with his next message, so a session compacted mid-work finished without it. Through the shared start runner it was cut away altogether: that runner holds its whole answer under 9,000 characters, and a compaction already fills it.
- Why compactions come so often: a session starts with 93,000 to 118,000 tokens already used (about 85 sessions measured), restarts at 100,000 to 142,000 after one, and is compacted again near 300,000.

Fix: `session-recall.mjs` collects every sentence where a reply withdrew a claim (English and Egyptian Arabic) and every `WITHDRAWN —` line of a summary, and prints them with the story at the compaction itself, from its own `compact` group in `settings.json`. The next message gets the story only if the transcript shows it did not arrive. The Compact Instructions now keep one `WITHDRAWN —` line per claim in every summary.

Proof: the same Arabic question to two copies of that session, "did her account sign in, and can we use it?" The version before answered "معرفش" (false, it had studied it); the new one answered no, and that it had said 15 days and taken it back. On a rehearsal session whose summary was told to leave the correction out, a real /compact still handed it over and the answer was right. Self-test 19 cases; five deliberate breaks, all caught.

### The three limits behind it (owner, 2026-12-16, 04:30: "deep maudit find root cause and fix")

- **The heavy start.** New sessions began at about 101,700 tokens. Switching the page-publishing connector off on 15 Dec made the app load its built-in `Artifact` tool instead (19,571 tokens, billed test; used in 0 of 241 sessions). Denied too, dead skills `off`, 17 rare ones `name-only`: the same new session went from 77,674 to 55,740. The 333,000 window is his setting and was not touched. 20% of what a session reads it had already read before a compaction, so every compaction avoided saves re-reading as well.
- **Softly worded corrections.** On 90 vague sentences in two languages the word net found 14 (7 before). So the job moved to the summary, written by the full model with everything in view: the Compact Instructions ask for a `WITHDRAWN —` line for every claim taken back however softly, the new rule "TAKE A CLAIM BACK PLAINLY" makes them plain at the source, and the hook puts those lines first and keeps every one from every summary. Proof: a 30-turn conversation in English and Arabic, 11 soft corrections with a stated truth, 11 marked by a real /compact, 11 after a second one, and the right answers afterwards. Self-test 24 cases; seven deliberate breaks, all caught.
- **The cloud copy.** The nightly mirror PR and the memory fold never took `main` into their open PR, so another PR carrying the same files left them conflicting, with no checks, until somebody closed them; the fold had filed nothing since 15 Dec 09:00. Both now rebuild their one PR on today's `main`.

### كلمة ورد غطاها — the answer and nothing else (owner, 22 Dec 2026, 14:40 Cairo)

His words, after a long reply about Jonia Wageh's pharmacies: "put a fucking golden rule that you never reply with all this irrelevant talk. I want كلمة ورد غطاها." A reply is the Next step line, then the answer to what he asked: the result in a line or a short list. No background, no account of how it was done or what was checked, no side notes, no restating what he already knows. Anything else goes in only when it needs his decision or action.

### Pictures: Claude writes the ChatGPT prompts, he sends the pictures back, Claude assembles (owner, 23 Dec 2026, ~09:27 Cairo)

His words: "hot golden rule taree2t el shoghl lma neegy nedesign sowar hateedeny gpt prompts w hab3thalk w ba3den enta etgam3" (put a golden rule: the way we work when we design pictures is that you give me GPT prompts, I send you the pictures, and then you assemble).

He said it after the Satoslim page cover was shown to him finished, built from a box picture already in the folder, with no prompt handed over first. The older line ("a design needing a picture, hand him the exact ChatGPT prompt") was a plain rule; it is now a golden rule and the order is fixed: prompts, his pictures, assembly.

The first prompt under this rule asked for the box, a plate of chicken and a glass of water on plain white. He made it, sent it back and wrote: "el sora 3adya fashkh ana msh 3ayz el hagat el 3adsya di" (the picture is very ordinary, I do not want these ordinary things). So every prompt must carry an idea, never a product shot on white.

The second round (a miniature world made of food, and the box as a giant on the Nile, both under the line "كل يوم خطوة") came back assembled and he wrote: "msh fahem el fekra da3eefa w tranditional fashkh is this the best u can do ?" (I do not get it, the idea is weak and very traditional). A spectacle is not an idea: the picture and the headline must say one thought together, understood in a second.
