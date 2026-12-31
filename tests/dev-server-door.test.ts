// A page opened while the dev server restarts itself waits for it (owner, 2026-12-24: "Make pages wait"). Everything runs
// on real sockets: the door alone, its half inside Next's process, and the real launcher over a stand-in for `next dev`
// that exits with Next's restart code and comes back.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { DOOR_PATH, MAX_HOLD_MS, MAX_REPEATS, freePort, pageIds, publicPort, startDoor } from "../scripts/dev-server-door.mjs";
import { MAX_WAIT_MS, installGracefulRestart } from "../scripts/dev-server-graceful-restart.mjs";
import { PAGE_HEADER, forOpenPage, keepPagesOpen } from "../scripts/dev-server-open-pages.mjs";

type Answer = { status: number; body: string; headers: http.IncomingHttpHeaders };

// node's own client, never the global fetch: other suites in this process leave a stub in its place.
function ask(port: number, path: string, options: http.RequestOptions = {}, body?: string): Promise<Answer> {
  return new Promise((done, fail) => {
    const call = http.request({ host: "127.0.0.1", port, path, agent: false, timeout: 15_000, ...options }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, body: text, headers: res.headers }));
      res.on("error", fail);
    });
    call.on("timeout", () => call.destroy(new Error(`${path} timed out`)));
    call.on("error", fail);
    call.end(body);
  });
}

const listen = (server: http.Server, port: number) => new Promise<void>((done) => server.listen(port, "127.0.0.1", () => done()));
const stop = (server: http.Server) => {
  server.closeAllConnections();
  return new Promise<void>((done) => server.close(() => done()));
};

function testThePort() {
  assert.equal(publicPort(["--port", "3100"], {}), 3100);
  assert.equal(publicPort(["--port=3101"], { PORT: "9" }), 3101);
  assert.equal(publicPort(["-p", "3102"], {}), 3102);
  assert.equal(publicPort([], { PORT: "3103" }), 3103);
  assert.equal(publicPort([], {}), 3000, "Next's own default");
  assert.equal(publicPort(["--port", "abc"], {}), null, "a port Next will refuse is left to Next");
  assert.equal(MAX_HOLD_MS, MAX_WAIT_MS, "new requests are held exactly as long as the restart may wait");
}

async function testTheDoor() {
  const port = await freePort();
  const serverPort = await freePort();
  const lines: string[] = [];
  const door = await startDoor({ port, serverPort, token: "secret", log: (line: string) => lines.push(line), maxAwayMs: 4_000 });
  const seen: string[] = [];
  let cuts = 0;
  const makeServer = () => {
    const next = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      if (req.url === "/cut-once" && cuts++ === 0) return void req.socket.destroy();
      if (req.url === "/always-cut" || req.url === "/save-cut") return void req.socket.destroy();
      if (req.url === "/half") {
        res.write("half"); // no length given, as a streamed page: only the broken connection says it is not whole
        return void setTimeout(() => req.socket.destroy(), 30);
      }
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        res.writeHead(201, "Made", [["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"]].flat());
        res.end(`${req.method} ${req.headers.host} ${body}`);
      });
    });
    next.on("upgrade", (req, socket) => {
      socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
      socket.on("data", (data: Buffer) => socket.write(`echo ${data.toString()} ${req.headers.upgrade}`));
      socket.on("end", () => socket.end()); // half-open by default: without this the stand-in never closes
      socket.on("error", () => {});
    });
    return next;
  };
  let next = makeServer();
  try {
    await assert.rejects(startDoor({ port, serverPort, token: "x" }), { code: "EADDRINUSE" }, "a taken port is reported, so the launcher can go on without the door");

    // Away: the page waits, and so does a save, which has not left the door yet.
    const waiting = [ask(port, "/page"), ask(port, "/save", { method: "POST", headers: { "Content-Length": "5" } }, "hello")];
    await sleep(500);
    assert.deepEqual(seen, [], "nothing answers yet, and nobody has been refused");
    await listen(next, serverPort);
    const [page, save] = await Promise.all(waiting);
    assert.equal(page!.status, 201);
    assert.equal(page!.body, `GET 127.0.0.1:${port} `, "Next sees the address the browser asked for");
    assert.deepEqual(page!.headers["set-cookie"], ["a=1", "b=2"], "two cookies stay two cookies");
    assert.equal(save!.body, `POST 127.0.0.1:${port} hello`, "a save waits too and arrives whole");
    assert.ok(lines.some((line) => /2 request\(s\) waited instead of failing/.test(line)), `the log says so: ${lines.join(" | ")}`);

    seen.length = 0;
    assert.equal((await ask(port, "/cut-once")).status, 201, "a page cut before its first byte is asked for again");
    assert.deepEqual(seen, ["GET /cut-once", "GET /cut-once"]);

    seen.length = 0;
    const lostSave = await ask(port, "/save-cut", { method: "POST", headers: { "Content-Length": "1" } }, "x");
    assert.equal(lostSave.status, 503);
    assert.match(lostSave.body, /Check whether it was saved/);
    assert.deepEqual(seen, ["POST /save-cut"], "a save is NEVER sent twice: it may already have happened");

    seen.length = 0;
    assert.equal((await ask(port, "/always-cut")).status, 503, "a page that kills the server each time is given up on");
    assert.equal(seen.length, MAX_REPEATS + 1);

    await assert.rejects(ask(port, "/half"), "an answer cut in the middle must not look like a whole page");

    // Held while a restart is due.
    assert.equal((await ask(port, `${DOOR_PATH}/hold`)).status, 404, "only the server itself can close the door");
    const word = (name: string) => ask(port, `${DOOR_PATH}/${name}`, { headers: { "x-phoenix-door": "secret" } });
    assert.equal((await word("hold")).status, 204);
    seen.length = 0;
    const held = ask(port, "/held");
    await sleep(500);
    assert.deepEqual(seen, [], "held at the door while the open pages finish");
    await word("open");
    assert.equal((await held).status, 201);

    // Live reload.
    const socket = net.connect(port, "127.0.0.1");
    socket.write(`GET /_next/webpack-hmr HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`);
    const heard = await new Promise<string>((done) => {
      let text = "";
      socket.on("data", (data) => {
        const first = text === "";
        text += data.toString();
        if (first) socket.write("ping");
        if (text.includes("echo")) done(text);
      });
    });
    socket.destroy();
    assert.match(heard, /^HTTP\/1\.1 101[\s\S]*echo ping websocket$/);

    // Never back.
    await stop(next);
    const late = await ask(port, "/never");
    assert.equal(late.status, 503, "a server that does not come back is said, not waited for without end");

    next = makeServer();
    await listen(next, serverPort);
    assert.equal((await ask(port, "/after")).status, 201);
  } finally {
    await stop(next).catch(() => {});
    await stop(door.server);
  }
}

function testTheRestartTellsTheDoor() {
  const words: string[] = [];
  const heap = { used_heap_size: 85, heap_size_limit: 100 };
  const hook = installGracefulRestart({
    serverPrototypes: [Object.create(http.Server.prototype)],
    getHeapStatistics: () => heap,
    exit: () => words.push("exit"),
    tellDoor: (word: string) => words.push(word),
    log: () => {},
    now: () => 0,
    intervalMs: 3_600_000,
  });
  assert.ok(hook);
  hook.state.inFlight = 1;
  hook.check();
  hook.check();
  assert.deepEqual(words, ["hold"], "told once, when the wait starts");
  heap.used_heap_size = 50;
  hook.check();
  assert.deepEqual(words, ["hold", "open"], "memory came back by itself: the door opens");
  heap.used_heap_size = 85;
  hook.check();
  hook.state.inFlight = 0;
  hook.check();
  assert.deepEqual(words, ["hold", "open", "hold", "exit"]);
  hook.uninstall();
}

/** The real launcher, over a `next` that forks start-server.js and brings it back on exit code 77, as Next does. */
async function testTheLauncherThroughARestart() {
  const root = mkdtempSync(join(tmpdir(), "phx dev door ")); // a space, as in this checkout's own path
  const files = ["dev-server.mjs", "dev-server-heap-cap.mjs", "dev-server-exit-reason.mjs", "dev-server-lean.mjs", "dev-server-door.mjs", "dev-server-door-child.mjs", "dev-server-open-pages.mjs", "dev-server-page-parts.mjs"];
  mkdirSync(join(root, "scripts"));
  for (const file of files) copyFileSync(resolve("scripts", file), join(root, "scripts", file));
  const bin = join(root, "node_modules", "next", "dist", "bin");
  const lib = join(root, "node_modules", "next", "dist", "server", "lib");
  mkdirSync(bin, { recursive: true });
  mkdirSync(lib, { recursive: true });
  writeFileSync(
    join(bin, "next"),
    `const { fork } = require("node:child_process");
const port = process.argv[process.argv.indexOf("--port") + 1];
const start = () => fork(${JSON.stringify(join(lib, "start-server.js"))}, [port]).on("exit", (code) => (code === 77 ? start() : process.exit(code ?? 1)));
start();
`,
  );
  writeFileSync(
    join(lib, "start-server.js"),
    `const http = require("node:http");
const port = Number(process.argv[2]);
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/page/")) {
    globalThis.__next_require__ = () => req.url;
    return setTimeout(() => res.end(globalThis.__next_require__()), req.url === "/page/slow" ? 500 : 0);
  }
  if (req.url === "/restart") return res.end("restarting", () => setTimeout(() => process.exit(77), 30));
  res.end(JSON.stringify({ pid: process.pid, port: server.address().port, host: req.headers.host }));
});
setTimeout(() => server.listen(port, "127.0.0.1"), 400);
`,
  );
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env, PHOENIX_ALLOW_MULTIPLE_DEV_SERVERS: "1" };
  for (const key of ["NODE_OPTIONS", "PHOENIX_DEV_BIND_ALL", "PHOENIX_DEV_BUNDLER", "PHOENIX_DEV_DOOR", "PORT"]) delete env[key];
  const launcher = spawn(process.execPath, [join(root, "scripts", "dev-server.mjs"), "--port", String(port)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  launcher.stdout.on("data", (data) => (output += data));
  launcher.stderr.on("data", (data) => (output += data));
  for (const stream of [launcher.stdout, launcher.stderr]) stream.on("error", () => {}); // Windows resets the pipe of a killed process
  const ended = new Promise<void>((done) => launcher.once("exit", () => done()));
  const page = async () => {
    const answer = await ask(port, "/page");
    return JSON.parse(answer.body) as { pid: number; port: number; host: string };
  };
  let serverPid = 0;
  try {
    for (let i = 0; i < 200 && !output.includes("pages wait through a restart"); i += 1) await sleep(50);
    assert.match(output, /pages wait through a restart/, output);
    const first = await page();
    assert.equal(first.port, port, "Next must believe it listens on the public port, or every address it builds is wrong");
    // Each request keeps its own page's parts (scripts/dev-server-page-parts.mjs).
    const [slow] = await Promise.all([ask(port, "/page/slow"), sleep(150).then(() => ask(port, "/page/fast"))]);
    assert.equal(slow.body, "/page/slow", "another page opened while it was still being drawn");

    for (let round = 0; round < 2; round += 1) {
      assert.equal((await ask(port, "/restart")).body, "restarting");
      await sleep(120); // gone by now, and the next one listens only after 400 ms
      const pages = await Promise.all([page(), page(), page()]);
      assert.notEqual(pages[0]!.pid, first.pid, "the server really was replaced, and all three pages waited for the new one");
      serverPid = pages[0]!.pid;
    }

    // Stopping "by port" ends only the launcher: the server behind it must not live on unseen.
    launcher.kill("SIGKILL");
    await ended;
    const alive = () => {
      try {
        return process.kill(serverPid, 0);
      } catch {
        return false;
      }
    };
    for (let i = 0; i < 100 && alive(); i += 1) await sleep(100);
    assert.equal(alive(), false, "the server ends once its door is gone");
  } finally {
    launcher.kill("SIGKILL");
    if (serverPid) spawnSync(process.execPath, ["-e", `try{process.kill(${serverPid},"SIGKILL")}catch{}`]);
    for (let i = 0; i < 20; i += 1) {
      try {
        rmSync(root, { recursive: true, force: true });
        break;
      } catch {
        await sleep(200); // Windows frees the folder a moment after the last process ends
      }
    }
  }
}

function testTheInstalledNext() {
  const nextDir = dirname(createRequire(import.meta.url).resolve("next/package.json"));
  const read = (file: string) => readFileSync(join(nextDir, "dist", ...file.split("/")), "utf8");
  const server = read("server/lib/start-server.js");
  assert.match(server, /server\.listen\(port, hostname\)/, "the door's half moves exactly this call");
  assert.match(server, /port = typeof addr === 'object' \? \(addr == null \? void 0 : addr\.port\) \|\| port : port;/, "and Next takes its port from server.address()");
  // What an open page is kept from (scripts/dev-server-open-pages.mjs). A Next that words this otherwise needs a new look.
  assert.match(read("client/dev/hot-reloader/app/web-socket.js"), /mostRecentCompilationHash !== null && mostRecentCompilationHash !== message\.hash/, "a page reloads on another build number");
  assert.match(read("server/dev/hot-middleware.js"), /this\.publish\(\{\s*type: _hotreloadertypes\.HMR_MESSAGE_SENT_TO_BROWSER\.SYNC/, "and every tab is sent it when one opens");
  assert.match(read("server/dev/hot-reloader-webpack.js"), /wsServer\.handleUpgrade\(req, req\.socket, head, \(client\)=>/);
  assert.match(read("server/lib/dev-request-id.js"), /REQUEST_ID_PATTERN = \/\^\[0-9a-f\]\{1,8\}\$\//, "the ids the door gives");
  assert.match(read("client/components/router-reducer/fetch-server-response.js"), /if \(!isFlightResponse \|\| !res\.ok \|\| !res\.body\) \{[^}]*\}\s*return doMpaNavigation/, "any other answer opens the page in full");
  assert.match(read("cli/next-dev.js"), /NODE_OPTIONS: formattedNodeOptions/, "NODE_OPTIONS still reaches every restarted server");
}

// An open page never reloads itself (owner, 2026-12-25: "Fix the page reloads").
function testWhatAnOpenPageHears() {
  const sync = (hash: string) => JSON.stringify({ type: "sync", hash, errors: [], warnings: [] });
  const built = JSON.stringify({ type: "built", hash: "b", errors: [], warnings: [] });

  const fresh = { page: "new" };
  assert.equal(forOpenPage(fresh, sync("a")), sync("a"), "its own first build number, untouched");
  assert.equal(forOpenPage(fresh, sync("b")), null, "another tab opened: the page would take the newer number for a restart and reload");
  assert.equal(forOpenPage(fresh, built), built, "live updates still reach it: moving to another page waits for them");
  assert.equal(forOpenPage(fresh, '{"type":"reloadPage","data":"x"}'), '{"type":"reloadPage","data":"x"}');

  const back = { page: "again" };
  assert.deepEqual(JSON.parse(forOpenPage(back, sync("b")) as string), { type: "sync", errors: [], warnings: [] }, "a dropped connection is not a restart: no number to compare");
  assert.equal(forOpenPage(back, built), built);

  const earlier = { page: "earlier" };
  assert.equal("hash" in JSON.parse(forOpenPage(earlier, sync("b")) as string), false);
  for (const type of ["building", "built", "serverComponentChanges", "reloadPage"]) assert.equal(forOpenPage(earlier, JSON.stringify({ type })), null, `${type}: it could only answer that with a reload`);
  assert.equal(forOpenPage(earlier, '{"type":"isrManifest","data":{}}'), '{"type":"isrManifest","data":{}}');
  const binary = Buffer.from([0, 1]);
  assert.equal(forOpenPage(earlier, binary), binary, "a page's own data is never touched");

  const ids = pageIds();
  const id = ids.next();
  assert.match(id, /^[0-9a-f]{8}$/, "the only shape Next takes");
  assert.notEqual(ids.next(), id);
  assert.deepEqual([ids.connect(id), ids.connect(id)], ["new", "again"]);
  ids.startRun();
  assert.equal(ids.connect(id), "earlier");
  assert.equal(ids.connect(null), "earlier", "a page the door never named");
  assert.equal(ids.connect(ids.next()), "new");
}

/** Next's own `ws` on real sockets behind the door, sending the way Next sends: a build number to EVERY tab when one opens. */
async function testTabsAndARestart() {
  const next = createRequire(import.meta.url)("next/dist/compiled/ws");
  const { handleUpgrade } = next.WebSocketServer.prototype;
  const { send } = next.prototype;
  keepPagesOpen(next);
  const port = await freePort();
  const serverPort = await freePort();
  const door = await startDoor({ port, serverPort, token: "secret", log: () => {} });
  let hash = "build-1";
  type Socket = { send: (data: string) => void; on: (event: string, done: (data: Buffer) => void) => void; terminate: () => void };
  const start = async () => {
    const tabs = new Set<Socket>();
    const sockets = new next.WebSocketServer({ noServer: true });
    const server = http.createServer((req, res) => res.end(JSON.stringify(req.headers)));
    server.on("upgrade", (req, socket, head) =>
      sockets.handleUpgrade(req, socket, head, (client: Socket) => {
        tabs.add(client);
        for (const tab of tabs) tab.send(JSON.stringify({ type: "sync", hash, errors: [], warnings: [] }));
      }),
    );
    await listen(server, serverPort);
    return { server, tabs };
  };
  const browser = { accept: "text/html" };
  const page = async () => JSON.parse((await ask(port, "/sales/upload", { headers: browser })).body)["x-nextjs-request-id"] as string;
  /** Next's page: it reloads when a "sync" carries another number than the last one (client/dev/hot-reloader/app/web-socket.js). */
  const tab = async (id: string) => {
    const heard = { reloads: 0, messages: [] as string[], last: null as string | null, socket: null as unknown as Socket };
    heard.socket = new next(`ws://127.0.0.1:${port}/_next/hmr?id=${id}`, { headers: { [PAGE_HEADER]: "new" } });
    heard.socket.on("message", (data) => {
      const message = JSON.parse(String(data));
      heard.messages.push(message.type);
      if (message.type !== "sync" || !("hash" in message)) return;
      if (heard.last !== null && heard.last !== message.hash) heard.reloads += 1;
      heard.last = message.hash;
    });
    for (let i = 0; i < 100 && heard.messages.length === 0; i += 1) await sleep(20);
    assert.equal(heard.messages[0], "sync");
    return heard;
  };
  let server = await start();
  try {
    const first = await page();
    assert.match(first, /^[0-9a-f]{8}$/, "a page is named at the door");
    const open = await tab(first);
    hash = "build-2"; // someone opens a page for the first time
    const other = await tab(await page());
    await sleep(60);
    assert.equal(open.reloads, 0, "a second tab must not reload the first");
    for (const one of server.tabs) one.send('{"type":"built","hash":"build-2","errors":[],"warnings":[]}');
    await sleep(60);
    assert.deepEqual([open.messages, other.messages], [["sync", "built"], ["sync", "built"]], "both still hear of a build");

    for (const one of server.tabs) one.terminate();
    await stop(server.server);
    hash = "build-3";
    server = await start();
    await ask(port, `${DOOR_PATH}/started`, { headers: { "x-phoenix-door": "secret" } });
    const back = await tab(first); // the page brings back its old id, whatever it claims to be
    for (const one of server.tabs) one.send('{"type":"built","hash":"build-3","errors":[],"warnings":[]}');
    await sleep(60);
    assert.deepEqual([back.last, back.messages], [null, ["sync"]], "after a restart: no build number, no live updates, so nothing to reload for");

    const move = (path: string, from: string) => ask(port, path, { headers: { rsc: "1", "x-nextjs-html-request-id": from, referer: `http://localhost:${port}/sales/upload` } });
    const away = await move("/sales?_rsc=1", first);
    assert.deepEqual([away.status, away.body, away.headers["content-type"]], [200, "", "text/plain; charset=utf-8"], "its next page is opened in full: it cannot load the new run's parts");
    assert.match((await move("/sales/upload?_rsc=1", first)).body, /"rsc":"1"/, "refreshing the page itself after a save goes through");
    const now = await page();
    assert.notEqual(now.slice(0, 4), first.slice(0, 4));
    assert.match((await move("/sales?_rsc=1", now)).body, /"rsc":"1"/, "a page of this run moves as always");
    back.socket.terminate();
    open.socket.terminate();
    other.socket.terminate();
  } finally {
    next.WebSocketServer.prototype.handleUpgrade = handleUpgrade;
    next.prototype.send = send;
    for (const one of server.tabs) one.terminate();
    await stop(server.server).catch(() => {});
    await stop(door.server);
  }
}

export async function runDevServerDoorTests() {
  testThePort();
  testTheRestartTellsTheDoor();
  testTheInstalledNext();
  testWhatAnOpenPageHears();
  await testTheDoor();
  await testTabsAndARestart();
  await testTheLauncherThroughARestart();
}
