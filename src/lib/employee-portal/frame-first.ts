import { cache } from "react";

/**
 * THE PORTAL'S FRAME IS READ BEFORE THE HOME PAGE'S CARDS (25 Dec 2026, "fix the portal home page").
 *
 * Next.js renders a layout and its page side by side, so the home page's cards used to start all their
 * reads at the very moment the frame (the sidebar and the topbar) started its own. Nothing reaches the
 * phone until the frame is ready, and the frame was waiting in line behind cards nobody could see yet:
 * 2.3 s with the cards beside it, 0.8 s without. The cards now start when the frame has its data.
 *
 * A TAP FROM ANOTHER PORTAL PAGE RENDERS NO FRAME, so there is nothing to wait for and the cards start at
 * once: `portalFrameReady()` answers null unless the layout is rendering in this same request.
 */

/** The longest the cards ever wait for the frame. A frame slower than this never holds them back further. */
export const CARDS_WAIT_FOR_FRAME_MS = 2_000;

export type FrameGate = { ready: Promise<void>; release: () => void };

/** One frame's gate: `ready` resolves on `release`, or by itself after `limitMs`. It never rejects. */
export function createFrameGate(limitMs: number = CARDS_WAIT_FOR_FRAME_MS): FrameGate {
  let open: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    open = resolve;
  });
  const timer = setTimeout(open, limitMs);
  // Never the reason a process stays up.
  timer.unref?.();
  return {
    ready,
    release: () => {
      clearTimeout(timer);
      open();
    },
  };
}

/** Start a card's reads once `after` has resolved, or at once when there is nothing to wait for. */
export function startAfter<T>(after: Promise<void> | null | undefined, start: () => Promise<T>): Promise<T> {
  return after ? after.then(start) : start();
}

// One holder per request: React's `cache` gives the layout and the page of one render the same object.
const gateOfThisRequest = cache((): { gate: FrameGate | null } => ({ gate: null }));

/**
 * Called by the portal layout on its FIRST line, before it awaits anything, so the page finds the gate
 * whichever of the two is ahead. Returns what the frame calls once its data has arrived.
 */
export function portalFrameStarts(): () => void {
  const holder = gateOfThisRequest();
  holder.gate ??= createFrameGate();
  return holder.gate.release;
}

/** What the cards wait for, or null when no frame is being rendered in this request. */
export function portalFrameReady(): Promise<void> | null {
  return gateOfThisRequest().gate?.ready ?? null;
}
