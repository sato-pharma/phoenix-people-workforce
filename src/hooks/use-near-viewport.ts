import { useEffect, useState } from "react";

/** How far outside the visible screen an element may sit and still count as near. */
export const NEAR_VIEWPORT_MARGIN = "600px 0px";

/**
 * `[ref, isNear]` — isNear turns true the first time the element comes within NEAR_VIEWPORT_MARGIN of
 * the screen, and stays true. For a panel whose read should wait until someone could actually see
 * it (the marketing approver inbox draws two live panels per card; reading all of them at once
 * flooded the database — see src/components/marketing-requests/marketing-panel-reads.ts).
 *
 * A browser without IntersectionObserver reads at once, exactly as before. The state is set only
 * from the observer callback, never in the effect body (react-hooks/set-state-in-effect).
 */
export function useNearViewport<T extends Element>(): [(node: T | null) => void, boolean] {
  const [node, setNode] = useState<T | null>(null);
  const [isNear, setIsNear] = useState(
    () => typeof window !== "undefined" && typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    if (isNear || !node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: NEAR_VIEWPORT_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isNear, node]);

  return [setNode, isNear];
}
