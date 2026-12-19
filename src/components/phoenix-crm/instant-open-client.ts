/**
 * The page's side of the instant-open Visits and Plan (src/lib/phoenix-crm/instant-open.ts says why it exists).
 *
 * When the worker answered this load with the tablet's saved copy it left a note under that page's own key
 * (`servedKeyFor`). The page reads that note ONCE per document and deletes it; while it says "from the copy", each screen that holds
 * data the copy carried reads it again at once (`whenOpenedFromCopy`), and the page timer files the load as a
 * copy open, never as a network load (`openedFromCopySoFar`).
 *
 * `.ts`, no JSX and no React, so the page timer and the screens import it alike. Never throws.
 */

import {
  INSTANT_OPEN_CACHES,
  INSTANT_OPEN_COPY_CACHE,
  INSTANT_OPEN_PAGES,
  INSTANT_OPEN_SERVED_FRESH_MS,
  INSTANT_OPEN_VISITS_WORKER,
  servedKeyFor,
} from "@/lib/phoenix-crm/instant-open-paths";

/** Pure: true when the worker's note is about a load that happened just now on this tablet. */
export function servedJustNow(note: unknown, now: number): boolean {
  if (!note || typeof note !== "object") return false;
  const servedAt = (note as { servedAt?: unknown }).servedAt;
  if (typeof servedAt !== "number" || !Number.isFinite(servedAt)) return false;
  const age = now - servedAt;
  return age >= -5_000 && age <= INSTANT_OPEN_SERVED_FRESH_MS;
}

let opened: Promise<boolean> | null = null;
let openedSettled = false;
const alreadyRan = new Set<string>();

async function readServedNote(): Promise<boolean> {
  try {
    if (typeof window === "undefined") return false;
    const key = servedKeyFor(window.location.pathname);
    if (key === null) return false;
    if (typeof caches === "undefined" || !navigator.serviceWorker?.controller) return false;
    const cache = await caches.open(INSTANT_OPEN_COPY_CACHE);
    const note = await cache.match(key);
    if (!note) return false;
    await cache.delete(key);
    return servedJustNow(await note.json(), Date.now());
  } catch {
    return false;
  }
}

/** Whether this document was answered from the saved copy. Read once; every caller shares the one answer. */
export function openedFromCopy(): Promise<boolean> {
  if (!opened) {
    opened = readServedNote().then((answer) => {
      openedSettled = answer;
      return answer;
    });
  }
  return opened;
}

/** The answer so far, for the page timer, which must answer at once when the tab hides. */
export function openedFromCopySoFar(): boolean {
  return openedSettled;
}

/**
 * Runs `run` once per document under `key` when the page opened from the copy — the screen's own read again, so
 * nothing older than the copy stays on screen. Returns the effect's undo.
 */
export function whenOpenedFromCopy(key: string, run: () => void): () => void {
  let live = true;
  void openedFromCopy().then((answer) => {
    if (!answer || !live || alreadyRan.has(key)) return;
    alreadyRan.add(key);
    run();
  });
  return () => {
    live = false;
  };
}

async function deleteCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  await Promise.all(INSTANT_OPEN_CACHES.map(async (name) => ((await caches.has(name)) ? caches.delete(name) : false)));
}

/** True when a registration is this feature's worker — never OneSignal's at "/". */
function isInstantOpenRegistration(registration: ServiceWorkerRegistration | undefined): registration is ServiceWorkerRegistration {
  if (!registration) return false;
  const script = registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? registration.installing?.scriptURL ?? "";
  return script.endsWith(INSTANT_OPEN_VISITS_WORKER);
}

/**
 * The worker for an enrolled rep, on the page he is on (`path`, one of INSTANT_OPEN_PAGES), and every copy deleted
 * first when either page's copy is stamped with anyone else's HR id.
 */
export async function startInstantOpen(who: string, path: string): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (!INSTANT_OPEN_PAGES.includes(path)) return;
    if (typeof caches !== "undefined") {
      const cache = await caches.open(INSTANT_OPEN_COPY_CACHE);
      for (const page of INSTANT_OPEN_PAGES) {
        const owner = (await cache.match(page, { ignoreVary: true }))?.headers.get("x-phx-copy-who");
        if (owner && owner !== who) {
          await deleteCaches();
          break;
        }
      }
    }
    await navigator.serviceWorker.register(INSTANT_OPEN_VISITS_WORKER, { scope: path });
  } catch {
    // No worker: the page loads from the server, exactly as before.
  }
}

/** Not enrolled (or no longer): the worker is taken away from both pages and every copy deleted. */
export async function retireInstantOpen(): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      for (const page of INSTANT_OPEN_PAGES) {
        const registration = await navigator.serviceWorker.getRegistration(page);
        // getRegistration answers the registration that would control this page; only a scope on the page is ours.
        if (isInstantOpenRegistration(registration) && new URL(registration.scope).pathname === page) await registration.unregister();
      }
    }
    await deleteCaches();
  } catch {
    // Nothing more to do: an un-enrolled page never registers the worker.
  }
}

/** The sign-in page: whoever signs in next, no copy of the last person's Visits or Plan survives. */
export async function forgetInstantOpenCopy(): Promise<void> {
  try {
    await deleteCaches();
  } catch {
    // The worker also forgets the copy when the server answers its next load with the sign-in page.
  }
}

/** The page is being hidden: the worker fetches a fresh copy, so the next open is as of now. */
export function askForFreshCopy(): void {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "refresh" });
  } catch {
    // The next fresh load saves a copy anyway.
  }
}
