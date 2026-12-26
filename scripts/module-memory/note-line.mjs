#!/usr/bin/env node
// Put a new memory note's line at the top of the MEMORY.md inbox. Sessions wrote a script for this by hand
// 96 times in 58 sessions, 19-26 Dec 2026 (account: docs/repeat-audit-2026-12-19.md, "The weekly audit of
// 26 December"). Write the note file first; the fold files the line under its module and removes it later.
//
//   node scripts/module-memory/note-line.mjs <note>.md "<title>" ["<what to know>"] [--mark 🔴|🔒|🥇]
//   node scripts/module-memory/note-line.mjs <note>.md "<title>" "<what to know>" --replace
//
// Refused, with nothing written: a note file that is not there, a note that already has a line (--replace
// rewrites it where it stands), and a line over LINE_LIMIT characters: the detail belongs in the note.
// Exit 0 written, 1 refused, 2 a wrong argument.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveMemoryDir } from "../lib/memory-dir.mjs";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

const HINT = 'node scripts/module-memory/note-line.mjs <note>.md "<title>" ["<what to know>"] [--mark 🔴] [--replace]';
refuseUnknownFlags({ name: "module-memory/note-line", entry: import.meta.url, known: ["--mark", "--replace"], hints: [HINT] });

/** The loader's own advice is one line under about 200 characters. */
export const LINE_LIMIT = 200;
const INBOX = /^##\s+Inbox\b/;

/** The index with the note's line in it, or `{ refused }` saying why not. */
export function withNoteLine(index, { slug, title, hook = "", mark = "", date, replace = false }) {
  const nl = index.includes("\r\n") ? "\r\n" : "\n";
  const lines = index.split(/\r?\n/);
  const clean = (s) => s.replace(/\s+/g, " ").trim();
  const line = `- ${mark ? `${mark} ` : ""}[${clean(title)}](${slug}.md) - ${date}${clean(hook) ? `; ${clean(hook)}` : ""}`;
  if (/[[\]]/.test(title)) return { refused: "the title holds a square bracket, which breaks the link" };
  if ([...line].length > LINE_LIMIT) {
    return { refused: `the line is ${[...line].length} characters and the limit is ${LINE_LIMIT}: keep what a session must know before opening the note, and leave the rest in it` };
  }
  const had = lines.findIndex((l) => l.includes(`](${slug}.md)`));
  if (had >= 0 && !replace) return { refused: `this note already has a line (${had + 1}): ${lines[had]}\n--replace rewrites it` };
  if (had >= 0) {
    // One line can carry several notes; rewriting it would drop the others.
    if ((lines[had].match(/\]\([\w.-]+\.md\)/g) ?? []).length > 1) return { refused: `line ${had + 1} carries other notes too, so edit it by hand: ${lines[had]}` };
    lines[had] = line;
  } else {
    const heading = lines.findIndex((l) => INBOX.test(l));
    if (heading < 0) return { refused: "MEMORY.md has no `## Inbox` heading" };
    let at = heading + 1;
    while (at < lines.length && !/^(?:- |#)/.test(lines[at])) at++;
    if (at < lines.length && /^- /.test(lines[at])) lines.splice(at, 0, line);
    else lines.splice(at, 0, ...(lines[at - 1] === "" ? [] : [""]), line, ...(at < lines.length ? [""] : []));
  }
  return { text: lines.join(nl), line };
}

/** Several sessions write this one file: hold a lock for the read and the write, and replace the file whole. */
function updateFile(file, change) {
  const lock = `${file}.lock`;
  for (let tries = 0; ; tries++) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch (e) {
      if (e.code !== "EEXIST" && e.code !== "EPERM") throw e;
      let age = 0;
      try {
        age = Date.now() - fs.statSync(lock).mtimeMs;
      } catch {
        continue; // released between the two calls
      }
      if (age > 10000) fs.rmSync(lock, { force: true }); // left by a run that was killed
      else if (tries > 100) throw new Error(`another session has held ${lock} for ${Math.round(age / 1000)} s`);
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const result = change(fs.readFileSync(file, "utf8"));
    if (result.text !== undefined) {
      const next = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(next, result.text);
      fs.renameSync(next, file);
    }
    return result;
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function main() {
  const words = [];
  let mark = "";
  let replace = false;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--replace") replace = true;
    else if (argv[i] === "--mark") mark = argv[++i] ?? "";
    else if (argv[i].startsWith("--mark=")) mark = argv[i].slice(7);
    else words.push(argv[i]);
  }
  const [note, title, hook, ...extra] = words;
  if (!note || !title?.trim() || extra.length) {
    console.error(`note-line: ${extra.length ? "too many arguments: quote the title and the text" : "a note and a title are needed"}\n  ${HINT}`);
    process.exit(2);
  }
  const slug = path.basename(note.replace(/\\/g, "/")).replace(/\.md$/, "");
  const memory = process.env.PHX_MEMORY_DIR || resolveMemoryDir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const refuse = (why) => {
    console.error(`note-line: nothing written. ${why}`);
    process.exit(1);
  };
  if (!memory) refuse("There is no memory folder on this machine (a cloud session has none).");
  if (/^MEMORY/i.test(slug)) refuse("That is the index itself, not a note.");
  if (!fs.existsSync(path.join(memory, `${slug}.md`))) refuse(`There is no note ${slug}.md in ${memory}. Write it first.`);
  const date = new Date().toLocaleDateString("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short" });
  const result = updateFile(path.join(memory, "MEMORY.md"), (index) => withNoteLine(index, { slug, title, hook, mark, date, replace }));
  if (result.refused) refuse(result.refused);
  console.log(`note-line: ${replace ? "saved" : "added"}\n${result.line}`);
}

if (process.argv[1] && path.basename(process.argv[1]) === "note-line.mjs") main();
