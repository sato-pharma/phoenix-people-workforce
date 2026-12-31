"use client";

import { useRef } from "react";

/**
 * For a list whose press fills a panel somewhere else on the page: beside it on a wide screen, under
 * it on a phone.
 *
 * `const [detailRef, showDetail] = useDetailUnderList();` — put the ref on the panel and call
 * `showDetail()` in the press that fills it. The page moves only when the panel is out of sight, or
 * the press would change something nobody can see and look dead.
 */
export function useDetailUnderList<E extends HTMLElement = HTMLDivElement>() {
  const detailRef = useRef<E>(null);
  const showDetail = () => {
    requestAnimationFrame(() => {
      const panel = detailRef.current;
      if (!panel) return;
      const box = panel.getBoundingClientRect();
      const inSight = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
      if (inSight < Math.min(160, box.height)) panel.scrollIntoView({ block: "start" });
    });
  };
  return [detailRef, showDetail] as const;
}
