import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { cachedIsDirectory, cachedReadFile, cachedReaddir } from "./support/source-corpus.ts";

/**
 * Nothing in a page header is near-white, or see-through white, on the page's own surface.
 *
 * WHY. Until 3 September 2026 `AdminPageHero` was a black banner, and 131 pages filled its slots with
 * controls styled for black: `text-slate-100`, `border-white/20`, `bg-white/10`. The owner had the band
 * removed, the header now sits on the light page, and those slots became white text on white. Nothing
 * failed: the button was there, it worked, and nobody could see it. Employee Records' Export and Upload
 * were found like that on 15 December 2026, three months later, and 14 more files the same day.
 *
 * EVERY HEADER, NOT ONLY THE SHARED ONE. This read `AdminPageHero` alone for its first hours, and
 * Resignations' "New resignation" and "Refresh" stayed white on white behind a green test: that page
 * draws its own header, `RgHero`, flattened the same September day. So a header is found by what every
 * one of them wears, `pageHeaderTitleClassName`, wherever it is drawn, and its callers are read too.
 *
 * WHAT IT READS. The parsed source, not a grep: a slot may hold its classes in a `cn()` call, a
 * template, a ternary, a constant, a variable or a small component, and the same classes are correct
 * one element deeper, inside a button that paints itself orange. So each slot is walked from the
 * outside in, and an element that paints a dark ground of its own makes everything inside it fine.
 *
 * WHEN IT FIRES. Use the house look, ink on white: `border border-phx-line bg-white text-phx-ink-2
 * hover:bg-phx-paper`. Do not put a dark box behind the text to make it pass.
 */

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const HERO = "AdminPageHero";
const SLOTS = new Set(["actions", "aside", "badges", "icon"]);

/** What a page header's title and the rule under it wear, wherever the header is drawn. */
const TITLE = "pageHeaderTitleClassName";
const RULE = "pageHeaderRuleClassName";

/** How far a slot is followed through components and constants before giving up. */
const MAX_DEPTH = 8;

type Finding = { file: string; line: number; slot: string; classes: string };
type SourceOf = (file: string) => string | null;

// ── Colours ─────────────────────────────────────────────────────────────────────────────────────

/** 0 (black) to 1 (white), or null when the value is not a plain hex or rgb colour. */
function luminance(value: string): number | null {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i)?.[1];
  const full = hex?.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const rgb = value.match(/^rgba?\((\d+)[,_\s]+(\d+)[,_\s]+(\d+)/i);
  const channels = full
    ? [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16))
    : rgb
      ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
      : null;
  if (!channels) return null;
  const [r, g, b] = channels.map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `phx-paper` and the rest, as bright as `tokens.css` makes them in the light theme every page uses. */
function tokenLuminance(): Map<string, number> {
  const tokens = new Map<string, number>();
  const css = cachedReadFile(path.join(ROOT, "src/styles/tokens.css"));
  for (const [, name, value] of css.matchAll(/--(phx-[\w-]+):\s*(#[0-9a-f]{3,8});/gi)) {
    const bright = luminance(value);
    if (bright !== null && !tokens.has(name)) tokens.set(name, bright);
  }
  return tokens;
}

const TOKENS = tokenLuminance();
const arbitrary = (utility: string) => utility.match(/\[(.+)\]/)?.[1] ?? "";

/** Brighter than this is under 1.7 to 1 against white: `slate-300` is 0.64 and cannot be read there. */
const NEAR_WHITE = 0.6;

/** The house orange buttons carry white text, and their palest shade, `#FB923C`, is 0.41. */
const CARRIES_WHITE = 0.45;

function isNearWhiteText(utility: string): boolean {
  const colour = utility.match(/^text-([a-z][\w-]*)(?:\/|$)/)?.[1];
  if (colour === "white" || /^[a-z]+-(?:50|100|200|300)$/.test(colour ?? "")) return true;
  if (colour !== undefined) return (TOKENS.get(colour) ?? 0) > NEAR_WHITE;
  return utility.startsWith("text-[") && (luminance(arbitrary(utility)) ?? 0) > NEAR_WHITE;
}

/** `bg-white/10` and its kind. A nearly solid white, `bg-white/80`, is a light card and stays legal. */
function isSeeThroughWhite(utility: string): boolean {
  if (/^(?:border|ring|divide|outline)(?:-[xytrbl])?-white\//.test(utility)) return true;
  const share = utility.match(/^bg-white\/(?:\[(0?\.\d+)\]|(\d+))$/);
  return share !== null && Number(share[1] ?? Number(share[2]) / 100) <= 0.5;
}

/** A ground dark enough to carry white text, painted by the element itself. */
function isDarkGround(utility: string): boolean {
  const colour = utility.match(/^(?:bg|from|via)-([a-z][\w-]*)$/)?.[1];
  if (colour === "black" || colour === "primary" || colour === "destructive") return true;
  const step = colour?.match(/^[a-z]+-(\d{3})$/)?.[1];
  if (step !== undefined) return Number(step) >= 500;
  if (colour !== undefined) return (TOKENS.get(colour) ?? 1) < CARRIES_WHITE;
  if (!/^(?:bg|from|via)-\[/.test(utility)) return false;
  // A space inside brackets is written `_`, which is a word character, so `\b` never ends `#FB923C_0%`.
  const colours = arbitrary(utility).match(/#[0-9a-f]{3,8}(?![0-9a-z])|rgba?\([^)]*\)/gi) ?? [];
  return colours.length > 0 && colours.every((one) => (luminance(one) ?? 1) < CARRIES_WHITE);
}

// ── Reading the source ──────────────────────────────────────────────────────────────────────────

/** The file a module specifier names, or null for a package (`lucide-react`, `next/link`). */
function resolveFile(from: string, specifier: string, sourceOf: SourceOf): string | null {
  const bases = specifier.startsWith("@/")
    ? [specifier.slice(2), `src/${specifier.slice(2)}`]
    : specifier.startsWith(".")
      ? [path.posix.join(path.posix.dirname(from), specifier)]
      : [];
  for (const base of bases) {
    for (const ending of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
      if (/\.tsx?$/.test(base + ending) && sourceOf(base + ending) !== null) return base + ending;
    }
  }
  return null;
}

/** Where an expression is being read: its file, and what the component around it was handed. */
type Place = { file: string; owner: ts.Node | null; handed: Map<string, Value[]> };
type Value = { node: ts.Node; place: Place };
type Parameter = { parameter: ts.ParameterDeclaration; name: string };
type Wrapper = { name: string; node: ts.Node | null; slots: Set<string> };

const outside = (file: string): Place => ({ file, owner: null, handed: new Map() });

class HeroReader {
  private readonly sourceOf: SourceOf;
  private readonly parsed = new Map<string, ts.SourceFile>();
  /** Props a slot draws that nothing handed over: the sign of a component that wraps the hero. */
  private unbound: Parameter[] = [];
  private slot = "";
  readonly findings = new Map<string, Finding>();
  slotsRead = 0;
  headersRead = 0;

  constructor(sourceOf: SourceOf) {
    this.sourceOf = sourceOf;
  }

  private parse(file: string): ts.SourceFile {
    const known = this.parsed.get(file);
    if (known) return known;
    const source = ts.createSourceFile(file, this.sourceOf(file) ?? "", ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    this.parsed.set(file, source);
    return source;
  }

  // ── Names ─────────────────────────────────────────────────────────────────────────────────────

  /** What `name` is at `at`: the nearest declaration, through any import, or a parameter. */
  private meaning(name: string, at: ts.Node, file: string): { node: ts.Node; file: string } | Parameter | null {
    for (let scope: ts.Node | undefined = at; scope; scope = scope.parent) {
      if (ts.isFunctionLike(scope)) {
        for (const parameter of scope.parameters) if (binds(parameter.name, name)) return { parameter, name };
      }
      const statements = ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isCaseClause(scope) ? scope.statements : [];
      for (const statement of statements) {
        if (ts.isVariableStatement(statement)) {
          for (const declared of statement.declarationList.declarations) {
            if (!binds(declared.name, name)) continue;
            return ts.isIdentifier(declared.name) && declared.initializer ? { node: declared.initializer, file } : null;
          }
        } else if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
          return { node: statement, file };
        } else if (ts.isImportDeclaration(statement)) {
          const clause = statement.importClause;
          const from = (statement.moduleSpecifier as ts.StringLiteral).text;
          if (clause?.name?.text === name) return this.exported("default", resolveFile(file, from, this.sourceOf));
          const named = clause?.namedBindings;
          const element = named && ts.isNamedImports(named) ? named.elements.find((one) => one.name.text === name) : undefined;
          if (element) return this.exported((element.propertyName ?? element.name).text, resolveFile(file, from, this.sourceOf));
        }
      }
    }
    return null;
  }

  private exported(name: string, file: string | null, hops = 0): { node: ts.Node; file: string } | null {
    if (file === null || hops > 4) return null;
    const source = this.parse(file);
    for (const statement of source.statements) {
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
        const clause = statement.exportClause;
        const element = clause && ts.isNamedExports(clause) ? clause.elements.find((one) => one.name.text === name) : undefined;
        if (clause && !element) continue;
        const from = resolveFile(file, (statement.moduleSpecifier as ts.StringLiteral).text, this.sourceOf);
        const through = this.exported((element?.propertyName ?? element?.name)?.text ?? name, from, hops + 1);
        if (through || element) return through;
      } else if (name === "default" && ts.isFunctionDeclaration(statement) && statement.modifiers?.some((one) => one.kind === ts.SyntaxKind.DefaultKeyword)) {
        return { node: statement, file };
      }
    }
    const here = name === "default" ? null : this.meaning(name, source, file);
    return here && "node" in here ? here : null;
  }

  /** The expression a name or a property stands for, or every one it could stand for. */
  private values(node: ts.Node, place: Place, depth: number): Value[] {
    if (depth > MAX_DEPTH) return [];
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      return this.values(node.expression, place, depth);
    }
    if (ts.isIdentifier(node)) {
      const target = this.meaning(node.text, node, place.file);
      if (!target) return [];
      if ("node" in target) return this.values(target.node, { ...place, file: target.file }, depth + 1);
      return this.handed(target, place).flatMap((one) => this.values(one.node, one.place, depth + 1));
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const keys = ts.isPropertyAccessExpression(node) ? [node.name.text] : this.classes(node.argumentExpression, place, depth + 1);
      // `props.actions`, where the component takes its props whole.
      if (ts.isIdentifier(node.expression)) {
        const target = this.meaning(node.expression.text, node, place.file);
        if (target && "parameter" in target && ts.isIdentifier(target.parameter.name)) {
          const handed = keys.flatMap((key) => this.handed({ parameter: target.parameter, name: key }, place));
          return handed.flatMap((one) => this.values(one.node, one.place, depth + 1));
        }
      }
      return this.values(node.expression, place, depth + 1).flatMap((base) => {
        if (!ts.isObjectLiteralExpression(base.node)) return [];
        const properties = base.node.properties.filter(ts.isPropertyAssignment);
        const named = properties.filter((one) => keys.includes(one.name.getText().replace(/["']/g, "")));
        return (named.length > 0 ? named : properties).flatMap((one) => this.values(one.initializer, base.place, depth + 1));
      });
    }
    return [{ node, place }];
  }

  /** What the component being read was given for a parameter, its default included. */
  private handed(target: Parameter, place: Place): Value[] {
    if (target.parameter.parent !== place.owner) {
      this.unbound.push(target);
      return [];
    }
    const given = place.handed.get(propName(target.parameter, target.name));
    if (given) return given;
    const bound = ts.isObjectBindingPattern(target.parameter.name) ? target.parameter.name.elements.find((one) => binds(one.name, target.name)) : undefined;
    const fallback = bound?.initializer ?? target.parameter.initializer;
    return fallback ? [{ node: fallback, place }] : [];
  }

  // ── Classes ───────────────────────────────────────────────────────────────────────────────────

  /** Every class string an expression can come out as: one per branch, so a ternary keeps its pairs. */
  private classes(node: ts.Node | undefined, place: Place, depth = 0): string[] {
    if (!node || depth > MAX_DEPTH) return [""];
    const read = (one: ts.Node | undefined) => this.classes(one, place, depth);
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)) {
      return read(node.expression);
    }
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.reduce(
        (soFar, span) => join(join(soFar, read(span.expression), ""), [span.literal.text], ""),
        [node.head.text],
      );
    }
    if (ts.isConditionalExpression(node)) return unique([...read(node.whenTrue), ...read(node.whenFalse)]);
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.PlusToken) return join(read(node.left), read(node.right), "");
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return unique(["", ...read(node.right)]);
      return unique([...read(node.left), ...read(node.right)]);
    }
    if (ts.isArrayLiteralExpression(node)) return node.elements.reduce((soFar, one) => join(soFar, read(one), " "), [""]);
    if (ts.isObjectLiteralExpression(node)) {
      // clsx({ "text-white": on }): each key is worn or not.
      const keys = node.properties.flatMap((one) => (one.name && ts.isStringLiteralLike(one.name) ? [one.name.text] : []));
      return keys.reduce((soFar, key) => join(soFar, ["", key], " "), [""]);
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee)) return read(callee.expression);
      if (!ts.isIdentifier(callee)) return [""];
      if (/^(?:cn|clsx|twMerge|cx)$/.test(callee.text)) return node.arguments.reduce((soFar, one) => join(soFar, read(one), " "), [""]);
      const called = this.called(node, callee, place);
      return called ? unique(returned(called.node).flatMap((one) => this.classes(one, called.place, depth + 1))) : [""];
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      return unique(this.values(node, place, depth + 1).flatMap((one) => (one.node === node ? [""] : this.classes(one.node, one.place, depth + 1))));
    }
    return [""];
  }

  /** A call to one of our own functions, with its arguments in hand. */
  private called(call: ts.CallExpression, callee: ts.Identifier, place: Place): Value | null {
    const target = this.meaning(callee.text, call, place.file);
    if (!target || !("node" in target) || !ts.isFunctionLike(target.node)) return null;
    const handed = new Map<string, Value[]>();
    target.node.parameters.forEach((parameter, at) => {
      const given = call.arguments[at];
      if (given && ts.isIdentifier(parameter.name)) handed.set(parameter.name.text, [{ node: given, place }]);
    });
    return { node: target.node, place: { file: target.file, owner: target.node, handed } };
  }

  // ── The walk ──────────────────────────────────────────────────────────────────────────────────

  /** Reads what `node` draws on the page's own surface. Anything on a dark ground is not walked. */
  private walk(node: ts.Node | undefined, place: Place, depth: number): void {
    if (!node || depth > MAX_DEPTH) return;
    if (ts.isJsxElement(node)) return this.element(node.openingElement, node.children, place, depth);
    if (ts.isJsxSelfClosingElement(node)) return this.element(node, [], place, depth);
    if (ts.isConditionalExpression(node)) {
      this.walk(node.whenTrue, place, depth);
      return this.walk(node.whenFalse, place, depth);
    }
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) this.walk(node.left, place, depth);
      return this.walk(node.right, place, depth);
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      for (const one of this.values(node, place, depth + 1)) if (one.node !== node) this.walk(one.node, one.place, depth + 1);
      return;
    }
    if (ts.isCallExpression(node)) {
      const called = ts.isIdentifier(node.expression) ? this.called(node, node.expression, place) : null;
      if (called) return returned(called.node).forEach((one) => this.walk(one, called.place, depth + 1));
      return node.arguments.forEach((one) => this.walk(one, place, depth));
    }
    if (ts.isFunctionLike(node)) return returned(node).forEach((one) => this.walk(one, place, depth));
    if (ts.isJsxText(node) || ts.isLiteralExpression(node)) return;
    ts.forEachChild(node, (child) => this.walk(child, place, depth));
  }

  private element(tag: ts.JsxOpeningElement | ts.JsxSelfClosingElement, children: readonly ts.Node[], place: Place, depth: number): void {
    const attributes = new Map<string, ts.Node>();
    for (const one of tag.attributes.properties) {
      if (ts.isJsxAttribute(one) && one.initializer) attributes.set(one.name.getText(), one.initializer);
    }
    const name = tag.tagName.getText();

    // Our own component is read with what it was handed, so a tone it was not given is never judged.
    // One that asks `useDarkSurface()` picks its own colours for the ground it is on, unless it is told
    // the ground is dark: the ROI Dashboard's three chips were, and stayed white on white until 23 Dec 2026.
    const component = /^[A-Z]\w*$/.test(name) && name !== "Button" ? this.component(name, tag, place) : null;
    if (component) {
      if (/\buseDarkSurface\(/.test(component.node.getText())) {
        const told = [...attributes].find(([key, value]) => key !== "children" && /^\{?["']dark["']\}?$/.test(value.getText()));
        if (told) this.report(tag, place, `${told[0]}="dark"`);
        return;
      }
      const handed = new Map([...attributes].map(([key, node]) => [key, [{ node, place }]]));
      if (children.length > 0) handed.set("children", children.map((node) => ({ node, place })));
      const inside: Place = { file: component.file, owner: component.node, handed };
      for (const one of returned(component.node)) this.walk(one, inside, depth + 1);
      // Handed on through `{...rest}`, so nothing in the component says where they land.
      if (!/\bchildren\b/.test(component.node.getText())) for (const child of children) this.walk(child, place, depth);
      return;
    }

    const alternatives = this.classes(attributes.get("className"), place).map((one) => one.split(/\s+/).filter(Boolean).map(parts));
    // A dialog opened from the header is drawn over the page, not in the header.
    if (/dialog/.test(attributes.get("role")?.getText() ?? "") || alternatives.some((list) => list.some((one) => one.utility === "fixed"))) return;

    // The shared Button paints its own ground unless it is told otherwise, and a class wins over it.
    const variant = attributes.get("variant");
    const filled = name === "Button" && (variant === undefined || /^["'{]*default/.test(variant.getText()));
    const styled = /\bbackground(?:Color|Image)?\s*:/.test(attributes.get("style")?.getText() ?? "");
    let paints = styled;
    for (const list of alternatives) {
      const base = list.filter((one) => one.variant === "");
      const dark = styled || base.some((one) => isDarkGround(one.utility)) || (filled && !base.some((one) => /^bg-/.test(one.utility)));
      const wrong = dark
        ? []
        : list.filter(
            (one) =>
              !/(?:^|:)(?:dark|print):/.test(one.variant) &&
              (isNearWhiteText(one.utility) || isSeeThroughWhite(one.utility)) &&
              !list.some((other) => other.variant === one.variant && isDarkGround(other.utility)),
          );
      if (wrong.length > 0) {
        this.report(tag, place, wrong.map((one) => one.variant + one.utility).join(" "));
      }
      paints ||= dark;
    }
    if (paints) return;
    for (const [attribute, value] of attributes) {
      if (!/^(?:className|style|on[A-Z]\w*)$/.test(attribute)) this.walk(value, place, depth);
    }
    for (const child of children) this.walk(child, place, depth);
  }

  private report(tag: ts.Node, place: Place, classes: string): void {
    const line = tag.getSourceFile().getLineAndCharacterOfPosition(tag.getStart()).line + 1;
    this.findings.set(`${place.file}:${line}:${classes}`, { file: place.file, line, slot: this.slot, classes });
  }

  private component(name: string, at: ts.Node, place: Place): { node: ts.Node; file: string } | null {
    const target = this.meaning(name, at, place.file);
    if (!target || !("node" in target)) return null;
    let node = target.node;
    while (ts.isCallExpression(node) && /^(?:React\.)?(?:memo|forwardRef)$/.test(node.expression.getText()) && node.arguments[0]) node = node.arguments[0];
    return ts.isFunctionLike(node) ? { node, file: target.file } : null;
  }

  // ── Where the slots are ───────────────────────────────────────────────────────────────────────

  /**
   * Reads every use of `hero` in `file`. A component that only hands its own prop through to the hero
   * is returned as a wrapper, so its callers are read too: the colours live with them.
   */
  readUses(file: string, hero: Wrapper): Wrapper[] {
    const wrappers = new Map<ts.Node, Wrapper>();
    const visit = (node: ts.Node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === hero.name) {
        const same = hero.node === null || this.component(hero.name, node, outside(file))?.node === hero.node;
        for (const one of same ? node.attributes.properties : []) {
          if (!ts.isJsxAttribute(one) || !one.initializer || !hero.slots.has(one.name.getText())) continue;
          this.slotsRead += 1;
          this.read(one.name.getText(), one.initializer, file, wrappers);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(this.parse(file));
    return [...wrappers.values()];
  }

  /**
   * Reads every page header `file` draws for itself. It is found by its title, which wears the shared
   * `pageHeaderTitleClassName`, and read from the block that holds the title and the rule under it.
   */
  readHeaders(file: string): Wrapper[] {
    const wrappers = new Map<ts.Node, Wrapper>();
    const blocks = new Set<ts.Node>();
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) && node.attributes.properties.some((one) => ts.isJsxAttribute(one) && one.name.getText() === "className" && one.getText().includes(TITLE))) {
        blocks.add(headerBlock(node.parent));
      }
      ts.forEachChild(node, visit);
    };
    visit(this.parse(file));
    this.headersRead += blocks.size;
    for (const block of blocks) this.read("header", block, file, wrappers);
    return [...wrappers.values()];
  }

  /** Walks one slot or header, and names the component whose own props it draws, if it draws any. */
  private read(slot: string, node: ts.Node, file: string, wrappers: Map<ts.Node, Wrapper>): void {
    this.slot = slot;
    this.unbound = [];
    this.walk(node, outside(file), 0);
    for (const { parameter, name } of this.unbound) {
      const owner = parameter.parent;
      const wrapper = componentName(owner);
      if (!wrapper || !/^[A-Z]/.test(wrapper)) continue;
      const known = wrappers.get(owner) ?? { name: wrapper, node: owner, slots: new Set<string>() };
      wrappers.set(owner, { ...known, slots: new Set([...known.slots, propName(parameter, name)]) });
    }
  }
}

const unique = (values: string[]) => (values.length > 0 ? [...new Set(values)] : [""]);

/** Every pairing of two lists. Capped, because a `cn()` of eight ternaries is 256 strings nobody needs. */
function join(left: string[], right: string[], between: string): string[] {
  return unique(left.flatMap((a) => right.map((b) => `${a}${between}${b}`))).slice(0, 256);
}

/** `hover:bg-white/10` as its variant, `hover:`, and its utility. Brackets may hold a colon. */
function parts(token: string): { variant: string; utility: string } {
  let depth = 0;
  let cut = 0;
  for (let at = 0; at < token.length; at += 1) {
    if (token[at] === "[") depth += 1;
    else if (token[at] === "]") depth -= 1;
    else if (token[at] === ":" && depth === 0) cut = at + 1;
  }
  return { variant: token.slice(0, cut), utility: token.slice(cut).replace(/^!|!$/g, "") };
}

function binds(pattern: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(pattern)) return pattern.text === name;
  return pattern.elements.some((one) => !ts.isOmittedExpression(one) && binds(one.name, name));
}

/** The prop a destructured parameter takes, `{ actions: headerActions }` included. */
function propName(parameter: ts.ParameterDeclaration, name: string): string {
  if (!ts.isObjectBindingPattern(parameter.name)) return name;
  const element = parameter.name.elements.find((one) => binds(one.name, name));
  return element?.propertyName?.getText() ?? name;
}

/** The smallest block around a header's title that also holds the rule under it: the whole header. */
function headerBlock(title: ts.Node): ts.Node {
  const around: ts.JsxElement[] = [];
  for (let at: ts.Node | undefined = title.parent; at && !ts.isFunctionLike(at); at = at.parent) if (ts.isJsxElement(at)) around.push(at);
  const named = (one: ts.JsxElement) => /^(?:header|section)$/.test(one.openingElement.tagName.getText());
  return around.find((one) => one.getText().includes(RULE)) ?? around.find(named) ?? around[0] ?? title;
}

function componentName(owner: ts.Node): string | null {
  if (ts.isFunctionDeclaration(owner)) return owner.name?.text ?? null;
  const declared = owner.parent;
  return declared && ts.isVariableDeclaration(declared) && ts.isIdentifier(declared.name) ? declared.name.text : null;
}

/** What a function can return, or the node itself when it is not a function. */
function returned(node: ts.Node): ts.Node[] {
  if (!ts.isFunctionLike(node)) return [node];
  const body = (node as ts.FunctionLikeDeclaration).body;
  if (!body) return [];
  if (!ts.isBlock(body)) return [body];
  const found: ts.Node[] = [];
  const visit = (one: ts.Node) => {
    if (ts.isReturnStatement(one) && one.expression) found.push(one.expression);
    else if (!ts.isFunctionLike(one)) ts.forEachChild(one, visit);
  };
  visit(body);
  return found;
}

/** Reads every hero in `files`, then every wrapper's callers, until no new wrapper turns up. */
function readHeroes(files: readonly string[], sourceOf: SourceOf) {
  const reader = new HeroReader(sourceOf);
  const queue: Wrapper[] = [{ name: HERO, node: null, slots: new Set(SLOTS) }];
  const pages = new Set<string>();
  for (const file of files) if ((sourceOf(file) ?? "").includes(TITLE)) queue.push(...reader.readHeaders(file));
  for (const hero of queue) {
    for (const file of files) {
      if (!new RegExp(`<${hero.name}\\b`).test(sourceOf(file) ?? "")) continue;
      if (hero.node === null) pages.add(file);
      for (const found of reader.readUses(file, hero)) {
        const isNew = (one: string) => !queue.some((known) => known.node === found.node && known.slots.has(one));
        const slots = new Set([...found.slots].filter(isNew));
        if (slots.size > 0) queue.push({ ...found, slots });
      }
    }
  }
  const wrappers = queue.slice(1).map((one) => `${one.name}: ${[...one.slots].join(", ")}`);
  return { findings: [...reader.findings.values()], pages: pages.size, slotsRead: reader.slotsRead, headersRead: reader.headersRead, wrappers };
}

function screens(directory: string): string[] {
  return cachedReaddir(path.join(ROOT, directory)).flatMap((name) => {
    const relative = `${directory}/${name}`;
    if (cachedIsDirectory(path.join(ROOT, relative))) return screens(relative);
    return name.endsWith(".tsx") ? [relative] : [];
  });
}

function fromDisk(file: string): string | null {
  const at = file.lastIndexOf("/");
  const directory = path.join(ROOT, file.slice(0, Math.max(at, 0)));
  try {
    return cachedReaddir(directory).includes(file.slice(at + 1)) ? cachedReadFile(path.join(ROOT, file)) : null;
  } catch {
    return null;
  }
}

export function surveyAdminPageHeroes() {
  return readHeroes([...screens("app"), ...screens("src")], fromDisk);
}

// ── The test ────────────────────────────────────────────────────────────────────────────────────

/** The findings of one made-up screen, as `slot: classes`. */
function found(screen: string, others: Record<string, string> = {}): string[] {
  const files = new Map(Object.entries({ "app/page.tsx": screen, ...others }));
  return readHeroes([...files.keys()], (file) => files.get(file) ?? null).findings.map((one) => `${one.slot}: ${one.classes}`);
}

const hero = (slot: string, before = "") => `${before}\nexport default function Page() { return <AdminPageHero title="T" ${slot} />; }`;

/** A page that draws its header by hand: the title and the rule in one block, `below` outside it. */
const ownHeader = (inside: string, below = "") =>
  `export default function Page() { return <div><div><h1 className={cn(pageHeaderTitleClassName, "mt-1")}>T</h1>${inside}<i className={pageHeaderRuleClassName} /></div>${below}</div>; }`;

/** A chip like `AdminInsightChip`: it asks what ground it is on, and can be told. */
const CHIP =
  'function Chip({ children, surface }) { const dark = surface ? surface === "dark" : useDarkSurface(); return <i className={dark ? "text-slate-200" : "text-slate-600"}>{children}</i>; }';

/** The reader itself, on shapes the pages really use. A reader that finds nothing would pass below. */
function readerTests() {
  const invisible: [string, string, Record<string, string>?][] = [
    ["written on the element", hero('actions={<a className="text-slate-100">Export</a>}')],
    ["a see-through white box", hero('aside={<div className="border-white/15 bg-white/10 p-3" />}')],
    ["a pale token by name", hero('actions={<button className="text-phx-paper">Refresh</button>}')],
    ["only on hover", hero('badges={<a className="text-orange-700 hover:text-white">Upload</a>}')],
    ["a pale icon", hero('icon={<Radar className="h-4 text-orange-300" />}')],
    ["inside cn()", hero('actions={<a className={cn("px-4", busy && "text-white/70")}>Export</a>}')],
    ["one branch of a ternary", hero('actions={<button className={`px-3 ${on ? "bg-phx-accent text-white" : "text-slate-200"}`}>7 days</button>}')],
    ["a class constant", hero("actions={<a className={quiet}>Export</a>}", 'const quiet = "text-slate-200";')],
    ["a variable holding the slot", `export default function Page() { const bar = <div className="bg-white/10" />; return <AdminPageHero title="T" actions={bar} />; }`],
    ["the shared Button, repainted", hero('actions={<Button className="bg-white/10 text-white">Check</Button>}')],
    [
      "a component from another file",
      hero("actions={<Export />}", 'import { Export } from "@/components/export";'),
      { "src/components/export.tsx": 'export function Export() { return <a className="text-white/30">Export</a>; }' },
    ],
    ["a chip that reads its ground, told it is dark", hero('badges={<Chip surface="dark">All</Chip>}', CHIP)],
    ["in a header the page draws for itself", ownHeader('<a className="text-slate-100">Export</a>')],
    [
      "handed to a page's own header",
      `import { Own } from "@/components/own"; export default function Page() { return <Own actions={<Pill kind="onDark" />} />; }
      const kinds = { onDark: "bg-white/10 text-white", quiet: "bg-white text-slate-700" };
      function Pill({ kind = "quiet" }) { return <button className={kinds[kind]}>Refresh</button>; }`,
      { "src/components/own.tsx": `export function Own({ actions }) { return <section><h1 className={pageHeaderTitleClassName}>T</h1>{actions}<i className={pageHeaderRuleClassName} /></section>; }` },
    ],
    [
      "a page header that wraps this one",
      `import { Header } from "@/components/header"; export default function Page() { return <Header actions={<a className="text-slate-200">Add</a>} />; }`,
      { "src/components/header.tsx": 'export function Header({ actions }) { return <AdminPageHero title="T" actions={actions} />; }' },
    ],
  ];
  for (const [shape, screen, others] of invisible) {
    assert.equal(found(screen, others).length, 1, `the reader must see near-white text ${shape}: ${JSON.stringify(found(screen, others))}`);
  }

  const readable: [string, string, Record<string, string>?][] = [
    ["the house look", hero('actions={<a className="border border-phx-line bg-white text-phx-ink-2 hover:bg-phx-paper">Export</a>}')],
    ["white on a solid orange button, and its icon", hero('actions={<a className="bg-phx-accent text-white"><Download className="text-white" /></a>}')],
    ["white on a dark box of its own", hero('aside={<div className="bg-slate-950"><p className="text-slate-300">Total</p></div>}')],
    ["a button that turns dark with its text", hero('actions={<a className="text-slate-700 hover:bg-slate-900 hover:text-white">Open</a>}')],
    ["the shared Button as it comes", hero('actions={<Button><Plus className="text-white" /> Add</Button>}')],
    ["a nearly solid white card", hero('aside={<div className="bg-white/90 text-slate-700" />}')],
    ["a dialog the header opens", hero('actions={<div className="fixed inset-0"><p className="text-slate-200">Upload</p></div>}')],
    ["a dark-theme class", hero('actions={<a className="text-phx-ink dark:text-slate-100">Export</a>}')],
    [
      "a component's other tone",
      hero('actions={<Chip tone="ink" />}', 'const tones = { ink: "text-slate-700", pale: "text-slate-100" }; function Chip({ tone }) { return <i className={tones[tone]} />; }'),
    ],
    ["a chip that reads its ground for itself", hero("badges={<Chip>All</Chip>}", CHIP)],
    ["a page's own header in ink", ownHeader('<a className="bg-white text-slate-700">Export</a>')],
    ["white on the house orange gradient", ownHeader('<a className="bg-[linear-gradient(180deg,#FB923C_0%,#EA580C_100%)] text-white">New chat</a>')],
    ["a dark panel under a page's own header", ownHeader("", '<div className="text-white" />')],
    ["white text outside the header", `export default function Page() { return <><AdminPageHero title="T" /><b className="text-white" /></>; }`],
  ];
  for (const [shape, screen, others] of readable) {
    assert.deepEqual(found(screen, others), [], `the reader must leave alone ${shape}`);
  }
}

export function runAdminPageHeroInkOnWhiteTests() {
  readerTests();

  // The rule holds because the header paints no ground. If the black band ever returns, this test is
  // wrong about every page and has to go with it.
  const system = cachedReadFile(path.join(ROOT, "src/components/admin/admin-design-system.tsx"));
  const start = system.indexOf("export function AdminPageHero(");
  const drawn = system.slice(system.indexOf("return (", start), system.indexOf("\n}\n", start));
  assert.ok(start > 0 && drawn.includes("{actions}"), "AdminPageHero is still drawn in admin-design-system.tsx");
  assert.doesNotMatch(drawn, /AdminHeroFrame|DarkSurfaceContext/, "the page header sits on the page's own light surface");

  // 188 screens on `AdminPageHero`, 1,574 slots and 48 headers drawn by hand on 15 December 2026. Far
  // fewer means the walk stopped reaching them.
  const { findings, pages, slotsRead, headersRead, wrappers } = surveyAdminPageHeroes();
  assert.ok(pages >= 150 && slotsRead >= 1000, `read only ${slotsRead} slots on ${pages} screens: the walk is not reaching the pages`);
  assert.ok(headersRead >= 40, `read only ${headersRead} headers drawn by hand: they are found by ${TITLE}, so check what they wear now`);
  for (const [name, slot] of [["RecruitmentPageHeader", "actions"], ["RgHero", "actions"], ["PremiumHero", "badge"]]) {
    assert.ok(wrappers.some((one) => one.startsWith(`${name}:`) && one.includes(slot)), `${name} hands its ${slot} to a page header, so its callers are read`);
  }

  assert.deepEqual(
    findings.map((one) => `${one.file}:${one.line} [${one.slot}] ${one.classes}`).sort(),
    [],
    "near-white text or see-through white in a page header cannot be seen: the header has had no dark band " +
      "since 3 Sep 2026. Use ink on white: border border-phx-line bg-white text-phx-ink-2 hover:bg-phx-paper.",
  );
}
