#!/usr/bin/env node
// Where am I? One command for the bearings every session took in four or five git calls — `git status`,
// `git branch --show-current`, `git log -1`, `git worktree list`, `git fetch` (3,159 + 1,005 calls in
// 4-19 Dec 2026; account: docs/repeat-audit-2026-12-19.md, "The next five").
//
//   node scripts/orient.mjs              fetches origin/main first (20 s at most), then reads
//   node scripts/orient.mjs --no-fetch   reads what the last fetch left
//
// It prints this folder and whether it is the primary or a worktree, the branch and last commit (Cairo
// time), the status, how far HEAD is behind and ahead of origin/main, the upstream, and every worktree
// with its branch. It changes nothing but the fetch's remote-tracking ref, and a failed fetch is said
// out loud: the figures are then as of the last one.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "orient", entry: import.meta.url, known: ["--no-fetch"] });

const cairo = (iso) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });

/** git's answer (trailing whitespace only trimmed: a status line starts with a space), or `{ error }` with its first line. */
function git(args, timeout = 10000) {
  try {
    return execFileSync("git", args, { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trimEnd();
  } catch (e) {
    const first = String(e?.stderr || e?.message || "failed").trim().split("\n")[0];
    return { error: first || "failed" };
  }
}
const ok = (v) => typeof v === "string";

const top = git(["rev-parse", "--show-toplevel"]);
if (!ok(top)) {
  console.error(`orient: not inside a git checkout (${top.error})`);
  process.exit(2);
}
const lines = [];
const row = (label, text) => lines.push(`${label.padEnd(10)}${text}`);

const gitDir = git(["rev-parse", "--absolute-git-dir"]);
const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
const isWorktree = ok(gitDir) && ok(common) && path.resolve(gitDir) !== path.resolve(common);
row("folder", `${top}${isWorktree ? `  (a worktree of ${path.dirname(path.resolve(common)).replace(/\\/g, "/")})` : "  (the primary checkout)"}`);

const branch = git(["branch", "--show-current"]);
const last = git(["log", "-1", "--format=%h%x09%cI%x09%s"]);
if (ok(last)) {
  const [sha, when, subject] = last.split("\t");
  row("branch", `${ok(branch) && branch ? branch : "(detached HEAD)"} @ ${sha}  ${cairo(when)} Cairo  ${subject}`);
} else {
  row("branch", `${ok(branch) && branch ? branch : "(detached HEAD)"} (no commit: ${last.error})`);
}

const status = git(["status", "--porcelain=v1", "--untracked-files=normal"]);
if (ok(status)) {
  const changed = status ? status.split("\n") : [];
  row("status", changed.length ? `${changed.length} changed` : "clean");
  for (const line of changed.slice(0, 15)) lines.push(`          ${line}`);
  if (changed.length > 15) lines.push(`          and ${changed.length - 15} more (git status --short)`);
} else {
  row("status", `unreadable: ${status.error}`);
}

let fetchNote = "not fetched (--no-fetch)";
if (!process.argv.includes("--no-fetch")) {
  const fetched = git(["fetch", "-q", "origin", "main"], 20000);
  fetchNote = ok(fetched)
    ? `fetched ${cairo(new Date().toISOString())} Cairo`
    : `FETCH FAILED (${fetched.error}), so these figures are as of the last fetch`;
}
const counts = git(["rev-list", "--left-right", "--count", "origin/main...HEAD"]);
if (ok(counts)) {
  const [behind, ahead] = counts.split(/\s+/).map(Number);
  row("main", `${behind === 0 ? "up to date with" : `${behind} behind`} origin/main, ${ahead} ahead  (${fetchNote})`);
} else {
  row("main", `cannot compare with origin/main (${counts.error})  (${fetchNote})`);
}

const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]);
if (ok(upstream)) {
  const ud = git(["rev-list", "--left-right", "--count", `${upstream}...HEAD`]);
  if (ok(ud)) {
    const [behind, ahead] = ud.split(/\s+/).map(Number);
    const state = behind === 0 && ahead === 0 ? "in step" : `${ahead} not pushed, ${behind} not pulled`;
    row("upstream", `${upstream}: ${state}`);
  } else {
    row("upstream", `${upstream} (${ud.error})`);
  }
} else {
  row("upstream", "none (this branch has never been pushed with -u)");
}

const list = git(["worktree", "list", "--porcelain"]);
if (ok(list)) {
  const trees = list.split(/\n\n+/).map((block) => {
    const at = block.match(/^worktree (.+)$/m)?.[1] ?? "?";
    const br = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? (/^detached$/m.test(block) ? "(detached)" : "(bare)");
    return { at: at.replace(/\\/g, "/"), br };
  });
  row("worktrees", String(trees.length));
  const here = path.resolve(top).toLowerCase();
  for (const t of trees) lines.push(`          ${path.resolve(t.at).toLowerCase() === here ? "> " : "  "}${t.at}  ${t.br}`);
} else {
  row("worktrees", `unreadable: ${list.error}`);
}

console.log(lines.join("\n"));
