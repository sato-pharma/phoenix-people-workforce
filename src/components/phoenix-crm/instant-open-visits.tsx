"use client";

import { useEffect } from "react";

import { askForFreshCopy, forgetInstantOpenCopy, retireInstantOpen, startInstantOpen } from "@/components/phoenix-crm/instant-open-client";
import { INSTANT_OPEN_REFRESH_EVERY_MS } from "@/lib/phoenix-crm/instant-open-paths";

/**
 * On the Visits page: for an enrolled rep, the worker that saves the page and answers the next fresh load with it,
 * and the two stamps the worker reads out of the page (when its visit day ends, whose page it is). For anyone else
 * the worker is taken away and the copy deleted. Draws nothing the rep can see. src/lib/phoenix-crm/instant-open.ts.
 */
export function InstantOpenVisits({ copyUntil, enrolled, who }: { copyUntil: number; enrolled: boolean; who: string | null }) {
  const active = enrolled && Boolean(who);

  useEffect(() => {
    if (active && who) void startInstantOpen(who);
    else void retireInstantOpen();
  }, [active, who]);

  useEffect(() => {
    if (!active) return;
    let askedAt = Date.now();
    const onVisibility = () => {
      if (document.visibilityState !== "hidden" || Date.now() - askedAt < INSTANT_OPEN_REFRESH_EVERY_MS) return;
      askedAt = Date.now();
      askForFreshCopy();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [active]);

  return active && who ? <span data-phx-copy-until={String(copyUntil)} data-phx-copy-who={who} hidden /> : null;
}

/** On the sign-in page: no copy of the last person's Visits survives a sign-in or a sign-out. */
export function ForgetInstantOpenCopy() {
  useEffect(() => {
    void forgetInstantOpenCopy();
  }, []);
  return null;
}
