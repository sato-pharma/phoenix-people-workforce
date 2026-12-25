/*
 * Loaded into Next's dev server process by scripts/dev-server.mjs (NODE_OPTIONS --import), before Next runs.
 * The other half of scripts/dev-server-door.mjs; read the account there. DEV ONLY.
 *
 * Next listens on the public port as far as it knows, and the listener really opens on the private one behind the door.
 * Everything Next derives from the port (request.url, redirects, the address it prints) stays as it was.
 */
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";

import { keepPagesOpen } from "./dev-server-open-pages.mjs";
import { keepPageParts } from "./dev-server-page-parts.mjs";

const publicPort = Number(process.env.PHOENIX_DEV_DOOR_PORT);
const serverPort = Number(process.env.PHOENIX_DEV_DOOR_SERVER_PORT);
const doorPid = Number(process.env.PHOENIX_DEV_DOOR_PID);
const isDevServer = process.argv.some((arg) => /start-server(\.js)?$/.test(String(arg).replace(/\\/g, "/")));

if (publicPort && serverPort && doorPid && isDevServer) {
  const BEHIND = Symbol("phoenix.behindTheDoor");
  const { listen, address } = net.Server.prototype;
  const withItsParts = keepPageParts();
  net.Server.prototype.listen = function (port, ...rest) {
    if (!(this instanceof http.Server) || port !== publicPort) return listen.call(this, port, ...rest);
    this[BEHIND] = true;
    const { emit } = this;
    this.emit = function (event, ...args) {
      const pass = () => emit.call(this, event, ...args);
      return event === "request" ? withItsParts(args[1], pass) : pass();
    };
    return listen.call(this, serverPort, ...rest);
  };
  net.Server.prototype.address = function () {
    const real = address.call(this);
    return this[BEHIND] && real && typeof real === "object" ? { ...real, port: publicPort } : real;
  };

  try {
    keepPagesOpen(createRequire(import.meta.url)("next/dist/compiled/ws"));
  } catch (error) {
    console.warn(`[dev-server] open pages may reload by themselves: ${error.message}`);
  }

  /** "hold": a restart is due, keep new requests at the door. "open": let them through. "started": this is a new run. */
  const tell = (word) => {
    const call = http.request({
      host: "127.0.0.1",
      port: publicPort,
      path: `/__phoenix-dev-door/${word}`,
      headers: { "x-phoenix-door": process.env.PHOENIX_DEV_DOOR_TOKEN },
      agent: false,
    });
    call.on("error", () => {});
    call.on("response", (answer) => answer.resume());
    call.end();
  };
  globalThis[Symbol.for("phoenix.devDoor")] = tell;
  tell("started"); // it also ends the hold the last run asked for

  // Stopped by port, only the launcher ends: without this the server would live on behind a door that is gone.
  setInterval(() => {
    try {
      process.kill(doorPid, 0);
    } catch (error) {
      if (error.code === "ESRCH") process.exit(1);
    }
  }, 2_000).unref();
}
