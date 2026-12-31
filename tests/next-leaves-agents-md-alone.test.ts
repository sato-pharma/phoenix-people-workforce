import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { stripComments } from "./support/comment-strip.ts";

/**
 * `next dev` writes paragraphs of its own into AGENTS.md, the rules file every session here obeys. 16.5 brought a second
 * one, on by default, so the first page server started after the upgrade of 31 Dec 2026 told every session to follow
 * Next's upgrade reminders. Each kind has a switch, and all of them stay off.
 */
const SWITCHES: Record<string, RegExp> = {
  // On by default since 16.0.
  writeAgentFiles: /^ {2}agentRules: false,$/m,
  // On by default since 16.5, inside `experimental`.
  writeAgentUpgradeFiles: /^ {2}experimental: \{\s*agentUpgrade: false,$/m,
};
/** Off by default: it must never be switched on. */
const OPT_IN = { writeAgentFeedbackFiles: /agentFeedback/ };

export function runNextLeavesAgentsMdAloneTests() {
  const config = stripComments(readFileSync("next.config.ts", "utf8").replace(/\r\n/g, "\n"));
  for (const [writer, off] of Object.entries(SWITCHES)) assert.match(config, off, `next.config.ts no longer switches off Next's ${writer}`);
  assert.doesNotMatch(config, OPT_IN.writeAgentFeedbackFiles, "Next's feedback paragraph is switched on");

  // A later version with another kind of paragraph goes red in its own upgrade, before it reaches the file.
  const generator = createRequire(import.meta.url)("next/dist/server/lib/generate-agent-files.js") as Record<string, unknown>;
  const writers = Object.keys(generator).filter((name) => name.startsWith("write")).sort();
  assert.deepEqual(writers, [...Object.keys(SWITCHES), ...Object.keys(OPT_IN)].sort(), "the installed Next writes a paragraph nobody has switched off");

  assert.doesNotMatch(readFileSync("AGENTS.md", "utf8"), /BEGIN:nextjs-/, "a paragraph Next wrote was committed to AGENTS.md");
}
