"use client";

import { useEffect } from "react";

import { openedFromCopy, openedFromCopySoFar } from "@/components/phoenix-crm/instant-open-client";
import {
  PAGE_TIMING_SOFT_BATCH_LIMIT,
  connectionStages,
  deviceClassOf,
  hardLoadFirstData,
  networkOf,
  type PageTimingDevice,
  type PageTimingNetwork,
} from "@/lib/observability/page-timing-intake";

// Reports how long this page took, once, when the tab is hidden or closed — and, since 1 Nov 2026, how
// long each TAP inside the app took to reach its page. It sends page paths (no query, no hash),
// milliseconds and a device class; the server reduces each path to a page shape and keeps no identity
// (src/lib/observability/page-timing-intake.ts), sums the hour in memory and writes it to page_timings.
//
// THE HARD LOAD: the browser's own navigation and paint entries — the first byte, the first content, the
// largest content (not every browser offers it), the document interactive, and the first /api/ answer
// (the earliest moment the page had data). Fired once per document; an App Router soft navigation
// starts no new document, so the hard load is filed under the address it LOADED at, and its first /api/
// answer counts only a request asked before the first tap away (hardLoadFirstData; owner, 18 Dec 2026:
// "Fix the page timer" — a list read for 30 s and then left for an order window was filed as a 30 s order
// window).
//
// THE TAPS: RouteTransitionProvider knows the tap and the arrival and calls reportSoftNavigation; the
// taps are queued and sent in one beacon of up to PAGE_TIMING_SOFT_BATCH_LIMIT, or when the tab hides —
// a tap never costs a request of its own.
//
// THE CONNECTION'S GRADE (owner, 19 Dec 2026, "record the connection type with each page timing"): the browser's own
// 4g / 3g / 2g / slow-2g, read when the page loaded for the hard load and when the taps are sent for the taps;
// unknown where the browser does not offer it.

const PAGE_TIMING_ENDPOINT = "/api/telemetry/page-timing";

type SoftNavigation = { ms: number; path: string };
const softQueue: SoftNavigation[] = [];
/** When the first tap away from the loaded page started; null until he leaves it. */
let leftLoadedPageAt: number | null = null;

function canBeacon(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function";
}

function deviceClass(): PageTimingDevice {
  return deviceClassOf(navigator as unknown as { deviceMemory?: unknown; hardwareConcurrency?: unknown });
}

/** The browser's grade of the connection right now (Chrome on Android offers it; Safari and Firefox do not). */
function networkGrade(): PageTimingNetwork {
  return networkOf((navigator as unknown as { connection?: { effectiveType?: unknown } }).connection?.effectiveType);
}

function send(body: Record<string, unknown>): void {
  try {
    navigator.sendBeacon(PAGE_TIMING_ENDPOINT, new Blob([JSON.stringify(body)], { type: "application/json" }));
  } catch {
    // Telemetry must never disturb the page.
  }
}

/** Send the queued taps now, in one beacon. */
export function flushSoftNavigations(): void {
  if (softQueue.length === 0 || !canBeacon()) return;
  const soft = softQueue.splice(0, softQueue.length);
  send({ device: deviceClass(), net: networkGrade(), soft });
}

/** A tap inside the app reached `path` after `ms`. Queued; sent at the batch limit or when the tab hides. */
export function reportSoftNavigation(path: string, ms: number): void {
  if (typeof path !== "string" || path.length === 0 || !Number.isFinite(ms) || ms < 0) return;
  if (leftLoadedPageAt === null) leftLoadedPageAt = performance.now() - ms;
  softQueue.push({ ms: Math.round(ms), path });
  if (softQueue.length >= PAGE_TIMING_SOFT_BATCH_LIMIT) flushSoftNavigations();
}

/** The first answer to the loaded page's own data read, from the browser's own resource entries. */
function firstApiResponseEnd(loadedPath: string): number | null {
  return hardLoadFirstData({
    entries: performance.getEntriesByType("resource") as PerformanceResourceTiming[],
    origin: window.location.origin,
    leftAt: leftLoadedPageAt,
    loadedPath,
    currentPath: window.location.pathname,
  });
}

export function PageTimingBeacon() {
  useEffect(() => {
    if (typeof PerformanceObserver === "undefined" || !canBeacon()) return;
    // The root layout mounts this once per document, so this is the address the hard load belongs to.
    const loadedPath = window.location.pathname;
    // The connection as it was when the page loaded, not when the tab is hidden, maybe an hour later.
    const loadedNetwork = networkGrade();
    // Whether the tablet answered this load from its saved copy of Visits: such a load is filed as a copy open,
    // never among the network loads it would otherwise make look fast (src/lib/phoenix-crm/instant-open.ts).
    void openedFromCopy();

    let firstContent: number | null = null;
    let largestContent: number | null = null;
    let sent = false;

    const observers: PerformanceObserver[] = [];
    const watch = (type: string, onEntry: (entry: PerformanceEntry) => void) => {
      try {
        const observer = new PerformanceObserver((list) => list.getEntries().forEach(onEntry));
        observer.observe({ type, buffered: true });
        observers.push(observer);
      } catch {
        // This browser does not offer that entry type; the other numbers may still arrive.
      }
    };
    watch("paint", (entry) => {
      if (entry.name === "first-contentful-paint") firstContent = entry.startTime;
    });
    watch("largest-contentful-paint", (entry) => {
      largestContent = entry.startTime;
    });

    const sendHardLoad = () => {
      if (sent) return;
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const firstByte = navigation && navigation.responseStart > 0 ? navigation.responseStart : null;
      const interactive = navigation && navigation.domInteractive > 0 ? navigation.domInteractive : null;
      if (firstContent === null && largestContent === null && firstByte === null) return;
      sent = true;
      send({
        device: deviceClass(),
        hard: {
          // Where the time before the first byte went: the address, the connection, the server, the download.
          ...connectionStages(navigation),
          fcp: firstContent,
          firstData: firstApiResponseEnd(loadedPath),
          interactive,
          lcp: largestContent,
          net: loadedNetwork,
          path: loadedPath,
          ttfb: firstByte,
          ...(openedFromCopySoFar() ? { copy: true } : {}),
        },
      });
    };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      sendHardLoad();
      flushSoftNavigations();
    };
    const onPageHide = () => {
      sendHardLoad();
      flushSoftNavigations();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      observers.forEach((observer) => observer.disconnect());
    };
  }, []);

  return null;
}
