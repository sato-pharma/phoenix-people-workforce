// Stop hook: hands the session's transcript to ~/.claude/scripts/speak-arabic-reply.py, detached, and returns at
// once. The script speaks the reply only when the session armed ~/.claude/speak/next-<session id> (owner, 20 Nov 2026: never automatic).
// Never blocks and never prints a decision. Off switch: the file ~/.claude/speak/off.
//
// 14 Dec 2026 (audit item 1): the armed flag is checked HERE, before anything starts. Until then every reply in
// every session started PowerShell → WMI → pythonw (~0.6 s idle, 0.82 s typical, 4.7 s worst) only for the
// script to find no flag and exit. The script still checks the flag itself, so nothing about WHEN it speaks changed.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { launchSpeak, PYTHONW, SCRIPT } from "./lib-speak-launch.mjs";

const SPEAK = join(homedir(), ".claude", "speak");

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  try {
    if (existsSync(join(SPEAK, "off"))) return;
    const { transcript_path: transcript } = JSON.parse(input || "{}");
    if (!transcript) return;
    // The same flag speak-on-request.mjs writes and speak-arabic-reply.py consumes: next-<transcript name>.
    if (!existsSync(join(SPEAK, `next-${basename(String(transcript), ".jsonl")}`))) return;
    if (!existsSync(PYTHONW) || !existsSync(SCRIPT)) return;
    launchSpeak([transcript]);
  } catch {
    // a voice problem never reaches a session
  }
});
