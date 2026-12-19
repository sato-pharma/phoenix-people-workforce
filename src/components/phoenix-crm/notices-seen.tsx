"use client";

import { useEffect } from "react";

import { openedFromCopy } from "@/components/phoenix-crm/instant-open-client";
import type { PhoenixCrmModuleKey } from "@/lib/phoenix-crm/modules";

/**
 * Tells the server the viewer has the module on his screen, so its "new" badge clears for next time.
 *
 * It is a CLIENT effect on purpose and never a server-render side effect: the chooser's cards prefetch
 * the module page while they are on screen, and a prefetch renders on the server without anyone
 * looking at it — marking read there would clear a badge nobody had seen. An effect runs
 * only once the page is really mounted. It renders nothing, and a failure is swallowed: the worst case
 * is a badge that clears one visit later.
 */
/**
 * 🔴 NEVER FROM THE TABLET'S SAVED COPY (src/lib/phoenix-crm/instant-open.ts). The server marks EVERY notice of the
 * module read, and a page answered from the copy shows only the notices of when the copy was saved: one that came in
 * since would be cleared unseen. Such a load sends nothing, and the next load from the server clears them as before.
 */
export function PhoenixCrmNoticesSeen({ moduleKey, pending }: { moduleKey: PhoenixCrmModuleKey; pending: boolean }) {
  useEffect(() => {
    if (!pending) return;
    let live = true;
    void openedFromCopy().then((fromCopy) => {
      if (!live || fromCopy) return;
      void fetch("/api/phoenix-crm/notices/seen", {
        body: JSON.stringify({ module: moduleKey }),
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        keepalive: true,
        method: "POST",
      }).catch(() => undefined);
    });
    return () => {
      live = false;
    };
  }, [moduleKey, pending]);
  return null;
}
