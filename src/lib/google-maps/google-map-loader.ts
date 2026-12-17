"use client";

import type { GoogleMapsApi } from "@/lib/google-maps/browser";

/**
 * Google's own Maps JavaScript API, loaded in the browser — for TERRITORY MANAGEMENT ALONE (owner,
 * 17 Dec 2026: "make the territory management use google maps", chosen as "Google on this screen
 * only"). Every other interactive map stays on the free engine (`loadOpenMap()`, MapLibre over
 * OpenFreeMap, his 14 Dec ruling that cut the Google bill), so this file has exactly two callers, both
 * through `loadTerritoryMapEngine()` (src/lib/maps/territory-map-engine.ts): the Territory Management
 * workspace and Talent Acquisition's hiring map. `tests/open-map-engine.test.ts` pins that.
 *
 * This is the loader the app used before 14 Dec 2026, restored as it was: Google's dynamic-library
 * bootstrap (`importLibrary`), the page nonce on the script tag, and a rejected promise — never a
 * hang — when the key is refused. One thing is new: an auth failure Google reports AFTER the script
 * loaded (a refused referrer, billing off) is handed to `onGoogleMapsAuthFailure` subscribers, so a
 * screen can put the free map back instead of showing Google's grey "Oops".
 */

declare global {
  interface Window {
    __phoenixGoogleMapsPromise?: Promise<GoogleMapsApi>;
    gm_authFailure?: () => void;
    google?: { maps?: GoogleMapsApi };
  }
}

type GoogleMapsBootstrapNamespace = GoogleMapsApi & {
  __ib__?: () => void;
};

const authFailureHandlers = new Set<() => void>();

/** Calls `handler` if Google refuses the key after the map has loaded. Returns the unsubscribe. */
export function onGoogleMapsAuthFailure(handler: () => void): () => void {
  authFailureHandlers.add(handler);
  return () => {
    authFailureHandlers.delete(handler);
  };
}

function announceAuthFailure() {
  for (const handler of [...authFailureHandlers]) {
    try {
      handler();
    } catch {
      // One screen's fallback never stops another's.
    }
  }
}

function getLoadedGoogleMaps() {
  return window.google?.maps ?? null;
}

function hasRenderableMapApi(maps: GoogleMapsApi | null) {
  return Boolean(maps?.Map || maps?.importLibrary);
}

function createBootstrapLoader(browserKey: string) {
  const googleRoot = window.google ?? (window.google = {});
  const mapsRoot = (googleRoot.maps ?? (googleRoot.maps = {})) as GoogleMapsBootstrapNamespace;

  if (mapsRoot.importLibrary) {
    return mapsRoot;
  }

  const requestedLibraries = new Set<string>();
  let scriptPromise: Promise<void> | null = null;

  const loadScript = () => {
    if (scriptPromise) return scriptPromise;

    scriptPromise = new Promise<void>((resolve, reject) => {
      const previousAuthFailure = window.gm_authFailure;
      let settled = false;
      const rejectWithMapsConfigError = (message: string) => {
        if (settled) return;
        settled = true;
        script.remove();
        if (mapsRoot.importLibrary === bootstrapImportLibrary) {
          delete mapsRoot.importLibrary;
        }
        delete mapsRoot.__ib__;
        window.gm_authFailure = previousAuthFailure;
        scriptPromise = null;
        reject(new Error(message));
      };
      const params = new URLSearchParams();
      params.set("key", browserKey);
      params.set("v", "weekly");
      params.set("loading", "async");
      params.set("libraries", Array.from(requestedLibraries).join(","));
      params.set("callback", "google.maps.__ib__");

      const script = document.createElement("script");
      script.async = true;
      script.defer = true;
      script.id = "phoenix-google-maps-js";
      script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
      script.onerror = () => {
        rejectWithMapsConfigError("Google Maps failed to load. Check API restrictions.");
      };
      script.nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? "";
      window.gm_authFailure = () => {
        previousAuthFailure?.();
        if (settled) {
          announceAuthFailure();
          return;
        }
        rejectWithMapsConfigError(
          "Google Maps authentication failed. Check Google Cloud billing, enabled APIs, API restrictions, and allowed referrers.",
        );
      };
      mapsRoot.__ib__ = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      document.head.appendChild(script);
    });

    return scriptPromise;
  };

  function bootstrapImportLibrary(library: string) {
    requestedLibraries.add(library);
    return loadScript().then(() => {
      const liveImportLibrary = window.google?.maps?.importLibrary;
      if (!liveImportLibrary || liveImportLibrary === bootstrapImportLibrary) {
        throw new Error("Google Maps loaded without dynamic library support.");
      }
      return liveImportLibrary(library);
    });
  }

  mapsRoot.importLibrary = bootstrapImportLibrary;

  return mapsRoot;
}

async function ensureCoreLibraries(maps: GoogleMapsApi) {
  if (!maps.importLibrary) return;

  await Promise.all([
    maps.importLibrary("core").catch(() => ({})),
    maps.importLibrary("maps").catch(() => ({})),
    maps.importLibrary("marker").catch(() => ({})),
  ]);
}

export function loadGoogleMaps(browserKey: string): Promise<GoogleMapsApi> {
  const loaded = getLoadedGoogleMaps();
  if (hasRenderableMapApi(loaded)) {
    return (async () => {
      await ensureCoreLibraries(loaded!);
      return getLoadedGoogleMaps() ?? loaded!;
    })();
  }

  if (!browserKey.trim()) {
    return Promise.reject(new Error("NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY is missing."));
  }

  if (window.__phoenixGoogleMapsPromise) {
    return window.__phoenixGoogleMapsPromise;
  }

  const loadingPromise = (async () => {
    const maps = createBootstrapLoader(browserKey.trim());
    await ensureCoreLibraries(maps);

    const loadedMaps = getLoadedGoogleMaps() ?? maps;
    if (!loadedMaps.Map) {
      throw new Error("Google Maps loaded without maps API.");
    }

    return loadedMaps;
  })();

  const storedPromise = loadingPromise.catch((error) => {
    if (window.__phoenixGoogleMapsPromise === storedPromise) {
      window.__phoenixGoogleMapsPromise = undefined;
    }
    throw error;
  });
  window.__phoenixGoogleMapsPromise = storedPromise;

  return window.__phoenixGoogleMapsPromise;
}
