"use client";

/**
 * Phoenix CRM — loading the List's screens after the list (see `list-flow-screens.ts`).
 *
 * One download for the whole flow, asked for once per page: the tab starts it as soon as the list is on
 * screen, a tapped screen waits for it if he is quicker than the signal, and a failed download is forgotten
 * so the next tap asks again — the page-file retry (`page-file-retry.ts`) has already tried it four
 * times by then, so a lost file never strands the List for the rest of the day.
 */

import { useEffect, useState } from "react";

export type ListFlowScreens = typeof import("@/components/phoenix-crm/list-flow-screens");

let loaded: ListFlowScreens | null = null;
let inFlight: Promise<ListFlowScreens> | null = null;

/** The List's screens, downloading them on the first call. A failure is not kept: the next call asks again. */
export function loadListFlowScreens(): Promise<ListFlowScreens> {
  if (loaded) return Promise.resolve(loaded);
  if (!inFlight) {
    inFlight = import("@/components/phoenix-crm/list-flow-screens").then(
      (screens) => {
        loaded = screens;
        return screens;
      },
      (error: unknown) => {
        inFlight = null;
        throw error;
      },
    );
  }
  return inFlight;
}

/** Starts the download while there is signal. Never throws: a failed preload only means the next tap asks again. */
export function preloadListFlowScreens(): void {
  void loadListFlowScreens().catch(() => undefined);
}

/** The List's screens for a component that draws them: null until they are here, with a way to ask again. */
export function useListFlowScreens(): { screens: ListFlowScreens | null; failed: boolean; retry: () => void } {
  const [screens, setScreens] = useState<ListFlowScreens | null>(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (screens) return;
    let live = true;
    loadListFlowScreens().then(
      (ready) => {
        if (live) setScreens(ready);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [screens, attempt]);
  return {
    screens,
    failed: failed && screens === null,
    retry: () => {
      setFailed(false);
      setAttempt((value) => value + 1);
    },
  };
}
