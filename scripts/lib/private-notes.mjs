// private-notes.mjs — the memory notes are PRIVATE, and this repository is PUBLIC.
//
// Owner, 24 Dec 2026: "Take the notes out". Until that day `.claude/cloud-context/memory-mirror/` held a copy of
// every memory note so a cloud session could read them, and bash-guard C20 REFUSED a push that touched `.claude/`
// without a fresh copy. The notes name employees, hospitals and sales amounts, and anyone could read them.
//
// They live in two places now: the laptop's own memory folder, and a nightly backup in a private repository
// (`~/.claude/scripts/memory-notes-backup.mjs`). This file is the one definition of "a push carrying a note", asked
// by bash-guard C20 before a push and by scripts/check-cloud-mirror.mjs after a commit.
import { execFileSync } from "node:child_process";

/** Where the public copy used to stand. Git-ignored, and refused by tests/private-notes.test.ts if it ever returns. */
export const PUBLIC_NOTES_DIR = ".claude/cloud-context/memory-mirror";

/**
 * The notes added or changed by commits GitHub does not hold yet.
 *
 * 🔴 IT READS THE COMMITS, NOT THE FINAL TREE. A note committed and then deleted in the next commit still reaches
 * GitHub inside the first one, so `git diff origin/main...HEAD` would call that push clean. A branch cut before the
 * notes came out still has the old copy in its tree, unchanged; those bytes are already on GitHub and are not counted.
 *
 * @param {string} root a checkout; anything git cannot answer for reads as "none", as every reading in the guard does.
 * @returns {string[]} repo-relative paths, sorted
 */
export function notesInUnpushedCommits(root) {
  try {
    const out = execFileSync(
      "git",
      ["-C", root, "log", "HEAD", "--not", "--remotes=origin", "--diff-filter=ACMR", "--name-only", "--format=", "--", PUBLIC_NOTES_DIR],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20_000, maxBuffer: 1 << 26 },
    );
    return [...new Set(out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))].sort();
  } catch {
    return [];
  }
}

/**
 * The standing rules as this public repository may hold them: whoever the rules open by naming beside `HR id **B-10**`
 * becomes "The owner" (owner, 24 Dec 2026: "Take the names out of the docs first"). The live file on the laptop is
 * untouched. scripts/sync-cloud-context.mjs writes through it and scripts/repo-doctor.mjs compares through it, so the
 * nightly refresh neither puts the name back nor reads as drift.
 *
 * @param {Buffer} buf
 * @returns {Buffer}
 */
export function withoutOwnersName(buf) {
  const text = buf.toString("utf8");
  const out = text.replace(/^[^\r\n—]+ — HR id \*\*B-10\*\*/m, "The owner — HR id **B-10**");
  return out === text ? buf : Buffer.from(out, "utf8");
}

/** What a refused push says, with the way out. */
export function privateNotesRefusal(files) {
  const some = files.slice(0, 4).join("\n  ") + (files.length > 4 ? `\n  … and ${files.length - 4} more` : "");
  return [
    `C20 — ${files.length} memory note(s) would go to a PUBLIC repository with this push, so it is refused.`,
    "",
    `  ${some}`,
    "",
    "The notes name employees, hospitals and sales amounts (owner, 24 Dec 2026: \"Take the notes out\"). They stay on the",
    "laptop and in the private nightly backup; nothing in this repository needs a copy.",
    "",
    "The commit itself holds them, so deleting the files in a new commit is not enough. Take them out of the commit:",
    "  git fetch origin main",
    "  git reset --soft $(git merge-base HEAD origin/main)",
    `  git rm -r -q --cached --ignore-unmatch ${PUBLIC_NOTES_DIR}`,
    "  git commit",
    "then merge origin/main into the branch and push again.",
  ].join("\n");
}
