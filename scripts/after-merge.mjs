#!/usr/bin/env node
// After a merge, the ship skill's two waits as ONE background command, so one notification answers both:
//
//   node scripts/after-merge.mjs <pr> [--window <minutes>]     (run_in_background: true)
//
// It runs `.claude/skills/ship/verify-shipped.mjs <pr> --wait`, and once that says SHIPPED (0, or 6 with
// main red) it runs `scripts/post-deploy-errors.mjs <pr> --wait`. Both print their own readings; the
// last line is the verdict, and the exit code carries it (scripts/lib/after-merge-verdict.mjs). Sessions
// started those two by hand in 138 of 224 sessions, 4-19 Dec 2026 (1,331 calls, healthz reads included).
// Account: docs/repeat-audit-2026-12-19.md, "The next five".
import { spawnSync } from "node:child_process";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { afterMergeVerdict } from "./lib/after-merge-verdict.mjs";

refuseUnknownFlags({ name: "after-merge", entry: import.meta.url, known: ["--window"] });

const args = process.argv.slice(2);
const pr = args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--window");
if (!pr) {
  console.error("usage: node scripts/after-merge.mjs <pr number> [--window <minutes>]   (run it with run_in_background)");
  process.exit(2);
}
const at = args.indexOf("--window");
const window = at >= 0 ? args[at + 1] : undefined;
if (at >= 0 && !/^\d+$/.test(window ?? "")) {
  console.error("after-merge: --window needs a number of minutes, e.g. --window 20");
  process.exit(2);
}

const run = (script, extra) => {
  console.log(`\n── node ${script} ${[pr, ...extra].join(" ")}`);
  const r = spawnSync(process.execPath, [script, pr, ...extra], { stdio: "inherit", windowsHide: true });
  return r.status ?? 5;
};

const shipped = run(".claude/skills/ship/verify-shipped.mjs", ["--wait"]);
let errors = null;
if (shipped === 0 || shipped === 6) errors = run("scripts/post-deploy-errors.mjs", ["--wait", ...(window ? ["--window", window] : [])]);
const verdict = afterMergeVerdict(shipped, errors);
console.log(`\nAFTER-MERGE #${pr}: ${verdict.text} (exit ${verdict.code})`);
process.exit(verdict.code);
