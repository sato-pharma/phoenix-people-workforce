"use client";

/**
 * Phoenix CRM — loading the Team tab's screens after the team (see `team-flow-screens.ts`).
 *
 * One download for the whole flow, asked for once per page: the tab starts it as soon as the team is on
 * screen, a tapped screen waits for it if he is quicker than the signal, and a failed download is forgotten
 * so the next tap asks again — the page-file retry (`page-file-retry.ts`) has already tried it four
 * times by then, so a lost file never strands the Team tab for the rest of the day.
 */

import { useEffect, useState } from "react";

export type TeamFlowScreens = typeof import("@/components/phoenix-crm/team-flow-screens");

let loaded: TeamFlowScreens | null = null;
let inFlight: Promise<TeamFlowScreens> | null = null;

/** The Team tab's screens, downloading them on the first call. A failure is not kept: the next call asks again. */
export function loadTeamFlowScreens(): Promise<TeamFlowScreens> {
  if (loaded) return Promise.resolve(loaded);
  if (!inFlight) {
    inFlight = import("@/components/phoenix-crm/team-flow-screens").then(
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
export function preloadTeamFlowScreens(): void {
  void loadTeamFlowScreens().catch(() => undefined);
}

/** The Team tab's screens for a component that draws them: null until they are here, with a way to ask again. */
export function useTeamFlowScreens(): { screens: TeamFlowScreens | null; failed: boolean; retry: () => void } {
  const [screens, setScreens] = useState<TeamFlowScreens | null>(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (screens) return;
    let live = true;
    loadTeamFlowScreens().then(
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
