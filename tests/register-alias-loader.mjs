// tests/alias-loader.mjs, answering in the main thread through `module.registerHooks`.
//
// 🔴 IN THE MAIN THREAD, BECAUSE THE OTHER ROUTE MADE EVERY IMPORT WAIT FOR A SECOND THREAD (31 Dec 2026, owner:
// "Speed up test loading"). `module.register` runs the hooks in a thread of their own, and the main thread
// stops for each answer: 33 of the 42 seconds of tests/fino.test.ts on the owner's laptop went there. The
// same test with the same result took 39 to 50 s that way and 12 to 17 s this way.
//
// 🔴 WITH A SECOND `--import` THE HOOKS GO BACK TO THEIR OWN THREAD. Main-thread hooks answer BEFORE any loader
// added with `module.register`, whatever the order, so a stub somebody adds on top
// (`node scripts/run-ts.mjs --import <stub.mjs> …`) would never be asked.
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
import { register, registerHooks } from "node:module";

import { load, resolve } from "./alias-loader.mjs";

if (typeof globalThis.AsyncLocalStorage !== "function") {
  globalThis.AsyncLocalStorage = AsyncLocalStorage;
}

const imports = process.execArgv.filter((arg) => arg === "--import" || arg.startsWith("--import=")).length;
if (imports > 1) {
  register("./alias-loader.mjs", import.meta.url);
} else {
  // A `require()` never went through the hooks thread, and must not start to: a package that requires its own
  // .json (@pdf-lib/standard-fonts) would be handed the module text `load` writes for an import.
  const imported = (hook) => (subject, context, next) => (context.conditions?.includes("require") ? next(subject, context) : hook(subject, context, next));
  registerHooks({ resolve: imported(resolve), load: imported(load) });
}
