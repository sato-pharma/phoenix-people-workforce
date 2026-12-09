"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, GripVertical, Pin, X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  buildDeskCalendarDays,
  DESK_CALENDAR_WEEKDAYS,
  deskCalendarLongDate,
  deskCalendarMonthOf,
  deskCalendarMonthTitle,
  deskCalendarTodayIso,
  shiftDeskCalendarMonth,
  type DeskCalendarMonth,
} from "@/lib/desk-calendar/month-grid";
import { cn } from "@/lib/utils";

/**
 * The topbar desk calendar's panel: one month's page, in the calculator's skin, beside it.
 * Loaded the first time the calendar is opened, never with the page (calendar-widget.tsx holds
 * the button and the pin; lazy-topbar-panel.tsx says why).
 *
 * It floats the way the calculator does, for the same reasons: a PORTAL to `document.body`, so the
 * topbar's `backdrop-blur` cannot trap it, and NO backdrop element, so every pixel outside it is
 * still the page's.
 *
 * WHAT THE PIN CHANGES IS WHO MAY CLOSE IT.
 *  • Pinned: nothing listens on `document` at all. Only its own close button, or the topbar
 *    button, closes it — he can type, click and change page behind it for as long as he likes.
 *  • Unpinned: it is a popover. A press anywhere outside it closes it, and so does Escape. The
 *    press is only WATCHED, never stopped, so it still lands on whatever was under it.
 */

const PANEL_WIDTH = 288;
const PANEL_MARGIN = 12;
/** Enough of the panel to always stay grabbable, however the viewport is resized. */
const MIN_VISIBLE_HEIGHT = 48;
const POSITION_STORAGE_KEY = "phoenix.calendar.position";
/** How often an open calendar asks what today is, so one left pinned overnight turns the page. */
const TODAY_REFRESH_MS = 60_000;

type PanelPosition = { left: number; top: number };

function clampPosition(position: PanelPosition, height: number): PanelPosition {
  const maxLeft = Math.max(PANEL_MARGIN, window.innerWidth - PANEL_WIDTH - PANEL_MARGIN);
  const maxTop = Math.max(PANEL_MARGIN, window.innerHeight - Math.max(height, MIN_VISIBLE_HEIGHT) - PANEL_MARGIN);
  return {
    left: Math.min(Math.max(position.left, PANEL_MARGIN), maxLeft),
    top: Math.min(Math.max(position.top, PANEL_MARGIN), maxTop),
  };
}

/**
 * Where it lands the very first time: under the topbar, to the LEFT of where the calculator lands,
 * so the two open side by side. A screen too narrow for both gets the calculator's own corner.
 */
function defaultPosition(): PanelPosition {
  const besideCalculator = window.innerWidth - PANEL_WIDTH * 2 - 24 - PANEL_MARGIN;
  const left = besideCalculator >= PANEL_MARGIN ? besideCalculator : window.innerWidth - PANEL_WIDTH - 24;
  return clampPosition({ left, top: 96 }, 0);
}

function readStoredPosition(): PanelPosition | null {
  try {
    const raw = window.localStorage.getItem(POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { left, top } = parsed as { left?: unknown; top?: unknown };
    if (typeof left !== "number" || typeof top !== "number") return null;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return clampPosition({ left, top }, 0);
  } catch {
    // A blocked or full localStorage must never cost the owner his calendar.
    return null;
  }
}

export function CalendarPanel({
  isAdminMode,
  onClose,
  onTogglePin,
  pinned,
}: {
  isAdminMode: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  pinned: boolean;
}) {
  // All three are read once, when the panel mounts — in the browser, never during a server render
  // (it is loaded with `ssr: false`), so it cannot flash in the wrong corner or on the wrong day.
  const [position, setPosition] = useState<PanelPosition>(() => readStoredPosition() ?? defaultPosition());
  const [todayIso, setTodayIso] = useState(() => deskCalendarTodayIso());
  const [selectedIso, setSelectedIso] = useState(todayIso);
  const [page, setPage] = useState<DeskCalendarMonth>(() => deskCalendarMonthOf(todayIso) ?? { month: 1, year: 2026 });
  const [dragging, setDragging] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);
  /** Mirrors `position` so the drag handlers can persist it without a side effect in an updater. */
  const positionRef = useRef<PanelPosition>(position);

  const days = useMemo(() => buildDeskCalendarDays(page), [page]);

  // A calendar pinned open on Tuesday must not still say Tuesday on Wednesday.
  useEffect(() => {
    const timer = window.setInterval(() => setTodayIso(deskCalendarTodayIso()), TODAY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Keeps the panel reachable when the window is resized under it. The listener is on `window`,
  // fires only on resize, and touches nothing the page does.
  useEffect(() => {
    function handleResize() {
      const next = clampPosition(positionRef.current, panelRef.current?.offsetHeight ?? 0);
      positionRef.current = next;
      setPosition(next);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // THE POPOVER HALF, and only while unpinned. Capture phase, so a page control that stops its own
  // event still counts as a press outside; nothing is prevented or stopped here. A press on the
  // topbar button is left to that button — closing here first would have its click reopen it.
  useEffect(() => {
    if (pinned) return;
    function handlePress(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-desk-calendar-trigger]")) return;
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
  }, [onClose, pinned]);

  const persistPosition = useCallback((next: PanelPosition) => {
    try {
      window.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Not being able to remember where it sat is not worth an error.
    }
  }, []);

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
      panelRef.current?.offsetHeight ?? 0,
    );
    positionRef.current = next;
    setPosition(next);
  }, []);

  const handleDragEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOffsetRef.current) return;
    dragOffsetRef.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    persistPosition(positionRef.current);
  }, [persistPosition]);

  const showToday = useCallback(() => {
    const now = deskCalendarTodayIso();
    setTodayIso(now);
    setSelectedIso(now);
    const month = deskCalendarMonthOf(now);
    if (month) setPage(month);
  }, []);

  const tone = {
    bg: isAdminMode ? "bg-[#050505]" : "bg-white",
    border: isAdminMode ? "border-[#333333]" : "border-phx-line",
    day: isAdminMode ? "text-white hover:bg-[#1c1c1c]" : "text-phx-ink hover:bg-phx-paper",
    dayOutside: isAdminMode ? "text-[#5c5c5c] hover:bg-[#141414]" : "text-phx-ink-faint hover:bg-phx-paper",
    handle: isAdminMode ? "bg-[#0B0B0B]" : "bg-[#FCFDFE]",
    iconButton: isAdminMode ? "hover:bg-[#1a1a1a]" : "hover:bg-phx-paper",
    muted: isAdminMode ? "text-phx-ink-faint" : "text-phx-ink-soft",
    pinOn: isAdminMode ? "bg-[#181206] text-[#F8B56B]" : "bg-[#FFF7EE] text-phx-accent",
    selected: isAdminMode ? "border-[#F8B56B] text-[#F8B56B]" : "border-phx-accent text-phx-accent",
    title: isAdminMode ? "text-white" : "text-phx-ink",
    today: isAdminMode ? "bg-[#F8B56B] text-[#1a1200] hover:bg-[#ffc98c]" : "bg-phx-accent text-white hover:brightness-110",
  };

  const stepButtonClassName = cn("inline-flex h-7 w-7 shrink-0 items-center justify-center", tone.muted, tone.iconButton);

  return createPortal(
    <div
      aria-label="Calendar"
      className={cn(
        "fixed z-50 w-72 select-none overflow-hidden border shadow-[0_24px_60px_rgba(0,0,0,0.35)]",
        tone.border,
        tone.bg,
      )}
      ref={panelRef}
      role="dialog"
      style={{ left: position.left, top: position.top }}
    >
      {/* Drag handle. `touch-none` so a finger drag moves the panel instead of scrolling the page. */}
      <div
        className={cn(
          "flex touch-none items-center gap-1.5 border-b px-2 py-1.5",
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
        <p className={cn("text-[12px] font-black leading-none", tone.title)}>Calendar</p>
        <div className="ml-auto flex shrink-0 cursor-default items-center gap-1">
          <button
            aria-label={pinned ? "Unpin the calendar" : "Pin the calendar open"}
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
            aria-label="Close the calendar"
            className={cn("inline-flex h-6 w-6 items-center justify-center", tone.muted, tone.iconButton)}
            onClick={onClose}
            title="Close"
            type="button"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className={cn("flex items-center gap-0.5 border-b px-1.5 py-1.5", tone.border)}>
        <button
          aria-label="Previous year"
          className={stepButtonClassName}
          onClick={() => setPage((current) => shiftDeskCalendarMonth(current, -12))}
          title="Previous year"
          type="button"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
        <button
          aria-label="Previous month"
          className={stepButtonClassName}
          onClick={() => setPage((current) => shiftDeskCalendarMonth(current, -1))}
          title="Previous month"
          type="button"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p aria-live="polite" className={cn("min-w-0 flex-1 text-center text-[13px] font-black leading-none", tone.title)}>
          {deskCalendarMonthTitle(page)}
        </p>
        <button
          aria-label="Next month"
          className={stepButtonClassName}
          onClick={() => setPage((current) => shiftDeskCalendarMonth(current, 1))}
          title="Next month"
          type="button"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          aria-label="Next year"
          className={stepButtonClassName}
          onClick={() => setPage((current) => shiftDeskCalendarMonth(current, 12))}
          title="Next year"
          type="button"
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </div>

      <div className="px-2 pb-2 pt-1.5">
        <div className="grid grid-cols-7 gap-0.5">
          {DESK_CALENDAR_WEEKDAYS.map((weekday) => (
            <p className={cn("pb-1 text-center text-[10px] font-bold uppercase leading-none", tone.muted)} key={weekday}>
              {weekday}
            </p>
          ))}
          {days.map((cell) => {
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedIso;
            return (
              <button
                aria-current={isToday ? "date" : undefined}
                aria-label={deskCalendarLongDate(cell.iso)}
                aria-pressed={isSelected}
                className={cn(
                  "h-8 border text-[13px] leading-none transition",
                  isToday ? cn("font-black", tone.today) : cell.inMonth ? cn("font-semibold", tone.day) : tone.dayOutside,
                  isSelected && !isToday ? tone.selected : "border-transparent",
                )}
                key={cell.iso}
                onClick={() => {
                  setSelectedIso(cell.iso);
                  if (!cell.inMonth) {
                    const month = deskCalendarMonthOf(cell.iso);
                    if (month) setPage(month);
                  }
                }}
                type="button"
              >
                {cell.day}
              </button>
            );
          })}
        </div>

        <div className={cn("mt-1.5 flex items-center gap-2 border-t pt-1.5", tone.border)}>
          <p className={cn("min-w-0 flex-1 text-[11px] font-semibold leading-tight", tone.title)}>
            {deskCalendarLongDate(selectedIso)}
          </p>
          <button
            className={cn("shrink-0 text-[11px] font-bold leading-none underline-offset-2 hover:underline", isAdminMode ? "text-[#F8B56B]" : "text-phx-accent")}
            onClick={showToday}
            title={`Back to today, ${deskCalendarLongDate(todayIso)}`}
            type="button"
          >
            Today
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
