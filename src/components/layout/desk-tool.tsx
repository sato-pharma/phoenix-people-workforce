"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { TopbarPanelLoadFailed } from "@/components/layout/lazy-topbar-panel";
import { cn } from "@/lib/utils";

/**
 * THE PIN, shared by every pinnable desk tool in the admin topbar — the calendar, the notes pad and
 * the employee quick card (owner, 9 Dec 2026: "a calendar that can be pinned opened", then the
 * other two, each to open and pin the same way).
 *
 * PINNED means it stays open: through a click anywhere else, through a change of page, and
 * through a reload or a new tab, because the pin is kept in this browser's localStorage and read
 * back here. Unpinned it is an ordinary popover — a press outside it, or Escape, closes it.
 *
 * The pin lives with the BUTTON, not the panel, because it has to be known before the panel's code
 * has been fetched: a pinned tool opens with the page, and that is what asks for the panel.
 * Each tool keeps its own key — `phoenix.<tool>.pinned` — so pinning one never opens another.
 */

export type DeskPin = {
  read: () => boolean;
  subscribe: (onChange: () => void) => () => void;
  write: (next: boolean) => void;
};

export function createDeskPin(tool: string): DeskPin {
  const PIN_STORAGE_KEY = `phoenix.${tool}.pinned`;
  /** `storage` fires in every OTHER tab; this tells the tab that made the change. */
  const PIN_CHANGED_EVENT = `phoenix:${tool}-pinned`;
  /** The pin when localStorage refuses the write (private mode): it holds for this page, at least. */
  let pinnedWithoutStorage: boolean | null = null;

  function read(): boolean {
    if (pinnedWithoutStorage !== null) return pinnedWithoutStorage;
    try {
      return window.localStorage.getItem(PIN_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function write(next: boolean): void {
    try {
      if (next) window.localStorage.setItem(PIN_STORAGE_KEY, "1");
      else window.localStorage.removeItem(PIN_STORAGE_KEY);
      pinnedWithoutStorage = null;
    } catch {
      pinnedWithoutStorage = next;
    }
    window.dispatchEvent(new Event(PIN_CHANGED_EVENT));
  }

  function subscribe(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    window.addEventListener(PIN_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(PIN_CHANGED_EVENT, onChange);
    };
  }

  return { read, subscribe, write };
}

/** The server cannot know the pin, so the page always arrives closed and opens on hydrate. */
function pinnedOnServer(): boolean {
  return false;
}

/** Open, pinned, and the three things the button and the panel can do about it. */
export function useDeskTool(pin: DeskPin) {
  const pinned = useSyncExternalStore(pin.subscribe, pin.read, pinnedOnServer);
  const [openedByHand, setOpenedByHand] = useState(false);
  const open = pinned || openedByHand;

  // Closing it is closing it: a pinned tool that came straight back would be a trap.
  const close = useCallback(() => {
    setOpenedByHand(false);
    if (pin.read()) pin.write(false);
  }, [pin]);

  // Taking the pin out leaves the tool where it is, as the ordinary popover it now is.
  const togglePin = useCallback(() => {
    const next = !pin.read();
    if (!next) setOpenedByHand(true);
    pin.write(next);
  }, [pin]);

  const openByHand = useCallback(() => setOpenedByHand(true), []);

  return { close, open, openByHand, pinned, togglePin };
}

/** What every desk tool's panel is handed by its button. */
export type DeskToolPanelProps = {
  isAdminMode: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  pinned: boolean;
};

/** A failed load (a tab left open across a deploy) shows where the panel would have, never as a page error. */
export function DeskToolLoadFailed({ isAdminMode, label }: { isAdminMode: boolean; label: string }) {
  return createPortal(
    <div
      aria-label={label}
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

/** The topbar button's skin, the calculator's own: pressed while its panel is open. */
export function deskToolButtonClassName(isAdminMode: boolean, open: boolean): string {
  return cn(
    "relative h-9 w-9 items-center justify-center",
    isAdminMode
      ? "text-[#D4DDE8] hover:bg-[#1a1a1a] hover:text-[#F8B56B]"
      : "text-phx-ink-soft hover:bg-phx-paper hover:text-phx-ink",
    open ? (isAdminMode ? "bg-[#1a1a1a] text-[#F8B56B]" : "bg-phx-paper text-phx-ink") : "",
  );
}
