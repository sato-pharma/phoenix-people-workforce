"use client";

import { CalendarDays } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect } from "react";

import {
  createDeskPin,
  DeskToolLoadFailed,
  deskToolButtonClassName,
  type DeskToolPanelProps,
  useDeskTool,
} from "@/components/layout/desk-tool";
import { preloadPanel, preloadWhenIdle } from "@/components/layout/lazy-topbar-panel";
import { cn } from "@/lib/utils";

/**
 * The topbar desk calendar's BUTTON, beside the calculator's, and the one thing the calculator has
 * no need of: THE PIN (desk-tool.tsx keeps it, for every pinnable desk tool). The panel itself —
 * the month page, the day counter, the date adder — is calendar-panel.tsx, loaded the first time
 * it is needed and never with the page (lazy-topbar-panel.tsx says why and how).
 */

const loadCalendarPanel = () => import("@/components/layout/calendar-panel");

/** `phoenix.calendar.pinned`: the key every pinned calendar since 9 Dec 2026 was saved under. */
const calendarPin = createDeskPin("calendar");

function CalendarLoadFailed({ isAdminMode }: DeskToolPanelProps) {
  return <DeskToolLoadFailed isAdminMode={isAdminMode} label="Calendar" />;
}

const CalendarPanel = dynamic<DeskToolPanelProps>(
  () =>
    loadCalendarPanel()
      .then((mod) => mod.CalendarPanel)
      .catch(() => CalendarLoadFailed),
  // Nothing while it loads: the button is already drawn pressed, and the idle preload means the
  // code is almost always there before the click.
  { loading: () => null, ssr: false },
);

export function CalendarWidget({ isAdminMode }: { isAdminMode: boolean }) {
  const { close, open, openByHand, pinned, togglePin } = useDeskTool(calendarPin);

  useEffect(() => preloadWhenIdle(loadCalendarPanel), []);

  return (
    <>
      <button
        aria-expanded={open}
        aria-label="Calendar"
        className={cn("inline-flex", deskToolButtonClassName(isAdminMode, open))}
        // The panel reads this to tell "a press on my own button" from "a press outside me".
        data-desk-tool-trigger="calendar"
        onClick={() => {
          if (open) close();
          else openByHand();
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
