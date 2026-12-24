import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { cachedIsDirectory, cachedReadFile, cachedReaddir } from "./support/source-corpus.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A STALE CONTROL IS A BUTTON THAT LOOKS ALIVE AND DOES NOTHING.
//
// The owner asked for the stale buttons to be found (23 Dec 2026, the premium polish pass). A
// read of every screen file found four shapes, and this test holds all four at ZERO:
//
//   does-nothing        a `<button>` / `<Button>` with no handler, that is not a submit, not a
//                       trigger's child and not a link. Found: two "N due in 30 days" counts drawn
//                       as buttons on Contract Renewal, "View All" on the rep's Top Products, and
//                       a "Payroll Sheet" tab marker that was a button with nowhere to go.
//   empty-handler       `onClick={() => {}}`. Found: the probation board's "Apply", whose own
//                       comment said the filters already apply as you choose them.
//   button-inside-link  `<Link><Button>…</Button></Link>`. A <button> inside an <a> is invalid
//                       HTML: two tab stops for one action, and a screen reader announces the
//                       inner button, which goes nowhere by itself. 26 found, on Sales, Payroll,
//                       Outstation and Double Visit. The shape that works is
//                       `<Button asChild><Link …>…</Link></Button>`.
//   dead-href           an `<a>` / `<Link>` whose href is "#", empty or `javascript:`.
//
// WHAT IS NOT STALE, and is read as fine on purpose:
//   · `disabled` written as a bare attribute: the honest OFF twin of a control that is drawn
//     elsewhere when it can be pressed ("Download" before a month is chosen). It says it is off.
//   · `aria-hidden`: not a control at all (the searchable select sizes itself with a ghost).
//   · `popoverTarget` / `commandFor` / `form` / `formAction`: the browser does the work.
//   · `asChild`, a spread (`{...props}`), a `type` that is submit, reset or decided at run time,
//     and a button inside a `<form>` with no `type` (it submits).
//   · a child of a Radix `…Trigger` / `…Close` / `…Action` / `…Cancel`, which hands it the handler.
//
// A source read cannot prove a handler WORKS — only that one exists. That is still the whole of
// what went wrong here: every stale control found had no handler at all.
// ─────────────────────────────────────────────────────────────────────────────

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ROOTS = ["app", "src"];

/** A file that may keep a control this test would otherwise refuse, and why. Empty on purpose. */
const ALLOWED: Readonly<Record<string, string>> = {};

type Kind = "does-nothing" | "empty-handler" | "button-inside-link" | "dead-href";
type Finding = { kind: Kind; line: number; snippet: string };

const HANDLER = /^on[A-Z]/;
const BROWSER_DRIVEN = new Set(["popoverTarget", "commandFor", "form", "formAction"]);
const HANDS_DOWN_A_HANDLER = /(?:Trigger|Close|Action|Cancel)$/;

function attributesOf(node: ts.JsxOpeningLikeElement) {
  const names = new Map<string, ts.JsxAttribute["initializer"] | undefined>();
  let spread = false;
  for (const attribute of node.attributes.properties) {
    if (ts.isJsxSpreadAttribute(attribute)) spread = true;
    else names.set(attribute.name.getText(), attribute.initializer);
  }
  return { names, spread };
}

/** `true` for a bare attribute, the text for a string, `undefined` when it is decided at run time. */
function literalOf(initializer: ts.JsxAttribute["initializer"] | undefined): string | boolean | undefined {
  if (!initializer) return true;
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    const expression = initializer.expression;
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
    if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;
  }
  return undefined;
}

function isEmptyHandler(initializer: ts.JsxAttribute["initializer"] | undefined): boolean {
  if (!initializer || !ts.isJsxExpression(initializer) || !initializer.expression) return false;
  const expression = initializer.expression;
  if (!ts.isArrowFunction(expression) && !ts.isFunctionExpression(expression)) return false;
  const body = expression.body;
  if (ts.isBlock(body)) return body.statements.length === 0;
  return ts.isIdentifier(body) && body.text === "undefined";
}

type Context = { inForm: boolean; underTrigger: boolean };

export function findStaleControls(source: string, file = "fixture.tsx"): Finding[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findings: Finding[] = [];
  const report = (kind: Kind, node: ts.Node) =>
    findings.push({
      kind,
      line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      snippet: node.getText().replace(/\s+/g, " ").slice(0, 120),
    });

  const visit = (node: ts.Node, context: Context) => {
    let next = context;

    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText();
      next = {
        inForm: context.inForm || tag === "form" || tag.endsWith("Form"),
        underTrigger: context.underTrigger || HANDS_DOWN_A_HANDLER.test(tag),
      };

      if (tag === "Link" || tag === "a") {
        const children = node.children.filter((child) => !(ts.isJsxText(child) && child.text.trim() === ""));
        const only = children.length === 1 ? children[0] : null;
        if (only && ts.isJsxElement(only)) {
          const inner = only.openingElement.tagName.getText();
          const { names } = attributesOf(only.openingElement);
          if ((inner === "Button" || inner === "button") && !names.has("asChild")) report("button-inside-link", node.openingElement);
        }
      }
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const { names, spread } = attributesOf(node);

      if (tag === "button" || tag === "Button") {
        if (names.has("onClick") && isEmptyHandler(names.get("onClick"))) report("empty-handler", node);

        const hasHandler = [...names.keys()].some((name) => HANDLER.test(name));
        const browserDriven = [...names.keys()].some((name) => BROWSER_DRIVEN.has(name));
        const type = names.has("type") ? literalOf(names.get("type")) : null;
        const submits = type === "submit" || type === "reset" || type === undefined || (type === null && context.inForm);
        const off = names.has("disabled") && literalOf(names.get("disabled")) === true;
        const hidden = names.has("aria-hidden") && literalOf(names.get("aria-hidden")) !== false;
        const insideLink = isOnlyChildOfLink(node);

        if (!hasHandler && !browserDriven && !spread && !names.has("asChild") && !submits && !off && !hidden && !context.underTrigger && !insideLink) {
          report("does-nothing", node);
        }
      }

      if ((tag === "a" || tag === "Link") && !spread && names.has("href")) {
        const href = literalOf(names.get("href"));
        if (href === "#" || href === "" || (typeof href === "string" && /^javascript:/i.test(href))) report("dead-href", node);
      }
    }

    ts.forEachChild(node, (child) => visit(child, next));
  };

  visit(sourceFile, { inForm: false, underTrigger: false });
  return findings;
}

/** A button that is the lone child of a link is reported once, as `button-inside-link`. */
function isOnlyChildOfLink(opening: ts.JsxOpeningLikeElement): boolean {
  const element = ts.isJsxOpeningElement(opening) ? opening.parent : opening;
  const parent = element.parent;
  if (!parent || !ts.isJsxElement(parent)) return false;
  const tag = parent.openingElement.tagName.getText();
  return tag === "Link" || tag === "a";
}

function screenFiles(directory: string, found: string[]): string[] {
  for (const name of cachedReaddir(directory)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(directory, name);
    if (cachedIsDirectory(full)) screenFiles(full, found);
    else if (name.endsWith(".tsx")) found.push(full);
  }
  return found;
}

// Only a file that can hold one of the four shapes is parsed: a button, or a dead href.
const WORTH_PARSING = /<(?:button|Button)\b|href=(?:"#"|""|\{"#"\}|"javascript:)/;

export function runStaleControlsRatchetTests() {
  // ── The detector, on the shapes it exists for. A detector that reports nothing passes a
  //    clean tree and a broken one alike, so each kind is shown to fire first.
  const kinds = (source: string) => findStaleControls(source).map((finding) => finding.kind);

  assert.deepEqual(kinds(`const a = <Button variant="secondary">View All</Button>;`), ["does-nothing"], "a <Button> with no handler is a stale button");
  assert.deepEqual(kinds(`const a = <button type="button" className="x">Go</button>;`), ["does-nothing"], "a raw type=button with no handler is a stale button");
  assert.deepEqual(kinds(`const a = <button type="button" onClick={() => {}}>Apply</button>;`), ["empty-handler"], "an empty onClick is a placebo button");
  assert.deepEqual(
    kinds(`const a = <button type="button" onClick={() => {\n  /* filters apply as you choose */\n}}>Apply</button>;`),
    ["empty-handler"],
    "a handler holding only a comment is still empty",
  );
  assert.deepEqual(kinds(`const a = <Link href="/sales"><Button>Sales</Button></Link>;`), ["button-inside-link"], "a button inside a link is invalid HTML and is reported once");
  assert.deepEqual(kinds(`const a = <a href={url}><Button type="button">Excel</Button></a>;`), ["button-inside-link"], "the same inside a plain anchor");
  assert.deepEqual(kinds(`const a = <a href="#">More</a>;`), ["dead-href"], "an anchor that goes nowhere");

  // ── And on the shapes that must stay legal.
  for (const [why, source] of [
    ["a handler", `const a = <Button onClick={save}>Save</Button>;`],
    ["a handler that calls something", `const a = <button type="button" onClick={() => void run()}>Run</button>;`],
    ["asChild over a link", `const a = <Button asChild><Link href="/sales">Sales</Link></Button>;`],
    ["a submit", `const a = <button type="submit">Send</button>;`],
    ["a button in a form with no type", `const a = <form action={go}><button>Send</button></form>;`],
    ["an honest OFF twin", `const a = <Button disabled variant="secondary">Download</Button>;`],
    ["a spread", `const a = <button type="button" {...rest}>X</button>;`],
    ["a popover button", `const a = <button type="button" popoverTarget={id}>Open</button>;`],
    ["a trigger's child", `const a = <DialogTrigger asChild><Button>Open</Button></DialogTrigger>;`],
    ["a sizing ghost", `const a = <button aria-hidden="true" className="pointer-events-none">x</button>;`],
    ["a type decided at run time", `const a = <button type={kind}>Go</button>;`],
  ] as const) {
    assert.deepEqual(kinds(source), [], `${why} is not a stale control`);
  }

  // ── The sweep.
  const offenders: string[] = [];
  let parsed = 0;
  let buttons = 0;
  for (const root of ROOTS) {
    for (const file of screenFiles(path.join(REPO_ROOT, root), [])) {
      const source = cachedReadFile(file);
      if (!WORTH_PARSING.test(source)) continue;
      parsed += 1;
      buttons += (source.match(/<(?:button|Button)\b/g) ?? []).length;
      const relative = path.relative(REPO_ROOT, file).replace(/\\/g, "/");
      if (ALLOWED[relative]) continue;
      for (const finding of findStaleControls(source, file)) {
        offenders.push(`${relative}:${finding.line}  [${finding.kind}]  ${finding.snippet}`);
      }
    }
  }

  // "Nothing objected" is only evidence if the thing that objects was consulted.
  assert.ok(parsed > 400, `the sweep must read the screen files — it parsed ${parsed}`);
  assert.ok(buttons > 2000, `the sweep must see the app's buttons — it saw ${buttons}`);

  assert.deepEqual(
    offenders,
    [],
    `${offenders.length} stale control(s). A button needs a handler (or to be a submit, a trigger's child or an asChild link); ` +
      "a link to a page is `<Button asChild><Link href=…>…</Link></Button>`, never a button inside a link; " +
      "a count or a current-tab marker is a <span>, not a <Button>:\n  " +
      offenders.join("\n  "),
  );
}
