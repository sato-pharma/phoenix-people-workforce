/*
 * A page on the dev server keeps finding its own parts while other pages compile. DEV ONLY.
 *
 * WHY (owner, 2026-12-25: "Fix the page errors"). Pages opened with "Cannot read properties of undefined (reading
 * 'call')": 511 times over about 7,800 pages in the spare laptop's log, 170 of them on /admin, the slowest page.
 * Next keeps the function that finds a page's parts in ONE global place, and each page that starts to draw puts its own
 * there. After every compile it also drops the code it had loaded, so the next page's function knows that page alone. A
 * page still waiting for its data then asked the other page's function for its own part, and there was none.
 *
 * HOW. Each request keeps the function it put there, for as long as it is being answered. Everything the request starts
 * finds it again through Node's AsyncLocalStorage. Outside a request it is the last one set, as before. It is let go when
 * the answer ends: a connection opened while a page was drawn outlives the page, and would hold its code in memory.
 *
 * Pinned by tests/dev-server-page-parts.test.ts, which runs Next's own installer.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/** Next's names: server/app-render/install-global-module-loading-handlers.js. */
export const PART_FINDERS = ["__next_require__", "__next_chunk_load__"];

/**
 * @param {Record<string, unknown>} target where Next keeps them: globalThis
 * @returns {<T>(res: { once(event: "close", done: () => void): unknown }, answer: () => T) => T} answers one request
 */
export function keepPageParts(target = globalThis) {
  /** @type {AsyncLocalStorage<Map<string, unknown>>} */
  const requests = new AsyncLocalStorage();
  for (const name of PART_FINDERS) {
    let last = target[name];
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => requests.getStore()?.get(name) ?? last,
      set(finder) {
        last = finder;
        requests.getStore()?.set(name, finder);
      },
    });
  }
  return (res, answer) => {
    const own = new Map();
    res.once("close", () => own.clear());
    return requests.run(own, answer);
  };
}
