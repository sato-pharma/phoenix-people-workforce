// UserPromptSubmit + SessionStart(compact) hook, CLOUD SESSIONS ONLY: give a compacted session its own
// story back, and name the memory notes and module rules the owner's message is about.
//
// WHY (owner, 16 Dec 2026: asked mid-session, Claude answers as if it had never worked on the project).
// The laptop got `~/.claude/hooks/session-recall.mjs` that night. A cloud session is a clone with no
// `~/.claude`, so it kept the fault. He asked for it fixed there too.
//
// ONE ENGINE, NO SECOND COPY TO KEEP IN STEP. This file holds no logic: it runs the laptop's own hook as
// `scripts/sync-cloud-context.mjs` mirrors it into `.claude/cloud-context/laptop-hooks/`, against the
// memory mirror beside it. Change the engine on the laptop; the mirror refresh carries it here.
//
// ON THE LAPTOP IT DOES NOTHING: the laptop's own copy already ran, and a second answer would be the
// same text twice. `CLAUDE_CODE_REMOTE` is "true" only in a cloud session.
//
// FAILS OPEN AND SILENT: it only ever adds context, never blocks, exits 0 on every error path.
process.on("uncaughtException", () => process.exit(0));

try {
  if (process.env.CLAUDE_CODE_REMOTE === 'true') {
    // Awaited: the engine reads its own argv and stdin, and its work is finished when it has loaded.
    await import('../cloud-context/laptop-hooks/session-recall.mjs');
  }
} catch {
  process.exit(0);
}
