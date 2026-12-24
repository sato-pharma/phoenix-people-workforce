/*
 * An open page never reloads itself on the dev server, so nothing typed into it is lost. DEV ONLY.
 *
 * WHY (owner, 2026-12-25: "Fix the page reloads"). Next reloads an open page in two cases that have nothing to do with it:
 *  - ANOTHER TAB OPENS. Next then sends its build number to every tab, and a tab that remembers an older one reloads. The
 *    number moves with every page anyone opens for the first time, so with two people or sessions on one dev server each
 *    kept reloading the other's page.
 *  - THE SERVER RESTARTS, after filling its memory or to take a new version: the page comes back to another build number.
 *
 * HOW. The door (scripts/dev-server-door.mjs) gives each page an id that says which run of the server it came from, and
 * says on the page's live connection whether it is "new", back "again", or from an "earlier" run. Here, inside Next's
 * process, the page hears a build number once, and never one it could mistake for a restart. A page from an earlier run
 * hears no live updates at all, because it could not apply them; its next move to another page is a full load (the door).
 *
 * WHAT IT COSTS: after a restart an open page stops picking up code edits by itself. Reload it once.
 */

export const PAGE_HEADER = "x-phoenix-door-page";

/** What only a page of this run can use: the news of a build, and the calls to fetch again or reload that follow one. */
const LIVE = new Set([
  "building",
  "built",
  "addedPage",
  "removedPage",
  "reloadPage",
  "serverComponentChanges",
  "staticParamsChanged",
  "middlewareChanges",
  "clientChanges",
  "serverOnlyChanges",
]);

/**
 * What an open page is sent instead of `data`: the same, a changed one, or null for nothing.
 * @param {{ page: string, synced?: boolean }} connection remembered from call to call
 * @param {unknown} data
 */
export function forOpenPage(connection, data) {
  const type = typeof data === "string" ? /^\{"type":"([\w-]+)"/.exec(data)?.[1] : undefined;
  if (!type) return data;
  if (type === "sync") {
    if (connection.synced) return null; // sent to every tab because another one opened
    connection.synced = true;
    if (connection.page === "new") return data;
    const { hash: _hash, ...rest } = JSON.parse(/** @type {string} */ (data));
    return JSON.stringify(rest);
  }
  return connection.page === "earlier" && LIVE.has(type) ? null : data;
}

/**
 * Puts `forOpenPage` between Next and its live connections.
 * @param {{ prototype: { send: Function }, WebSocketServer: { prototype: { handleUpgrade: Function } } }} WebSocket Next's own copy of `ws`
 */
export function keepPagesOpen(WebSocket) {
  const PAGE = Symbol("phoenix.openPage");
  const { send } = WebSocket.prototype;
  const { handleUpgrade } = WebSocket.WebSocketServer.prototype;
  WebSocket.WebSocketServer.prototype.handleUpgrade = function (req, socket, head, done) {
    return handleUpgrade.call(this, req, socket, head, (client, ...rest) => {
      const page = req.headers[PAGE_HEADER];
      if (page) client[PAGE] = { page: String(page) };
      return done(client, ...rest);
    });
  };
  WebSocket.prototype.send = function (data, ...rest) {
    const kept = this[PAGE] ? forOpenPage(this[PAGE], data) : data;
    return kept === null ? undefined : send.call(this, kept, ...rest);
  };
}
