"use client";

/** The browser's half of `src/lib/prospection/hand-off.ts`: one place kept in this tab until the form is left. */

import { useMemo, useSyncExternalStore } from "react";

import { PROSPECT_ADD_KEY, readProspectHandOff, writeProspectHandOff, type ProspectHandOff } from "@/lib/prospection/hand-off";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function tell(): void {
  for (const listener of listeners) listener();
}

function held(): string | null {
  try {
    return window.sessionStorage.getItem(PROSPECT_ADD_KEY);
  } catch {
    return null;
  }
}

/** Kept just before the List opens. A browser that keeps nothing opens the List itself, where he adds by hand. */
export function holdProspect(place: ProspectHandOff): void {
  try {
    window.sessionStorage.setItem(PROSPECT_ADD_KEY, writeProspectHandOff(place));
  } catch {
    // The List still opens.
  }
  tell();
}

export function dropProspect(): void {
  try {
    window.sessionStorage.removeItem(PROSPECT_ADD_KEY);
  } catch {
    // Nothing was kept.
  }
  tell();
}

/** The place this address names, or null. The server draws the List without it, and the browser adds it at once. */
export function useProspectHandOff(id: string | null): ProspectHandOff | null {
  const raw = useSyncExternalStore(subscribe, held, () => null);
  return useMemo(() => readProspectHandOff(raw, id), [id, raw]);
}
