import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import ts from "typescript";

import { isBareBrowserNetworkFailure } from "../src/lib/error-monitor/network-failure-burst.ts";
import {
  isConnectionFailure,
  readFailureMessage,
  saveFailureMessage,
  UNCONFIRMED_SAVE_MESSAGE,
  UNREACHABLE_MESSAGE,
} from "../src/lib/http/connection-words.ts";
import { replyMessage } from "../src/lib/http/reply-words.ts";

/**
 * A dropped connection rejects with the browser's own words, and some 770 places printed them as they came: "Failed to
 * fetch" in Chrome, "Load failed" in Safari. Two halves here: what the shared sentences say, and a ratchet at ZERO that
 * refuses a client screen printing a caught error by itself.
 */

// ── 1. The sentences ────────────────────────────────────────────────────────────────────────────────

const BROWSER_WORDS: ReadonlyArray<readonly [string, string]> = [
  ["Failed to fetch", "Chrome and Edge"],
  ["Failed to fetch (phoenix-hr.satopharma.com)", "Chrome naming the host"],
  ["network error", "Chrome, an answer cut off half way"],
  ["Load failed", "Safari"],
  ["Load failed (phoenix-hr.satopharma.com)", "Safari naming the host"],
  ["The network connection was lost.", "older Safari"],
  ["The Internet connection appears to be offline.", "older Safari, no signal"],
  ["NetworkError when attempting to fetch resource.", "Firefox"],
  ["Error in input stream", "Firefox, an answer cut off half way"],
  ["Error in body stream", "Firefox, an answer cut off half way"],
];

/** Phoenix answered, and the answer was no: the sentence, never the code (src/lib/http/reply-words.ts). */
function aRefusalIsASentence() {
  const said = (reply: Parameters<typeof replyMessage>[0]) => replyMessage(reply, "The employee was not saved. Try again.");
  assert.equal(said({ error: "area_required", message: "Choose an area first." }), "Choose an area first.", "the server's sentence wins");
  assert.equal(said({ message: "Saved." }), "Saved.", "one word with a full stop was written for a person");
  assert.equal(said({ error: "The month is locked." }), "The month is locked.", "an error that is a sentence is kept");
  assert.equal(said({ error: "forbidden" }), "You do not have access to do this.", "a code everybody shares has its own words");
  for (const reply of [{ error: "employee_save_failed" }, { message: "employee_save_failed" }, {}, null, undefined, { error: 500 }, { error: "constructor" }]) {
    assert.equal(said(reply), "The employee was not saved. Try again.", `${JSON.stringify(reply)} says what the screen was doing`);
  }
}

/** `payload.message ?? payload.error` prints the code the moment a route sends no sentence. */
const CODE_ON_SCREEN =
  /\b([\w.]+)\??\.(?:message|error)\s*(?:\?\?|\|\|)\s*\1\??\.(?:message|error)\s*(?:\?\?|\|\|)|(?:new Error|\bset[A-Z]\w*)\(\s*(?:payload|data|json|body|res|result|reply)\??\.error\s*(?:\?\?|\|\|)\s*["`]/;

export function runConnectionWordsTests() {
  aRefusalIsASentence();
  assert.match('setError(payload.message ?? payload.error ?? "save_failed")', CODE_ON_SCREEN, "the old spelling is seen");
  assert.match('throw new Error(data.error ?? "Failed to load.")', CODE_ON_SCREEN, "the error field alone is seen");
  assert.doesNotMatch('setError(replyMessage(payload, "Not saved."))', CODE_ON_SCREEN, "the shared door is not");
  for (const [words, browser] of BROWSER_WORDS) {
    const error = new TypeError(words);
    assert.equal(isConnectionFailure(error), true, `${browser}: "${words}" is a dropped connection`);
    assert.equal(readFailureMessage(error, "Could not load the list."), UNREACHABLE_MESSAGE, `${browser}: a read says Phoenix could not be reached`);
    assert.equal(saveFailureMessage(error, "The list was not saved."), UNCONFIRMED_SAVE_MESSAGE, `${browser}: a save says nobody knows yet`);
  }

  // Anything else keeps its own message, and only an exact wording counts as the connection.
  for (const words of [
    "Failed to fetch logs",
    "Failed to fetch managers",
    "Failed to fetch (managers)",
    "Your Load failed twice",
    "Connection closed.",
    "A rejection reason is required.",
    "The page could not be read (504)",
  ]) {
    assert.equal(isConnectionFailure(new Error(words)), false, `"${words}" is not a dropped connection`);
    assert.equal(readFailureMessage(new Error(words), "fallback"), words, `a read keeps "${words}"`);
    assert.equal(saveFailureMessage(new Error(words), "fallback"), words, `a save keeps "${words}"`);
  }
  for (const nothing of [undefined, null, 42, {}, { message: "Failed to fetch" }, new Error(""), new Error("  ")]) {
    assert.equal(readFailureMessage(nothing, "Could not load the list."), "Could not load the list.", "with nothing readable, the screen's own sentence");
    assert.equal(saveFailureMessage(nothing, "The list was not saved."), "The list was not saved.");
  }

  // 🔴 After a lost answer the save may have landed, so the sentence claims neither outcome and asks him to look first.
  assert.match(UNCONFIRMED_SAVE_MESSAGE, /connection dropped/i, "it says what happened");
  assert.match(UNCONFIRMED_SAVE_MESSAGE, /may or may not have gone through/, "it claims neither outcome");
  assert.match(UNCONFIRMED_SAVE_MESSAGE, /check whether it was done before trying again/, "and it says what to do before pressing again");
  assert.doesNotMatch(UNCONFIRMED_SAVE_MESSAGE, /\b(?:not|was|is|been) saved\b|\bfailed\b|nothing was/i, "never that it was saved, never that it was not");
  assert.match(UNREACHABLE_MESSAGE, /could not be reached/, "a read says what happened");
  assert.match(UNREACHABLE_MESSAGE, /Check the connection and try again/, "and what to do");

  // The error monitor counts dropped connections by the raw words, so asking for a sentence must leave the error alone.
  const raw = new TypeError("Load failed");
  Object.defineProperty(raw, "stack", { configurable: true, value: "" });
  readFailureMessage(raw, "x");
  saveFailureMessage(raw, "x");
  assert.equal(raw.message, "Load failed", "the error keeps the browser's words");
  assert.equal(isBareBrowserNetworkFailure(raw), true, "so the error monitor still recognises it");
}

// ── 2. The ratchet ──────────────────────────────────────────────────────────────────────────────────

const DOORS = new Set(["readFailureMessage", "saveFailureMessage"]);
/** The error classes a browser's own rejection arrives as. A module's own class carries its own sentence. */
const BROWSER_ERROR_CLASSES = new Set(["Error", "TypeError", "DOMException"]);

/** Files that hold a caught error's own words on purpose. Each must still need its line here. */
const RAW_ON_PURPOSE: ReadonlyMap<string, string> = new Map([
  ["src/components/layout/global-error-reporter.tsx", "feeds the error monitor, which counts the browser's raw words"],
  ["src/components/admin/system-audit/role-coverage-section.tsx", "a server component: no browser request to drop"],
  ["src/components/admin/system-audit/slow-pages-section.tsx", "a server component: no browser request to drop"],
  ["src/components/crm/rep-visits-page.tsx", "a server component: no browser request to drop"],
  ["src/components/workspace/admin-shell-employee-pages.tsx", "a server component: no browser request to drop"],
  ["src/components/sales/territory/use-territory-tree.ts", "leaves the browser's own errors out itself, and says every sentence through drilldown-words.ts"],
]);

const USE_CLIENT = /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/;

type Site = { line: number; text: string };

/** Is this name bound by a catch: `catch (x)`, `.catch((x) => …)` or the second half of `.then(ok, (x) => …)`? */
function isCaught(name: ts.Identifier): boolean {
  for (let at: ts.Node | undefined = name.parent; at; at = at.parent) {
    if (ts.isCatchClause(at) && at.variableDeclaration?.name.getText() === name.text) return true;
    if ((ts.isArrowFunction(at) || ts.isFunctionExpression(at)) && at.parameters.some((one) => one.name.getText() === name.text)) {
      const call = at.parent;
      if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false;
      const method = call.expression.name.text;
      return method === "catch" || (method === "then" && call.arguments[1] === at);
    }
  }
  return false;
}

/** The classes this expression is tested against on the way down to `node`, and whether `node` sits in the test itself. */
function guardsOver(node: ts.Node, subject: string): { classes: string[]; inTest: boolean } {
  const classes: string[] = [];
  let inTest = false;
  const read = (test: ts.Node) => {
    const walk = (one: ts.Node) => {
      if (ts.isBinaryExpression(one) && one.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && one.left.getText() === subject) {
        classes.push(one.right.getText());
      }
      ts.forEachChild(one, walk);
    };
    walk(test);
  };
  for (let child = node, at: ts.Node | undefined = node.parent; at; child = at, at = at.parent) {
    if (ts.isConditionalExpression(at) || ts.isIfStatement(at)) {
      const test = ts.isIfStatement(at) ? at.expression : at.condition;
      if (child === test) inTest = true;
      else read(test);
    }
    if (ts.isFunctionLike(at)) break;
  }
  return { classes, inTest };
}

/** Handed to one of the two doors, it is the door that words it. */
function goesThroughADoor(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at && !ts.isStatement(at); at = at.parent) {
    if (ts.isCallExpression(at) && ts.isIdentifier(at.expression) && DOORS.has(at.expression.text)) return true;
  }
  return false;
}

/** Every place this source puts a caught error's own words somewhere a person can read them. */
function rawErrorSites(file: string, source: string): Site[] {
  if (!/\.message\b|String\(|\$\{/.test(source) || !/\bcatch\b|\binstanceof\b|\.then\(/.test(source)) return [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites: Site[] = [];
  const add = (node: ts.Node) => {
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    sites.push({ line: line + 1, text: node.getText(tree).replace(/\s+/g, " ") });
  };
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === "message") {
      const subject = node.expression.getText(tree);
      const { classes, inTest } = guardsOver(node, subject);
      const browserError = classes.some((one) => BROWSER_ERROR_CLASSES.has(one));
      const ownClass = classes.some((one) => !BROWSER_ERROR_CLASSES.has(one));
      const caught = ts.isIdentifier(node.expression) && isCaught(node.expression);
      const compared = ts.isBinaryExpression(node.parent) && /^[!=]==?$/.test(node.parent.operatorToken.getText(tree));
      if (!inTest && !compared && (browserError || (caught && !ownClass)) && !goesThroughADoor(node)) add(node);
    } else if (ts.isIdentifier(node) && node.parent && isCaught(node)) {
      const whole =
        ts.isTemplateSpan(node.parent) ||
        (ts.isCallExpression(node.parent) && node.parent.arguments[0] === node && node.parent.expression.getText(tree) === "String");
      if (whole && !goesThroughADoor(node)) add(node.parent);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return sites;
}

export function runConnectionWordsRatchetTests() {
  // The detector first: planted lines, so a clean repo below means clean and not blind.
  const refused: ReadonlyArray<readonly [string, string]> = [
    [`try { await go(); } catch (error) { setError(error instanceof Error ? error.message : "Failed."); }`, "the shape 755 places had"],
    [`try { await go(); } catch (error) { setError(error instanceof Error && error.message ? error.message : fallback); }`, "the same with a second test"],
    [`go().catch((cause: Error) => { setError(cause.message); });`, "a promise's catch"],
    [`go().then(done, (cause) => setError(cause.message));`, "a promise's second half"],
    [`function textOf(error: unknown) { if (error instanceof Error) return error.message; return "Failed."; }`, "a small helper of a screen's own"],
    [`try { await go(); } catch (error) { setError(String(error)); }`, "the whole error as text"],
    ["try { await go(); } catch (error) { setError(`Failed: ${error}`); }", "the whole error inside a sentence"],
  ];
  for (const [line, what] of refused) {
    assert.ok(rawErrorSites("planted.tsx", line).length > 0, `HEADLINE: the ratchet must refuse ${what}: ${line}`);
  }
  const allowed: ReadonlyArray<readonly [string, string]> = [
    [`try { await go(); } catch (error) { setError(readFailureMessage(error, "Could not load.")); }`, "a read's sentence"],
    [`try { await go(); } catch (error) { setError(saveFailureMessage(error, String(error))); }`, "a save's sentence, with the error as its last word"],
    [`try { await go(); } catch (error) { if (error instanceof CrmRequestError) setError(error.message); }`, "a module's own error class"],
    [`try { await go(); } catch (error) { if (error instanceof Error && error.message === "gone") close(); }`, "a test of the words, printing nothing"],
    [`const failure = body as { message: string }; setError(failure.message);`, "the server's own sentence"],
  ];
  for (const [line, what] of allowed) {
    assert.deepEqual(rawErrorSites("planted.tsx", line), [], `the ratchet must allow ${what}: ${line}`);
  }

  // Then the repo: every component file, and every client file anywhere else.
  const files = execFileSync("git", ["ls-files", "src", "app"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter((file) => /\.tsx?$/.test(file));
  const offenders: string[] = [];
  const codes: string[] = [];
  const stillRaw = new Set<string>();
  let read = 0;
  let throughADoor = 0;
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue; // deleted in the working tree and not committed yet
    }
    const client = USE_CLIENT.test(source);
    if (!client && !file.startsWith("src/components/")) continue;
    read += 1;
    source.split("\n").forEach((line, index) => {
      if (CODE_ON_SCREEN.test(line)) codes.push(`${file}:${index + 1}`);
    });
    throughADoor += (source.match(/\b(?:read|save)FailureMessage\(/g) ?? []).length;
    const sites = rawErrorSites(file, source);
    if (sites.length === 0) continue;
    if (RAW_ON_PURPOSE.has(file)) {
      stillRaw.add(file);
      if (RAW_ON_PURPOSE.get(file)?.startsWith("a server component")) {
        assert.equal(client, false, `${file} became a client screen, so it needs a sentence from src/lib/http/connection-words.ts`);
      }
      continue;
    }
    for (const site of sites) offenders.push(`${file}:${site.line}  ${site.text}`);
  }
  assert.ok(read > 1_000, `the sweep read only ${read} files, so a clean answer would prove nothing`);
  assert.ok(throughADoor > 700, `only ${throughADoor} screens ask for a sentence, so the sweep was undone or is not reading them`);
  assert.deepEqual(codes, [], "a reply is read with replyMessage(payload, \"…\") from src/lib/http/reply-words.ts, never `payload.message ?? payload.error`");
  assert.deepEqual(
    offenders,
    [],
    "🔴 A client screen prints a caught error as it came. After a dropped connection that reads \"Failed to fetch\" or \"Load failed\".\n" +
      "Use readFailureMessage(error, \"…\") for something that only reads, or saveFailureMessage(error, \"…\") for anything that changes\n" +
      "something, both from src/lib/http/connection-words.ts:",
  );
  assert.deepEqual([...stillRaw].sort(), [...RAW_ON_PURPOSE.keys()].sort(), "a file that no longer prints a raw error leaves the RAW_ON_PURPOSE list");
}
