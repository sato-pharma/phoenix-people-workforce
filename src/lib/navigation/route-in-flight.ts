import { ROUTE_STALL_DEADLINE_MS } from "@/lib/navigation/route-stall";

/**
 * The page a tap already asked for, so the same tap again does not ask for it twice.
 *
 * 🔴 16 DEC 2026. The router sends a fresh page request for EVERY tap on a link, the page already on its way
 * included. On a dead connection the phone keeps each of them, and lets them all go when the signal returns:
 * 55 requests for one page inside 0.4 s, and the database stopped answering everybody else for 15 s.
 *
 * The same address is held back only while it is on its way. It may be asked for again the moment the page
 * arrives, the person goes somewhere else, or the stall deadline passes: that is when "This page did not
 * open" appears, and asking again is then the right thing to do.
 */
export type RouteInFlight = {
  /** A navigation to `href` was really started. */
  begin: (href: string) => void;
  /** It arrived, was replaced by another, or is being given up on. */
  clear: () => void;
  isOnItsWay: (href: string) => boolean;
};

export function createRouteInFlight(now: () => number = Date.now, deadlineMs = ROUTE_STALL_DEADLINE_MS): RouteInFlight {
  let wanted: { at: number; href: string } | null = null;
  return {
    begin: (href) => {
      wanted = { at: now(), href };
    },
    clear: () => {
      wanted = null;
    },
    isOnItsWay: (href) => wanted !== null && wanted.href === href && now() - wanted.at < deadlineMs,
  };
}
