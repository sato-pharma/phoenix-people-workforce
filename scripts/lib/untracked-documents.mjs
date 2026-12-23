// The documents in a worktree that no commit holds: what must never go with the folder. Read by
// `new-session.mjs --remove` (it refuses) and by repo-doctor's RETIRABLE list (it prints no removal line).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Never delete a spreadsheet, a PDF or a document, even a stray untracked one in a
// folder being cleaned up: the standing rule names HTML, PDF, XLSX/XLSM/XLS, DOCX/DOC
// and SVG (owner, 2026-09-14), and until 23 Dec 2026 this looked for the first four
// only — a gitignored report.html went with the folder. Junctions are stepped over,
// never walked into — following one would scan the primary's whole node_modules.
function findDocuments(dir) {
  const hits = [];
  const walk = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".next") continue;
        walk(full);
      } else if (/\.(xlsx|xlsm|xls|pdf|html?|docx?|svg)$/i.test(entry.name)) {
        hits.push(full);
      }
    }
  };
  walk(dir);
  return hits;
}

/**
 * Tracked = an identical copy is already in the repo; untracked = this is the only copy there
 * is. ONE listing, not one git process per file: the repo tracks hundreds of svg and html files.
 * An index that cannot be read leaves the set empty, so every hit counts as a stray.
 *
 * @param {string} dir a worktree's folder
 * @returns {string[]} absolute paths
 */
export function untrackedDocuments(dir) {
  let tracked = new Set();
  try {
    tracked = new Set(
      execFileSync("git", ["ls-files", "-z"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 })
        .split("\0")
        .filter(Boolean),
    );
  } catch {
    /* every hit below is then a stray */
  }
  return findDocuments(dir).filter((f) => !tracked.has(path.relative(dir, f).split(path.sep).join("/")));
}
