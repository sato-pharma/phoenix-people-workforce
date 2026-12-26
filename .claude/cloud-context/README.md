# Cloud context mirror — generated, do not hand-edit

A **cloud** session is an isolated git clone of this repo and never sees the laptop's
`~/.claude/`. This directory carries the owner's global standing rules to it.

**A cloud session, before its first substantive answer, should read**
`global-standing-rules.md` (the machine/RAM sections are laptop-only; ignore them in cloud).

**The memory notes are NOT here, on purpose.** This repository is public and they name employees,
hospitals and sales amounts, so the owner took them out on 24 December 2026. A cloud session goes by
AGENTS.md and `.claude/rules/`; when a rule names a note, say you cannot open it. Never copy one here.

**Local sessions ignore this mirror** — they have the live originals under `~/.claude/`.

## What is here (generated 26 Dec 2026, 03:09 Cairo)
- Global standing rules: 13.6 KB
- Pinned laptop hooks: **9** in `laptop-hooks/` (274.1 KB) — scratchpad-guard.mjs, next-step-capture.mjs, risky-allow-guard.mjs, memory-guard.mjs, dev-server-reaper.mjs, weekly-review-readonly.mjs, spawn-probe.mjs, session-recall.mjs, lib/recall-glossary.mjs

`laptop-hooks/` is **not for a cloud session to read.** One of them runs there by itself:
`session-recall.mjs`, started by `.claude/hooks/session-recall-cloud.mjs`, which gives a compacted
session its own story back. The others guard every folder on the laptop, so they cannot live in one
repository — which also meant nothing could go red when one weakened. `tests/delete-guard-stand-down.test.ts` imports the pinned copy and pins its decision
table in the required `validate` job. The copy is only worth its freshness, so the live hook also
runs its own `selftest` hourly on the laptop, where the real file is.

## Refreshing
Run from a **local** checkout (it needs `~/.claude/`):

    node scripts/sync-cloud-context.mjs

then commit the change through the normal PR flow. Cloud sees the mirror as of the last commit
on the branch it clones (usually `main`), so it is only as fresh as its last merged refresh.
Source: `~/.claude/CLAUDE.md` and `~/.claude/hooks/`.
