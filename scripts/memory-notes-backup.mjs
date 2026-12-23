#!/usr/bin/env node
// The nightly private backup of Claude's Phoenix memory notes (owner, 24 Dec 2026: "Take the notes out" of the public
// repository, then "Private repository" as their home).
//
//   node ~/.claude/scripts/memory-notes-backup.mjs            back up now
//   node ~/.claude/scripts/memory-notes-backup.mjs --dry-run  say what would go, push nothing
//
// The notes name employees, hospitals and sales amounts, so they live in no public place. They go to ONE branch of the
// PRIVATE repository sato-pharma/phoenix-engineering-hub. Never merge that branch and never open a pull request from it.
//
// 🔴 THE TARGET IS ASKED WHETHER IT IS PRIVATE BEFORE EVERY PUSH, and anything but a plain "PRIVATE" refuses: a
// repository can be made public in one click, and this job runs with nobody watching.
//
// The git folder is kept OUTSIDE the memory folder (GIT_DIR below), so nothing is ever written beside the notes.
// Restore: git clone --branch laptop/memory-notes --single-branch https://github.com/sato-pharma/phoenix-engineering-hub.git
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const REPO = "sato-pharma/phoenix-engineering-hub";
const BRANCH = "laptop/memory-notes";
const NOTES = join(homedir(), ".claude", "projects", "F--Phoenix-Workforce-phoenix-workforce", "memory");
const GIT_DIR = join(homedir(), ".claude", "backups", "memory-notes.git");
const LOG = join(homedir(), ".claude", "scripts", "memory-notes-backup.log");
const dry = process.argv.includes("--dry-run");

const cairo = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(new Date());
function say(line) {
  console.log(line);
  try { appendFileSync(LOG, `${cairo()} Cairo | ${line}\n`); } catch { /* the log is a convenience */ }
}
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true, timeout: 180_000, ...options }).trim();
const git = (...args) => run("git", ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.longpaths=true", `--git-dir=${GIT_DIR}`, `--work-tree=${NOTES}`, ...args], { cwd: NOTES });

try {
  const files = readdirSync(NOTES).filter((name) => name.toLowerCase().endsWith(".md"));
  // A folder that suddenly holds almost nothing is a fault on the laptop, never a reason to overwrite the backup.
  if (files.length < 1000) throw new Error(`only ${files.length} notes on the laptop; the backup is left as it is`);

  const visibility = run("gh", ["repo", "view", REPO, "--json", "visibility", "--jq", ".visibility"]);
  if (visibility !== "PRIVATE") throw new Error(`REFUSED: ${REPO} answers "${visibility}", not PRIVATE; nothing is pushed`);

  if (!existsSync(GIT_DIR)) {
    mkdirSync(GIT_DIR, { recursive: true });
    git("init", "-q", "-b", "memory-notes");
    git("remote", "add", "origin", `https://github.com/${REPO}.git`);
  }
  git("add", "-A", "--", ":(glob)*.md");
  const changed = git("diff", "--cached", "--name-only").split("\n").filter(Boolean).length;
  if (dry) { say(`dry run: ${files.length} notes, ${changed} changed since the last backup, target ${REPO} is private`); process.exit(0); }
  if (changed) git("commit", "-q", "-m", `Memory notes, ${cairo()} Cairo (${changed} changed)`);
  git("push", "-q", "origin", `HEAD:refs/heads/${BRANCH}`);
  const there = run("git", ["ls-remote", `https://github.com/${REPO}.git`, `refs/heads/${BRANCH}`]).split(/\s/)[0];
  const here = git("rev-parse", "HEAD");
  if (there !== here) throw new Error(`the push did not land: GitHub holds ${there || "nothing"}, the laptop ${here}`);
  say(`OK: ${files.length} notes backed up privately, ${changed} changed, ${here.slice(0, 9)}`);
} catch (error) {
  say(`FAILED: ${String(error.stderr || error.message).trim().split("\n").slice(0, 3).join(" ")}`);
  process.exitCode = 1;
}
