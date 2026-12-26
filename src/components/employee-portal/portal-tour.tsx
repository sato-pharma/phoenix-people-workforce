"use client";

/**
 * Draws the portal's short tour (src/lib/employee-portal/portal-tour.ts): a welcome card, then one card per
 * piece of the frame, with the rest of the page dimmed. Loaded only when it opens.
 *
 * It is drawn on `document.body`, outside the page's zoomed area, so a piece's own box on the screen is the box
 * it is pointed at with. Nothing on the page is pressed, opened or changed by it.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import {
  placeTourCard,
  PORTAL_TOUR_STEPS,
  type PortalTourKey,
  type TourBox,
  visibleTourBox,
} from "@/lib/employee-portal/portal-tour";

/** The piece as this screen draws it: the phone and the desktop each mark their own, and one of them is hidden. */
function pieceOf(key: PortalTourKey): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`)) {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return element;
  }
  return null;
}

const viewportNow = () => ({ height: window.innerHeight, width: window.innerWidth });

const BUTTON =
  "inline-flex min-h-[40px] items-center justify-center border px-4 text-sm font-black transition focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400";

export default function PortalTour({ firstName, onClose }: { firstName: string; onClose: () => void }) {
  const [steps] = useState(() => PORTAL_TOUR_STEPS.filter((step) => pieceOf(step.key) !== null));
  // -1 is the welcome card, which points at nothing.
  const [index, setIndex] = useState(-1);
  const [box, setBox] = useState<TourBox | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = index >= 0 ? steps[index] : null;

  const measure = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const viewport = viewportNow();
    const size = { height: card.offsetHeight, width: card.offsetWidth };
    const piece = step ? pieceOf(step.key) : null;
    if (!piece) {
      setBox(null);
      setPlace({ left: (viewport.width - size.width) / 2, top: Math.max(12, (viewport.height - size.height) / 2) });
      return;
    }
    const next = visibleTourBox(piece.getBoundingClientRect(), viewport);
    setBox(next);
    setPlace(placeTourCard(next, size, viewport));
  }, [step]);

  // The card's own size decides where it goes, so it is measured once drawn and before it is seen.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  // Only once the card is placed: until then it is hidden, and a hidden button cannot take the keyboard.
  const placed = place !== null;
  useEffect(() => {
    if (placed) nextRef.current?.focus({ preventScroll: true });
  }, [index, placed]);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus({ preventScroll: true });
    };
  }, [onClose]);

  const last = index === steps.length - 1;
  const next = () => (last ? onClose() : setIndex((current) => current + 1));

  return createPortal(
    <div aria-label="Show me around" aria-modal="true" className="fixed inset-0 z-[96]" role="dialog">
      {/* The dim is the piece's own shadow, so the piece itself stays bright; with no piece it covers all. */}
      {box ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed border-2 border-[#F05A1A] shadow-[0_0_0_200vmax_rgba(15,23,42,0.58)]"
          style={{ height: box.height, left: box.left, top: box.top, width: box.width }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-slate-900/60" />
      )}
      <div
        className={`fixed w-[min(340px,calc(100vw-24px))] border border-slate-200 bg-white p-4 text-slate-900 ${adminPanelDepthClassName}`}
        ref={cardRef}
        style={place ? { left: place.left, top: place.top } : { left: 12, top: 12, visibility: "hidden" }}
      >
        <p className="text-base font-black leading-6">{step ? step.title : firstName ? `Welcome, ${firstName}` : "Welcome"}</p>
        <p aria-live="polite" className="mt-1 text-sm font-medium leading-6 text-slate-600">
          {step ? step.body : "Phoenix is where your work with Sato is kept. This shows you where things are, in half a minute."}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          {last ? (
            <span className="text-sm font-bold tabular-nums text-slate-500">{`${index + 1} of ${steps.length}`}</span>
          ) : (
            <button className={`${BUTTON} border-slate-200 bg-white text-slate-600 hover:bg-slate-50`} onClick={onClose} type="button">
              {step ? "Close" : "Not now"}
            </button>
          )}
          {step && !last ? (
            <span className="text-sm font-bold tabular-nums text-slate-500">{`${index + 1} of ${steps.length}`}</span>
          ) : null}
          <button
            className={`${BUTTON} border-[#F05A1A] bg-[#F05A1A] text-white hover:bg-[#d94e14]`}
            onClick={next}
            ref={nextRef}
            type="button"
          >
            {step ? (last ? "Done" : "Next") : "Show me"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
