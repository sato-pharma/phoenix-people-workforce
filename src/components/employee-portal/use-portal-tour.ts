"use client";

import { useCallback, useEffect, useState } from "react";

import { isPortalTourJoiner, portalTourSeenKey } from "@/lib/employee-portal/portal-tour";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";

/** Long enough for the page to have arrived, so the first thing a new person sees is Phoenix and not a card. */
const OFFER_AFTER_MS = 1_200;

/**
 * Whether the short tour is on screen, and the one time it opens by itself: a new joiner, his own sign-in, the
 * portal's home, once per browser. A browser that will not remember is never offered it, or it would come back
 * on every visit.
 */
export function usePortalTour({
  hireDate,
  hrId,
  onHome,
}: {
  hireDate: string | null | undefined;
  hrId: string | null;
  onHome: boolean;
}) {
  const [tourOpen, setTourOpen] = useState(false);
  const openTour = useCallback(() => setTourOpen(true), []);
  const closeTour = useCallback(() => setTourOpen(false), []);

  useEffect(() => {
    if (!onHome || !hrId || !isPortalTourJoiner(hireDate, currentCairoDateOnlyIso())) return;
    const key = portalTourSeenKey(hrId);
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem(key) !== null) return;
        window.localStorage.setItem(key, "1");
      } catch {
        return;
      }
      setTourOpen(true);
    }, OFFER_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [hireDate, hrId, onHome]);

  return { closeTour, openTour, tourOpen };
}
