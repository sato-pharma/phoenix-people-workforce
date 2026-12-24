/*
 * Lets go of the pages the dev server has dropped or rebuilt. DEV ONLY.
 *
 * WHY (owner, 2026-12-24: "Fix the restarts"). Going through the admin pages filled the office PC's 3 GB dev server after
 * about 14 to 20 pages, and it restarted under whatever was loading. The pages were never let go, for two reasons:
 *
 * 1. After a build Next clears its require cache only of the pages STILL in the build
 *    (nextjs-require-cache-hot-reloader.js), so a page `next dev` dropped stayed loaded. Those are unloaded here.
 * 2. A page Next does clear stayed in memory all the same. Every file Node loads privately remembers the file that first
 *    required it, so a shared library file that stays loaded keeps the first page that used it, with that build's whole
 *    webpack runtime. Measured after 22 pages: 2 pages in the cache, 30 page bundles and 24 runtimes in memory. Next resets
 *    `parent` to null on such a file, but not Node's second, private link (module_last_parent), which nothing can set from
 *    outside. Running Node's own Module constructor again on the file resets it; every public field is put back as it was,
 *    in the same tick, and Node reads the link only for the wording of an error or a warning.
 */
import Module, { createRequire } from "node:module";
import path from "node:path";

const PLUGIN = "PhoenixUnloadDroppedPages";
const isPage = (entry) => entry.startsWith("app/") || entry.startsWith("pages/");

/** Cuts the private link from each loaded file to a page or runtime Next has cleared. Returns how many were cut. */
export function releaseClearedParents(cache = createRequire(import.meta.url).cache, main = process.mainModule) {
  let released = 0;
  for (const loadedFile of Object.values(cache)) {
    // null is what Next's deleteCache leaves on a file whose parent it cleared; released once, it reads undefined.
    if (!loadedFile?.loaded || loadedFile.parent !== null || loadedFile === main) continue;
    const { id, path: folder, exports, filename, loaded, children } = loadedFile;
    Module.call(loadedFile, id);
    Object.assign(loadedFile, { path: folder, exports, filename, loaded, children });
    released += 1;
  }
  return released;
}

export class UnloadDroppedPagesPlugin {
  /** @param {{ deleteCache?: (files: string[]) => void }} [options] */
  constructor({ deleteCache } = {}) {
    this.deleteCache = deleteCache ?? createRequire(import.meta.url)("next/dist/server/dev/require-cache").deleteCache;
    /** @type {Set<string>} */
    this.loaded = new Set();
  }

  apply(compiler) {
    // stage: after Next's own clean-up on the same hook, whose cleared pages are released here too.
    compiler.hooks.afterEmit.tap({ name: PLUGIN, stage: 1000 }, (compilation) => {
      // A build that failed can come out with no pages at all: that is not every page being dropped.
      if (!(compilation.errors?.length > 0)) {
        const now = new Set([...compilation.entrypoints.keys()].filter(isPage));
        const dropped = [...this.loaded].filter((entry) => !now.has(entry));
        this.loaded = now;
        if (dropped.length > 0) this.deleteCache(dropped.map((entry) => path.join(compilation.outputOptions.path, `${entry}.js`)));
      }
      releaseClearedParents();
    });
  }
}
