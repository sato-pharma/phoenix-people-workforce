---
name: claude-memory-import-sync-runs-hourly
description: An hourly windowless task sends new Phoenix owner rulings to his Telegram as claude.ai memory import blocks; the paste stays his
metadata:
  node_type: memory
  type: project
  originSessionId: a975d05e-eacb-42d4-9962-e9e27c1dea08
  modified: 2026-12-18T10:36:40.310Z
---

On 18 Dec 2026 he imported 13 blocks of his rules and rulings into claude.ai memory, built from origin/main 78c7f6765e (1,197 rulings). Then he asked to "automate importing them" and answered "hourly".

The task "Claude Memory Import Sync - Hourly" runs `conhost --headless node ~/.claude/memory-sync/memory-import-sync.mjs` every hour. It runs git fetch and git archive on origin/main, so the primary's working tree is never touched. It extracts owner rulings with `extract-rulings.mjs`, compares them with `seen.txt` (baselined at 78c7f6765e), and drops engineering and AI-tool rulings, HR IDs and colleague names in quotes. Design rulings (the "Platform — design tokens, the form kit and the square-edge look" module) DO go — his word, 18 Dec 2026 ("let the hourly sync send design rulings too"); the other Platform modules stay out. A code-heavy ruling gets a plain-words version in `~/.claude/memory-sync/plain-words.json` (exact stored line → entry text); the six older design rulings were unmarked from `seen.txt` on 18 Dec so the 13:07 run sends them. It packs what is new into blocks of 3,800 characters or less, one Telegram message each, and sends them to his own chat. Nothing is sent when nothing is new. Logs go to `sync.log`, and every block handed over is saved in `pending/`.

**Why:** claude.ai has no import API, and an unattended job should not submit a form on his account every hour, so he pastes each block into Settings → Memory → Import himself.

**How to apply:** check `sync.log` before saying the sync works or failed. `--dry-run` shows what would go out, and `--check-telegram` checks the chat and bot token without sending. Never re-baseline, or the rulings he has not received yet are lost. Related: [[every-automated-email-also-mirrors-to-the-admin-telegram]].
