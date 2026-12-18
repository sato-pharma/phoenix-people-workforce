"use client";

/**
 * Phoenix CRM — loading Add visit's screens after the Visits day list (see `visit-flow-screens.ts`).
 *
 * One download for the whole flow, asked for once per page: the tab starts it as soon as the day is on
 * screen, Add visit waits for it if he is quicker than the signal, and a failed download is forgotten
 * so the next press asks again — the page-file retry (`page-file-retry.ts`) has already tried it four
 * times by then, so a lost file never strands the flow for the rest of the visit.
 */

import { useEffect, useState } from "react";

export type VisitFlowScreens = typeof import("@/components/phoenix-crm/visit-flow-screens");

let loaded: VisitFlowScreens | null = null;
let inFlight: Promise<VisitFlowScreens> | null = null;

/** The flow's screens, downloading them on the first call. A failure is not kept: the next call asks again. */
export function loadVisitFlowScreens(): Promise<VisitFlowScreens> {
  if (loaded) return Promise.resolve(loaded);
  if (!inFlight) {
    inFlight = import("@/components/phoenix-crm/visit-flow-screens").then(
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

/** Starts the download while there is signal. Never throws: a failed preload only means Add visit asks again. */
export function preloadVisitFlowScreens(): void {
  void loadVisitFlowScreens().catch(() => undefined);
}

/** The flow's screens for a component that draws them: null until they are here, with a way to ask again. */
export function useVisitFlowScreens(): { screens: VisitFlowScreens | null; failed: boolean; retry: () => void } {
  const [screens, setScreens] = useState<VisitFlowScreens | null>(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (screens) return;
    let live = true;
    loadVisitFlowScreens().then(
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
