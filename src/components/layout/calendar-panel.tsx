"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { DeskAddDays, DeskCountDays } from "@/components/layout/desk-date-tools";
import { DeskPanelFrame, deskPanelTone } from "@/components/layout/desk-panel-frame";
import type { DeskToolPanelProps } from "@/components/layout/desk-tool";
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
import type { DeskWeekend } from "@/lib/desk-calendar/working-days";
import { cn } from "@/lib/utils";

/**
 * The topbar desk calendar's panel: one month's page, in the calculator's skin, beside it — and,
 * on two more tabs, the day counter and the date adder (owner, 9 Dec 2026). Loaded the first time
 * the calendar is opened, never with the page (calendar-widget.tsx holds the button and the pin;
 * lazy-topbar-panel.tsx says why).
 *
 * The frame it sits in — the drag, the pin, who may close it, where it is remembered — is
 * desk-panel-frame.tsx, shared with the notes pad and the employee quick card. The calendar takes
 * slot 1, one panel to the left of the calculator, and keeps its place under
 * `phoenix.calendar.position`, the key it has used since it shipped.
 */

/** How often an open calendar asks what today is, so one left pinned overnight turns the page. */
const TODAY_REFRESH_MS = 60_000;
const WEEKEND_STORAGE_KEY = "phoenix.calendar.weekend";

type CalendarTab = "month" | "count" | "add";

const TABS: ReadonlyArray<{ label: string; value: CalendarTab }> = [
  { label: "Month", value: "month" },
  { label: "Count days", value: "count" },
  { label: "Add days", value: "add" },
];

function readWeekend(): DeskWeekend {
  try {
    return window.localStorage.getItem(WEEKEND_STORAGE_KEY) === "friday-saturday" ? "friday-saturday" : "friday";
  } catch {
    return "friday";
  }
}

export function CalendarPanel({ isAdminMode, onClose, onTogglePin, pinned }: DeskToolPanelProps) {
  // Read once, when the panel mounts — in the browser, never during a server render (it is loaded
  // with `ssr: false`), so it cannot open on the wrong day.
  const [todayIso, setTodayIso] = useState(() => deskCalendarTodayIso());
  const [selectedIso, setSelectedIso] = useState(todayIso);
  const [page, setPage] = useState<DeskCalendarMonth>(() => deskCalendarMonthOf(todayIso) ?? { month: 1, year: 2026 });
  const [tab, setTab] = useState<CalendarTab>("month");
  const [weekend, setWeekendState] = useState<DeskWeekend>(readWeekend);

  const days = useMemo(() => buildDeskCalendarDays(page), [page]);

  // A calendar pinned open on Tuesday must not still say Tuesday on Wednesday.
  useEffect(() => {
    const timer = window.setInterval(() => setTodayIso(deskCalendarTodayIso()), TODAY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const setWeekend = useCallback((next: DeskWeekend) => {
    setWeekendState(next);
    try {
      window.localStorage.setItem(WEEKEND_STORAGE_KEY, next);
    } catch {
      // The choice still holds while the panel is open.
    }
  }, []);

  const showToday = useCallback(() => {
    const now = deskCalendarTodayIso();
    setTodayIso(now);
    setSelectedIso(now);
    const month = deskCalendarMonthOf(now);
    if (month) setPage(month);
  }, []);

  const tone = {
    ...deskPanelTone(isAdminMode),
    day: isAdminMode ? "text-white hover:bg-[#1c1c1c]" : "text-phx-ink hover:bg-phx-paper",
    dayOutside: isAdminMode ? "text-[#5c5c5c] hover:bg-[#141414]" : "text-phx-ink-faint hover:bg-phx-paper",
    selected: isAdminMode ? "border-[#F8B56B] text-[#F8B56B]" : "border-phx-accent text-phx-accent",
    tabOff: isAdminMode ? "text-[#D4DDE8] hover:bg-[#141414]" : "text-phx-ink-soft hover:bg-phx-paper",
    tabOn: isAdminMode ? "border-b-[#F8B56B] text-[#F8B56B]" : "border-b-phx-accent text-phx-accent",
    today: isAdminMode ? "bg-[#F8B56B] text-[#1a1200] hover:bg-[#ffc98c]" : "bg-phx-accent text-white hover:brightness-110",
  };

  const stepButtonClassName = cn("inline-flex h-7 w-7 shrink-0 items-center justify-center", tone.muted, tone.iconButton);

  return (
    <DeskPanelFrame
      isAdminMode={isAdminMode}
      label="Calendar"
      onClose={onClose}
      onTogglePin={onTogglePin}
      pinned={pinned}
      slot={1}
      tool="calendar"
    >
      <div aria-label="Calendar tools" className={cn("grid grid-cols-3 border-b", tone.border)} role="tablist">
        {TABS.map((option) => (
          <button
            aria-selected={tab === option.value}
            className={cn(
              "h-8 border-b-2 text-[11px] font-bold leading-none",
              tab === option.value ? tone.tabOn : cn("border-b-transparent", tone.tabOff),
            )}
            key={option.value}
            onClick={() => setTab(option.value)}
            role="tab"
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>

      {/* The three tabs stay mounted, so dates typed into one are still there after a look at another. */}
      <div hidden={tab !== "month"} role="tabpanel">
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

        <div className="select-none px-2 pb-2 pt-1.5">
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
              className={cn("shrink-0 text-[11px] font-bold leading-none underline-offset-2 hover:underline", tone.accentText)}
              onClick={showToday}
              title={`Back to today, ${deskCalendarLongDate(todayIso)}`}
              type="button"
            >
              Today
            </button>
          </div>
        </div>
      </div>

      <div hidden={tab !== "count"} role="tabpanel">
        <DeskCountDays active={tab === "count"} initialIso={todayIso} isAdminMode={isAdminMode} onWeekendChange={setWeekend} weekend={weekend} />
      </div>
      <div hidden={tab !== "add"} role="tabpanel">
        <DeskAddDays active={tab === "add"} initialIso={todayIso} isAdminMode={isAdminMode} onWeekendChange={setWeekend} weekend={weekend} />
      </div>
    </DeskPanelFrame>
  );
}
