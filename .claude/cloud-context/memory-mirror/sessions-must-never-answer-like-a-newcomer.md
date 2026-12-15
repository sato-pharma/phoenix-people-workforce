---
name: sessions-must-never-answer-like-a-newcomer
description: "Owner 16 Dec 2026 - a session asked something mid-way must answer as the one who did the work; the session-recall hook gives the story back after a compaction and finds rules and notes from Arabic messages"
metadata:
  type: feedback
---

He asks in the middle of a session and it answered as if it had never worked on the project. Answer from the session's own work; what is not in view is in the transcript, the notes or the module's rules, and is searched before saying "I don't know".

**Why:** a compaction cut the history to about 9,000 characters, the once-per-session rule hooks never re-delivered after it, and only 20 of 1,010 module keywords were Arabic (8 of 84 Arabic messages matched).

**How to apply:** `~/.claude/hooks/session-recall.mjs` does it. An Arabic message that finds nothing: `node ~/.claude/hooks/session-recall.mjs --explain "<message>"`, then add the word to `hooks/lib/recall-glossary.mjs`. A new once-per-session hook must keep its mark as `seen` in `~/.claude/relay/state/*<session id>*.json`, or a compaction silences it for good. A cloud session runs the mirrored copy through `.claude/hooks/session-recall-cloud.mjs` (from the PR of 16 Dec 2026), so the engine is changed on the laptop only. An off-subject rule is fixed in `rankNotes`, measured on his real messages: two shared words used to be enough, and 310 of 431 lines shown were off the subject (now 29). See [[egyptian-labour-law-lives-in-one-folder-and-a-skill]] for another place knowledge lives.
