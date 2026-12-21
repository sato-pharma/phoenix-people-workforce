// Pure text helpers for the hand-written `## Rules` section of a module-memory rules file
// (`.claude/rules/<id>.md`). No file is read or written here: scripts/module-memory/build.mjs (health)
// and scripts/module-memory/maintain.mjs (the upkeep the memory fold runs) both call these, and
// tests/module-memory.test.ts drives them with literal text.
//
// Account: docs/module-memory.md, "Self-managing memory".

export const RULES_BEGIN_PREFIX = "<!-- module-memory:rules:begin";
export const RULES_END_PREFIX = "<!-- module-memory:rules:end";

const bytes = (s) => Buffer.byteLength(s, "utf8");

/**
 * Cut a rules file around its hand-written body: `head` runs through the begin marker and the
 * `## Rules` title, `body` is the rules themselves, `tail` starts at the end marker. Null when the
 * markers are missing, doubled or out of order — a file in that state is never rewritten.
 */
export function cutRules(text) {
  const t = String(text).replace(/\r\n/g, "\n");
  const a = t.indexOf(RULES_BEGIN_PREFIX);
  const b = t.indexOf(RULES_END_PREFIX);
  if (a === -1 || b < a) return null;
  if (t.indexOf(RULES_BEGIN_PREFIX, a + 1) !== -1 || t.indexOf(RULES_END_PREFIX, b + 1) !== -1) return null;
  let start = t.indexOf("\n", a) + 1;
  const title = /^## Rules\n(?:\n)?/.exec(t.slice(start, b));
  if (title) start += title[0].length;
  return { head: t.slice(0, start), body: t.slice(start, b), tail: t.slice(b) };
}

/**
 * The body as blocks, in order: a `heading`, a `bullet` (a `- ` line with the wrapped or indented
 * lines under it), a `para` (prose that is not a bullet), or a `blank` line. Joining every block's
 * `lines` with "\n" gives the body back byte for byte.
 */
export function blocksOf(body) {
  const lines = String(body).split("\n");
  const blocks = [];
  for (const line of lines) {
    const last = blocks[blocks.length - 1];
    if (line.trim() === "") blocks.push({ type: "blank", lines: [line] });
    else if (/^#{1,6} /.test(line)) blocks.push({ type: "heading", lines: [line] });
    else if (/^- /.test(line)) blocks.push({ type: "bullet", lines: [line] });
    else if (last && (last.type === "bullet" || last.type === "para")) last.lines.push(line);
    else blocks.push({ type: "para", lines: [line] });
  }
  return blocks;
}

export const blockText = (b) => b.lines.join("\n");
const render = (blocks) => blocks.map(blockText).join("\n");

/** Every rule bullet of a rules file: its bold headline (or its opening words) and its whole text. */
export function ruleBullets(text) {
  const cut = cutRules(text);
  if (!cut) return [];
  return blocksOf(cut.body)
    .filter((b) => b.type === "bullet")
    .map((b) => {
      const whole = blockText(b);
      const m = /\*\*(.+?)\*\*/.exec(b.lines[0]);
      const head = (m ? m[1] : b.lines[0].slice(2, 140)).replace(/[`*]/g, "").trim();
      return { head, text: whole, bytes: bytes(whole) };
    });
}

/**
 * MOVE THE NEWEST RULES OUT, WORD FOR WORD. Takes whole rule bullets from the END of `body` until at
 * least `bytesToFree` bytes are gone — or until one more would pass `maxBytes`, the room one
 * continuation file has (the caller then moves the rest into the next one) — and returns `{ kept, moved, count }`: the body that stays and
 * the text for the continuation file. Never moves prose (a module's preamble paragraphs often name
 * its sibling files) — it stops there. A heading whose every rule moved moves with them; a heading
 * whose section is only partly moved is COPIED to the top of the moved text, so each moved rule
 * still sits under the heading it was written under. Nothing is reworded, merged or dropped.
 */
export function takeTail(body, bytesToFree, maxBytes = Infinity) {
  const blocks = blocksOf(body.replace(/\n+$/, ""));
  let i = blocks.length - 1;
  let freed = 0;
  const moved = [];
  while (i >= 0) {
    const b = blocks[i];
    if (b.type === "blank") { i--; continue; }
    if (b.type === "para") break;
    if (b.type === "heading") {
      // Reached only when every rule after this heading already moved: it goes with them.
      if (!moved.length) break;
      moved.unshift(b);
      freed += bytes(blockText(b)) + 1;
      i--;
      if (freed >= bytesToFree) break;
      continue;
    }
    if (freed >= bytesToFree) break;
    const size = bytes(blockText(b)) + 1;
    if (moved.length && freed + size > maxBytes) break;
    moved.unshift(b);
    freed += size;
    i--;
  }
  const count = moved.filter((b) => b.type === "bullet").length;
  if (!count) return { kept: body, moved: "", count: 0 };
  // A partly moved section: copy its heading above the moved rules.
  if (moved[0].type !== "heading") {
    for (let j = i; j >= 0; j--) {
      if (blocks[j].type === "heading") { moved.unshift(blocks[j]); break; }
    }
  }
  const keptBlocks = blocks.slice(0, i + 1);
  while (keptBlocks.length && keptBlocks[keptBlocks.length - 1].type === "blank") keptBlocks.pop();
  const out = [];
  for (const b of moved) {
    if (b.type === "heading") {
      if (out.length) out.push("");
      out.push(...b.lines, "");
    } else out.push(...b.lines);
  }
  return { kept: `${render(keptBlocks)}\n`, moved: `${out.join("\n").replace(/^\n+|\n+$/g, "")}\n`, count };
}

/** Append moved rules to a body (a continuation's), with one blank line between. */
export function appendRules(body, moved) {
  const b = String(body).replace(/\n+$/, "");
  if (!b || /^_No module rules yet/.test(b.trim())) return moved;
  return `${b}\n\n${moved}`;
}

/**
 * EXACT DUPLICATES IN ONE FILE — the one thing upkeep deletes, because deleting it loses nothing: the
 * same rule, character for character (spacing aside), written twice in the same file. The FIRST copy
 * stays where it is. Returns `{ body, removed }` with the text of each removed copy.
 */
export function dedupeBody(body) {
  const blocks = blocksOf(body);
  const seen = new Set();
  const removed = [];
  const out = [];
  for (const b of blocks) {
    if (b.type === "bullet") {
      const key = blockText(b).replace(/\s+/g, " ").trim();
      if (seen.has(key)) { removed.push(blockText(b)); continue; }
      seen.add(key);
    }
    out.push(b);
  }
  return { body: removed.length ? render(out) : body, removed };
}

const NEGATION = /\b(never|not|no|nothing|none|nobody|cannot|can't|won't|don't|doesn't|isn't|aren't|without)\b/gi;
const normHead = (h) => h.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();

/**
 * REPORTED, NEVER CHANGED: the duplicates and the contradictions across module files. A machine
 * cannot tell which of two rules the owner meant, so these are only listed (`build.mjs --health`, the
 * fold's PR body) for a session to settle by EDITING one line (AGENTS.md §2.2: a changed rule is an
 * edited line, never a second one).
 *
 *   duplicates  the same rule text in more than one file (often deliberate — a rule two modules share)
 *   conflicts   the same headline with DIFFERENT text: one of them is probably out of date
 *   polarity    headlines identical but for a "never"/"not" — a candidate only, often a false alarm
 *
 * `files` is `[{ id, text }]`; every place is `{ id, head }`.
 */
export function findRuleClashes(files) {
  const byText = new Map();
  const byHead = new Map();
  const byKey = new Map();
  for (const { id, text } of files) {
    for (const r of ruleBullets(text)) {
      const t = r.text.replace(/\s+/g, " ").trim();
      if (!byText.has(t)) byText.set(t, []);
      byText.get(t).push({ id, head: r.head });
      const h = normHead(r.head);
      if (h.length < 12) continue;
      if (!byHead.has(h)) byHead.set(h, new Map());
      byHead.get(h).set(t, [...(byHead.get(h).get(t) || []), { id, head: r.head }]);
      const key = h.replace(NEGATION, " ").replace(/\s+/g, " ").trim();
      const neg = (h.match(NEGATION) || []).length % 2;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push({ id, head: r.head, neg, h });
    }
  }
  const duplicates = [...byText.values()].filter((p) => new Set(p.map((x) => x.id)).size > 1);
  const conflicts = [...byHead.entries()]
    .filter(([, texts]) => texts.size > 1)
    .map(([, texts]) => [...texts.values()].flat());
  const polarity = [...byKey.values()]
    .filter((p) => new Set(p.map((x) => x.h)).size > 1 && new Set(p.map((x) => x.neg)).size > 1)
    .map((p) => p.map(({ id, head }) => ({ id, head })));
  return { duplicates, conflicts, polarity };
}
