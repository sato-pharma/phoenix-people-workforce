import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createReloadRun, TEAM_RELOAD_GAP_MS, TEAM_RELOAD_LOST_MS } from "../src/components/phoenix-crm/reload-run.ts";
import { createRouteInFlight } from "../src/lib/navigation/route-in-flight.ts";
import { ROUTE_STALL_DEADLINE_MS } from "../src/lib/navigation/route-stall.ts";
import { accessKey, createSharedBuild } from "../src/lib/utils/shared-build.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Our own screens must not flood the database with the same question.
 *
 * 🔴 16 DEC 2026, three times in one day (docs/observability.md, "A burst of identical requests"):
 *   - 16:30 — a phone held its taps while the connection was dead and sent 53 builds of the Phoenix CRM page
 *     and 11 of the portal home inside 0.4 s;
 *   - 10:57 — seventeen off-plan decisions in 24 s, each re-reading the whole Team tab;
 *   - 20:01 — ten filter changes on the closing's Details tab, each re-reading the whole month.
 * Each time everyone else's requests waited behind them, and at 16:30 three saves failed.
 */

const source = (path: string) => stripComments(readFileSync(path, "utf8"));
const tick = () => new Promise<void>((done) => setImmediate(done));

function clockwork() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    clear: (handle: number) => void timers.delete(handle),
    now: () => now,
    pass: (ms: number) => {
      const until = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = until;
    },
    set: (run: () => void, ms: number) => {
      timers.set(next, { at: now + ms, run });
      return next++;
    },
    waiting: () => timers.size,
  };
}

export async function runRepeatedRequestBurstTests(): Promise<void> {
  // ── 1 · The same tap again, while its page is on its way ─────────────────────────────────────
  {
    let now = 0;
    const route = createRouteInFlight(() => now);
    assert.equal(route.isOnItsWay("/employee-portals"), false, "nothing was asked for yet");
    route.begin("/employee-portals/field-crm");
    let sent = 1;
    for (let tap = 0; tap < 52; tap += 1) {
      now += 100;
      if (!route.isOnItsWay("/employee-portals/field-crm")) sent += 1;
    }
    assert.equal(sent, 1, "53 taps in five seconds ask for the page once");
    assert.equal(route.isOnItsWay("/employee-portals"), false, "another page is never held back");
    now = ROUTE_STALL_DEADLINE_MS;
    assert.equal(route.isOnItsWay("/employee-portals/field-crm"), false, "once the page is taken as lost he may ask again");
    route.begin("/employee-portals/field-crm");
    route.clear();
    assert.equal(route.isOnItsWay("/employee-portals/field-crm"), false, "and as soon as it has arrived");
  }

  // ── 2 · One build for the same person asking at the same moment ──────────────────────────────
  {
    let now = 0;
    const drops: Array<() => void> = [];
    const shared = createSharedBuild<{ n: number }>({ joinForMs: 1_000, keepMs: 1_000, later: (drop) => drops.push(drop), now: () => now });
    let builds = 0;
    let finish!: () => void;
    const slow = () => {
      builds += 1;
      const n = builds;
      return new Promise<{ n: number }>((done) => {
        finish = () => done({ n });
      });
    };
    const burst = Array.from({ length: 53 }, () => shared.get("rep", slow));
    await tick();
    assert.equal(builds, 1, "53 requests at one moment build the page once");
    const other = shared.get("someone else", async () => ({ n: 99 }));
    assert.equal((await other).n, 99, "another person never takes it");
    now = 300;
    finish();
    assert.deepEqual((await Promise.all(burst)).map((answer) => answer.n), Array(53).fill(1), "and every one of them is answered");
    now = 1_200;
    assert.equal((await shared.get("rep", async () => ({ n: 2 }))).n, 1, "a request a moment after it finished takes it too");
    now = 1_300;
    assert.equal((await shared.get("rep", async () => ({ n: 3 }))).n, 3, "a second later he gets a fresh one");
    drops.forEach((drop) => drop());
    assert.equal(shared.size(), 0, "nothing is left in memory");
  }
  {
    let now = 0;
    const shared = createSharedBuild<number>({ joinForMs: 1_000, keepMs: 1_000, later: () => {}, now: () => now });
    const hung = shared.get("rep", () => new Promise<number>(() => {}));
    void hung;
    now = 1_000;
    assert.equal(await shared.get("rep", async () => 2), 2, "nobody waits behind a build that started a second ago");
  }
  {
    const shared = createSharedBuild<number>({ joinForMs: 1_000, keepMs: 1_000, later: () => {}, now: () => 0 });
    await assert.rejects(shared.get("rep", async () => { throw new Error("timed out"); }), /timed out/);
    await assert.rejects(shared.get("rep", () => { throw new Error("threw at once"); }), /threw at once/);
    assert.equal(await shared.get("rep", async () => 7), 7, "a failure is never handed to the next request");
  }
  {
    const rep = { hrId: "AI-0001", role: "Medical Rep", scope: "self", source: "session" };
    assert.notEqual(accessKey(rep), accessKey({ ...rep, hrId: "AI-0002" }), "the key names the person");
    assert.notEqual(accessKey(rep), accessKey({ ...rep, seatView: { by: "x" } }), "and a seat view is not the person himself");
  }

  // ── 3 · A run of decisions on the Team tab ───────────────────────────────────────────────────
  {
    const clock = clockwork();
    const run = createReloadRun<number>(clock);
    let reads = 0;
    run.use(() => {
      reads += 1;
      run.busy(true);
      clock.set(() => run.busy(false), 3_000);
    });
    run.ask();
    assert.equal(reads, 1, "the first decision reads at once");
    for (let press = 1; press < 17; press += 1) {
      clock.pass(1_500);
      run.ask();
    }
    clock.pass(60_000);
    assert.ok(reads <= 8, `seventeen decisions in 24 seconds read the tab ${reads} times, not 17`);
    const settled = reads;
    run.ask();
    assert.equal(reads, settled + 1, "a decision on its own later reads at once again");
  }
  {
    const clock = clockwork();
    const run = createReloadRun<number>(clock);
    let reads = 0;
    run.use(() => { reads += 1; });
    run.ask();
    clock.pass(100);
    run.ask();
    run.ask();
    clock.pass(TEAM_RELOAD_GAP_MS);
    assert.equal(reads, 1, "while the read runs, nothing more is sent");
    run.busy(false);
    assert.equal(reads, 2, "two decisions made meanwhile are ONE read once it lands, so the last one is always read");
    run.ask();
    clock.pass(TEAM_RELOAD_LOST_MS);
    assert.equal(reads, 3, "a read that never answers does not hold the next one for ever");
    run.ask();
    run.close();
    assert.equal(reads, 4, "a read still owed is done as the screen closes");
    assert.equal(clock.waiting(), 0, "and no timer is left behind");
  }

  // ── 4 · Wired in where the bursts came from ──────────────────────────────────────────────────
  const provider = source("src/components/layout/route-transition-provider.tsx");
  assert.ok(provider.includes("startTransition(detail?.href, true);"), "only an announced route is taken as on its way");
  assert.match(provider, /if \(isRouteOnItsWay\(anchor\.href\)\) \{\s*event\.preventDefault\(\);\s*return;/, "the same link again sends nothing");
  const layout = source("src/components/employee-portal/employee-portal-layout.tsx");
  assert.match(layout, /function dispatchEmployeePortalRoutePending[\s\S]{0,500}announceRouteTransition\(href\);/, "a portal tap reaches the provider, and so its 'did not open' notice");
  assert.match(layout, /function shouldUseClientNavigation[\s\S]{0,400}!event\.defaultPrevented &&/, "and the rail stands down on a tap already held back");
  assert.equal(layout.split("if (isRouteOnItsWay(href)) return;").length - 1, 2, "both of the portal's own push buttons ask first");
  for (const path of ["src/components/phoenix-crm/phoenix-crm-app.tsx", "src/components/layout/command-palette.tsx"]) {
    assert.ok(source(path).includes("if (isRouteOnItsWay(href)) return;"), `${path} asks first`);
  }
  for (const path of [
    "src/components/employee-portal/employee-portal-bottom-nav.tsx",
    "src/components/employee-portal/portal-bottom-nav-widgets.tsx",
    "src/components/phoenix-crm/module-link.tsx",
    "app/employee-portals/field-crm/[module]/page.tsx",
  ]) {
    const text = source(path);
    assert.ok(text.includes("<AnnouncedLink") && !text.includes("<Link"), `${path} announces every link it draws`);
  }

  const home = source("app/employee-portals/page.tsx");
  assert.ok(home.includes('homeBuilds.get(`${accessKey(access)}|${kpiMonth ?? ""}`'), "the home is built once per person and month");
  const chooser = source("app/employee-portals/field-crm/page.tsx");
  assert.ok(chooser.includes("chooserBuilds.get(accessKey(access)") && chooser.includes("unreadBuilds.get(accessKey(access)"), "and so is the Phoenix CRM page");
  assert.match(chooser, /if \(load\.kind === "failed"\) throw new ChooserLoadFailed\(load\);/, "a failed load is never kept for the next request");

  const team = source("src/components/phoenix-crm/team-tab.tsx");
  assert.match(team, /function refresh\(\) \{\s*reloads\.ask\(\);\s*\}/, "every decision on the Team tab goes through the one run");

  const details = source("src/lib/sales/monthly-closing-details.ts");
  assert.ok(details.includes("input.shareRawRows ? await readImportRowsForScreen(batchIds, line) : await readImportRows(batchIds, line)"), "the month's rows are shared only when asked");
  assert.ok(source("app/api/sales/monthly-closing/details/route.ts").includes("shareRawRows: true"), "the Details screen asks");
  for (const path of [
    "app/api/sales/monthly-closing/export/route.ts",
    "app/api/sales/monthly-closing/details/browser-rows/route.ts",
    "src/lib/sales/closing-export-payload.ts",
    "src/lib/sales/closing-store-split-net.ts",
    "src/lib/sales/store-split-drift.ts",
  ]) {
    assert.ok(!source(path).includes("shareRawRows"), `${path} reads the month for itself`);
  }
}
