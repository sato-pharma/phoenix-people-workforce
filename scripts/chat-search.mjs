#!/usr/bin/env node
// Search the saved chats on this laptop (~/.claude/projects/*/<session>.jsonl) in one command. Sessions
// wrote a script for this from scratch 643 times in 140 sessions, 19-26 Dec 2026 (account:
// docs/repeat-audit-2026-12-19.md, "The weekly audit of 26 December"). Read-only.
//
//   node scripts/chat-search.mjs "localhost:3001"                     every chat of the last 7 days
//   node scripts/chat-search.mjs "Merge 1705" --days 14 --only you    only what the owner typed
//   node scripts/chat-search.mjs "gh pr merge" --only call --session 81aa9091
//   node scripts/chat-search.mjs --session 81aa9091                   what the owner typed in that chat
//
// Every word group given must be in the message, in any case. Results are oldest first; the newest --max
// (40) are printed and the total is always said. --full prints whole messages, not the part around the
// match. A forked chat holds a copy of the old one, so each message is shown once. Keys are masked.
// A week of every chat is over 10 GB and takes about a minute, so run that in the background; --session,
// or fewer --days, answers in seconds. Exit 0 found, 1 nothing found, 2 a wrong argument.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

const FLAGS = ["--session", "--days", "--only", "--max", "--full"];
refuseUnknownFlags({
  name: "chat-search",
  entry: import.meta.url,
  known: FLAGS,
  hints: ['node scripts/chat-search.mjs "<words>" ["<more words>"] [--session <id>] [--days 7] [--only you,claude,call,result] [--max 40] [--full]'],
});

const KINDS = ["you", "claude", "call", "result"];
const SECRET = /\b(?:sbp_|gh[pousr]_|github_pat_|sk-|re_|xox[abp]-|AKIA|AIza)[\w-]{12,}|\beyJ[\w-]{10,}\.[\w-]+(?:\.[\w-]+)?|\bpostgres(?:ql)?:\/\/\S+|\b\d{8,10}:[\w-]{30,}|\b(password|passwd|secret|token|api[_-]?key|service[_-]?role[_-]?key)(["']?\s*[=:]\s*["']?)[^\s"',;]{8,}/gi;

export const maskSecrets = (text) => text.replace(SECRET, (_all, name, sep) => (name ? `${name}${sep}[masked]` : "[masked]"));

/** The messages one transcript line holds: `{ id, at, kind, text }`, `kind` one of KINDS. */
export function messagesOf(record) {
  if (record?.type !== "user" && record?.type !== "assistant") return [];
  const at = Date.parse(record.timestamp);
  const content = record.message?.content;
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
  const out = [];
  blocks.forEach((b, i) => {
    if (b.type === "tool_use") {
      const input = b.input ?? {};
      const said = input.command ?? input.query ?? JSON.stringify(input);
      out.push({ id: b.id, at, kind: "call", text: `${b.name}: ${said}` });
    } else if (b.type === "tool_result") {
      const text = Array.isArray(b.content) ? b.content.map((x) => x.text ?? "").join("\n") : String(b.content ?? "");
      out.push({ id: `${b.tool_use_id}:result`, at, kind: "result", text });
    } else if (b.type === "text") {
      if (record.type === "assistant") out.push({ id: `${record.uuid}:${i}`, at, kind: "claude", text: b.text });
      else if (!record.isMeta && !record.isCompactSummary) {
        // What the harness adds around his words is not something he typed.
        const text = String(b.text).replace(/<(system-reminder|task-notification|local-command-\w+)>[\s\S]*?<\/\1>/g, "").trim();
        if (text) out.push({ id: `${record.uuid}:${i}`, at, kind: "you", text });
      }
    }
  });
  return out;
}

/** The arguments, or a string saying what is wrong with them. */
export function parseArgs(argv) {
  const opts = { words: [], session: "", days: null, only: null, max: 40, full: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, joined] = argv[i].startsWith("--") ? argv[i].split(/=(.*)/s) : [null];
    if (!flag) opts.words.push(argv[i]);
    else if (flag === "--full") opts.full = true;
    else {
      const value = joined ?? argv[++i];
      if (value === undefined || value === "") return `${flag} needs a value`;
      if (flag === "--session") opts.session = value.toLowerCase().replace(/\.jsonl$/, "");
      else if (flag === "--only") opts.only = value.split(",").map((k) => k.trim());
      else if (!(Number(value) > 0)) return `${flag} needs a number above 0`;
      else opts[flag.slice(2)] = Number(value);
    }
  }
  opts.words = opts.words.map((w) => w.trim()).filter(Boolean);
  if (!opts.words.length && !opts.session) return "give the words to look for, or --session <id> to list what was typed there";
  const wrong = opts.only?.find((k) => !KINDS.includes(k));
  if (wrong !== undefined) return `--only takes ${KINDS.join(", ")}, not "${wrong}"`;
  opts.only ??= opts.words.length ? KINDS : ["you"];
  opts.days ??= opts.session ? Infinity : 7;
  return opts;
}

const NEWLINE = 10;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` as it stands in a file read one byte a character, A to Z in any case. It can find more than the text; the message is judged again. */
const inBytes = (text) => new RegExp(escapeRegExp(Buffer.from(text, "utf8").toString("latin1")), "gi");

/**
 * Calls `onLine` with each line of the file that `anchor` (from inBytes) is found in. A week of chats is
 * over 10 GB, so a line is only decoded once the anchor is in it: decoding every line first took 5 min 17 s.
 */
export function linesWith(file, anchor, onLine, chunkSize = 8 << 20) {
  const fd = fs.openSync(file, "r");
  try {
    const chunk = Buffer.allocUnsafe(chunkSize);
    let carried = []; // a line that began in an earlier chunk
    const scan = (block) => {
      const text = block.latin1Slice();
      anchor.lastIndex = 0;
      for (let m; (m = anchor.exec(text)); ) {
        const from = text.lastIndexOf("\n", m.index) + 1;
        const next = text.indexOf("\n", m.index);
        const to = next < 0 ? text.length : next;
        onLine(block.toString("utf8", from, to));
        anchor.lastIndex = to;
      }
    };
    for (let size; (size = fs.readSync(fd, chunk, 0, chunkSize, null)) > 0; ) {
      const bytes = chunk.subarray(0, size);
      const last = bytes.lastIndexOf(NEWLINE);
      if (last >= 0) {
        scan(carried.length ? Buffer.concat([...carried, bytes.subarray(0, last)]) : bytes.subarray(0, last));
        carried = [];
      }
      if (last + 1 < size) carried.push(Buffer.from(bytes.subarray(last + 1)));
    }
    if (carried.length) scan(Buffer.concat(carried));
  } finally {
    fs.closeSync(fd);
  }
}

/** The chat's title: the app writes it again after every turn, so the last part of the file has it. */
function titleOf(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, 4 << 20));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const at = tail.lastIndexOf('{"type":"custom-title"');
    if (at < 0) return "";
    const end = tail.indexOf(NEWLINE, at);
    return JSON.parse(tail.toString("utf8", at, end < 0 ? tail.length : end)).customTitle ?? "";
  } catch {
    return "";
  } finally {
    fs.closeSync(fd);
  }
}

export function searchChats(root, opts, now = Date.now()) {
  const since = now - opts.days * 86400000;
  const files = [];
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (dir.isFile()) continue;
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, dir.name));
    } catch {
      continue; // a link whose drive is not there
    }
    for (const name of names) {
      if (!name.endsWith(".jsonl") || !name.toLowerCase().startsWith(opts.session)) continue;
      const file = path.join(root, dir.name, name);
      const changed = fs.statSync(file).mtimeMs;
      if (changed >= since) files.push({ file, id: name.slice(0, 8), changed });
    }
  }
  // Oldest first, so a copied message is credited to a chat that had it before the fork did.
  files.sort((a, b) => a.changed - b.changed);
  // The longest words are the rarest; with none given, what he typed is in a user record.
  const longest = [...opts.words].sort((a, b) => b.length - a.length)[0];
  const anchor = inBytes(longest ? JSON.stringify(longest).slice(1, -1) : '"type":"user"');
  const words = opts.words.map((w) => new RegExp(escapeRegExp(w), "i"));
  const seen = new Set();
  const hits = [];
  for (const f of files) {
    const own = [];
    linesWith(f.file, anchor, (line) => {
      if (/^\{"type":"(?!user"|assistant")/.test(line)) return; // the harness's own records
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        return; // the last line of a chat still being written
      }
      for (const m of messagesOf(record)) {
        if (m.at < since || !opts.only.includes(m.kind) || seen.has(m.id) || !words.every((re) => re.test(m.text))) continue;
        seen.add(m.id);
        own.push({ ...m, chat: f.id });
      }
    });
    const title = own.length ? titleOf(f.file) : "";
    hits.push(...own.map((m) => ({ ...m, title })));
  }
  hits.sort((a, b) => a.at - b.at);
  return { files: files.length, hits, first: words[0] };
}

const oneLine = (s) => s.replace(/\s+/g, " ").trim();
export function excerpt(text, re, size = 320) {
  const flat = oneLine(text);
  const at = re ? Math.max(0, flat.search(re)) : 0;
  const from = Math.max(0, at - Math.floor(size / 3));
  return `${from ? "… " : ""}${flat.slice(from, from + size)}${from + size < flat.length ? " …" : ""}`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (typeof opts === "string") {
    console.error(`chat-search: ${opts}`);
    process.exit(2);
  }
  const root = path.join(process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), ".claude"), "projects");
  const { files, hits, first } = searchChats(root, opts);
  if (!files) {
    console.error(`chat-search: no saved chat ${opts.session ? `starts with ${opts.session}` : `changed in the last ${opts.days} days`}`);
    process.exit(1);
  }
  const shown = hits.slice(-opts.max);
  const cairo = (at) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  for (const m of shown) {
    const text = maskSecrets(m.text);
    console.log(`${cairo(m.at)}  ${m.kind.padEnd(6)}  [${m.chat}${m.title ? ` ${m.title}` : ""}]\n    ${opts.full ? text.trim().replace(/\n/g, "\n    ") : excerpt(text, first)}`);
  }
  console.log(`${shown.length < hits.length ? `the newest ${shown.length} of ${hits.length}` : hits.length} found in ${files} chats${shown.length < hits.length ? " (--max shows more)" : ""}`);
  if (!hits.length) process.exit(1);
}

if (process.argv[1] && path.basename(process.argv[1]) === "chat-search.mjs") main();
