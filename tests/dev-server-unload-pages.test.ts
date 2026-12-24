// A page `next dev` drops leaves the server's memory too (owner, 2026-12-24: "Fix the restarts"). Next clears its
// require cache only for the pages still in the build, so a dropped page stayed loaded until the 3 GB dev server
// restarted itself; and a page it did clear stayed in memory through the shared files it had loaded first. Driven here
// with real files, Next's own deleteCache and a real garbage collection.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { releaseClearedParents, UnloadDroppedPagesPlugin } from "../scripts/dev-server-unload-pages.mjs";

const nodeRequire = createRequire(import.meta.url);

function testADroppedPageIsUnloaded() {
  const outputPath = realpathSync(mkdtempSync(join(tmpdir(), "phx-unload-pages-")));
  try {
    const shared = join(outputPath, "shared.js");
    writeFileSync(shared, "module.exports = {};\n");
    const load = (entry: string, source = "module.exports = {};\n") => {
      const file = join(outputPath, `${entry}.js`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, source);
      nodeRequire(file);
      return () => nodeRequire.cache[file] !== undefined;
    };
    const leaveLoaded = load("app/leave/page", 'require("../../shared.js"); module.exports = {};\n');
    const salesLoaded = load("app/sales/page");
    const middlewareLoaded = load("middleware");

    type Build = { entrypoints: Map<string, unknown>; errors: unknown[]; outputOptions: { path: string } };
    let afterEmit: ((build: Build) => void) | null = null;
    new UnloadDroppedPagesPlugin().apply({
      hooks: { afterEmit: { tap: (_options: { name: string; stage: number }, run: (build: Build) => void) => { afterEmit = run; } } },
    });
    const build = (entries: string[], errors: unknown[] = []) =>
      afterEmit!({ entrypoints: new Map(entries.map((entry) => [entry, {}])), errors, outputOptions: { path: outputPath } });

    build(["middleware", "app/leave/page", "app/sales/page"]);
    assert.deepEqual([leaveLoaded(), salesLoaded()], [true, true], "a page still in the build stays loaded");

    build([], [new Error("a syntax error")]);
    assert.deepEqual([leaveLoaded(), salesLoaded()], [true, true], "a failed build drops nothing");

    build(["app/sales/page"]);
    assert.equal(leaveLoaded(), false, "the dropped page is unloaded");
    assert.equal(salesLoaded(), true, "the page still in the build is left alone");
    assert.equal(middlewareLoaded(), true, "only pages are unloaded, never the middleware");
    const sharedFile = nodeRequire.cache[shared] as { parent?: unknown };
    assert.equal(sharedFile.parent, undefined, "and the shared file it loaded no longer points at it (Next alone leaves null)");
  } finally {
    rmSync(outputPath, { recursive: true, force: true });
  }
}

async function testAClearedPageLeavesMemory() {
  const { deleteCache } = nodeRequire("next/dist/server/dev/require-cache") as { deleteCache: (files: string[]) => void };
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc") as () => void;
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "phx-release-pages-")));
  const page = join(folder, "page.js");
  const shared = join(folder, "shared.js");
  // Loaded from a file that is itself in the cache, as Next loads a page: a createRequire() parent is not, and keeps its children.
  const loader = join(folder, "loader.js");
  const stillInMemory = async (ref: WeakRef<object>) => {
    for (let round = 0; round < 10 && ref.deref(); round += 1) {
      await new Promise((done) => setTimeout(done, 10));
      collect();
    }
    return ref.deref() !== undefined;
  };
  try {
    writeFileSync(shared, "module.exports = { shared: true };\n");
    writeFileSync(page, 'require("./shared.js"); module.exports = { page: true };\n');
    writeFileSync(loader, "module.exports = (file) => require(file);\n");
    const load = nodeRequire(loader) as (file: string) => object;
    const pageInMemory = (() => new WeakRef(load(page)))();
    const before = nodeRequire.cache[shared]!;
    const { exports, id, filename, children, path } = before;

    deleteCache([page]);
    assert.equal(nodeRequire.cache[page], undefined, "Next cleared the page");
    assert.equal(await stillInMemory(pageInMemory), true, "Node still holds it through the shared file; once it does not, releaseClearedParents can go");

    assert.ok(releaseClearedParents() >= 1, "the shared file's link is cut");
    assert.equal(await stillInMemory(pageInMemory), false, "the page has left memory");

    const after = nodeRequire.cache[shared]!;
    assert.equal(after, before, "the shared file itself is never loaded again");
    assert.equal(nodeRequire(shared), exports, "and still gives the very same contents");
    assert.deepEqual([after.id, after.filename, after.path, after.loaded], [id, filename, path, true]);
    assert.equal(after.children, children);
    assert.equal(releaseClearedParents({ [shared]: after }), 0, "a file is released once, not at every build");
  } finally {
    deleteCache([page, shared, loader]);
    rmSync(folder, { recursive: true, force: true });
  }
}

function testTheConfigAndTheInstalledNext() {
  const config = readFileSync(resolve("next.config.ts"), "utf8");
  assert.match(config, /if \(dev && isServer\) config\.plugins = \[\.\.\.\(config\.plugins \?\? \[\]\), new UnloadDroppedPagesPlugin\(\)\];/, "the dev server's own builds, never production's");

  const nextDir = dirname(nodeRequire.resolve("next/package.json"));
  const reloader = readFileSync(join(nextDir, "dist", "build", "webpack", "plugins", "nextjs-require-cache-hot-reloader.js"), "utf8");
  assert.match(reloader, /for \(const entry of compilation\.entrypoints\.keys\(\)\)/, "Next still clears only the pages in the build; once it clears dropped ones too, this plugin can go");
}

export async function runDevServerUnloadPagesTests() {
  testADroppedPageIsUnloaded();
  await testAClearedPageLeavesMemory();
  testTheConfigAndTheInstalledNext();
}
