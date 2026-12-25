// A page on the dev server keeps finding its own parts while another page opens (owner, 2026-12-25: "Fix the page
// errors"). Next's own installer and loaders in the shape webpack gives them, on real requests. That the dev server uses
// this is asserted on the real launcher, in dev-server-door.test.ts.

import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";

import { PART_FINDERS, keepPageParts } from "../scripts/dev-server-page-parts.mjs";

type Finder = (id: string) => unknown;
const nextRequire = createRequire(import.meta.url);
const shared = globalThis as unknown as Record<string, Finder | undefined>;

/** What webpack's loader does: it knows the parts of one page, and nothing of another's. */
function pageCode(page: string) {
  const parts: Record<string, () => string> = { [`${page} part`]: () => `drawn by ${page}` };
  return { __next_app__: { require: (id: string) => parts[id].call(undefined), loadChunk: (id: string) => Promise.resolve(`${page} loads ${id}`) } };
}

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((done) => (open = done));
  return { open, opened };
};

const ask = (port: number, path: string) =>
  new Promise<string>((done, fail) => {
    const call = http.get({ host: "127.0.0.1", port, path, agent: false, timeout: 10_000 }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => done(text));
      res.on("error", fail);
    });
    call.on("timeout", () => call.destroy(new Error(`${path} timed out`)));
    call.on("error", fail);
  });

/** Opens /slow, opens /fast while it waits for its data, then lets it go on. What each page answered. */
async function twoPages(answer: (res: http.ServerResponse, page: () => void) => void) {
  const { installGlobalModuleLoadingHandlers } = nextRequire("next/dist/server/app-render/install-global-module-loading-handlers.js") as {
    installGlobalModuleLoadingHandlers: (code: ReturnType<typeof pageCode>, cacheComponents: boolean) => void;
  };
  const slowWaits = gate();
  const data = gate();
  const draw = async (page: string, res: http.ServerResponse) => {
    installGlobalModuleLoadingHandlers(pageCode(page), false);
    if (page === "slow") {
      slowWaits.open();
      await data.opened;
    }
    try {
      res.end(`${shared.__next_require__?.(`${page} part`)}, ${await shared.__next_chunk_load__?.("a chunk")}`);
    } catch (error) {
      res.end((error as Error).message);
    }
  };
  const server = http.createServer((req, res) => answer(res, () => void draw((req.url ?? "").slice(1), res)));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    const slow = ask(port, "/slow");
    await slowWaits.opened;
    const fast = await ask(port, "/fast");
    data.open();
    return { slow: await slow, fast };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

export async function runDevServerPagePartsTests() {
  const before = PART_FINDERS.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const restore = () =>
    PART_FINDERS.forEach((name, i) => {
      Reflect.deleteProperty(globalThis, name);
      if (before[i]) Object.defineProperty(globalThis, name, before[i]);
    });
  try {
    // The defect, as Next has it. When this one fails, Next no longer shares the function and the fix can go.
    assert.deepEqual(await twoPages((_res, page) => page()), {
      slow: "Cannot read properties of undefined (reading 'call')",
      fast: "drawn by fast, fast loads a chunk",
    });

    shared.__next_require__ = () => "set before";
    const answerRequest = keepPageParts();
    assert.equal(shared.__next_require__?.("x"), "set before", "what was there already stays");
    assert.deepEqual(await twoPages(answerRequest), {
      slow: "drawn by slow, slow loads a chunk",
      fast: "drawn by fast, fast loads a chunk",
    });
    assert.equal(shared.__next_require__?.("fast part"), "drawn by fast", "outside a request: the last one set, as before");

    // Let go when the answer ends: what a request leaves running must not hold its page's code in memory.
    let close = () => {};
    let leftover: () => unknown = () => undefined;
    const res = { once: (_event: "close", done: () => void) => (close = done) };
    const { AsyncResource } = await import("node:async_hooks");
    answerRequest(res, () => {
      shared.__next_require__ = () => "its own";
      leftover = AsyncResource.bind(() => shared.__next_require__?.("x"));
    });
    shared.__next_require__ = () => "a later page";
    assert.equal(leftover(), "its own");
    close();
    assert.equal(leftover(), "a later page");
  } finally {
    restore();
  }

  // The names, in the code that really draws the pages.
  const nextDir = dirname(nextRequire.resolve("next/package.json"));
  const drawing = readFileSync(join(nextDir, "dist", "compiled", "next-server", "app-page.runtime.dev.js"), "utf8");
  for (const name of PART_FINDERS) assert.ok(drawing.includes(`globalThis.${name}=(...args)=>`), `${name} is still set there, page by page`);
}
