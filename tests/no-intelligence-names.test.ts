import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

import { loadEffectiveLayout, loadPersonalLayout } from "../src/lib/navigation/personal-layout-store.ts";
import {
  COMPANY_DEFAULT_LAYOUT_KEY,
  MOVED_PAGE_HREFS,
  PERSONAL_LAYOUT_VERSION,
  type PersonalNavigationLayout,
  withMovedPages,
} from "../src/lib/navigation/personal-layout.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

// NO SCREEN NAME SAYS "INTELLIGENCE" (owner, 2026-12-23: "rename the ROI Intelligence and rename
// anything that name have the word intelligence").
//
// Every page title, menu label, tab, heading, export sheet and email subject that carried the word got
// a plain name; the ROI page became the ROI Dashboard and its admin address moved with it. This file
// pins three things:
//   1. THE WORD DOES NOT COME BACK in any text the app can print. Code names (identifiers, import
//      paths, database keys, file paths) are not names a person reads and stay as they are.
//   2. THE OLD ADDRESS STILL OPENS the page: a permanent redirect, through Next's own matcher.
//   3. A SAVED MENU KEEPS ITS ORDER: a layout stored before the move is read at the new address.

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const OLD_ADDRESS = "/admin/sales-marketing-intelligence";
const NEW_ADDRESS = "/admin/roi-dashboard";

/**
 * The texts that keep the word, each by the owner's own choice on 2026-12-23 or because it is an
 * ordinary sentence and not a name. Every one must still be found: a line left here after its text is
 * gone would be a silent permission for the next one.
 */
const KEPT: readonly string[] = [
  // The sign-in slogan, the sentence beside it and the app's own description.
  "src/config/system-settings.ts · A premium workforce intelligence foundation for Phoenix.",
  "src/config/system-settings.ts · People. Performance. Intelligence.",
  "src/config/system-settings.ts · Data-driven intelligence at your fingertips.",
  // The two coaching skills, and the sample row that shows one of them in the email template preview.
  "src/lib/coaching/constants.ts · Business Intelligence",
  "src/lib/coaching/rep-development/vocabulary.ts · Competitor intelligence (knowledge)",
  "src/lib/email-templates/service.ts · Business Intelligence",
  // A word the text polisher refuses to print, not one it prints.
  "src/lib/recruitment/mr-hiring/polish.ts · artificial intelligence",
];

/** Properties and attributes whose value is always read by a person, whatever its spelling. */
const VISIBLE_KEYS = new Set([
  "alt", "aria-label", "badge", "caption", "description", "eyebrow", "fullLabel", "heading", "headline",
  "label", "placeholder", "shortLabel", "subtitle", "title",
]);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function isModuleSpecifier(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) return true;
  return ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword;
}

function isVisiblePosition(node: ts.Node, file: ts.SourceFile): boolean {
  let { parent } = node;
  // label={"..."}, label: cond ? "..." : "...", label: "..." as const
  while (ts.isJsxExpression(parent) || ts.isConditionalExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent)) {
    parent = parent.parent;
  }
  if (!ts.isPropertyAssignment(parent) && !ts.isJsxAttribute(parent)) return false;
  return VISIBLE_KEYS.has(parent.name.getText(file).replace(/^["']|["']$/g, ""));
}

/** One unbroken token that starts in lower case: a key, a flag, a path. Never a name on a screen. */
const CODE_TOKEN = /^[a-z@./][\w@./:?=&#%[\]-]*$/;

/** Every text in one source file that can reach a screen and carries the word. */
export function visibleTextsWithTheWord(relativePath: string, source: string): { text: string; line: number }[] {
  const file = ts.createSourceFile(
    relativePath, source, ts.ScriptTarget.Latest, true, relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: { text: string; line: number }[] = [];
  const visit = (node: ts.Node): void => {
    const isText =
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node);
    if (isText && /intelligence/i.test(node.text)) {
      const text = node.text.replace(/\s+/g, " ").trim();
      const isCode = !ts.isJsxText(node) && CODE_TOKEN.test(text) && !isVisiblePosition(node, file);
      if (!isCode && !isModuleSpecifier(node)) {
        found.push({ text, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
      }
    }
    node.forEachChild(visit);
  };
  visit(file);
  return found;
}

type PathMatcher = (pathname: string) => false | object;

/** Next's own redirect matcher, built with the options its router uses for a `redirects()` entry. */
function nextRedirectMatcher(source: string): PathMatcher {
  const require = createRequire(import.meta.url);
  const { getPathMatch } = require("next/dist/shared/lib/router/utils/path-match.js") as {
    getPathMatch: (path: string, options: Record<string, unknown>) => PathMatcher;
  };
  const { modifyRouteRegex } = require("next/dist/lib/redirect-status.js") as {
    modifyRouteRegex: (regex: string, restrictedPaths?: string[]) => string;
  };
  return getPathMatch(source, {
    strict: true,
    removeUnnamedParams: true,
    sensitive: false,
    regexModifier: (regex: string) => modifyRouteRegex(regex, ["/_next"]),
  });
}

/** The first `redirects()` entry of next.config.ts that catches the address, as the server would pick it. */
function redirectFor(address: string): { destination: string; permanent: boolean } | null {
  const text = readFileSync(join(repoRoot, "next.config.ts"), "utf8");
  const file = ts.createSourceFile("next.config.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let hit: { destination: string; permanent: boolean } | null = null;
  const visit = (node: ts.Node): void => {
    if (hit) return;
    if (ts.isObjectLiteralExpression(node)) {
      const read = (name: string) =>
        node.properties.find((property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && property.name.getText(file) === name)
          ?.initializer;
      const source = read("source");
      const destination = read("destination");
      const permanent = read("permanent");
      if (source && destination && permanent && ts.isStringLiteral(source) && ts.isStringLiteral(destination)) {
        if (nextRedirectMatcher(source.text)(address) !== false) {
          hit = { destination: destination.text, permanent: permanent.kind === ts.SyntaxKind.TrueKeyword };
          return;
        }
      }
    }
    node.forEachChild(visit);
  };
  visit(file);
  return hit;
}

/** A layout with the old address in every place a layout can hold one, between two neighbours. */
function layoutAt(address: string): PersonalNavigationLayout {
  const row = ["/admin/marketing-roi-tracker", address, "/admin/marketing-roi-report"];
  return {
    version: PERSONAL_LAYOUT_VERSION,
    strip: [...row],
    upperRow: [...row],
    lowerRow: [...row],
    moduleRows: { "hub-marketing-roi": { upperRow: [...row], lowerRow: [...row] } },
    sections: [{ id: "hub-marketing-roi", label: "ROI", items: [...row] }],
    hidden: [...row],
  };
}

export async function runNoIntelligenceNamesTests() {
  // ── 1. The word does not come back ────────────────────────────────────────
  // The reader itself first: it must see a name in each shape a screen uses, and pass over code.
  const sample = [
    'import { x } from "@/lib/sales-marketing-intelligence/service";',
    'const flags = ["showRoiIntelligenceTab", "business_intelligence", "/admin/sales-marketing-intelligence"];',
    'const item = { key: "intelligence", label: "intelligence", href: "/a" };',
    "const heading = `${line} Intelligence`;",
    "export const Page = () => <Hero title={open ? \"Sales Intelligence\" : \"Sales\"}><p>People intelligence</p></Hero>;",
  ].join("\n");
  assert.deepEqual(
    visibleTextsWithTheWord("sample.tsx", sample).map((hit) => `${hit.line} ${hit.text}`),
    ["3 intelligence", "4 Intelligence", "5 Sales Intelligence", "5 People intelligence"],
    "the reader must catch a label, a template tail, a JSX attribute and JSX text, and must leave import paths, keys and addresses alone",
  );

  const files = [...walk(join(repoRoot, "src")), ...walk(join(repoRoot, "app"))].filter((file) => /\.(ts|tsx)$/.test(file));
  assert.ok(files.length > 1000, `the sweep must read the whole app, and it read ${files.length} files`);
  const seen = new Map<string, string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    if (!/intelligence/i.test(source)) continue;
    const relativePath = relative(repoRoot, file).split("\\").join("/");
    for (const { text, line } of visibleTextsWithTheWord(relativePath, source)) seen.set(`${relativePath} · ${text}`, `${relativePath}:${line}`);
  }
  assert.deepEqual(
    [...seen].filter(([key]) => !KEPT.includes(key)).map(([key, at]) => `${at} ${key.slice(key.indexOf(" · ") + 3)}`),
    [],
    'a name on a screen says "intelligence" again. The owner had every such name changed on 2026-12-23: say plainly what the page holds ' +
      "(ROI Dashboard, Double-Visit Analytics, Leave overlap)",
  );
  assert.deepEqual(
    KEPT.filter((key) => !seen.has(key)),
    [],
    "a kept text is gone from the app: take its line out of KEPT, so it does not excuse the next one",
  );

  // ── 2. The old address still opens the page ───────────────────────────────
  assert.ok(existsSync(join(repoRoot, "app", "(admin)", "admin", "roi-dashboard", "page.tsx")), "the ROI Dashboard page must exist at its new address");
  assert.ok(
    !existsSync(join(repoRoot, "app", "(admin)", "admin", "sales-marketing-intelligence", "page.tsx")),
    "the old address must hold no page of its own, or the two drift apart",
  );
  assert.deepEqual(
    redirectFor(OLD_ADDRESS),
    { destination: NEW_ADDRESS, permanent: true },
    "a saved link to the ROI page's old address must land on the ROI Dashboard, permanently",
  );
  assert.equal(redirectFor(NEW_ADDRESS), null, "nothing may redirect the ROI Dashboard itself away");

  // ── 3. A saved menu keeps its order ───────────────────────────────────────
  for (const [from, to] of Object.entries(MOVED_PAGE_HREFS)) {
    assert.deepEqual(
      redirectFor(from),
      { destination: to, permanent: true },
      `the moved page ${from} must be redirected to the same place the saved menus read it at`,
    );
  }
  const stored = layoutAt(OLD_ADDRESS);
  assert.deepEqual(withMovedPages(stored), layoutAt(NEW_ADDRESS), "a moved page must keep its place in every row, section and hidden list of a saved menu");
  assert.deepEqual(stored, layoutAt(OLD_ADDRESS), "reading a saved menu must not change the stored one");
  const older: PersonalNavigationLayout = { version: PERSONAL_LAYOUT_VERSION, strip: [], sections: [], hidden: [] };
  assert.deepEqual(withMovedPages(older), older, "a menu saved before the two rows existed must not gain empty ones: absent means something different from empty");

  // The two readers the menu is drawn from, against a stand-in database.
  await withPostgrestStandIn(
    { tables: { nav_personal_layout: [{ hr_id: "b-10", layout: layoutAt(OLD_ADDRESS) }] } },
    async () => {
      assert.deepEqual(await loadPersonalLayout("B-10"), layoutAt(NEW_ADDRESS), "the menu editor must open on the moved page's new address");
      assert.deepEqual(
        await loadEffectiveLayout("B-10"),
        { layout: layoutAt(NEW_ADDRESS), source: "personal" },
        "the menu must be drawn with the moved page still in its owner's own order",
      );
    },
  );
  await withPostgrestStandIn(
    { tables: { nav_personal_layout: [{ hr_id: COMPANY_DEFAULT_LAYOUT_KEY, layout: layoutAt(OLD_ADDRESS) }] } },
    async () => {
      assert.deepEqual(
        await loadEffectiveLayout("CN-0001"),
        { layout: layoutAt(NEW_ADDRESS), source: "company" },
        "the company's own menu must follow the moved page too",
      );
    },
  );
}
