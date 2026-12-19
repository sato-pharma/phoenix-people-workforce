import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import {
  PAGE_TIMING_DIGIT_PAGE_NAMES,
  PAGE_TIMING_SECTIONS,
  PAGE_TIMING_SOFT_BATCH_LIMIT,
  connectionStages,
  deviceClassOf,
  hardLoadFirstData,
  isPageDataRequest,
  networkOf,
  normalisePagePath,
  sanitizePageTimings,
} from "../src/lib/observability/page-timing-intake.ts";
import { flushPageTimings, type PageTimingsRpcClient } from "../src/lib/observability/page-timing-flush.ts";
import {
  forgetPageTimingHours,
  pageTimingHour,
  pageTimingHoursHeld,
  pageTimingRowsBefore,
  recordPageTiming,
  resetPageTimingStore,
} from "../src/lib/observability/page-timing-store.ts";
import { readSummaryRow, summariseSlowPages, type PageTimingSummaryRow } from "../src/lib/system-audit/slow-pages.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

/**
 * Record everything, and nobody (owner, 1 Nov 2026: "hourly medians per page, 30 days, no names").
 *
 * The browser beacon grew from two paint times to the whole hard load (first byte, first content, largest
 * content, interactive, first answer to the page's own data read), the taps inside the app (RouteTransitionProvider knows the
 * tap and the arrival) and a device class; the server sums each hour in memory and writes it to
 * page_timings once the hour has ended; phx_prune_retention drops it at 30 days; the System Audit shows
 * the slowest pages of the week. What this pins: the intake drops everything that is not a page shape, a
 * kind, a device class and milliseconds; the hour in progress is never written and a refused write is
 * never forgotten; the table has no column a person could be in; the retention period is the owner's.
 *
 * Files are read inside the function, never at module load, so a break test sees the edited file.
 */
function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function code(path: string): string {
  return stripComments(read(path));
}

const VISITS = "/employee-portals/phoenix-crm/visits";

export function runPageTimingsTests() {
  // ── The intake: a page shape, a kind, a device class and milliseconds — nothing else ─────────────
  const [hard, ...rest] = sanitizePageTimings({
    device: "low",
    hard: { path: `${VISITS}?seat=ab12`, ttfb: 412.2, fcp: 812.4, lcp: 1503, interactive: 1100, firstData: 1650, hrId: "PD-0030", ua: "Mozilla" },
    hrId: "B-10",
    name: "Omar",
  });
  assert.deepEqual(rest, [], "one hard load is one report");
  assert.deepEqual(
    hard,
    { device: "low", kind: "hard", metrics: { fcp: 812, first_data: 1650, interactive: 1100, lcp: 1503, ttfb: 412 }, network: "unknown", path: VISITS },
    "every hard-load number is read, rounded, under the page shape; an id, a name and a user agent are dropped",
  );
  assert.deepEqual(Object.keys(hard!).sort(), ["device", "kind", "metrics", "network", "path"], "a report has five fields and no room for a person");
  assert.deepEqual(
    sanitizePageTimings({ path: "/employee-portals", fcp: 812.4, lcp: 1503 }),
    [{ device: "unknown", kind: "hard", metrics: { fcp: 812, lcp: 1503 }, network: "unknown", path: "/employee-portals" }],
    "the first beacon's shape (path and two numbers at the top level) is still read, with the device unknown",
  );
  assert.deepEqual(sanitizePageTimings({ device: "tablet", hard: { path: "/admin", ttfb: 300 } })[0]?.device, "unknown", "a device class the intake does not know is unknown, never a guess");
  assert.deepEqual(sanitizePageTimings({ hard: { path: "/login", ttfb: 300 } }), [], "a public page is refused: only signed-in pages are timed");
  assert.deepEqual(sanitizePageTimings({ hard: { path: "/admin", ttfb: -5, lcp: 9_999_999 } }), [], "negative and absurd numbers are dropped");
  assert.deepEqual(sanitizePageTimings([{ path: "/admin", ttfb: 300 }]), [], "an array body is refused");

  // ── The road to the first byte (owner, 18 Dec 2026, "Measure the connection") ─────────────────────
  // On the rep tablets Visits reached its first byte at 1.9 s typically and 7.2 s for 1 load in 10 while the server
  // began answering in about 0.2 s. These four durations say where that time goes.
  {
    const fresh = { domainLookupStart: 12, domainLookupEnd: 180, connectStart: 180, connectEnd: 940, requestStart: 941, responseStart: 1610, responseEnd: 2400 };
    assert.deepEqual(
      connectionStages(fresh),
      { lookup: 168, connect: 760, wait: 669, download: 790 },
      "HEADLINE: a fresh load reports finding the server, opening the connection, the server's wait and the download",
    );
    const reused = { domainLookupStart: 5, domainLookupEnd: 5, connectStart: 5, connectEnd: 5, requestStart: 6, responseStart: 300, responseEnd: 0 };
    assert.deepEqual(
      connectionStages(reused),
      { wait: 294 },
      "a stage the browser did not run is left OUT, never sent as 0, and a download still streaming is not a download",
    );
    assert.deepEqual(connectionStages(null), {}, "no navigation entry, no stages");
    assert.deepEqual(connectionStages({ ...fresh, requestStart: 0 }).wait, undefined, "a request the browser never timed has no wait");
    assert.deepEqual(
      sanitizePageTimings({ device: "low", hard: { path: VISITS, ttfb: 1610, lookup: 168.4, connect: 760, wait: 669, download: 790.2 } })[0]?.metrics,
      { connect: 760, download: 790, lookup: 168, ttfb: 1610, wait: 669 },
      "the intake keeps the four stages, rounded, beside the first byte",
    );
    assert.deepEqual(
      sanitizePageTimings({ hard: { path: VISITS, connect: 999_999 } }),
      [],
      "an absurd stage is dropped like any other number",
    );
    assert.ok(
      readSummaryRow({ path: VISITS, kind: "hard", device: "low", metric: "connect", count: 3, p50_ms: 700, p90_ms: 1900, max_ms: 2400 }),
      "the Slowest pages reader keeps a stage row rather than dropping it as unknown",
    );
    const stagesMigration = stripSqlComments(read("supabase/migrations/20261218224424_page_timings_connection_stages.sql"));
    for (const metric of ["ttfb", "fcp", "lcp", "interactive", "first_data", "soft", "lookup", "connect", "wait", "download"]) {
      assert.ok(stagesMigration.includes(`'${metric}'`), `the table's check takes ${metric} — one unknown name loses the whole hour's batch`);
    }
    assert.ok(
      code("src/components/layout/page-timing-beacon.tsx").includes("...connectionStages(navigation),"),
      "the beacon sends the stages of the hard load it measured",
    );
  }

  const taps = sanitizePageTimings({
    device: "high",
    soft: [
      ...Array.from({ length: PAGE_TIMING_SOFT_BATCH_LIMIT + 2 }, (_, i) => ({ path: `/employee-portals/page-${i}`, ms: 100 + i })),
    ],
  });
  assert.equal(taps.length, PAGE_TIMING_SOFT_BATCH_LIMIT, "a batch past the tap limit is cut at the limit");
  assert.deepEqual(taps[0], { device: "high", kind: "soft", metrics: { soft: 100 }, network: "unknown", path: "/employee-portals/:id" }, "a tap is a soft report with one metric, its digit-bearing segment reduced to :id like every path");
  assert.deepEqual(
    sanitizePageTimings({ soft: [{ path: "/login", ms: 50 }, { path: "/admin" }, { path: "/admin", ms: 70 }, "x"] }),
    [{ device: "unknown", kind: "soft", metrics: { soft: 70 }, network: "unknown", path: "/admin" }],
    "a tap on a public page, without a number, or not an object is skipped; the rest are kept",
  );

  // ── The connection's grade (owner, 19 Dec 2026, "record the connection type with each page timing") ──
  // Office pages answer in about 1 s all day; field pages 1.9 s typical and 6.7 s for 1 load in 10, worst while reps
  // are out. The browser's own grade of the connection, kept beside each timing, says whether a weak network did it.
  {
    assert.equal(networkOf("3g"), "3g");
    assert.equal(networkOf("slow-2g"), "slow-2g");
    for (const odd of [undefined, null, "5g", "wifi", "4G", 4, ""]) {
      assert.equal(networkOf(odd), "unknown", `${String(odd)} is not a grade the browser gives: unknown, never a guess`);
    }
    const [loaded] = sanitizePageTimings({ device: "low", net: "4g", hard: { path: VISITS, ttfb: 6100, net: "3g" } });
    assert.equal(loaded?.network, "3g", "HEADLINE: the hard load carries the grade the connection had when the page LOADED");
    assert.equal(
      sanitizePageTimings({ device: "low", net: "2g", hard: { path: VISITS, ttfb: 900 } })[0]?.network,
      "2g",
      "a hard load without its own grade takes the beacon's",
    );
    const graded = sanitizePageTimings({ device: "low", net: "3g", soft: [{ path: VISITS, ms: 4000 }, { path: "/employee-portals", ms: 800 }] });
    assert.deepEqual(graded.map((tap) => tap.network), ["3g", "3g"], "the taps carry the grade the connection had when they were sent");
    assert.equal(sanitizePageTimings({ device: "low", net: "wifi", soft: [{ path: VISITS, ms: 400 }] })[0]?.network, "unknown", "a grade the table does not take is unknown, so it can never lose the hour's batch");

    resetPageTimingStore();
    const noon = new Date("2026-12-19T10:20:00Z");
    recordPageTiming({ network: "4g", device: "low", kind: "hard", metrics: { ttfb: 1200 }, path: VISITS }, noon);
    recordPageTiming({ network: "3g", device: "low", kind: "hard", metrics: { ttfb: 7000 }, path: VISITS }, noon);
    recordPageTiming({ network: "3g", device: "low", kind: "hard", metrics: { ttfb: 9000 }, path: VISITS }, noon);
    const byGrade = pageTimingRowsBefore(new Date("2026-12-19T11:00:00Z"));
    assert.deepEqual(
      byGrade.map((row) => [row.network, row.count, row.max_ms]).sort(),
      [["3g", 2, 9000], ["4g", 1, 1200]],
      "an hour of one page keeps its 4g and 3g loads apart",
    );
    resetPageTimingStore();

    const gradeMigration = stripSqlComments(read("supabase/migrations/20261219015723_page_timings_network.sql"));
    assert.match(gradeMigration, /add column if not exists network text not null default 'unknown'/, "every stored row and every row the old code sends is unknown");
    assert.match(gradeMigration, /check \(network in \('4g', '3g', '2g', 'slow-2g', 'unknown'\)\)/, "the table takes exactly the five grades the intake makes");
    assert.match(gradeMigration, /primary key \(hour, path, kind, device, metric, network\)/, "the grade is part of the key");
    assert.match(gradeMigration, /on conflict \(hour, path, kind, device, metric, network\)/, "the recording function merges on the same key");
    assert.match(gradeMigration, /case when r\.network in \('4g', '3g', '2g', 'slow-2g'\) then r\.network else 'unknown' end/, "a row with no grade or an odd one is filed unknown, never refused");
    assert.match(gradeMigration, /revoke execute on function public\.phx_page_timings_record\(jsonb\) from public, anon, authenticated;/, "the recording function stays the service role's alone");
    const beaconCode = code("src/components/layout/page-timing-beacon.tsx");
    assert.ok(beaconCode.includes("const loadedNetwork = networkGrade();") && beaconCode.includes("net: loadedNetwork,"), "the hard load sends the grade read when the page loaded");
    assert.ok(beaconCode.includes("send({ device: deviceClass(), net: networkGrade(), soft });"), "the taps send the grade read when they are sent");
    assert.ok(beaconCode.includes(".connection?.effectiveType"), "the grade is the browser's own effectiveType, never the user agent");
  }

  // ── Every signed-in page is timed, the office pages included (enterprise audit F-PLT-015) ───────────
  // Until 19 Nov 2026 only /employee-portals and /admin were kept, three parts deep, and any part with a
  // digit was an id: 106 office pages were never timed and the Employee 360 pages were filed as `:id`.
  assert.equal(normalisePagePath("/sales/monthly-closing"), "/sales/monthly-closing", "an office page is timed");
  assert.equal(normalisePagePath("/workspace/marketing-requests/decision/5f1c2d3e-aaaa"), "/workspace/marketing-requests/decision/:id", "an office page's id becomes :id");
  assert.equal(normalisePagePath("/admin/field-crm/day/SEAT-PED-REP-GZ2/2026-11-17"), "/admin/field-crm/day/:id/:id", "the deepest pages (a rep's day) are timed");
  assert.equal(normalisePagePath("/employee-portals/employee-360/B-10"), "/employee-portals/employee-360/:id", "Employee 360 is a page name, not an id; the person after it is an id");
  assert.equal(normalisePagePath("/customer-360"), "/customer-360", "Customer 360 is a page name");
  assert.equal(normalisePagePath("/employee-portals/a/b/c/d/e/f"), null, "a path deeper than the application goes is refused");
  for (const publicPage of ["/login", "/password-reset", "/share/abc", "/print/offer/12", "/join/x", "/privacy", "/api/healthz", "/"]) {
    assert.equal(normalisePagePath(publicPage), null, `${publicPage} is not a signed-in page and is not timed`);
  }

  // ── The HR seats' pages, served under /hr/… (proxy.ts rewrites them to the bare page) ───────────────
  // Until 19 Nov 2026 `hr` was read as an unknown section, so every page HR Operations and HR Resourcing
  // opened was dropped: the 11 /hr page views of that morning reached the beacon and none was timed.
  assert.equal(normalisePagePath("/hr/admin/hr-command-center"), "/admin/hr-command-center", "an HR seat's landing page is timed as the page it serves");
  assert.equal(normalisePagePath("/hr/employees/record-gaps"), "/employees/record-gaps", "an HR seat's office page is timed as the page it serves");
  assert.equal(normalisePagePath("/hr/employee-360/B-10?tab=leave"), "/employee-360/:id", "an HR seat's Employee 360 keeps the page name and hides the person");
  assert.equal(normalisePagePath("/hr/admin/field-crm/day/SEAT-PED-REP-GZ2/2026-11-17"), "/admin/field-crm/day/:id/:id", "the /hr prefix does not count against the depth");
  for (const notAPage of ["/hr", "/hr/", "/hr/login", "/hr/password-reset", "/hr/api/healthz", "/hr/hr/employees", "/hrx/employees"]) {
    assert.equal(normalisePagePath(notAPage), null, `${notAPage} is not a signed-in page and is not timed`);
  }

  // The list of sections is the app's own: a section added to app/ without it would go untimed, and a
  // name left in it after its section went would let a script fill the table with a page that is not there.
  const PUBLIC_SECTIONS = [".well-known", "api", "badges","connector", "dev", "join", "login", "password-reset", "password-setup", "print", "privacy", "r", "share", "telegram-app", "terms", "whatsapp-connect"];
  const appRoot = new URL("../app/", import.meta.url);
  const directories = (dir: URL) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const sections = directories(appRoot).flatMap((name) => (/^\(.*\)$/.test(name) ? directories(new URL(`${name}/`, appRoot)) : [name]));
  assert.deepEqual(
    sections.filter((name) => !PUBLIC_SECTIONS.includes(name) && !PAGE_TIMING_SECTIONS.includes(name)),
    [],
    "every signed-in section of app/ is in PAGE_TIMING_SECTIONS (or is public and named in this test)",
  );
  assert.deepEqual(PAGE_TIMING_SECTIONS.filter((name) => !sections.includes(name)), [], "every name in PAGE_TIMING_SECTIONS is a section of app/");
  const digitNames = new Set<string>();
  const walk = (dir: URL) => {
    for (const name of directories(dir)) {
      if (name === "api" || name === "node_modules") continue;
      if (/\d/.test(name) && !/^[[(]/.test(name)) digitNames.add(name);
      walk(new URL(`${name}/`, dir));
    }
  };
  walk(appRoot);
  assert.deepEqual([...digitNames].sort(), [...PAGE_TIMING_DIGIT_PAGE_NAMES].sort(), "every page name in app/ that holds a digit is kept as a name, never filed as an id");

  // The table's own check must take every shape the intake can make, or the hour's flush is refused.
  const widened = stripSqlComments(read("supabase/migrations/20261119033509_page_timings_every_signed_in_page.sql"));
  const tableShape = /path ~ '(\^[^']+\$)'/.exec(widened)?.[1];
  assert.ok(tableShape, "the widening migration states the table's path check");
  for (const shaped of ["/admin/field-crm/day/:id/:id", "/employee-portals/employee-360/:id", "/customer-360", "/sales/monthly-closing", "/employee-portals"]) {
    assert.match(shaped, new RegExp(tableShape!), `the table's check takes ${shaped}`);
  }
  assert.doesNotMatch("/admin/a/b/c/d/e/f", new RegExp(tableShape!), "the table's check still refuses a path deeper than the application goes");
  assert.doesNotMatch("/admin/Not A Page", new RegExp(tableShape!), "the table's check still refuses a part that is neither a page name nor an id");

  assert.equal(deviceClassOf({ hardwareConcurrency: 8, deviceMemory: 8 }), "high");
  assert.equal(deviceClassOf({ hardwareConcurrency: 4, deviceMemory: 8 }), "low", "four cores is a phone");
  assert.equal(deviceClassOf({ hardwareConcurrency: 8, deviceMemory: 4 }), "low", "4 GB is a phone");
  assert.equal(deviceClassOf({ hardwareConcurrency: 8 }), "high", "cores alone decide when memory is not offered");
  assert.equal(deviceClassOf({}), "unknown", "neither figure offered is unknown, never a guess");

  // ── The store: the hour in progress stays in memory; an ended hour becomes rows ─────────────────
  resetPageTimingStore();
  assert.equal(pageTimingHour(new Date("2026-11-01T10:15:30.500Z")), "2026-11-01T10:00:00.000Z", "an hour is its UTC floor");
  const tenPast = new Date("2026-11-01T10:15:00Z");
  for (const ms of [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]) {
    recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { lcp: ms }, path: VISITS }, tenPast);
  }
  recordPageTiming({ network: "unknown", device: "low", kind: "soft", metrics: { soft: 700 }, path: "/employee-portals" }, new Date("2026-11-01T11:05:00Z"));
  assert.deepEqual(pageTimingRowsBefore(new Date("2026-11-01T10:59:59Z")), [], "the hour in progress is not written");
  const rows = pageTimingRowsBefore(new Date("2026-11-01T11:05:00Z"));
  assert.deepEqual(
    rows,
    [{ count: 10, device: "high", hour: "2026-11-01T10:00:00.000Z", kind: "hard", max_ms: 10000, metric: "lcp", network: "unknown", p50_ms: 5000, p90_ms: 9000, path: VISITS }],
    "the ended hour is one row per page, kind, device and metric: count, median, 90th percentile, worst",
  );
  assert.deepEqual(Object.keys(rows[0]!).sort(), ["count", "device", "hour", "kind", "max_ms", "metric", "network", "p50_ms", "p90_ms", "path"], "a row has no column a person could be in");
  assert.equal(pageTimingRowsBefore(new Date("2026-11-01T11:05:00Z")).length, 1, "reading the rows removes nothing");
  forgetPageTimingHours(["2026-11-01T10:00:00.000Z"]);
  assert.deepEqual(pageTimingRowsBefore(new Date("2026-11-01T11:05:00Z")), [], "a forgotten hour is gone");
  assert.deepEqual(
    pageTimingRowsBefore(new Date("2026-11-01T12:00:00Z")),
    [{ count: 1, device: "low", hour: "2026-11-01T11:00:00.000Z", kind: "soft", max_ms: 700, metric: "soft", network: "unknown", p50_ms: 700, p90_ms: 700, path: "/employee-portals" }],
    "the next hour's taps follow once it has ended",
  );

  resetPageTimingStore();
  const nine = new Date("2026-11-01T09:30:00Z");
  for (let i = 0; i < 2_000; i += 1) recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { ttfb: 1 }, path: "/admin" }, nine);
  for (let i = 0; i < 300; i += 1) recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { ttfb: 5000 }, path: "/admin" }, nine);
  const capped = pageTimingRowsBefore(new Date("2026-11-01T10:00:00Z"))[0]!;
  assert.equal(capped.count, 2_300, "a sample past the cap is still counted");
  assert.equal(capped.max_ms, 5000, "and still raises the worst");
  assert.equal(capped.p50_ms, 1, "the median comes from the kept samples");
  assert.equal(capped.p90_ms, 1, "so does the 90th percentile — the samples past the cap raise only the count and the worst");

  resetPageTimingStore();
  recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { ttfb: 1 }, path: "/admin" }, new Date("2026-10-29T10:00:00Z"));
  recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { ttfb: 1 }, path: "/admin" }, new Date("2026-11-01T10:15:00Z"));
  assert.equal(pageTimingHoursHeld(), 1, "an hour older than two days is dropped unwritten — a refused flush is never a leak");
  resetPageTimingStore();

  // ── The flush: one RPC with the ended hours, forgotten only once the database took them ──────────
  return (async () => {
    const calls: Array<{ args: Record<string, unknown>; fn: string }> = [];
    const taking = { rpc: (fn: string, args: Record<string, unknown>) => { calls.push({ args, fn }); return Promise.resolve({ data: 1, error: null }); } } as unknown as PageTimingsRpcClient;
    const refusing = { rpc: () => Promise.resolve({ data: null, error: { message: "the database is away" } }) } as unknown as PageTimingsRpcClient;
    const later = new Date("2026-11-01T11:05:00Z");
    recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { lcp: 1200 }, path: VISITS }, tenPast);

    assert.equal(await flushPageTimings({ client: refusing, now: later }), 0, "a refused write writes nothing");
    assert.equal(pageTimingHoursHeld(), 1, "and the hour is kept for the next tick");
    assert.equal(await flushPageTimings({ client: taking, now: later }), 1, "the next tick writes the kept hour");
    assert.equal(calls.length, 1, "one RPC");
    assert.equal(calls[0]!.fn, "phx_page_timings_record", "into the recording function");
    assert.deepEqual(
      calls[0]!.args.p_rows,
      [{ count: 1, device: "high", hour: "2026-11-01T10:00:00.000Z", kind: "hard", max_ms: 1200, metric: "lcp", network: "unknown", p50_ms: 1200, p90_ms: 1200, path: VISITS }],
      "with the hour's rows and nothing else",
    );
    assert.equal(pageTimingHoursHeld(), 0, "a written hour is forgotten");
    assert.equal(await flushPageTimings({ client: taking, now: later }), 0, "nothing ended, nothing sent");
    assert.equal(calls.length, 1, "no RPC for an empty flush");
    resetPageTimingStore();

    // A timeout is not a refusal: the function may have committed, and it adds to an hour's row on conflict.
    const timingOut = {
      rpc: () => Promise.resolve({ data: null, error: { code: "", hint: "Request was aborted (timeout or manual cancellation)", message: "AbortError: Supabase request timed out." } }),
    } as unknown as PageTimingsRpcClient;
    recordPageTiming({ network: "unknown", device: "high", kind: "hard", metrics: { lcp: 1200 }, path: VISITS }, tenPast);
    assert.equal(await flushPageTimings({ client: timingOut, now: later }), 0, "a timed-out write reports nothing written");
    assert.equal(pageTimingHoursHeld(), 0, "and its hour is forgotten, so the next tick cannot send it a second time");
    assert.equal(await flushPageTimings({ client: taking, now: later }), 0, "the next tick has nothing to send");
    assert.equal(calls.length, 1, "no second RPC, so no hour is counted twice");
    resetPageTimingStore();
    assert.doesNotMatch(code("src/lib/observability/page-timing-flush.ts"), /@\/lib\/reports/, "the flush loads no report: process-health imports it to keep its own graph small");

    // ── first_data is the page's own data read, never the shell's chatter ─────────────────────────
    const ORIGIN = "https://phoenix-hr.satopharma.com";
    for (const pageRead of ["/api/phoenix-crm/list?week=2026-11-01", "/api/messages-archive/list", "/api/recruitment/interview-calendar"]) {
      assert.equal(isPageDataRequest(`${ORIGIN}${pageRead}`, ORIGIN), true, `${pageRead} is the page's own data`);
    }
    for (const shellCall of [
      "/api/auth/pulse",
      "/api/activity/track",
      "/api/telemetry/page-timing",
      "/api/notifications/in-app",
      "/api/messages",
      "/api/messages/mailbox",
      "/api/navigation/personal-layout",
      "/api/approvals-hub/pending-count",
      "/api/direct-orders/unbooked-count",
    ]) {
      assert.equal(isPageDataRequest(`${ORIGIN}${shellCall}`, ORIGIN), false, `${shellCall} is the shell's, on every page`);
    }
    assert.equal(isPageDataRequest(`${ORIGIN}/_next/static/chunk.js`, ORIGIN), false, "a script is not data");
    assert.equal(isPageDataRequest("https://onesignal.com/api/v1/sync", ORIGIN), false, "another site's API is not this page's data");

    // ── first_data belongs to the page that LOADED (owner, 18 Dec 2026: "Fix the page timer") ─────
    // The Direct Orders list makes no data read when it loads; he reads it for 30 s and taps an order,
    // whose window reads its conversation at 31 s. That 31 s is not the list's, and not the window's.
    const ORDER = "/api/direct-orders/61b895c4-d378-4f5f-b485-9da0fbede8fb/conversation";
    const visit = [
      { name: `${ORIGIN}/api/auth/pulse`, startTime: 900, responseEnd: 1100 },
      { name: `${ORIGIN}${ORDER}`, startTime: 30_400, responseEnd: 31_000 },
    ];
    const list = { loadedPath: "/admin/direct-orders", origin: ORIGIN };
    assert.equal(
      hardLoadFirstData({ ...list, entries: visit, leftAt: 30_000, currentPath: "/admin/direct-orders/61b895c4-d378-4f5f-b485-9da0fbede8fb" }),
      null,
      "a read the next page asked after the tap is never the loaded page's first data",
    );
    assert.equal(
      hardLoadFirstData({ ...list, entries: visit, leftAt: null, currentPath: "/admin/direct-orders/61b895c4-d378-4f5f-b485-9da0fbede8fb" }),
      null,
      "the address moved with no tap recorded: no figure rather than another page's",
    );
    const ownRead = [{ name: `${ORIGIN}/api/direct-orders/list`, startTime: 1_200, responseEnd: 1_900 }, ...visit];
    assert.equal(hardLoadFirstData({ ...list, entries: ownRead, leftAt: 30_000, currentPath: "/admin/direct-orders/x" }), 1_900, "the loaded page's own read still counts after he leaves");
    assert.equal(hardLoadFirstData({ ...list, entries: ownRead, leftAt: null, currentPath: "/admin/direct-orders" }), 1_900, "he never left: the earliest data answer, as before");
    assert.equal(
      hardLoadFirstData({ ...list, entries: [{ name: `${ORIGIN}${ORDER}`, startTime: 29_000, responseEnd: 40_000 }], leftAt: 30_000, currentPath: "/admin/direct-orders/x" }),
      40_000,
      "a read the loaded page asked before the tap is its own, however late it answered",
    );

    // ── The Slowest pages tab: the week folded per page, slowest first ───────────────────────────
    assert.deepEqual(
      readSummaryRow({ path: "/admin", kind: "hard", device: "high", metric: "lcp", count: "12", p50_ms: 900, p90_ms: 1800, max_ms: 4000 }),
      { count: 12, device: "high", kind: "hard", max_ms: 4000, metric: "lcp", p50_ms: 900, p90_ms: 1800, path: "/admin" },
      "a bigint count sent as text is read as a number",
    );
    assert.equal(readSummaryRow({ path: "/admin", kind: "warm", device: "high", metric: "lcp", count: 1, p50_ms: 1, p90_ms: 1, max_ms: 1 }), null, "a kind the table does not allow is refused");
    const summary: PageTimingSummaryRow[] = [
      { count: 10, device: "high", kind: "hard", max_ms: 3000, metric: "lcp", p50_ms: 1000, p90_ms: 2000, path: VISITS },
      { count: 10, device: "low", kind: "hard", max_ms: 5000, metric: "lcp", p50_ms: 3000, p90_ms: 4000, path: VISITS },
      { count: 20, device: "low", kind: "hard", max_ms: 2000, metric: "fcp", p50_ms: 800, p90_ms: 1500, path: VISITS },
      { count: 20, device: "low", kind: "hard", max_ms: 900, metric: "ttfb", p50_ms: 400, p90_ms: 700, path: VISITS },
      { count: 5, device: "low", kind: "soft", max_ms: 1200, metric: "soft", p50_ms: 400, p90_ms: 900, path: "/employee-portals" },
    ];
    const pages = summariseSlowPages(summary);
    assert.deepEqual(pages.map((page) => page.path), [VISITS, "/employee-portals"], "slowest first, by the 90th percentile of the page looking ready");
    assert.deepEqual(pages[0]!.largestContent, { count: 20, maxMs: 5000, p50Ms: 2000, p90Ms: 3000 }, "the device classes fold by count");
    assert.deepEqual(pages[0]!.lowDeviceFirstContent, { count: 20, maxMs: 2000, p50Ms: 800, p90Ms: 1500 }, "the low-end figure is the low rows alone");
    assert.deepEqual(pages[0]!.firstByte, { count: 20, maxMs: 900, p50Ms: 400, p90Ms: 700 });
    assert.equal(pages[0]!.taps, null, "no taps reached the visits page in this window");
    assert.deepEqual(pages[1]!.taps, { count: 5, maxMs: 1200, p50Ms: 400, p90Ms: 900 });
    assert.equal(pages[1]!.largestContent, null);

    // ── The browser side ───────────────────────────────────────────────────────────────────────────
    const beacon = code("src/components/layout/page-timing-beacon.tsx");
    for (const needle of [
      "navigator.sendBeacon(",
      "window.location.pathname",
      ".responseStart",
      ".domInteractive",
      '"first-contentful-paint"',
      '"largest-contentful-paint"',
      "hardLoadFirstData({",
      "leftAt: leftLoadedPageAt,",
      "if (leftLoadedPageAt === null) leftLoadedPageAt = performance.now() - ms;",
      "const loadedPath = window.location.pathname;",
      "path: loadedPath,",
      "deviceClassOf(",
      "export function reportSoftNavigation(",
      "PAGE_TIMING_SOFT_BATCH_LIMIT",
      "flushSoftNavigations();",
    ]) {
      assert.ok(beacon.includes(needle), `the beacon reads and sends ${needle}`);
    }
    assert.doesNotMatch(beacon, /location\.(search|href|hash)|document\.cookie|localStorage|userAgent|hrId|loginId/, "the beacon never reads the query, the full URL, a cookie, storage, the user agent or a person");
    const provider = code("src/components/layout/route-transition-provider.tsx");
    assert.ok(provider.includes("reportSoftNavigation(pathname, performance.now() - softStartedAtRef.current)"), "a soft navigation is measured from the tap to the new route rendering, under the new pathname");
    assert.ok(provider.includes("softStartedAtRef.current = performance.now();"), "the tap starts the clock");
    assert.match(provider, /setPending\(false\);\s*softStartedAtRef\.current = null;/, "nine seconds and no page is not a measurement");
    assert.match(provider, /eligibleRef\.current = false;\s*softStartedAtRef\.current = null;/, "a click that opened a panel is not a measurement");

    // ── The server side ────────────────────────────────────────────────────────────────────────────
    const route = code("app/api/telemetry/page-timing/route.ts");
    assert.ok(route.includes("sanitizePageTimings(") && route.includes("recordPageTiming(report)"), "the route records every report of a beacon into the hour's store");
    assert.ok(!/supabase|getSupabaseAdmin|cookies\(|hrId/.test(route), "the route itself touches no database and no session");
    const health = code("src/lib/observability/process-health.ts");
    assert.ok(health.includes('import("@/lib/observability/page-timing-flush")') && health.includes(".flushPageTimings()"), "the process-health tick flushes the ended hours, through a dynamic import");
    const flush = code("src/lib/observability/page-timing-flush.ts");
    assert.match(flush, /if \(error\) \{[\s\S]*?return 0;\s*\}\s*forgetPageTimingHours\(/, "the hours are forgotten only after the database took them");

    // ── The table: no column a person could be in; the owner's retention ─────────────────────────
    const migration = stripSqlComments(read("supabase/migrations/20261101233000_page_timings.sql"));
    const table = /create table if not exists public\.page_timings \(([\s\S]*?)\n\);/.exec(migration)?.[1] ?? "";
    const columns = table
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !/^(primary key|check|constraint)/.test(line))
      .map((line) => line.split(/\s+/)[0]!);
    assert.deepEqual(columns, ["hour", "path", "kind", "device", "metric", "count", "p50_ms", "p90_ms", "max_ms", "updated_at"], "the table's columns");
    assert.ok(columns.every((column) => !/^(hr_id|login|login_id|address|ip|user_agent|email|name|actor)$/.test(column)), "no column a person could be in");
    assert.ok(migration.includes("alter table public.page_timings enable row level security;"), "row security on, no policy, no browser grant");
    for (const fn of ["phx_page_timings_record(jsonb)", "phx_page_timings_summary(timestamptz)", "phx_prune_retention()"]) {
      assert.ok(migration.includes(`revoke execute on function public.${fn} from public, anon, authenticated;`), `${fn} is the service role's alone`);
    }
    assert.match(migration, /delete from public\.page_timings where ctid in \(\s*select ctid from public\.page_timings where hour < now\(\) - interval '30 days'/, "page_timings is pruned at 30 days — the owner's period");
    assert.equal((migration.match(/interval '12 months'/g) ?? []).length, 2, "audit_logs and attendance_raw_punches keep their 12 months");
    assert.equal((migration.match(/interval '6 months'/g) ?? []).length, 1, "email_delivery_events keeps its 6 months");
    assert.ok(!migration.includes("cron.schedule"), "no new pg_cron job — the existing one runs the function");
    const rules = read(".claude/rules/database.md");
    assert.ok(/`page_timings` 30 days/.test(rules), "the retention rule in module memory lists page_timings at 30 days");

    // ── The tab ────────────────────────────────────────────────────────────────────────────────────
    const audit = code("src/components/admin/system-audit/system-audit-page.tsx");
    assert.ok(audit.includes('{ key: "slow-pages", label: "Slowest pages" }') && audit.includes("<SlowPagesSection />"), "the System Audit has a Slowest pages tab");
    const section = code("src/components/admin/system-audit/slow-pages-section.tsx");
    assert.equal((section.match(/<table[\s>]/g) ?? []).length, (section.match(/<colgroup>/g) ?? []).length, "every table fixes its columns");
    assert.ok(section.includes("table-fixed") && !section.includes("overflow-x"), "the tables fit the screen; no horizontal scroll");
  })();
}
