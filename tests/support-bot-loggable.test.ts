import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { supportLoggable, supportLoggableText } from "../src/lib/support-bot/loggable.ts";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — WHAT A FAILURE MAY HAND TO THE LOG (src/lib/support-bot/loggable.ts).
//
// The log keeps whatever it is handed, and a database answer quotes the data: the failing ROW in
// `details`, a value that did not fit after a colon in the message, a suggestion in `hint`. In this
// module that row is an employee's Telegram number, their HR ID and the words they wrote to the desk.
// So nothing caught here is logged as it stands:
//
//   A. a database answer is logged as its code and the first clause of its message, never what it quotes;
//   B. an Error keeps its name and where it was thrown, and loses every address, HR ID and long number;
//   C. anything else thrown is logged as a fixed sentence, and the reader itself never throws;
//   D. EVERY log call of the module and of its routes hands a caught error over through
//      `supportLoggable` — read from their source, so a new call that forgets turns this red — and none
//      of them asks the house filter to log the error as it stands.
// ─────────────────────────────────────────────────────────────────────────────

// Made-up values, in the shapes the real ones have.
const CHAT = "900123";
const PERSON = "ZZ-9001";
const ADDRESS = "test.person.one@example.test";
const WORDS = "my manager shouted at me today";
const QUOTED = [CHAT, PERSON, PERSON.toLowerCase(), ADDRESS, WORDS, "Failing row", "already exists", "Perhaps"];

const everythingOf = (error: Error) => `${error.name}\n${error.message}\n${error.stack ?? ""}`;

function testADatabaseAnswer() {
  const answers = [
    { code: "23514", details: `Failing row contains (7, ${CHAT}, ${PERSON}, ${WORDS}).`, hint: null, message: 'new row for relation "support_bot_messages" violates check constraint "a_made_up_check"' },
    { code: "22P02", details: null, hint: `Perhaps ${ADDRESS} was meant.`, message: `invalid input syntax for type bigint: "${CHAT}"` },
    { code: "23505", details: `Key (chat_id)=(${CHAT}) already exists.`, hint: null, message: 'duplicate key value violates unique constraint "a_made_up_key"' },
    { code: "22001", details: null, hint: null, message: `value too long: ${WORDS}` },
  ];
  for (const answer of answers) {
    const safe = supportLoggable(answer);
    assert.ok(safe instanceof Error, "what is logged is an Error, so the log reads its name, its message and where it was caught");
    assert.ok(safe.message.includes(answer.code), `🔴 HEADLINE A: a database answer keeps its own code (${answer.code}): that is the diagnosis`);
    assert.deepEqual(
      QUOTED.filter((value) => everythingOf(safe).includes(value)),
      [],
      `🔴 HEADLINE A: a database answer ${answer.code} is logged without anything it quotes — not the chat, the HR ID, the address or the person's words, wherever the database put them (details, hint, after a colon)`,
    );
  }
  assert.equal(
    supportLoggable({ code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" }).message,
    "Database error 57014 — canceling statement due to statement timeout",
    "a database answer that quotes nothing reads as its code and its own sentence",
  );
  assert.equal(supportLoggable({ code: `${CHAT} ${WORDS}`, message: 42 }).message, "A database error with no code", "a code that is not a code is not copied into the log");
}

function testAnError() {
  const thrown = new TypeError(`Telegram refused chat ${CHAT} of ${PERSON} <${ADDRESS}> who typed 135790`);
  const safe = supportLoggable(thrown);
  assert.equal(safe.name, "TypeError", "an Error keeps its name");
  assert.deepEqual(
    [CHAT, PERSON, ADDRESS, "135790"].filter((value) => everythingOf(safe).includes(value)),
    [],
    "🔴 HEADLINE B: an Error's message loses every address, HR ID and long number before it is logged — a chat's number and a typed code are both runs of digits",
  );
  const frames = (safe.stack ?? "").split("\n").slice(1);
  assert.ok(frames.length > 0 && frames.every((line) => /^\s+at /.test(line)), "and it keeps the frames that say where it was thrown");
  assert.ok((safe.stack ?? "").startsWith(`TypeError: ${safe.message}`), "the first line of the stack is the cleaned sentence, not the original one");

  const ours = "PHOENIX_AUTH_SECRET is required to hash Phoenix Support identity codes.";
  assert.equal(supportLoggable(new Error(ours)).message, ours, "a sentence of the module's own, which names nobody, is logged as it is");
  assert.doesNotMatch(supportLoggableText("for b-10 and B10 and zz9001 and Zz-9001"), /b-?10|zz-?9001/i, "an HR ID is taken out in any letter case, with or without its dash");
  const long = supportLoggableText("word ".repeat(200));
  assert.ok(long.length < 320 && long.endsWith("(cut)"), "a very long message is cut, and says so in words");
}

function testAnythingElse() {
  for (const thrown of [`a string that names ${CHAT}`, 42, null, undefined, true]) {
    const safe = supportLoggable(thrown);
    assert.equal(safe.message, "Something that is not an error was thrown", `${typeof thrown} is logged as a fixed sentence`);
    assert.ok(!everythingOf(safe).includes(CHAT), "and nothing of it is copied");
  }
  const hostile = {
    get code(): string {
      throw new Error(`reading this names ${CHAT}`);
    },
  };
  const safe = supportLoggable(hostile);
  assert.ok(safe instanceof Error && !everythingOf(safe).includes(CHAT), "🔴 HEADLINE C: the reader never throws, even on an object that cannot be read: a failure while logging a failure would lose both");
}

// ── D. Every log call of the module, read from its source ───────────────────────────────────────

const ROOTS = ["src/lib/support-bot", "app/api/admin/support-bot", "app/api/support-bot", "app/api/integrations/telegram-support", "app/api/cron/phoenix-support-digest", "app/api/cron/phoenix-support-watch"];

function sourceFilesUnder(root: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) found.push(...sourceFilesUnder(path));
    else if (/\.tsx?$/.test(entry.name)) found.push(path);
  }
  return found.sort();
}

/** The text of a call from its name to its closing bracket, strings respected. */
function callAt(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let index = source.indexOf("(", start); index >= 0 && index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return source.slice(start);
}

/** A call with every double-quoted string emptied and every space removed. */
const shapeOf = (call: string) => call.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\s+/g, "");

/** True when a log call hands a caught error over as it stands. */
function handsTheErrorOverAsItStands(call: string): boolean {
  const shape = shapeOf(call);
  if (/[{,]error[,}]/.test(shape)) return true;
  const through = ["supportLoggable(error)", "reached?undefined:supportLoggable(error)"];
  return [...shape.matchAll(/[{,]error:/g)].some((match) => !through.some((allowed) => shape.startsWith(allowed, (match.index ?? 0) + match[0].length)));
}

function testEveryLogCallOfTheModule() {
  const files = ROOTS.flatMap(sourceFilesUnder);
  assert.ok(files.length >= 40, `control: the module's files and its routes were found (${files.length})`);

  let calls = 0;
  let withAnError = 0;
  const asItStands: string[] = [];
  const houseFilterLogs: string[] = [];
  const printsItself: string[] = [];
  for (const file of files) {
    const source = stripComments(readFileSync(file, "utf8"));
    for (const match of source.matchAll(/\blog(?:Error|Warning|Info|Structured)\(/g)) {
      const call = callAt(source, match.index ?? 0);
      calls += 1;
      if (/supportLoggable\(/.test(call)) withAnError += 1;
      if (handsTheErrorOverAsItStands(call)) asItStands.push(`${file}: ${shapeOf(call).slice(0, 90)}`);
    }
    // The house filter for an API answer LOGS the error it hides, as it stands, unless told not to.
    for (const match of source.matchAll(/\bclientSafeErrorMessage\(/g)) {
      if (!/\{report:false\}\)$/.test(shapeOf(callAt(source, match.index ?? 0)))) houseFilterLogs.push(file);
    }
    if (/\bconsole\.(?:log|error|warn|info|debug)\(/.test(source)) printsItself.push(file);
  }
  assert.ok(calls >= 30 && withAnError >= 25, `control: the log calls were found (${calls}), ${withAnError} of them with a caught error`);
  assert.deepEqual(
    asItStands,
    [],
    "🔴 HEADLINE D: a log call of Phoenix Support hands a caught error over as it stands. A database answer quotes the row it refused — an employee's Telegram number, their HR ID, their own words — so every caught error goes through supportLoggable (src/lib/support-bot/loggable.ts)",
  );
  assert.deepEqual(
    houseFilterLogs,
    [],
    "🔴 HEADLINE D: clientSafeErrorMessage logs the error it hides, as it stands, unless it is passed { report: false }. A Phoenix Support route logs the failure itself, through supportLoggable, and asks the house filter for the words only",
  );
  assert.deepEqual(printsItself, [], "and no file of the module prints to the console itself");

  // The reader refuses what it is there to refuse.
  const refused = [
    'logError("It failed.", { error, labels: { event: "some_event" } })',
    'logError("It failed.", { labels: { event: "some_event" }, error })',
    'logError("It failed.", { error: caught, labels: { event: "some_event" } })',
    'logWarning("It failed.", { error: reached ? undefined : error, labels: { event: "some_event" } })',
  ];
  const allowed = [
    'logError("It failed.", { error: supportLoggable(error), labels: { event: "some_event" } })',
    'logError("It failed.", { error: reached ? undefined : supportLoggable(error), labels: { event: "some_event" } })',
    'logError("It failed.", { labels: { event: "some_event", errors: 3 } })',
  ];
  assert.deepEqual([refused.map(handsTheErrorOverAsItStands), allowed.map(handsTheErrorOverAsItStands)], [refused.map(() => true), allowed.map(() => false)], "control: the reader refuses an error handed over as it stands, in each way it can be written, and accepts one that goes through supportLoggable");
}

export async function runSupportBotLoggableTests(): Promise<void> {
  testADatabaseAnswer();
  testAnError();
  testAnythingElse();
  testEveryLogCallOfTheModule();
}
