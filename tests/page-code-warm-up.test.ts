import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { DOUBLE_VISIT_WARM_UP_DELAY_MS, _resetDoubleVisitWeeksWarmUp, startDoubleVisitWeeksWarmUp } from "../src/lib/double-visit-analytics/warm-weeks.ts";
import { _resetPageCodeWarmUp, builtPages, filesOfPage, loadBeforeVisitors, loadPageCode, pageCodeWarmUpRefusal, startPageCodeWarmUp, type PageEntry } from "../src/lib/platform/page-code-warm-up.ts";
import { START_UP_HOLD_LIMIT_MS, _resetVisitorsLetIn, holdVisitors, visitorsAreHeld, whenVisitorsMayCome } from "../src/lib/platform/start-up-hold.ts";
import { WEEKLY_WARM_UP_DELAY_MS, _resetWeeklyRowsWarmUp, startWeeklyRowsWarmUp } from "../src/lib/sales/weekly/warm-rows.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

// 🔴 A PAGE'S CODE IS LOADED BEFORE ITS FIRST VISITOR (31 Dec 2026, "Fix the server freezes"). Nine of the first seventeen
// freezes that named themselves were a page opened for the first time after a release: up to a second in which nobody was
// answered. Pinned: every page of the build is asked for, a page's files are all run, the server rests after each step, a
// page that fails stops no other, and what the loader asks of Next is what the installed Next has.
//
// 🔴 AND NOBODY IS LET IN MEANWHILE (the same day). The release after it shipped had its first visitor 17 seconds after the
// start and took 32 to load its pages. Until they are loaded the server says it is not ready, and Railway keeps the old
// version serving. The wait ends however the loading ends, and by itself after two minutes.
//
// 🔴 THE TWO SALES READS HOLD TOO, AND THE LAST LOAD LETS GO (the same day, "Fix the slow minute"). They began 10 and 15
// seconds after the start, as people arrived: 64 of 623 answers in one release's first minute took over 3 s, the worst
// 42 s, against 3 of 217 where every load was done first.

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

async function thePrintEngineToo() {
  const did: string[] = [];
  const page: PageEntry = { routeModule: { ensureUserland: async () => void did.push("page") } };
  const report = await loadBeforeVisitors({ load: async () => page, pages: async () => ["/api/a/route"] }, async () => void did.push("print engine"));
  assert.deepEqual({ did, loaded: report.loaded }, { did: ["page", "print engine"], loaded: 1 }, "the first card printed after a release does not hold everybody while its engine loads");
  const loader = stripComments(readFileSync(new URL("../src/lib/platform/page-code-warm-up.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  assert.match(loader, /await import\("@\/lib\/pdf\/chromium"\)\)\.isChromiumAvailable\(\)/, "the engine every print uses, asked in the way that never throws");
  assert.match(loader, /load: \(\) => Promise<WarmUpReport> = loadBeforeVisitors,/, "and this is what a server starts with");
}

async function nobodyIsLetInMeanwhile() {
  const web = { NODE_ENV: "production", PHOENIX_PROCESS_ROLE: "web", RAILWAY_ENVIRONMENT_NAME: "production" };
  const done = { failed: [], loaded: 1, longestMs: 1, longestPage: "/x", ms: 1 };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
  const { GET } = await import("../app/api/readyz/route.ts");
  const asked = async () => {
    const answer = await GET();
    const { checks, status } = (await answer.json()) as { checks: { database: boolean; pages: boolean }; status: string };
    return { code: answer.status, database: checks.database, pages: checks.pages, status };
  };
  const ready = { code: 200, database: true, pages: true, status: "ready" };
  const notYet = { code: 503, database: true, pages: false, status: "not_ready" };

  await withPostgrestStandIn(
    { tables: { app_error_events: [], workflow_modules: [] } },
    async () => {
      for (const end of ["loaded", "failed"] as const) {
        _resetPageCodeWarmUp();
        assert.deepEqual(await asked(), ready, "a server that loads nothing is ready at once");
        _resetVisitorsLetIn();
        let mayCome = 0;
        whenVisitorsMayCome(() => (mayCome += 1));
        let finish: () => void = () => {};
        const load = () => new Promise<typeof done>((resolve, reject) => (finish = () => (end === "loaded" ? resolve(done) : reject(new Error("the list of pages is missing")))));
        startPageCodeWarmUp(web, load, 0);
        assert.deepEqual(await asked(), notYet, "from the first moment, before the loading has even begun, it asks to be given nobody");
        await settle();
        assert.deepEqual(await asked(), notYet, "and all the while it loads");
        assert.equal(mayCome, 0, "and until then a freeze is nobody's (long-freeze.ts)");
        finish();
        await settle();
        assert.deepEqual(await asked(), ready, `and it takes visitors once the pages have ${end}`);
        await asked();
        assert.equal(mayCome, 1, "which is told once");
      }

      _resetPageCodeWarmUp();
      startPageCodeWarmUp({ ...web, PHOENIX_PROCESS_ROLE: "worker" }, async () => done, 0);
      assert.deepEqual(await asked(), ready, "a server that has no pages to load holds nobody");

      // The route and the start-up file are bundled apart, so each has its own copy of this module.
      const another = (await import(`../src/lib/platform/start-up-hold.ts?${"copy"}`)) as { holdVisitors: typeof holdVisitors };
      assert.notEqual(another.holdVisitors, holdVisitors, "a second copy, as in the build");
      const letIn = another.holdVisitors();
      assert.deepEqual(await asked(), notYet, "a hold taken in one is seen from the other");
      letIn();
      letIn();
      assert.deepEqual(await asked(), ready);
    },
    { env: { CRON_SECRET: "made-up-for-this-test", PHOENIX_AUTH_SECRET: "made-up-for-this-test" } },
  );

  holdVisitors(1_000);
  assert.equal(visitorsAreHeld(), true);
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.equal(visitorsAreHeld(), false, "a loading that never ends lets the release through by itself");
  const railway = readFileSync(new URL("../.railway/railway.ts", import.meta.url), "utf8");
  const windows = [...railway.matchAll(/healthcheckTimeout: (\d+),/g)].map((found) => Number(found[1]) * 1_000);
  assert.ok(windows.length > 0 && windows.every((window) => START_UP_HOLD_LIMIT_MS <= window / 4), `the wait stays far inside the time Railway gives a release: ${windows}`);
  assert.ok(START_UP_HOLD_LIMIT_MS >= 3 * 32_000, "and well over the 32 s the busiest machine measured took");
  _resetPageCodeWarmUp();
}

/** Whichever of the three loads ends last lets people in, however it ended, and none of them starts late. */
async function theLastLoadLetsThemIn() {
  const web = { NODE_ENV: "production", PHOENIX_PROCESS_ROLE: "web", RAILWAY_ENVIRONMENT_NAME: "production" };
  const report = { failed: [], loaded: 1, longestMs: 1, longestPage: "/x", ms: 1 };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
  const reset = () => [_resetPageCodeWarmUp, _resetWeeklyRowsWarmUp, _resetDoubleVisitWeeksWarmUp].forEach((again) => again());
  const loads = ["pages", "weekly sales", "double-visit weeks"] as const;
  for (const last of loads) {
    for (const end of ["loaded", "failed"] as const) {
      reset();
      const finish = new Map<string, () => void>();
      const load = <T,>(name: string, value: T) => () =>
        new Promise<T>((resolve, reject) => finish.set(name, () => (end === "loaded" ? resolve(value) : reject(new Error("the database is away")))));
      startPageCodeWarmUp(web, load("pages", report), 0);
      startWeeklyRowsWarmUp(web, load<void>("weekly sales", undefined), 0);
      startDoubleVisitWeeksWarmUp(web, load<void>("double-visit weeks", undefined), 0);
      await settle();
      for (const other of loads.filter((name) => name !== last)) finish.get(other)!();
      await settle();
      assert.equal(visitorsAreHeld(), true, `nobody is let in while the ${last} still load, though the other two have ${end}`);
      finish.get(last)!();
      await settle();
      assert.equal(visitorsAreHeld(), false, `and they are once the ${last} have ${end}`);
    }
  }
  reset();
  assert.equal(startWeeklyRowsWarmUp({ ...web, PHOENIX_PROCESS_ROLE: "worker" }, async () => {}, 0).started, false);
  assert.equal(startDoubleVisitWeeksWarmUp({ ...web, PHOENIX_PROCESS_ROLE: "worker" }, async () => {}, 0).started, false);
  assert.equal(visitorsAreHeld(), false, "a server that reads nothing holds nobody");
  assert.ok(Math.max(WEEKLY_WARM_UP_DELAY_MS, DOUBLE_VISIT_WARM_UP_DELAY_MS) <= 10_000, "a release waits for these, so they set off at once");
  reset();
}

export async function runPageCodeWarmUpTests() {
  await nobodyIsLetInMeanwhile();
  await theLastLoadLetsThemIn();
  await thePrintEngineToo();
  await everyPageOneStepAtATime();
  await itAsksNextTheWayNextDoes();
  await whoLoadsIt();
}
