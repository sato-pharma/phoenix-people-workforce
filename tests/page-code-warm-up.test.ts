import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { _resetPageCodeWarmUp, builtPages, filesOfPage, loadPageCode, pageCodeWarmUpRefusal, startPageCodeWarmUp, type PageEntry } from "../src/lib/platform/page-code-warm-up.ts";
import { stripComments } from "./support/comment-strip.ts";

// 🔴 A PAGE'S CODE IS LOADED BEFORE ITS FIRST VISITOR (31 Dec 2026, "Fix the server freezes"). Nine of the first seventeen
// freezes that named themselves were a page opened for the first time after a release: up to a second in which nobody was
// answered. Pinned: every page of the build is asked for, a page's files are all run, the server rests after each step, a
// page that fails stops no other, and what the loader asks of Next is what the installed Next has.

const nextRequire = createRequire(import.meta.url);

async function everyPageOneStepAtATime() {
  const did: string[] = [];
  const file = (name: string) => [() => void did.push(name), `/${name}.tsx`];
  const home = ["", { children: ["home", { children: ["__PAGE__", {}, { page: file("page") }], modal: ["m", {}, { defaultPage: file("modal") }] }, { layout: file("inner layout"), metadata: { icon: [] } }] }, { "global-error": file("global error"), layout: file("outer layout") }];
  assert.equal(filesOfPage(home).length, 5, "every file of the tree is found, the side doors included, and what is no file is passed over");
  assert.deepEqual(filesOfPage(undefined), []);

  const entries: Record<string, () => PageEntry> = {
    "/api/bell/route": () => ({ routeModule: { ensureUserland: async () => void did.push("bell") } }),
    "/broken/page": () => {
      throw new Error("no such file");
    },
    "/half/page": () => ({ routeModule: { userland: { loaderTree: ["", {}, { layout: file("half layout"), page: [() => Promise.reject(new Error("its code threw")), "/x"] }] } } }),
    "/home/page": () => ({ patchFetch: () => void did.push("fetch in place"), routeModule: { userland: { loaderTree: home } } }),
    "/last/page": () => ({ routeModule: { userland: { loaderTree: ["", {}, { page: file("last") }] } } }),
  };
  const report = await loadPageCode({ load: async (page) => entries[page](), pages: async () => ["/home/page", "/broken/page", "/half/page", "/api/bell/route", "/last/page"] }, async () => void did.push("rest"));
  assert.deepEqual(did.filter((what) => what !== "rest"), ["fetch in place", "global error", "outer layout", "inner layout", "page", "modal", "half layout", "bell", "last"], "each page's files run once, after Next's fetch is in place");
  assert.ok(!did.some((what, at) => what !== "rest" && what !== "fetch in place" && did[at - 1] !== "rest" && did[at - 1] !== "fetch in place"), `the server rests between any two files: ${did.join(", ")}`);
  assert.deepEqual({ failed: report.failed, loaded: report.loaded }, { failed: ["/broken/page", "/half/page"], loaded: 3 }, "a page that fails is named and stops no other");
}

async function itAsksNextTheWayNextDoes() {
  // What the loader leans on, asked of the installed Next. If one of these goes red after an update of Next, the loader
  // no longer loads anything: production would only be as slow as before, and nothing but this would say so.
  const { loadComponents } = nextRequire("next/dist/server/load-components") as { loadComponents: unknown };
  assert.equal(typeof loadComponents, "function");
  const { getLayoutOrPageModule } = nextRequire("next/dist/server/lib/app-dir-module") as { getLayoutOrPageModule: (tree: unknown) => Promise<{ mod: unknown }> };
  const tree = ["", {}, { page: [() => "the page's own code", "/page.tsx"] }];
  assert.equal((await getLayoutOrPageModule(tree)).mod, filesOfPage(tree)[0](), "Next runs a page's file exactly so");
  const read = (file: string) => readFileSync(nextRequire.resolve(`next/dist/${file}`), "utf8");
  assert.match(read("server/route-modules/app-route/module.js"), /async ensureUserland\(\)/, "and an answer's code is asked for by this name");
  assert.match(read("build/segment-config/app/app-segments.js"), /routeModule\.userland\.loaderTree/, "a page keeps its files under this name");
  assert.match(read("build/templates/app-route.js"), /userland: \(\)\s*=>\s*require\(/, "the reason for all this: an answer's own code still waits for its first caller");

  const folder = mkdtempSync(path.join(tmpdir(), "phx-page-code-"));
  try {
    const next = path.join(folder, "node_modules", "next", "dist", "server");
    mkdirSync(next, { recursive: true });
    mkdirSync(path.join(folder, ".next", "server"), { recursive: true });
    writeFileSync(path.join(folder, ".next", "server", "app-paths-manifest.json"), JSON.stringify({ "/(admin)/admin/page": "app/a.js", "/api/bell/route": "app/b.js" }));
    writeFileSync(path.join(next, "load-components.js"), "exports.loadComponents = async (asked) => ({ ComponentMod: { asked } });");
    const built = builtPages(folder);
    assert.deepEqual(await built.pages(), ["/(admin)/admin/page", "/api/bell/route"], "every page and answer of the build in the server's own folder");
    const { asked } = (await built.load("/api/bell/route")) as unknown as { asked: Record<string, unknown> };
    assert.deepEqual(asked, { distDir: path.join(folder, ".next"), isAppPath: true, isDev: false, needsManifestsForLegacyReasons: false, page: "/api/bell/route", sriEnabled: false }, "asked of the server's own copy of Next, as its start-up asks");
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

async function whoLoadsIt() {
  const web = { NODE_ENV: "production", PHOENIX_PROCESS_ROLE: "web", RAILWAY_ENVIRONMENT_NAME: "production" };
  assert.equal(pageCodeWarmUpRefusal(web), null, "the page server does");
  assert.match(String(pageCodeWarmUpRefusal({ ...web, PHOENIX_PROCESS_ROLE: "worker" })), /worker/, "the worker answers no page, and its memory is billed");
  assert.match(String(pageCodeWarmUpRefusal({ ...web, NODE_ENV: "development" })), /not a production build/);
  assert.match(String(pageCodeWarmUpRefusal({ ...web, RAILWAY_ENVIRONMENT_NAME: "" })), /not running on Railway/);
  assert.match(String(pageCodeWarmUpRefusal({ ...web, PHOENIX_PAGE_CODE_WARM_UP: " Off " })), /switched off/, "one setting switches it off without a release");

  _resetPageCodeWarmUp();
  let loads = 0;
  const load = async () => ((loads += 1), { failed: [], loaded: 1, longestMs: 1, longestPage: "/x", ms: 1 });
  assert.equal(startPageCodeWarmUp({ ...web, PHOENIX_PROCESS_ROLE: "worker" }, load, 0).started, false);
  assert.equal(startPageCodeWarmUp(web, load, 0).started, true);
  assert.equal(startPageCodeWarmUp(web, load, 0).started, false, "once a server");
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(loads, 1);
  _resetPageCodeWarmUp();

  const boot = stripComments(readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const production = boot.slice(boot.indexOf('if (process.env.NODE_ENV === "production") {'), boot.indexOf("async function forwardServerErrorToIngestion"));
  assert.match(production, /await import\("@\/lib\/platform\/page-code-warm-up"\);\s*const result = startPageCodeWarmUp\(\);/, "started with the server, in a production build only");
}

export async function runPageCodeWarmUpTests() {
  await everyPageOneStepAtATime();
  await itAsksNextTheWayNextDoes();
  await whoLoadsIt();
}
