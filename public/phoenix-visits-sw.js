/*
 * Phoenix — Field CRM Visits, Plan and List open at once on the rep's tablet, from the copy of the page the tablet saved.
 * Why, and every guard: src/lib/phoenix-crm/instant-open.ts. Pinned by tests/instant-open-visits.test.ts.
 *
 * Each page registers this file ONCE, scoped to that page ALONE (src/components/phoenix-crm/instant-open-visits.tsx),
 * so the OneSignal worker at "/" is never touched; a registration reads which page it serves from its own scope,
 * and a scope that is neither page serves nothing. It answers exactly two kinds of request and lets every other
 * one through untouched:
 *   - a fresh load of its page (no query): the saved copy at once, when it is usable, while the same load goes to
 *     the server; the server's answer becomes the copy for next time;
 *   - the page's own script and style files (/_next/static/, named by their content, so never stale): kept, so a
 *     copy from before a deploy still finds the files it names.
 * Every read and every save goes to the server as before: the copy is only what the rep was already shown.
 */
"use strict";

const VISITS_PATH = "/employee-portals/field-crm/visits";
const PLAN_PATH = "/employee-portals/field-crm/plan";
const LIST_PATH = "/employee-portals/field-crm/list";
const COPY_CACHE = "phx-visits-copy-v1";
const STATIC_CACHE = "phx-visits-static-v1";
const SERVED_KEY = "/__phx-visits-copy-served";
const PLAN_SERVED_KEY = "/__phx-plan-copy-served";
const LIST_SERVED_KEY = "/__phx-list-copy-served";
/** Each page and its own served note. The copies sit side by side in COPY_CACHE, each under its own page. */
const SERVED_KEYS = { [VISITS_PATH]: SERVED_KEY, [PLAN_PATH]: PLAN_SERVED_KEY, [LIST_PATH]: LIST_SERVED_KEY };
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** A copy saved "in the future" by more than this means the tablet's clock moved back: it is not trusted. */
const CLOCK_SLACK_MS = 5 * 60 * 1000;
/** Kept script and style files; past this the oldest half goes (they come from the server again if needed). */
const STATIC_LIMIT = 600;

const META_SAVED_AT = "x-phx-copy-saved-at";
const META_UNTIL = "x-phx-copy-until";
const META_WHO = "x-phx-copy-who";

/** The stamps the server put in the page: when its visit day ends, and whose page it is. Null without both. */
function stampsOf(html) {
  const until = /data-phx-copy-until="(\d{10,16})"/.exec(html);
  const who = /data-phx-copy-who="([A-Za-z0-9-]{1,40})"/.exec(html);
  return until && who ? { until: Number(until[1]), who: who[1] } : null;
}

/** The page this registration serves, read from its scope; null for a scope that is neither page. */
function pageOf(scope) {
  try {
    const path = new URL(scope).pathname;
    return Object.prototype.hasOwnProperty.call(SERVED_KEYS, path) ? path : null;
  } catch (_) {
    return null;
  }
}

const PAGE = pageOf(self.registration && self.registration.scope);

/** True when a copy with these stamps may answer a load at `now`: same visit day, under the age cap, sane clock. */
function copyIsUsable(meta, now) {
  if (!meta) return false;
  const savedAt = Number(meta.savedAt);
  const until = Number(meta.until);
  if (!Number.isFinite(savedAt) || !Number.isFinite(until) || !meta.who) return false;
  if (savedAt > now + CLOCK_SLACK_MS) return false;
  if (now - savedAt > MAX_AGE_MS) return false;
  return now < until;
}

/** True for a fresh load of this registration's page itself. `?add=visit` and every other query go to the server. */
function isPageOpen(request, url, origin) {
  return PAGE !== null && request.method === "GET" && request.mode === "navigate" && url.origin === origin && url.pathname === PAGE && url.search === "";
}

function isStaticAsset(request, url, origin) {
  return request.method === "GET" && url.origin === origin && url.pathname.startsWith("/_next/static/");
}

/**
 * What a server answer means for the copy: "save" a page with both stamps, "forget" a page without them (this
 * person is no longer enrolled, or the page is not his) and a redirect or a refusal (the sign-in page, another
 * person's landing), "keep" anything else (a server error or a dropped answer leaves the last good copy).
 */
function verdictOf(response, pathname, html) {
  if (response.type === "opaqueredirect" || response.redirected || response.status === 401 || response.status === 403) return "forget";
  if (!response.ok) return "keep";
  if (pathname !== PAGE) return "forget";
  if (html === null) return "keep";
  return stampsOf(html) ? "save" : "forget";
}

async function forget() {
  await Promise.all([caches.delete(COPY_CACHE), caches.delete(STATIC_CACHE)]);
}

async function saveCopy(response) {
  try {
    let pathname = PAGE;
    try {
      if (response.url) pathname = new URL(response.url).pathname;
    } catch (_) {
      // An answer with no address is the one asked for.
    }
    const type = response.headers.get("content-type") || "";
    const html = response.ok && type.includes("text/html") ? await response.text() : null;
    const verdict = verdictOf(response, pathname, html);
    if (verdict === "forget") return forget();
    if (verdict !== "save") return undefined;
    const stamps = stampsOf(html);
    const headers = new Headers(response.headers);
    // The body is stored decoded, so its old length and encoding no longer describe it.
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set(META_SAVED_AT, String(Date.now()));
    headers.set(META_UNTIL, String(stamps.until));
    headers.set(META_WHO, stamps.who);
    const cache = await caches.open(COPY_CACHE);
    await cache.put(PAGE, new Response(html, { headers, status: response.status, statusText: response.statusText }));
  } catch (_) {
    // A copy that could not be saved leaves the last one; the page itself already came from the server.
  }
  return undefined;
}

async function readCopy() {
  try {
    const cache = await caches.open(COPY_CACHE);
    const response = await cache.match(PAGE, { ignoreVary: true, ignoreSearch: true });
    if (!response) return null;
    const meta = {
      savedAt: Number(response.headers.get(META_SAVED_AT)),
      until: Number(response.headers.get(META_UNTIL)),
      who: response.headers.get(META_WHO) || "",
    };
    return { meta, response };
  } catch (_) {
    return null;
  }
}

async function markServed(meta) {
  const cache = await caches.open(COPY_CACHE);
  await cache.put(
    SERVED_KEYS[PAGE],
    new Response(JSON.stringify({ savedAt: meta.savedAt, servedAt: Date.now() }), { headers: { "content-type": "application/json" } }),
  );
}

function openPage(event) {
  let settle = () => undefined;
  const saving = new Promise((resolve) => {
    settle = resolve;
  });
  event.waitUntil(saving);
  const network = fetch(event.request).then(
    (response) => {
      saveCopy(response.clone()).finally(settle);
      return response;
    },
    (error) => {
      settle();
      throw error;
    },
  );
  event.respondWith(
    (async () => {
      const copy = await readCopy();
      if (copy && copyIsUsable(copy.meta, Date.now())) {
        try {
          await markServed(copy.meta);
          // The server's answer still arrives and becomes the next copy; its failure is quiet, the copy is on screen.
          network.catch(() => undefined);
          return copy.response;
        } catch (_) {
          // Without the note the page would not read itself again, so the server's answer is used instead.
        }
      }
      return network;
    })(),
  );
}

async function trimStatic(cache) {
  const keys = await cache.keys();
  if (keys.length <= STATIC_LIMIT) return;
  await Promise.all(keys.slice(0, keys.length - Math.floor(STATIC_LIMIT / 2)).map((key) => cache.delete(key)));
}

function serveStatic(event) {
  event.respondWith(
    (async () => {
      try {
        const cache = await caches.open(STATIC_CACHE);
        const hit = await cache.match(event.request);
        if (hit) return hit;
        const response = await fetch(event.request);
        if (response.ok && response.type === "basic") event.waitUntil(cache.put(event.request, response.clone()).then(() => trimStatic(cache)).catch(() => undefined));
        return response;
      } catch (_) {
        return fetch(event.request);
      }
    })(),
  );
}

/** The page asked for a new copy (it is being hidden): the same request a fresh load makes, saved by the same rules. */
async function refreshCopy() {
  if (PAGE === null) return;
  try {
    const response = await fetch(PAGE, { credentials: "same-origin", headers: { accept: "text/html" }, redirect: "manual" });
    await saveCopy(response);
  } catch (_) {
    // No signal: the last copy stays.
  }
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  let url;
  try {
    url = new URL(event.request.url);
  } catch (_) {
    return;
  }
  const origin = self.location.origin;
  if (PAGE === null) return undefined;
  if (isPageOpen(event.request, url, origin)) return openPage(event);
  if (isStaticAsset(event.request, url, origin)) return serveStatic(event);
  // Everything else — every read, every save, every other page — goes to the network untouched.
  return undefined;
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "refresh") event.waitUntil(refreshCopy());
  else if (type === "forget") event.waitUntil(forget());
});

// For tests/instant-open-visits.test.ts, which runs this file in a sandbox. Nothing on the page reads it.
self.__phxVisitsCopy = {
  CLOCK_SLACK_MS,
  COPY_CACHE,
  LIST_PATH,
  LIST_SERVED_KEY,
  MAX_AGE_MS,
  PAGE,
  PLAN_PATH,
  PLAN_SERVED_KEY,
  SERVED_KEY,
  STATIC_CACHE,
  VISITS_PATH,
  copyIsUsable,
  isPageOpen,
  isStaticAsset,
  pageOf,
  stampsOf,
  verdictOf,
};
