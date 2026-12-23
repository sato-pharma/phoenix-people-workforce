import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

import { servedJustNow } from "../src/components/phoenix-crm/instant-open-client.ts";
import { INSTANT_OPEN_VISITS_HR_IDS, instantOpenPathFor, instantOpenVisitsFor, visitDayEndsAt } from "../src/lib/phoenix-crm/instant-open.ts";
import {
  INSTANT_OPEN_COPY_CACHE,
  INSTANT_OPEN_LIST_PATH,
  INSTANT_OPEN_LIST_SERVED_KEY,
  INSTANT_OPEN_MAX_AGE_MS,
  INSTANT_OPEN_PAGES,
  INSTANT_OPEN_PLAN_PATH,
  INSTANT_OPEN_PLAN_SERVED_KEY,
  INSTANT_OPEN_SERVED_FRESH_MS,
  INSTANT_OPEN_SERVED_KEY,
  INSTANT_OPEN_STATIC_CACHE,
  INSTANT_OPEN_VISITS_PATH,
  INSTANT_OPEN_VISITS_WORKER,
  servedKeyFor,
} from "../src/lib/phoenix-crm/instant-open-paths.ts";
import { sanitizePageTimings } from "../src/lib/observability/page-timing-intake.ts";
import { readSummaryRow } from "../src/lib/system-audit/slow-pages.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

/**
 * Visits opens at once on the rep's tablet, from the copy his own tablet saved (owner, 18 Dec 2026: "Build it for
 * one rep"). src/lib/phoenix-crm/instant-open.ts holds the why and every guard. What this pins, by running the
 * worker itself in a sandbox with a fake network and fake caches:
 *   - the enrolled reps (one district), each signed in as themself; nobody else's page registers the worker;
 *   - a copy is served only on its own visit day (02:00 Cairo), under the age cap, with a sane clock;
 *   - the server's answer always becomes the next copy, and the sign-in page or a refusal deletes it;
 *   - only a fresh load of Visits itself is answered from the copy — every read and save goes to the server;
 *   - the page reads the day and the counts again when it opened from the copy;
 *   - a copy open is filed in the page timer as kind "copy", never among the network loads;
 *   - the Plan (owner, 19 Dec 2026: "give the Plan page a saved copy like Visits") is the same worker registered
 *     on the Plan page: its own copy, its own served note, and the month read again when it opened from the copy;
 *   - the List (owner, 19 Dec 2026: "The List instead"), the same way, its customers read again at once;
 *   - a page opened from its copy never marks its notices read: the copy shows only the notices of its own time.
 *
 * Files are read inside the function, never at module load, so a break test sees the edited file.
 */
function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function code(path: string): string {
  return stripComments(read(path));
}

const ORIGIN = "https://phoenix.test";
const VISITS_URL = `${ORIGIN}${INSTANT_OPEN_VISITS_PATH}`;
const PLAN_URL = `${ORIGIN}${INSTANT_OPEN_PLAN_PATH}`;
const LIST_URL = `${ORIGIN}${INSTANT_OPEN_LIST_PATH}`;

type WorkerHooks = {
  CLOCK_SLACK_MS: number;
  COPY_CACHE: string;
  LIST_PATH: string;
  LIST_SERVED_KEY: string;
  MAX_AGE_MS: number;
  PAGE: string | null;
  PLAN_PATH: string;
  PLAN_SERVED_KEY: string;
  SERVED_KEY: string;
  STATIC_CACHE: string;
  VISITS_PATH: string;
  copyIsUsable: (meta: unknown, now: number) => boolean;
  isPageOpen: (request: unknown, url: URL, origin: string) => boolean;
  isStaticAsset: (request: unknown, url: URL, origin: string) => boolean;
  pageOf: (scope: unknown) => string | null;
  stampsOf: (html: string) => { until: number; who: string } | null;
  verdictOf: (response: unknown, pathname: string, html: string | null) => "forget" | "keep" | "save";
};

/** A CacheStorage the size of what the worker uses, keyed by path. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (request: string | { url: string }) => new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname;
  const api = {
    async delete(name: string) {
      return stores.delete(name);
    },
    async has(name: string) {
      return stores.has(name);
    },
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        async delete(request: string | { url: string }) {
          return store.delete(keyOf(request));
        },
        async keys() {
          return [...store.keys()].map((path) => ({ url: `${ORIGIN}${path}` }));
        },
        async match(request: string | { url: string }) {
          return store.get(keyOf(request))?.clone();
        },
        async put(request: string | { url: string }, response: Response) {
          store.set(keyOf(request), response);
        },
      };
    },
  };
  return { api, stores };
}

/**
 * The worker file, run as a service worker would run it, against a fake network and fake caches, registered on
 * `scope` (Visits unless said). Pass `shared` to run a second registration over the same caches, as a tablet does.
 */
function loadWorker(network: () => Promise<Response>, scope = VISITS_URL, shared?: ReturnType<typeof fakeCaches>) {
  const listeners = new Map<string, (event: unknown) => void>();
  const caches = shared ?? fakeCaches();
  const { api, stores } = caches;
  let now = Date.UTC(2026, 11, 18, 19, 0); // 21:00 Cairo
  const FakeDate = class extends Date {
    static now() {
      return now;
    }
  };
  const self = {
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    clients: { claim: async () => undefined },
    location: { origin: ORIGIN },
    registration: { scope },
    skipWaiting: () => undefined,
  } as Record<string, unknown>;
  const context = createContext({ Date: FakeDate, Headers, JSON, Math, Number, Promise, Response, String, URL, caches: api, fetch: network, self });
  runInContext(read("public/phoenix-visits-sw.js"), context);
  return {
    caches,
    hooks: self.__phxVisitsCopy as WorkerHooks,
    setNow: (value: number) => {
      now = value;
    },
    stores,
    /** One request through the worker's fetch listener: what it answered (null: left to the network) and its waits. */
    async request(init: { method?: string; mode?: string; url: string }) {
      let answer: Promise<Response> | null = null;
      const waits: Array<Promise<unknown>> = [];
      listeners.get("fetch")!({
        request: { method: init.method ?? "GET", mode: init.mode ?? "navigate", url: init.url },
        respondWith: (value: Promise<Response>) => {
          answer = value;
        },
        waitUntil: (value: Promise<unknown>) => waits.push(value),
      });
      const response = answer ? await answer : null;
      await Promise.all(waits);
      return response as Response | null;
    },
    async message(type: string) {
      const waits: Array<Promise<unknown>> = [];
      listeners.get("message")!({ data: { type }, waitUntil: (value: Promise<unknown>) => waits.push(value) });
      await Promise.all(waits);
    },
  };
}

function page(body: string, init: ResponseInit = {}) {
  return new Response(body, { headers: { "content-security-policy": "script-src 'nonce-abc'", "content-type": "text/html; charset=utf-8" }, status: 200, ...init });
}

export async function runInstantOpenVisitsTests() {
  // ── One rep, signed in as themself ─────────────────────────────────────────────────────────────
  assert.deepEqual(
    [...INSTANT_OPEN_VISITS_HR_IDS],
    ["PD-0029", "B-59", "B-95", "PD-0008"],
    "one rep first (owner, 18 Dec 2026), then her district's four active reps (owner, 19 Dec 2026) — widening is a new HR id, nothing else",
  );
  assert.equal(instantOpenVisitsFor({ hrId: "b-59", source: "session" }), true, "an enrolled rep matches whatever the case of his HR id");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0030", source: "session" }), false, "a rep outside the district is not enrolled");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0029", source: "session" }), true, "the enrolled rep, signed in as themself");
  assert.equal(instantOpenVisitsFor({ hrId: "pd-0029", source: "session" }), true, "an HR id is matched the app's own way");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0030", source: "session" }), false, "anyone else: no worker");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0029", seatView: { seatId: "x" }, source: "session" }), false, "the Super Admin's View as Seat never saves a rep's page");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0029", source: "session", testPersona: { loginId: "TEST-1" } }), false, "a test account never does either");
  assert.equal(instantOpenVisitsFor({ hrId: "PD-0029", source: "dev-header" }), false, "only a real session");
  assert.equal(instantOpenVisitsFor({ hrId: null, source: "session" }), false, "no HR id, no worker");

  // ── The visit day ends at 02:00 Cairo, whatever the season ─────────────────────────────────────
  assert.equal(visitDayEndsAt(new Date(Date.UTC(2026, 11, 18, 19, 0))), Date.UTC(2026, 11, 19, 0, 0), "21:00 Cairo in December: the day ends at 02:00 (00:00 UTC)");
  assert.equal(visitDayEndsAt(new Date(Date.UTC(2026, 11, 18, 23, 30))), Date.UTC(2026, 11, 19, 0, 0), "01:30 Cairo still belongs to the day before, which ends at 02:00");
  assert.equal(visitDayEndsAt(new Date(Date.UTC(2026, 11, 19, 0, 0))), Date.UTC(2026, 11, 20, 0, 0), "02:00 Cairo starts a new day, which ends at the next 02:00");
  assert.equal(visitDayEndsAt(new Date(Date.UTC(2026, 6, 1, 20, 0))), Date.UTC(2026, 6, 1, 23, 0), "in summer time (UTC+3) 02:00 Cairo is 23:00 UTC");

  // ── The worker's own rules, from the file the browser runs ─────────────────────────────────────
  let answer = () => Promise.resolve(page("<html></html>"));
  const worker = loadWorker(() => answer());
  const { hooks } = worker;
  assert.equal(hooks.VISITS_PATH, INSTANT_OPEN_VISITS_PATH, "the worker and the page name the same page");
  assert.equal(hooks.COPY_CACHE, INSTANT_OPEN_COPY_CACHE, "the same copy cache");
  assert.equal(hooks.STATIC_CACHE, INSTANT_OPEN_STATIC_CACHE, "the same file cache");
  assert.equal(hooks.SERVED_KEY, INSTANT_OPEN_SERVED_KEY, "the same served note");
  assert.equal(hooks.MAX_AGE_MS, INSTANT_OPEN_MAX_AGE_MS, "the same age cap");
  assert.equal(INSTANT_OPEN_VISITS_WORKER, "/phoenix-visits-sw.js", "the worker is the file in public/");
  assert.equal(hooks.PLAN_PATH, INSTANT_OPEN_PLAN_PATH, "the worker and the page name the same Plan page");
  assert.equal(hooks.PLAN_SERVED_KEY, INSTANT_OPEN_PLAN_SERVED_KEY, "and the same Plan note");
  assert.equal(hooks.PAGE, INSTANT_OPEN_VISITS_PATH, "a registration on Visits serves Visits");

  const until = Date.UTC(2026, 11, 19, 0, 0);
  const stamped = (who = "PD-0029") =>
    `<html><body><main>Visits</main><span data-phx-copy-until="${until}" data-phx-copy-who="${who}" hidden=""></span>` +
    `<script>self.__next_f.push([1,"{\\"data-phx-copy-until\\":\\"1\\"}"])</script></body></html>`;
  // Spread: the sandbox makes its own Object, which strict deepEqual refuses even when every field matches.
  assert.deepEqual({ ...hooks.stampsOf(stamped()) }, { until, who: "PD-0029" }, "both stamps are read from the drawn page");
  assert.equal(hooks.stampsOf(`<script>{"data-phx-copy-until":"${until}","data-phx-copy-who":"PD-0029"}</script>`), null, "the page's script data is not a stamp");
  assert.equal(hooks.stampsOf(`<span data-phx-copy-until="${until}"></span>`), null, "a page without whose it is is never saved");

  const saved = Date.UTC(2026, 11, 18, 18, 0);
  const meta = { savedAt: saved, until, who: "PD-0029" };
  assert.equal(hooks.copyIsUsable(meta, saved + 60_000), true, "a copy from this visit day, a minute old");
  assert.equal(hooks.copyIsUsable(meta, until), false, "never at or after 02:00 — yesterday is never shown as today");
  assert.equal(hooks.copyIsUsable({ ...meta, until: saved + 2 * INSTANT_OPEN_MAX_AGE_MS }, saved + INSTANT_OPEN_MAX_AGE_MS + 1), false, "never past the age cap");
  assert.equal(hooks.copyIsUsable(meta, saved - hooks.CLOCK_SLACK_MS - 1), false, "a copy saved in the tablet's future (its clock moved back) is not trusted");
  assert.equal(hooks.copyIsUsable({ ...meta, who: "" }, saved + 60_000), false, "a copy that does not say whose it is is never served");

  const navigate = { method: "GET", mode: "navigate" };
  assert.equal(hooks.isPageOpen(navigate, new URL(VISITS_URL), ORIGIN), true, "a fresh load of Visits");
  assert.equal(hooks.isPageOpen(navigate, new URL(`${VISITS_URL}?add=visit`), ORIGIN), false, "the portal's + goes to the server");
  assert.equal(hooks.isPageOpen({ method: "GET", mode: "cors" }, new URL(VISITS_URL), ORIGIN), false, "a tap inside the app (the app's own fetch) goes to the server");
  assert.equal(hooks.isPageOpen({ method: "POST", mode: "navigate" }, new URL(VISITS_URL), ORIGIN), false, "a post is never answered from a copy");
  assert.equal(hooks.isPageOpen(navigate, new URL(`${ORIGIN}/employee-portals/field-crm/list`), ORIGIN), false, "no other page");
  assert.equal(hooks.isPageOpen(navigate, new URL(`https://elsewhere.test${INSTANT_OPEN_VISITS_PATH}`), ORIGIN), false, "no other site");
  assert.equal(hooks.isStaticAsset({ method: "GET" }, new URL(`${ORIGIN}/_next/static/chunks/a1.js`), ORIGIN), true, "the page's own script files are kept");
  assert.equal(hooks.isStaticAsset({ method: "GET" }, new URL(`${ORIGIN}/api/phoenix-crm/visits`), ORIGIN), false, "a read is never kept");

  assert.equal(hooks.verdictOf({ ok: false, redirected: false, status: 0, type: "opaqueredirect" }, INSTANT_OPEN_VISITS_PATH, null), "forget", "a redirect (the sign-in page) deletes the copy");
  assert.equal(hooks.verdictOf({ ok: false, redirected: false, status: 401, type: "basic" }, INSTANT_OPEN_VISITS_PATH, null), "forget", "a refusal deletes the copy");
  assert.equal(hooks.verdictOf({ ok: true, redirected: true, status: 200, type: "basic" }, "/login", "<html>"), "forget", "an answer that ended on another page deletes the copy");
  assert.equal(hooks.verdictOf({ ok: false, redirected: false, status: 503, type: "basic" }, INSTANT_OPEN_VISITS_PATH, null), "keep", "a server error keeps the last good copy");
  assert.equal(hooks.verdictOf({ ok: true, redirected: false, status: 200, type: "basic" }, INSTANT_OPEN_VISITS_PATH, "<html>no stamps</html>"), "forget", "a page without the stamps (no longer enrolled) deletes the copy");
  assert.equal(hooks.verdictOf({ ok: true, redirected: false, status: 200, type: "basic" }, INSTANT_OPEN_VISITS_PATH, stamped()), "save", "a stamped page is saved");

  // ── The whole road: first load saves, the next load opens from the copy, 02:00 ends it ─────────
  worker.setNow(saved);
  answer = () => Promise.resolve(page(stamped()));
  const first = await worker.request({ url: VISITS_URL });
  assert.equal(await first!.text(), stamped(), "with no copy yet, the server's page is the answer");
  const kept = worker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_VISITS_PATH);
  assert.ok(kept, "and it was saved as the copy");
  assert.equal(kept!.headers.get("content-security-policy"), "script-src 'nonce-abc'", "the copy keeps the page's own policy, whose nonce its scripts carry");
  assert.equal(worker.stores.get(INSTANT_OPEN_COPY_CACHE)?.has(INSTANT_OPEN_SERVED_KEY), false, "a page from the server leaves no served note");

  worker.setNow(saved + 30 * 60_000);
  let networkAsked = 0;
  answer = () => {
    networkAsked += 1;
    return new Promise<Response>((resolve) => setTimeout(() => resolve(page(stamped().replace("Visits", "Visits, fresh"))), 5));
  };
  const second = await worker.request({ url: VISITS_URL });
  assert.equal(await second!.text(), stamped(), "the next fresh load is answered from the copy, at once");
  assert.equal(networkAsked, 1, "and the same load still went to the server");
  assert.ok((await worker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_VISITS_PATH)?.clone().text())?.includes("Visits, fresh"), "whose answer is the copy for next time");
  const note = await worker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_SERVED_KEY)?.clone().json();
  assert.equal(servedJustNow(note, saved + 30 * 60_000 + 1_000), true, "the worker left the note the page reads to fetch itself again");

  worker.setNow(until + 60_000);
  answer = () => Promise.resolve(page(stamped().replace("Visits", "Visits, new day")));
  const third = await worker.request({ url: VISITS_URL });
  assert.ok((await third!.text()).includes("Visits, new day"), "after 02:00 the copy is never served — the server answers");

  assert.equal(await worker.request({ mode: "cors", url: `${ORIGIN}/api/phoenix-crm/visits` }), null, "a read inside the page is left to the network untouched");
  assert.equal(await worker.request({ url: `${VISITS_URL}?add=visit` }), null, "so is the portal's +");

  const signedOut = { ok: false, redirected: false, status: 0, type: "opaqueredirect", clone() { return this; }, headers: new Headers(), url: VISITS_URL } as unknown as Response;
  answer = () => Promise.resolve(signedOut);
  await worker.request({ url: VISITS_URL });
  assert.equal(worker.stores.has(INSTANT_OPEN_COPY_CACHE), false, "the server sending the tablet to the sign-in page deletes the copy");

  answer = () => Promise.resolve(page(stamped()));
  worker.setNow(saved);
  await worker.message("refresh");
  assert.ok(worker.stores.get(INSTANT_OPEN_COPY_CACHE)?.has(INSTANT_OPEN_VISITS_PATH), "the page being hidden asks for a fresh copy, saved by the same rules");
  await worker.message("forget");
  assert.equal(worker.stores.size, 0, "forget deletes both caches");

  // ── The Plan: the same worker, registered on the Plan page ──────────────────────────────────────
  assert.deepEqual([...INSTANT_OPEN_PAGES], [INSTANT_OPEN_VISITS_PATH, INSTANT_OPEN_PLAN_PATH, INSTANT_OPEN_LIST_PATH], "Visits, Plan and List, and no other page, open from a copy");
  assert.equal(instantOpenPathFor("visits"), INSTANT_OPEN_VISITS_PATH, "the Visits module mounts the copy on its page");
  assert.equal(instantOpenPathFor("plan"), INSTANT_OPEN_PLAN_PATH, "the Plan module mounts it on its page");
  assert.equal(instantOpenPathFor("list"), INSTANT_OPEN_LIST_PATH, "the List module mounts it on its page");
  assert.equal(instantOpenPathFor("doctors"), null, "no other module does");
  assert.equal(servedKeyFor(INSTANT_OPEN_LIST_PATH), INSTANT_OPEN_LIST_SERVED_KEY, "the List has its own note");
  assert.equal(new Set([INSTANT_OPEN_SERVED_KEY, INSTANT_OPEN_PLAN_SERVED_KEY, INSTANT_OPEN_LIST_SERVED_KEY]).size, 3, "three pages, three notes");
  assert.equal(hooks.LIST_PATH, INSTANT_OPEN_LIST_PATH, "the worker and the page name the same List page");
  assert.equal(hooks.LIST_SERVED_KEY, INSTANT_OPEN_LIST_SERVED_KEY, "and the same List note");
  assert.equal(servedKeyFor(INSTANT_OPEN_VISITS_PATH), INSTANT_OPEN_SERVED_KEY, "Visits keeps its served note, so a tablet's older worker still tells it");
  assert.equal(servedKeyFor(INSTANT_OPEN_PLAN_PATH), INSTANT_OPEN_PLAN_SERVED_KEY, "the Plan has its own");
  assert.notEqual(INSTANT_OPEN_PLAN_SERVED_KEY, INSTANT_OPEN_SERVED_KEY, "one page's copy open is never read as the other's");
  assert.equal(servedKeyFor("/employee-portals/field-crm/directory"), null, "any other page: no note is read");
  assert.equal(hooks.pageOf(`${ORIGIN}/employee-portals/field-crm/`), null, "a scope that is neither page serves nothing");
  assert.equal(hooks.pageOf(undefined), null, "nor does a worker with no scope");

  answer = () => Promise.resolve(page(stamped().replace("Visits", "Plan")));
  const visitsWorker = loadWorker(() => answer());
  const planWorker = loadWorker(() => answer(), PLAN_URL, visitsWorker.caches);
  assert.equal(planWorker.hooks.PAGE, INSTANT_OPEN_PLAN_PATH, "a registration on the Plan serves the Plan");
  assert.equal(planWorker.hooks.isPageOpen(navigate, new URL(PLAN_URL), ORIGIN), true, "a fresh load of the Plan");
  assert.equal(planWorker.hooks.isPageOpen(navigate, new URL(VISITS_URL), ORIGIN), false, "the Plan's registration never answers Visits");
  assert.equal(visitsWorker.hooks.isPageOpen(navigate, new URL(PLAN_URL), ORIGIN), false, "and Visits' never answers the Plan");
  assert.equal(planWorker.hooks.verdictOf({ ok: true, redirected: false, status: 200, type: "basic" }, INSTANT_OPEN_VISITS_PATH, stamped()), "forget", "an answer for another page is never saved as the Plan");

  planWorker.setNow(saved);
  await planWorker.request({ url: PLAN_URL });
  const planCopy = planWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_PLAN_PATH);
  assert.ok((await planCopy?.clone().text())?.includes("Plan"), "the Plan's first load is saved under the Plan");
  assert.equal(planWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.has(INSTANT_OPEN_VISITS_PATH), false, "and never as Visits");
  planWorker.setNow(saved + 10 * 60_000);
  answer = () => Promise.resolve(page(stamped().replace("Visits", "Plan, fresh")));
  const planAgain = await planWorker.request({ url: PLAN_URL });
  assert.ok((await planAgain!.text()).includes(">Plan<"), "the next fresh load of the Plan opens from its copy");
  assert.equal(servedJustNow(await planWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_PLAN_SERVED_KEY)?.clone().json(), saved + 10 * 60_000 + 500), true, "leaving the Plan's own note");
  assert.equal(planWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.has(INSTANT_OPEN_SERVED_KEY), false, "never Visits' note");
  assert.ok((await planWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_PLAN_PATH)?.clone().text())?.includes("Plan, fresh"), "and the server's answer is the Plan's next copy");
  planWorker.setNow(until + 1);
  answer = () => Promise.resolve(page(stamped().replace("Visits", "Plan, new day")));
  assert.ok((await (await planWorker.request({ url: PLAN_URL }))!.text()).includes("Plan, new day"), "after 02:00 the Plan's copy is never served either");
  assert.equal(await planWorker.request({ mode: "cors", url: `${ORIGIN}/api/phoenix-crm/monthly-plans` }), null, "the Plan's own read always goes to the server");
  const lost = loadWorker(() => answer(), `${ORIGIN}/employee-portals/field-crm/directory`);
  assert.equal(await lost.request({ url: `${ORIGIN}/employee-portals/field-crm/directory` }), null, "a registration on any other page answers nothing");
  assert.equal(await lost.request({ mode: "no-cors", url: `${ORIGIN}/_next/static/chunks/a1.js` }), null, "not even a script file");

  // ── The List: the same worker again, registered on the List page ────────────────────────────────
  const listWorker = loadWorker(() => answer(), LIST_URL, visitsWorker.caches);
  assert.equal(listWorker.hooks.PAGE, INSTANT_OPEN_LIST_PATH, "a registration on the List serves the List");
  assert.equal(listWorker.hooks.isPageOpen(navigate, new URL(PLAN_URL), ORIGIN), false, "and never the Plan");
  listWorker.setNow(saved);
  answer = () => Promise.resolve(page(stamped().replace("Visits", "List")));
  await listWorker.request({ url: LIST_URL });
  assert.ok((await listWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_LIST_PATH)?.clone().text())?.includes(">List<"), "the List's first load is saved under the List");
  listWorker.setNow(saved + 5 * 60_000);
  answer = () => Promise.resolve(page(stamped().replace("Visits", "List, fresh")));
  assert.ok((await (await listWorker.request({ url: LIST_URL }))!.text()).includes(">List<"), "the next fresh load of the List opens from its copy");
  assert.equal(servedJustNow(await listWorker.stores.get(INSTANT_OPEN_COPY_CACHE)?.get(INSTANT_OPEN_LIST_SERVED_KEY)?.clone().json(), saved + 5 * 60_000 + 500), true, "leaving the List's own note");
  assert.equal(await listWorker.request({ mode: "cors", url: `${ORIGIN}/api/phoenix-crm/list` }), null, "the List's own read always goes to the server");

  // ── The served note is about this load only ───────────────────────────────────────────────────
  assert.equal(servedJustNow({ servedAt: 1_000 }, 1_000 + INSTANT_OPEN_SERVED_FRESH_MS + 1), false, "an old note is not about the load on screen");
  assert.equal(servedJustNow({ servedAt: "1000" }, 1_000), false, "a note that is not a time is ignored");
  assert.equal(servedJustNow(null, 1_000), false, "no note: not from the copy");

  // ── The page timer files a copy open apart ────────────────────────────────────────────────────
  const [copyOpen] = sanitizePageTimings({ device: "low", hard: { copy: true, lcp: 240, path: INSTANT_OPEN_VISITS_PATH, ttfb: 6 } });
  assert.equal(copyOpen?.kind, "copy", "a load answered from the copy is kind copy");
  assert.equal(sanitizePageTimings({ device: "low", hard: { copy: "yes", path: INSTANT_OPEN_VISITS_PATH, ttfb: 1900 } })[0]?.kind, "hard", "anything but true is a network load");
  assert.equal(
    readSummaryRow({ count: 3, device: "low", kind: "copy", max_ms: 9, metric: "ttfb", p50_ms: 6, p90_ms: 8, path: INSTANT_OPEN_VISITS_PATH }),
    null,
    "the Slowest pages tab never mixes a copy open into the network figures",
  );
  const migration = stripSqlComments(read("supabase/migrations/20261218231441_page_timings_copy_kind.sql"));
  assert.match(migration, /add constraint page_timings_kind_check check \(kind in \('hard', 'soft', 'copy'\)\)/, "the table takes kind copy, and still hard and soft");

  // ── The wiring: who mounts what ───────────────────────────────────────────────────────────────
  const modulePage = code("app/employee-portals/field-crm/[module]/page.tsx");
  assert.ok(modulePage.includes("const copyPath = instantOpenPathFor(moduleKey);"), "the module page asks which page, if any, opens from a copy");
  assert.match(
    modulePage,
    /copyPath \? \(\s*<InstantOpenVisits copyUntil=\{visitDayEndsAt\(new Date\(\)\)\} enrolled=\{instantOpenVisitsFor\(access\)\} path=\{copyPath\} who=\{access\.hrId \?\? null\} \/>/,
    "Visits and the Plan stamp their visit day and their owner, and enrolment is decided on the server",
  );
  const login = code("app/login/page.tsx");
  assert.ok(login.includes("<ForgetInstantOpenCopy />"), "the sign-in page deletes the copy, so no one meets the last person's Visits");
  const visitsTab = code("src/components/phoenix-crm/visits-tab.tsx");
  assert.ok(visitsTab.includes('useEffect(() => whenOpenedFromCopy("visits-day", reloadDay), [reloadDay]);'), "opened from the copy, the day is read again at once");
  const planBoard = code("src/components/phoenix-crm/plan-board.tsx");
  assert.ok(planBoard.includes('useEffect(() => whenOpenedFromCopy("plan-month", resource.reload), [resource.reload]);'), "opened from the copy, the Plan's month is read again at once");
  const listTab = code("src/components/phoenix-crm/list-tab.tsx");
  assert.ok(listTab.includes('useEffect(() => whenOpenedFromCopy("list", resource.reload), [resource.reload]);'), "opened from the copy, the List's customers are read again at once");
  const seen = code("src/components/phoenix-crm/notices-seen.tsx");
  assert.match(
    seen,
    /void openedFromCopy\(\)\.then\(\(fromCopy\) => \{\s*if \(!live \|\| fromCopy\) return;\s*void fetch\("\/api\/phoenix-crm\/notices\/seen"/,
    "a page opened from its copy never marks its notices read — it shows only the notices of when the copy was saved",
  );
  const app = code("src/components/phoenix-crm/phoenix-crm-app.tsx");
  assert.ok(app.includes('useEffect(() => whenOpenedFromCopy("overview", refreshOverviewOnWake), [refreshOverviewOnWake]);'), "and the counts, by the quiet wake-up path");
  const beacon = code("src/components/layout/page-timing-beacon.tsx");
  assert.ok(beacon.includes("...(openedFromCopySoFar() ? { copy: true } : {})"), "the page timer marks a copy open");
  const component = code("src/components/phoenix-crm/instant-open-visits.tsx");
  assert.ok(component.includes("void retireInstantOpen();"), "anyone not enrolled loses the worker and the copy");
  assert.ok(component.includes("void startInstantOpen(who, path);"), "an enrolled rep's worker is registered on the page he is on");
  const client = code("src/components/phoenix-crm/instant-open-client.ts");
  assert.ok(client.includes("return script.endsWith(INSTANT_OPEN_VISITS_WORKER);"), "the retirement removes this worker only — never OneSignal's");
  assert.ok(client.includes("for (const page of INSTANT_OPEN_PAGES) {"), "and removes it from every page: Visits, Plan and List");
  assert.ok(client.includes("await navigator.serviceWorker.register(INSTANT_OPEN_VISITS_WORKER, { scope: path });"), "each page's worker is scoped to that page alone");
}
