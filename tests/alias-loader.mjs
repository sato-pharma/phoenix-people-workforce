// 🔴 EVERY FUNCTION HERE ANSWERS AT ONCE, NEVER WITH A PROMISE OF ITS OWN (31 Dec 2026, owner: "Speed up test
// loading"). tests/register-alias-loader.mjs runs them in the main thread, where a hook must answer
// synchronously; scripts/needs-you-fit-loader.mjs, scripts/post-deploy-errors.mjs and the evals run the
// same ones in Node's hooks thread, which takes a plain answer too. One set of rules, both routes.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = process.cwd();
const aliasRoots = ["", "src"];
const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const emailStubs = new Map([
  ["@/emails/general-notification", "tests/stubs/general-notification.ts"],
  ["@/emails/phoenix-email-layout", "tests/stubs/phoenix-email-layout.ts"],
  // `next/cache` has no runtime equivalent under plain-Node type-stripping. Stub it
  // (both specifier forms) so any domain module importing it loads under test.
  ["next/cache", "tests/stubs/next-cache.ts"],
  ["next/cache.js", "tests/stubs/next-cache.ts"],
]);

const hasExtension = (value) => path.extname(value) !== "";

// Where each path was found. One import tries up to 28 names, and a big page asks for the same few hundred
// files thousands of times. Only a file that was FOUND is remembered: a test may write one it missed before.
const found = new Map();

function resolveFile(basePath) {
  const known = found.get(basePath);
  if (known) return known;

  const candidates = [];

  if (hasExtension(basePath)) {
    candidates.push(basePath);
  } else {
    for (const ext of extensions) {
      candidates.push(`${basePath}${ext}`);
    }
    for (const ext of extensions) {
      candidates.push(path.join(basePath, `index${ext}`));
    }
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const url = pathToFileURL(candidate).href;
      found.set(basePath, url);
      return url;
    }
  }

  return null;
}

function resolveAlias(specifier) {
  const relativePath = specifier.replace(/^@\//, "");

  for (const root of aliasRoots) {
    const resolved = resolveFile(path.resolve(projectRoot, root, relativePath));
    if (resolved) return resolved;
  }

  return null;
}

function resolveRelative(specifier, parentURL) {
  if (!parentURL || !specifier.startsWith(".")) return null;

  const parentPath = fileURLToPath(parentURL);
  return resolveFile(path.resolve(path.dirname(parentPath), specifier));
}

export function resolve(specifier, context, nextResolve) {
  // This runner is a server environment. Use Next's own server-side marker implementation;
  // the production browser compiler still rejects imports of `server-only` modules.
  if (specifier === "server-only") return nextResolve("next/dist/compiled/server-only/empty.js", context);
  if (specifier === "next/server" || specifier === "next/headers") {
    return nextResolve(`${specifier}.js`, context);
  }

  const stubPath = emailStubs.get(specifier);
  if (stubPath) {
    return { shortCircuit: true, url: pathToFileURL(path.resolve(projectRoot, stubPath)).href };
  }

  const resolved = specifier.startsWith("@/")
    ? resolveAlias(specifier)
    : resolveRelative(specifier, context.parentURL);

  if (resolved) {
    return { url: resolved, shortCircuit: true };
  }

  return nextResolve(specifier, context);
}

/**
 * JSON imported as a plain module.
 *
 * Next's bundler turns `import map from "./x.json"` into a default export; raw Node under
 * type-stripping demands `with { type: "json" }` and throws ERR_IMPORT_ATTRIBUTE_MISSING without
 * it. That single difference made every module holding a committed data file untestable —
 * src/lib/business-review/portal-scope.ts, which decides what each role may see, among them.
 *
 * Parsed at runtime rather than inlined into the source string, so a value that is valid JSON but
 * awkward JS cannot change meaning on the way through.
 */
export function load(url, context, nextLoad) {
  if (url.endsWith(".json") && context.importAttributes?.type !== "json") {
    const source = readFileSync(fileURLToPath(url), "utf8");
    return {
      format: "module",
      shortCircuit: true,
      source: `export default JSON.parse(${JSON.stringify(source)});`,
    };
  }
  return nextLoad(url, context);
}
