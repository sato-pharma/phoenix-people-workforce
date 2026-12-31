/*
 * The dev server's front door: a page asked for during a memory restart waits for it instead of failing. DEV ONLY.
 *
 * WHY (owner, 2026-12-24: "Make pages wait"). Under its heap cap the dev server restarts itself after some 14 to 30
 * different pages (scripts/dev-server-graceful-restart.mjs). While it was away nothing listened on port 3000, so every page
 * opened then failed with "connection refused", and a page still loading at a hard stop was cut off.
 *
 * HOW. The launcher outlives those restarts, so it holds the public port and passes every request to Next on a private
 * loopback port. When Next is away, a request waits until it answers again. A page cut before its first byte is asked for
 * again; a save never is, because it may already have happened. While a restart is due, new requests are held, so the open
 * ones finish and the server restarts at a quiet moment.
 *
 * Next itself must not notice: it builds `request.url` from the port it listens on, so scripts/dev-server-door-child.mjs
 * moves the listener inside its process while Next goes on seeing the public port.
 *
 * An open page is not reloaded by a restart either, nor by another tab opening: scripts/dev-server-open-pages.mjs. For
 * that the door gives every page an id, of which the first half names the run of the server it came from.
 *
 * PHOENIX_DEV_DOOR=0 turns it off. Pinned by tests/dev-server-door.test.ts.
 */
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { PAGE_HEADER } from "./dev-server-open-pages.mjs";

export const DOOR_PATH = "/__phoenix-dev-door";
/** The longest a request waits for a server that is away; a restart takes seconds. */
export const MAX_AWAY_MS = 120_000;
/** The longest new requests are held for a restart that is due: the graceful restart's own limit (MAX_WAIT_MS). */
export const MAX_HOLD_MS = 20_000;
/** A page that takes the server down each time is not asked for without end. */
export const MAX_REPEATS = 2;
const RETRY_MS = 200;
/** Next's names: the id a page is given (at most 8 hex digits), and the page a request comes from. */
const REQUEST_ID = "x-nextjs-request-id";
const FROM_PAGE = "x-nextjs-html-request-id";
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "expect"]);

/** The port Next was asked for: --port / -p, then PORT, then Next's own 3000. */
export function publicPort(args, env) {
  const inline = args.find((arg) => /^(--port|-p)=/.test(arg));
  const index = args.findIndex((arg) => arg === "--port" || arg === "-p");
  const port = Number(inline ? inline.split("=")[1] : index >= 0 ? args[index + 1] : env.PORT || 3000);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : null;
}

/** A loopback port nobody holds, for Next's own listener. */
export function freePort(host = "127.0.0.1") {
  return new Promise((done, fail) => {
    const probe = net.createServer().once("error", fail);
    probe.listen(0, host, () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
      probe.close(() => done(port));
    });
  });
}

const keepHeaders = (raw, drop) => {
  const kept = [];
  for (let i = 0; i < raw.length; i += 2) if (!drop.has(raw[i].toLowerCase())) kept.push(raw[i], raw[i + 1]);
  return kept;
};

const pathOf = (url) => {
  try {
    return new URL(url ?? "", "http://n").pathname;
  } catch {
    return null;
  }
};

/** The page ids of one run of the server, and what a page that connects is to that run. */
export function pageIds() {
  let run = randomBytes(2).toString("hex");
  let count = randomBytes(2).readUInt16BE();
  /** @type {Set<string>} */
  const connected = new Set();
  const ofThisRun = (id) => typeof id === "string" && id.length === 8 && id.startsWith(run);
  return {
    /** The server started again: every id given so far is from an earlier run. */
    startRun() {
      const last = run;
      while (run === last) run = randomBytes(2).toString("hex");
      connected.clear();
    },
    next: () => run + (count = (count + 1) % 0x1_00_00).toString(16).padStart(4, "0"),
    ofThisRun,
    /** @returns {"new" | "again" | "earlier"} */
    connect(id) {
      if (!ofThisRun(id)) return "earlier";
      if (connected.has(id)) return "again";
      connected.add(id);
      return "new";
    },
  };
}

/**
 * Listens on the public port. Rejects when that port is taken.
 * @param {{ port: number, serverPort: number, token: string, host?: string, log?: (line: string) => unknown, maxAwayMs?: number, maxHoldMs?: number }} options
 */
export async function startDoor({ port, serverPort, token, host = "127.0.0.1", log = console.warn, maxAwayMs = MAX_AWAY_MS, maxHoldMs = MAX_HOLD_MS }) {
  /** @type {{ heldUntilMs: number, awaySinceMs: number | null, waited: number }} */
  const state = { heldUntilMs: 0, awaySinceMs: null, waited: 0 };
  const ids = pageIds();

  /** @returns {Promise<import("node:net").Socket | null>} */
  const connect = () =>
    new Promise((done) => {
      const socket = net.connect(serverPort, host);
      socket.once("connect", () => done(socket));
      socket.on("error", () => done(null)); // stays on: an unhandled one would end the launcher, and the server with it
    });

  /** A connection to Next, waiting out a hold and a restart. Null once the caller has gone or the wait is over. */
  const reach = async (gone) => {
    const deadline = Date.now() + maxAwayMs;
    let counted = false;
    while (!gone() && Date.now() < deadline) {
      if (Date.now() < state.heldUntilMs) {
        await sleep(RETRY_MS);
        continue;
      }
      const socket = await connect();
      if (socket) {
        if (state.awaySinceMs !== null && state.waited > 0) {
          log(`[dev-server] back after ${((Date.now() - state.awaySinceMs) / 1000).toFixed(1)} s; ${state.waited} request(s) waited instead of failing`);
        }
        state.awaySinceMs = null;
        state.waited = 0;
        if (!gone()) return socket;
        socket.destroy();
        return null;
      }
      state.awaySinceMs ??= Date.now();
      if (!counted) state.waited += 1;
      counted = true;
      await sleep(RETRY_MS);
    }
    return null;
  };

  /** One attempt. "lost" means Next went away before a single byte of the answer. */
  const pass = (req, res, socket, hasBody) =>
    new Promise((done) => {
      let answered = false;
      const headers = keepHeaders(req.rawHeaders, HOP_BY_HOP);
      // Named here, once the server that will answer is known: a page held through a restart belongs to the new run.
      const isPage = !req.headers[REQUEST_ID] && req.method === "GET" && String(req.headers.accept).includes("text/html");
      if (isPage) headers.push(REQUEST_ID, ids.next());
      const upstream = http.request({
        createConnection: () => socket,
        method: req.method,
        path: req.url,
        headers,
        setHost: false,
      });
      const clientGone = () => upstream.destroy();
      res.once("close", clientGone);
      upstream.on("response", (answer) => {
        answered = true;
        res.writeHead(answer.statusCode, answer.statusMessage, keepHeaders(answer.rawHeaders, new Set([...HOP_BY_HOP, "transfer-encoding"])));
        res.flushHeaders();
        answer.pipe(res);
        answer.on("error", () => res.destroy()); // cut in the middle: the browser must see it, never a short page that looks whole
        answer.on("close", () => done("answered"));
      });
      upstream.on("error", () => {
        res.off("close", clientGone);
        if (answered) res.destroy();
        done(answered ? "answered" : "lost");
      });
      if (hasBody) req.pipe(upstream);
      else upstream.end();
    });

  const refuse = (res, text) => {
    if (res.headersSent || res.destroyed) return res.destroy();
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "5" });
    res.end(`${text}\n`);
  };

  const server = http.createServer(async (req, res) => {
    if (req.url?.startsWith(`${DOOR_PATH}/`)) {
      if (req.headers["x-phoenix-door"] !== token) return void res.writeHead(404).end();
      if (req.url === `${DOOR_PATH}/started`) ids.startRun();
      state.heldUntilMs = req.url === `${DOOR_PATH}/hold` ? Date.now() + maxHoldMs : 0;
      return void res.writeHead(204).end();
    }
    // A page from an earlier run moves to another page. It cannot load that page's parts, so it is told to open it in full:
    // Next's router does that for any answer that is not its own format.
    const from = req.headers[FROM_PAGE];
    if (req.headers.rsc && from && !ids.ofThisRun(from) && pathOf(req.headers.referer) !== pathOf(req.url)) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      return void res.end();
    }
    let gone = false;
    res.once("close", () => (gone = true));
    const hasBody = req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;
    const repeatable = !hasBody && (req.method === "GET" || req.method === "HEAD");
    for (let repeats = 0; ; repeats += 1) {
      const socket = await reach(() => gone);
      if (gone) return;
      if (!socket) return refuse(res, "The dev server did not come back in time. Look at its log.");
      if ((await pass(req, res, socket, hasBody)) !== "lost" || gone) return;
      if (!repeatable) return refuse(res, "The dev server restarted during this save. Check whether it was saved before you press again.");
      if (repeats >= MAX_REPEATS) return refuse(res, "The dev server stopped each time it opened this page. Look at its log.");
    }
  });

  // The browser's live-reload connection.
  server.on("upgrade", async (req, client, head) => {
    client.on("error", () => client.destroy());
    const socket = await reach(() => client.destroyed);
    if (!socket) return void client.destroy();
    socket.on("error", () => client.destroy());
    socket.on("close", () => client.destroy());
    client.on("close", () => socket.destroy());
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    const kept = keepHeaders(req.rawHeaders, new Set([PAGE_HEADER]));
    for (let i = 0; i < kept.length; i += 2) lines.push(`${kept[i]}: ${kept[i + 1]}`);
    lines.push(`${PAGE_HEADER}: ${ids.connect(new URL(req.url ?? "", "http://n").searchParams.get("id"))}`);
    socket.write(`${lines.join("\r\n")}\r\n\r\n`, "latin1");
    if (head.length > 0) socket.write(head);
    socket.pipe(client).pipe(socket);
  });

  server.requestTimeout = 0;
  server.keepAliveTimeout = 60_000;
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => {
      server.off("error", fail);
      done(undefined);
    });
  });
  return { server, state };
}
