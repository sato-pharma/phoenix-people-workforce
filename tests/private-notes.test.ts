import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { notesInUnpushedCommits, privateNotesRefusal, PUBLIC_NOTES_DIR, withoutOwnersName } from "../scripts/lib/private-notes.mjs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Claude's memory notes name employees, hospitals and sales amounts, and this repository is PUBLIC. The owner took them
 * out on 24 Dec 2026 ("Take the notes out"). Each check below is a way they could come back.
 */
export function runPrivateNotesTests() {
  // ── 1. Not one note is tracked, whatever branch brought it ─────────────────────────────────────
  const tracked = execFileSync("git", ["ls-files", "--", PUBLIC_NOTES_DIR], { encoding: "utf8" }).split("\n").filter(Boolean);
  assert.deepEqual(
    tracked.slice(0, 5),
    [],
    `${tracked.length} memory note(s) are tracked in this public repository. Take them out: git rm -r -q --cached ${PUBLIC_NOTES_DIR}`,
  );
  assert.ok(readFileSync(".gitignore", "utf8").split(/\r?\n/).includes(`${PUBLIC_NOTES_DIR}/`), "git add must never pick one up again");

  // ── 2. The generated lists carry names, never a description ────────────────────────────────────
  const lists = readdirSync(".claude/module-notes").map((file) => `.claude/module-notes/${file}`);
  assert.ok(lists.length > 50, `the module lists must be there to be checked, found ${lists.length}`);
  for (const file of [...lists, "docs/module-memory/history.md"]) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.startsWith("- "));
    assert.ok(lines.length > 0, `${file} lists at least one note`);
    for (const line of lines) assert.match(line, /^- `[^`]+`$/, `${file}: a note is listed by its name alone, got: ${line.slice(0, 100)}`);
  }

  // ── 3. Neither script that writes the cloud folder copies a note into it ───────────────────────
  const sync = stripComments(readFileSync("scripts/sync-cloud-context.mjs", "utf8"));
  assert.ok(sync.includes("fs.rmSync(OUT_MEMORY"), "the refresh takes an older branch's copy out");
  assert.ok(!/(writeFileSync|copyFileSync|cpSync|mkdirSync)\([^)]*OUT_MEMORY/.test(sync), "and never writes one there");

  // ── 4. A push is judged by its commits, and the refusal is real ────────────────────────────────
  const root = mkdtempSync(join(tmpdir(), "phx-private-notes-"));
  try {
    const work = join(root, "work");
    const git = (...args: string[]) => execFileSync("git", ["-C", work, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const write = (rel: string, text: string) => {
      mkdirSync(join(work, rel, ".."), { recursive: true });
      writeFileSync(join(work, rel), text);
    };
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "origin.git")]);
    mkdirSync(work);
    git("init", "-q", "-b", "main");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "user.name", "Fixture");
    git("config", "commit.gpgsign", "false");
    const commit = (message: string) => { git("add", "-A"); git("commit", "-q", "-m", message); };
    write(`${PUBLIC_NOTES_DIR}/old.md`, "already on GitHub\n");
    commit("base");
    git("remote", "add", "origin", join(root, "origin.git"));
    git("push", "-q", "-u", "origin", "main");
    git("switch", "-q", "-c", "codex/probe");

    write("src/thing.ts", "export {};\n");
    commit("code only");
    assert.deepEqual(notesInUnpushedCommits(work), [], "an older branch's unchanged copy is already on GitHub and is not this push's doing");

    write(`${PUBLIC_NOTES_DIR}/new.md`, "names people\n");
    write(`${PUBLIC_NOTES_DIR}/old.md`, "edited\n");
    commit("carries notes");
    const carried = [`${PUBLIC_NOTES_DIR}/new.md`, `${PUBLIC_NOTES_DIR}/old.md`];
    assert.deepEqual(notesInUnpushedCommits(work), carried, "a new note and an edited one are both named");

    git("rm", "-q", "-r", PUBLIC_NOTES_DIR);
    git("commit", "-q", "-m", "takes them out");
    assert.ok(!existsSync(join(work, PUBLIC_NOTES_DIR, "new.md")));
    assert.deepEqual(notesInUnpushedCommits(work), carried, "deleting them in the next commit does not unpublish the first one");

    git("push", "-q", "origin", "codex/probe");
    git("fetch", "-q", "origin");
    write("src/more.ts", "export {};\n");
    commit("later work");
    assert.deepEqual(notesInUnpushedCommits(work), [], "what GitHub already holds is never blamed on a later push");
    assert.deepEqual(notesInUnpushedCommits(join(root, "nowhere")), [], "a folder git cannot read is allowed, like every other reading in the guard");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const said = privateNotesRefusal([`${PUBLIC_NOTES_DIR}/a.md`]);
  assert.match(said, /^C20 /, "the refusal names its clause");
  assert.ok(said.includes("a.md") && said.includes("git reset --soft"), "it names the note and the way out");

  // ── 5. The copied standing rules never name the owner, and the comparison knows it ─────────────
  const rules = (text: string) => withoutOwnersName(Buffer.from(text, "utf8")).toString("utf8");
  assert.equal(
    rules("## Who\n\nFirst Last — HR id **B-10**, HR Manager.\nOther — line\n"),
    "## Who\n\nThe owner — HR id **B-10**, HR Manager.\nOther — line\n",
    "only the name goes, the rest of the line stays",
  );
  const untouched = Buffer.from("no such line\n");
  assert.equal(withoutOwnersName(untouched), untouched, "a file without the line comes back as the very same buffer");
  assert.match(
    readFileSync(".claude/cloud-context/global-standing-rules.md", "utf8"),
    /^The owner — HR id \*\*B-10\*\*/m,
    "the committed copy says The owner",
  );
  assert.ok(sync.includes("withoutOwnersName(crlfToLf(fs.readFileSync(GLOBAL_RULES)))"), "the nightly refresh writes through it");
  const doctor = stripComments(readFileSync("scripts/repo-doctor.mjs", "utf8"));
  assert.ok(doctor.includes("withoutOwnersName("), "repo-doctor compares through it, or every night reads as drift");

  console.log("private notes: OK");
}
