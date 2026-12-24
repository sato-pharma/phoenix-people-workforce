"use client";

import { GripVertical, Pin, X } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

/**
 * The floating frame every pinnable desk tool sits in — the calendar, the notes pad and the
 * employee quick card: a header to drag it by, the pin, the close button, and the rules below.
 * Imported only by the panel bodies, so it travels with them and never with the page.
 *
 * It floats the way the calculator does, for the same reasons: a PORTAL to `document.body`, so the
 * topbar's `backdrop-blur` cannot trap it, and NO backdrop element, so every pixel outside it is
 * still the page's.
 *
 * WHAT THE PIN CHANGES IS WHO MAY CLOSE IT.
 *  • Pinned: nothing listens on `document` at all. Only its own close button, or its topbar
 *    button, closes it — he can type, click and change page behind it for as long as he likes.
 *  • Unpinned: it is a popover. A press anywhere outside it closes it, and so does Escape. The
 *    press is only WATCHED, never stopped, so it still lands on whatever was under it.
 *
 * Each tool remembers where it was left under its own key, `phoenix.<tool>.position`, and lands
 * the first time in its own SLOT: slot 0 is the calculator's corner, and each slot after it sits
 * one panel further left, so the tools open side by side instead of on top of each other.
 */

const PANEL_MARGIN = 12;
/** The gap between two panels opened side by side, and between the last one and the screen's edge. */
const PANEL_GAP = 12;
const RIGHT_INSET = 24;
const DEFAULT_TOP = 96;
/** Enough of the panel to always stay grabbable, however the viewport is resized. */
const MIN_VISIBLE_HEIGHT = 48;

type PanelPosition = { left: number; top: number };

function clampPosition(position: PanelPosition, width: number, height: number): PanelPosition {
  const maxLeft = Math.max(PANEL_MARGIN, window.innerWidth - width - PANEL_MARGIN);
  const maxTop = Math.max(PANEL_MARGIN, window.innerHeight - Math.max(height, MIN_VISIBLE_HEIGHT) - PANEL_MARGIN);
  return {
    left: Math.min(Math.max(position.left, PANEL_MARGIN), maxLeft),
    top: Math.min(Math.max(position.top, PANEL_MARGIN), maxTop),
  };
}

/**
 * Where it lands the very first time: under the topbar, `slot` panels to the LEFT of where the
 * calculator lands. A screen too narrow for that gets the calculator's own corner.
 */
function defaultPosition(slot: number, width: number): PanelPosition {
  const slotted = window.innerWidth - RIGHT_INSET - width * (slot + 1) - PANEL_GAP * slot;
  const left = slotted >= PANEL_MARGIN ? slotted : window.innerWidth - width - RIGHT_INSET;
  return clampPosition({ left, top: DEFAULT_TOP }, width, 0);
}

function readStoredPosition(storageKey: string, width: number): PanelPosition | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { left, top } = parsed as { left?: unknown; top?: unknown };
    if (typeof left !== "number" || typeof top !== "number") return null;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return clampPosition({ left, top }, width, 0);
  } catch {
    // A blocked or full localStorage must never cost the owner his tool.
    return null;
  }
}

/** The calculator's skin, in both the admin chrome's dark and the portal's light. */
export function deskPanelTone(isAdminMode: boolean) {
  return {
    accentText: isAdminMode ? "text-[#F8B56B]" : "text-phx-accent",
    bg: isAdminMode ? "bg-[#050505]" : "bg-white",
    border: isAdminMode ? "border-[#333333]" : "border-phx-line",
    /** Laid over the field token through cn(), so the field keeps its geometry on the dark ground. */
    field: isAdminMode
      ? "h-8 border-[#333333] bg-[#0B0B0B] px-2 text-[13px] text-white [color-scheme:dark] focus:border-phx-accent"
      : "h-8 border-phx-line bg-white px-2 text-[13px] text-phx-ink focus:border-phx-accent-line",
    handle: isAdminMode ? "bg-[#0B0B0B]" : "bg-[#FCFDFE]",
    iconButton: isAdminMode ? "hover:bg-[#1a1a1a]" : "hover:bg-phx-paper",
    label: cn("mb-1 block text-[10px] font-bold uppercase leading-none tracking-[0.08em]", isAdminMode ? "text-[color:var(--phx-pale-on-dark)]" : "text-phx-ink-soft"),
    muted: isAdminMode ? "text-[color:var(--phx-pale-on-dark)]" : "text-phx-ink-soft",
    pinOn: isAdminMode ? "bg-[#181206] text-[#F8B56B]" : "bg-[#FFF7EE] text-phx-accent",
    segmentOff: isAdminMode ? "text-[#D4DDE8] hover:bg-[#141414]" : "text-phx-ink-soft hover:bg-phx-paper",
    segmentOn: isAdminMode ? "bg-[#F8B56B] text-[#1a1200]" : "bg-orange-600 text-white",
    /** The textarea's ground, laid over its token the same way, at the token's free height. */
    textarea: isAdminMode
      ? "border-[#333333] bg-[#0B0B0B] px-2 text-[13px] text-white focus:border-phx-accent"
      : "border-phx-line bg-white px-2 text-[13px] text-phx-ink focus:border-phx-accent-line",
    title: isAdminMode ? "text-white" : "text-phx-ink",
  };
}

export function DeskPanelFrame({
  children,
  isAdminMode,
  label,
  onClose,
  onTogglePin,
  pinned,
  slot,
  tool,
  width = 288,
}: {
  children: ReactNode;
  isAdminMode: boolean;
  /** "Calendar", "Notes", "Employee card": the header, and what a screen reader calls it. */
  label: string;
  onClose: () => void;
  onTogglePin: () => void;
  pinned: boolean;
  /** Where it first lands: 0 is the calculator's corner, each step one panel further left. */
  slot: number;
  /** Names its storage keys and its topbar button's `data-desk-tool-trigger`. */
  tool: string;
  width?: number;
}) {
  const POSITION_STORAGE_KEY = `phoenix.${tool}.position`;
  // Read once, when the panel mounts — in the browser, never during a server render (every body is
  // loaded with `ssr: false`), so it cannot flash in the wrong corner.
  const [position, setPosition] = useState<PanelPosition>(
    () => readStoredPosition(POSITION_STORAGE_KEY, width) ?? defaultPosition(slot, width),
  );
  const [dragging, setDragging] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);
  /** Mirrors `position` so the drag handlers can persist it without a side effect in an updater. */
  const positionRef = useRef<PanelPosition>(position);

  // Keeps the panel reachable when the window is resized under it. The listener is on `window`,
  // fires only on resize, and touches nothing the page does.
  useEffect(() => {
    function handleResize() {
      const next = clampPosition(positionRef.current, width, panelRef.current?.offsetHeight ?? 0);
      positionRef.current = next;
      setPosition(next);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [width]);

  // THE POPOVER HALF, and only while unpinned. Capture phase, so a page control that stops its own
  // event still counts as a press outside; nothing is prevented or stopped here. A press on this
  // tool's own topbar button is left to that button — closing here first would have its click
  // reopen it.
  useEffect(() => {
    if (pinned) return;
    function handlePress(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(`[data-desk-tool-trigger="${tool}"]`)) return;
      onClose();
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("pointerdown", handlePress, true);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePress, true);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose, pinned, tool]);

  const persistPosition = useCallback((next: PanelPosition) => {
    try {
      window.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Not being able to remember where it sat is not worth an error.
    }
  }, [POSITION_STORAGE_KEY]);

  const handleDragStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // The pin and close buttons live INSIDE this header, and pointer capture would hand their
    // click to the header instead — the calculator's header buttons were dead to a real mouse for
    // exactly this reason (calculator-panel.tsx, 2026-08-29).
    if ((event.target as HTMLElement | null)?.closest("button")) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffsetRef.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
  }, []);

  const handleDragMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const offset = dragOffsetRef.current;
    if (!offset) return;
    event.preventDefault();
    const next = clampPosition(
      { left: event.clientX - offset.x, top: event.clientY - offset.y },
      width,
      panelRef.current?.offsetHeight ?? 0,
    );
    positionRef.current = next;
    setPosition(next);
  }, [width]);

  const handleDragEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    persistPosition(positionRef.current);
  }, [persistPosition]);

  const tone = deskPanelTone(isAdminMode);
  const lowerLabel = label.toLowerCase();

  return createPortal(
    <div
      aria-label={label}
      className={cn("fixed z-50 flex max-h-[calc(100vh-24px)] flex-col overflow-hidden border shadow-[0_24px_60px_rgba(0,0,0,0.35)]", tone.border, tone.bg)}
      ref={panelRef}
      role="dialog"
      style={{ left: position.left, top: position.top, width }}
    >
      {/* Drag handle. `touch-none` so a finger drag moves the panel instead of scrolling the page. */}
      <div
        className={cn(
          "flex shrink-0 touch-none select-none items-center gap-1.5 border-b px-2 py-1.5",
          tone.border,
          tone.handle,
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        onPointerCancel={handleDragEnd}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
      >
        <GripVertical className={cn("h-4 w-4 shrink-0", tone.muted)} />
        <p className={cn("text-[12px] font-black leading-none", tone.title)}>{label}</p>
        <div className="ml-auto flex shrink-0 cursor-default items-center gap-1">
          <button
            aria-label={pinned ? `Unpin the ${lowerLabel}` : `Pin the ${lowerLabel} open`}
            aria-pressed={pinned}
            className={cn(
              "inline-flex h-6 items-center justify-center gap-1 px-1.5 text-[10px] font-bold leading-none",
              pinned ? tone.pinOn : cn(tone.muted, tone.iconButton),
            )}
            onClick={onTogglePin}
            title={pinned ? "Pinned: it stays open on every page. Click to unpin." : "Pin it open, so it stays on every page"}
            type="button"
          >
            <Pin className="h-3.5 w-3.5" />
            {pinned ? "Pinned" : "Pin"}
          </button>
          <button
            aria-label={`Close the ${lowerLabel}`}
            className={cn("inline-flex h-6 w-6 items-center justify-center", tone.muted, tone.iconButton)}
            onClick={onClose}
            title="Close"
            type="button"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>,
    document.body,
  );
}
