import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { cachedIsDirectory, cachedReadFile, cachedReaddir } from "./support/source-corpus.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE APP ASKS ITS OWN QUESTIONS (premium polish pass, 23 Dec 2026).
//
// Seventy-eight calls asked "are you sure?" through the browser's own grey box, headed with the
// site's address. They now ask on the page, through askConfirm / askText (src/components/ui/ask.tsx).
//
// Two things are held here, and the first one is money:
//
//   1. EVERY askConfirm / askText IS AWAITED ON THE SPOT. The browser's box stopped the page and
//      returned a yes or a no. These return a promise, and a promise is always truthy, so
//      `if (!askConfirm(…)) return;` never returns: the payroll sheet is deleted while the question
//      is still on screen. TypeScript accepts that line, so nothing else would say so.
//   2. NO NEW window.confirm / window.prompt / window.alert, at zero.
//   3. NO QUESTION IS ASKED INSIDE A TRANSITION. The screen's buttons are already off and "no" still
//      refreshes the page; and a question drawn as part of the transition waits for its own answer,
//      which froze a requisition's Hold, Close and Cancel until ask.tsx stepped outside it.
// ─────────────────────────────────────────────────────────────────────────────

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ASK_HOME = "src/components/ui/ask.tsx";
const NATIVE = /^(?:window\.|globalThis\.|self\.)(?:confirm|prompt|alert)$/;
const BARE_NATIVE = /^(?:confirm|prompt|alert)$/;
const ASK = /^ask(?:Confirm|Text)$/;

/** `startTransition(…)` and the screens' own `run(…)` around it. */
const TRANSITION = /^(?:run|start\w*Transition|React\.startTransition)$/;

type Finding = { kind: "in-transition" | "native-box" | "not-awaited"; line: number; text: string };

/** Names the file declares or imports itself, so a local `confirm()` is not read as the browser's. */
function ownNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const add = (name: ts.BindingName | undefined) => {
    if (!name) return;
    if (ts.isIdentifier(name)) names.add(name.text);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) add(element.name);
  };
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) add(node.name);
    else if (ts.isFunctionDeclaration(node) && node.name) names.add(node.name.text);
    else if (ts.isImportSpecifier(node)) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

export function readQuestions(source: string, file = "fixture.tsx"): { asked: number; findings: Finding[] } {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const own = ownNames(sourceFile);
  const findings: Finding[] = [];
  let asked = 0;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText().replace(/\s+/g, "");
      const report = (found: Finding["kind"]) =>
        findings.push({
          kind: found,
          line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          text: node.getText().replace(/\s+/g, " ").slice(0, 100),
        });
      if (NATIVE.test(callee) || (BARE_NATIVE.test(callee) && !own.has(callee))) report("native-box");
      if (ASK.test(callee)) {
        asked += 1;
        if (!ts.isAwaitExpression(node.parent)) report("not-awaited");
        for (let up: ts.Node = node; up.parent; up = up.parent) {
          if (ts.isCallExpression(up.parent) && up.parent.arguments.includes(up as ts.Expression) && TRANSITION.test(up.parent.expression.getText())) {
            report("in-transition");
            break;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { asked, findings };
}

function sourceFiles(directory: string, found: string[]): string[] {
  for (const name of cachedReaddir(directory)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(directory, name);
    if (cachedIsDirectory(full)) sourceFiles(full, found);
    else if (/\.tsx?$/.test(name)) found.push(full);
  }
  return found;
}

export function runInPageQuestionsTests() {
  // ── The reader, on the lines it exists for.
  const kinds = (source: string) => readQuestions(source).findings.map((finding) => finding.kind);
  assert.deepEqual(kinds(`async function f() { if (!askConfirm("Delete?", o)) return; }`), ["not-awaited"], "the line that runs the action unasked");
  assert.deepEqual(kinds(`async function f() { const ok = askConfirm("Delete?", o); if (!ok) return; }`), ["not-awaited"], "kept in a variable, it is still a promise");
  assert.deepEqual(kinds(`function f() { void askText("Why?", o); }`), ["not-awaited"], "a thrown-away answer");
  assert.deepEqual(kinds(`function f() { if (!window.confirm("Delete?")) return; }`), ["native-box"], "the browser's box");
  assert.deepEqual(kinds(`function f() { alert("Failed"); }`), ["native-box"], "and without the window in front");
  assert.deepEqual(kinds(`async function f() { if (!(await askConfirm("Delete?", o))) return; }`), [], "awaited on the spot");
  assert.deepEqual(kinds(`async function f() { const why = (await askText("Why?", o))?.trim(); }`), [], "awaited, then read");
  assert.deepEqual(kinds(`function Row({ confirm }) { return <button onClick={() => confirm(id)}>Yes</button>; }`), [], "a function of the screen's own that is called confirm");

  assert.deepEqual(
    kinds(`const go = () => run(async () => { const why = await askText("Why?", o); await post(why); });`),
    ["in-transition"],
    "asked after the work has started",
  );
  assert.deepEqual(kinds(`const go = () => startTransition(async () => { if (!(await askConfirm("Hold?", o))) return; });`), ["in-transition"]);
  assert.deepEqual(kinds(`const go = async () => { if (!(await askConfirm("Hold?", o))) return; run(async () => post()); };`), [], "asked first, then run");
  assert.match(
    cachedReadFile(path.join(REPO_ROOT, ASK_HOME)),
    /queueMicrotask\(\(\) => \{\s*if \(!settled\) root\.render\(/,
    "the question draws itself outside whatever asked it, so one asked inside a transition still appears",
  );

  assert.match(
    cachedReadFile(path.join(REPO_ROOT, ASK_HOME)),
    /if \(isOnTop\(\) && !formRef\.current\?\.contains\(event\.target as Node\)\) event\.stopImmediatePropagation\(\);[\s\S]*if \(event\.key !== "Tab" \|\| !formRef\.current\) return outside\(event\);/,
    "a key pressed while a question is open never reaches the page behind it, wherever the focus is",
  );

  // ── The sweep.
  const offenders: string[] = [];
  let asked = 0;
  let files = 0;
  for (const root of ["app", "src"]) {
    for (const file of sourceFiles(path.join(REPO_ROOT, root), [])) {
      const source = cachedReadFile(file);
      if (!/\b(?:confirm|prompt|alert|askConfirm|askText)\(/.test(source)) continue;
      const relative = path.relative(REPO_ROOT, file).replace(/\\/g, "/");
      if (relative === ASK_HOME) continue;
      files += 1;
      const read = readQuestions(source, file);
      asked += read.asked;
      for (const finding of read.findings) offenders.push(`${relative}:${finding.line}  [${finding.kind}]  ${finding.text}`);
    }
  }

  assert.ok(files >= 35 && asked >= 60, `the sweep must see the app's questions — it read ${asked} in ${files} file(s)`);
  assert.deepEqual(
    offenders,
    [],
    "Ask on the page: `if (!(await askConfirm(message, { title, confirmLabel }))) return;` from @/components/ui/ask, and " +
      "`toast.error(…)` for news. 🔴 A call that is not awaited runs the action without waiting for the answer:\n  " +
      offenders.join("\n  "),
  );
}
