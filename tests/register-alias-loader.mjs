// tests/alias-loader.mjs, registered through `module.register` — the route Node itself recommends
// in the warning it prints for `--experimental-loader`.
//
// 🔴 NOT A STYLE CHOICE: `--experimental-loader` makes every allocating regular-expression call in
// the MAIN thread many times slower. Measured 20 Nov 2026 on Node 24.15.0 with the hooks file EMPTY:
// splitting 41 MB on /\r?\n/ took 9.5-11.6 s under `--experimental-loader` and 98-127 ms with no
// loader, with this file, or with `module.registerHooks`; a /g replace went 6x slower. The
// neutral-wording gate spent 5.7 of its 7.2 s in that one split. Same hooks, same thread layout —
// only the flag differs. Use it as `node --import ./tests/register-alias-loader.mjs …`.
//
// 🔴 AND IT GIVES THE TESTS NEXT'S SERVER ENVIRONMENT. Next's own server puts Node's AsyncLocalStorage on
// globalThis before any of its code loads (next/dist/server/node-environment-baseline.js). Each request store
// Next creates is fixed the moment its module first loads: with the global there it is real, without it a
// stand-in whose run(), exit() and enterWith() throw "AsyncLocalStorage accessed in runtime where it is not
// available". Tests load Next's server code, so they need it in place before the FIRST test does. From
// next 16.5.1 the render error handler calls workUnitAsyncStorage.exit() on every error, and #1278 (18 Dec 2026)
// went red on tests/session-unavailable-crash-screen.test.ts: an earlier test in the same shard had already
// loaded the store as the stand-in, so setting the global inside that test came too late.
import { AsyncLocalStorage } from "node:async_hooks";
import { register } from "node:module";

if (typeof globalThis.AsyncLocalStorage !== "function") {
  globalThis.AsyncLocalStorage = AsyncLocalStorage;
}

register("./alias-loader.mjs", import.meta.url);
