"use client";

import { CalendarDays } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { preloadPanel, preloadWhenIdle, TopbarPanelLoadFailed } from "@/components/layout/lazy-topbar-panel";
import { cn } from "@/lib/utils";

/**
 * The topbar desk calendar's BUTTON, beside the calculator's, and the one thing the calculator has
 * no need of: THE PIN. The panel itself — the month page, the drag — is calendar-panel.tsx, loaded
 * the first time it is needed and never with the page (lazy-topbar-panel.tsx says why and how).
 *
 * PINNED means it stays open: through a click anywhere else, through a change of page, and
 * through a reload or a new tab, because the pin is kept in this browser's localStorage and read
 * back here. Unpinned it is an ordinary popover — a press outside it, or Escape, closes it.
 *
 * The pin lives HERE, not in the panel, because it has to be known before the panel's code has
 * been fetched: a pinned calendar opens with the page, and that is what asks for the panel.
 */

const loadCalendarPanel = () => import("@/components/layout/calendar-panel");

const PIN_STORAGE_KEY = "phoenix.calendar.pinned";
/** `storage` fires in every OTHER tab; this tells the tab that made the change. */
const PIN_CHANGED_EVENT = "phoenix:calendar-pinned";

/** The pin when localStorage refuses the write (private mode): it holds for this page, at least. */
let pinnedWithoutStorage: boolean | null = null;

function readPinned(): boolean {
  if (pinnedWithoutStorage !== null) return pinnedWithoutStorage;
  try {
    return window.localStorage.getItem(PIN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writePinned(next: boolean): void {
  try {
    if (next) window.localStorage.setItem(PIN_STORAGE_KEY, "1");
    else window.localStorage.removeItem(PIN_STORAGE_KEY);
    pinnedWithoutStorage = null;
  } catch {
    pinnedWithoutStorage = next;
  }
  window.dispatchEvent(new Event(PIN_CHANGED_EVENT));
}

function subscribePinned(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(PIN_CHANGED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(PIN_CHANGED_EVENT, onChange);
  };
}

/** The server cannot know the pin, so the page always arrives closed and opens on hydrate. */
function pinnedOnServer(): boolean {
  return false;
}

type CalendarPanelProps = {
  isAdminMode: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  pinned: boolean;
};

/** A failed load (a tab left open across a deploy) shows where the panel would have, never as a page error. */
function CalendarLoadFailed({ isAdminMode }: CalendarPanelProps) {
  return createPortal(
    <div
      aria-label="Calendar"
      className={cn(
        "fixed right-6 top-24 z-50 w-72 overflow-hidden border shadow-[0_24px_60px_rgba(0,0,0,0.35)]",
        isAdminMode ? "border-[#333333] bg-[#050505]" : "border-phx-line bg-white",
      )}
      role="dialog"
    >
      <TopbarPanelLoadFailed isAdminMode={isAdminMode} />
    </div>,
    document.body,
  );
}

const CalendarPanel = dynamic<CalendarPanelProps>(
  () =>
    loadCalendarPanel()
      .then((mod) => mod.CalendarPanel)
      .catch(() => CalendarLoadFailed),
  // Nothing while it loads: the button is already drawn pressed, and the idle preload means the
  // code is almost always there before the click.
  { loading: () => null, ssr: false },
);

export function CalendarWidget({ isAdminMode }: { isAdminMode: boolean }) {
  const pinned = useSyncExternalStore(subscribePinned, readPinned, pinnedOnServer);
  const [openedByHand, setOpenedByHand] = useState(false);
  const open = pinned || openedByHand;

  // Closing it is closing it: a pinned calendar that came straight back would be a trap.
  const close = useCallback(() => {
    setOpenedByHand(false);
    if (readPinned()) writePinned(false);
  }, []);

  // Taking the pin out leaves the calendar where it is, as the ordinary popover it now is.
  const togglePin = useCallback(() => {
    const next = !readPinned();
    if (!next) setOpenedByHand(true);
    writePinned(next);
  }, []);

  useEffect(() => preloadWhenIdle(loadCalendarPanel), []);

  return (
    <>
      <button
        aria-expanded={open}
        aria-label="Calendar"
        className={cn(
          "relative inline-flex h-9 w-9 items-center justify-center",
          isAdminMode
            ? "text-[#D4DDE8] hover:bg-[#1a1a1a] hover:text-[#F8B56B]"
            : "text-phx-ink-soft hover:bg-phx-paper hover:text-phx-ink",
          open ? (isAdminMode ? "bg-[#1a1a1a] text-[#F8B56B]" : "bg-phx-paper text-phx-ink") : "",
        )}
        // The panel reads this to tell "a press on my own button" from "a press outside me".
        data-desk-calendar-trigger=""
        onClick={() => {
          if (open) close();
          else setOpenedByHand(true);
        }}
        onFocus={() => preloadPanel(loadCalendarPanel)}
        onPointerEnter={() => preloadPanel(loadCalendarPanel)}
        title={pinned ? "Calendar (pinned open)" : "Calendar"}
        type="button"
      >
        <CalendarDays className="h-[18px] w-[18px]" />
      </button>
      {open ? <CalendarPanel isAdminMode={isAdminMode} onClose={close} onTogglePin={togglePin} pinned={pinned} /> : null}
    </>
  );
}
