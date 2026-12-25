"use client";

/**
 * Phoenix CRM — "Does this customer receive here on other days too?": asked once, when a rep goes on or
 * saves with a single clinic day (owner, 25 Dec 2026: "Ask for other days").
 *
 * Reps saved the day they were standing there and nothing else, so doctors who receive all week read as
 * closed on every other planned day.
 *
 * 🔴 A TAP ON A DAY IS THE ANSWER: the day is on the place at once, with the hours he already typed, and
 * the box says what the place now holds. The first version had an "Add these days" button; a rep who
 * picked his days and pressed Save instead lost them, and one who used it saw nothing change, because
 * the list of days is a screen above on a phone (found on the preview, the same day).
 *
 * 🔴 A QUESTION, NEVER A REFUSAL (golden rule #1: easy and blind). One tap says the one day is right, a
 * second press of Next or Save goes on without an answer, and it never says why it asks.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { CrmButton, CrmNote } from "@/components/phoenix-crm/ui";
import {
  formatTimingWindow,
  PHOENIX_CRM_WEEKDAY_NAMES,
  PHOENIX_CRM_WEEKDAY_ORDER,
  PHOENIX_CRM_WEEKDAY_SHORT,
  receivesOnDay,
  soleReceivingDay,
  weekTimingsText,
  withDayToggled,
} from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";
import { cn } from "@/lib/utils";

/**
 * When the question is asked. `askFirst` is what Next and Save call before they go on: true once, the
 * first time there is a single clinic day, and never again on that form, answered or not.
 */
export function useOtherDaysQuestion(timings: ReadonlyArray<PhoenixCrmTiming>, alreadyAsked = false) {
  const [asked, setAsked] = useState(alreadyAsked);
  /** The one day he had when it was asked, whose hours the other days take. */
  const [askedDay, setAskedDay] = useState<number | null>(null);
  return {
    /** That day while the question stands; null before it, after it, and when he took the day itself off. */
    day: askedDay !== null && receivesOnDay(timings, askedDay) ? askedDay : null,
    askFirst(): boolean {
      const day = asked ? null : soleReceivingDay(timings);
      setAskedDay(day);
      if (day === null) return false;
      setAsked(true);
      return true;
    },
    /** A new customer on the same form is asked afresh. */
    reset() {
      setAsked(false);
      setAskedDay(null);
    },
  };
}

export function OtherDaysQuestion({
  className,
  day,
  disabled = false,
  onChange,
  onNo,
  timings,
}: {
  className?: string;
  day: number;
  disabled?: boolean;
  /** The place's hours with the tapped day on, or off again. */
  onChange: (timings: PhoenixCrmTiming[]) => void;
  /** "No, only Saturday": the form goes on to what he pressed. */
  onNo: () => void;
  timings: ReadonlyArray<PhoenixCrmTiming>;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  /** Where the box stood on the screen when he tapped a day. */
  const tappedTop = useRef<number | null>(null);
  const dayName = PHOENIX_CRM_WEEKDAY_NAMES[day];
  const hours = timings
    .filter((timing) => timing.season === "normal" && timing.weekday === day)
    .map((timing) => formatTimingWindow(timing))
    .join(", ");
  const onlyThatDay = soleReceivingDay(timings) === day;

  // It opens where Next was, which on a phone is the foot of the screen.
  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "center" });
  }, []);

  // A day added is a row more in the list above, which pushed the box 63px down under his thumb and put
  // his next tap on another day. The page moves with it instead, before anything is painted.
  useLayoutEffect(() => {
    const before = tappedTop.current;
    tappedTop.current = null;
    if (before === null || !boxRef.current) return;
    const moved = boxRef.current.getBoundingClientRect().top - before;
    if (moved !== 0) window.scrollBy({ top: moved, behavior: "instant" });
  }, [timings]);

  function tapDay(weekday: number) {
    tappedTop.current = boxRef.current?.getBoundingClientRect().top ?? null;
    onChange(withDayToggled(timings, day, weekday));
  }

  return (
    <div className={className} ref={boxRef}>
      <CrmNote title="Does this customer receive here on other days too?" tone="info">
        <p>
          Tap each day. It takes the {dayName} hours, {hours}. You can change any hour above.
        </p>
        <div aria-label="Other days" className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group">
          {PHOENIX_CRM_WEEKDAY_ORDER.filter((weekday) => weekday !== day).map((weekday) => {
            const selected = receivesOnDay(timings, weekday);
            return (
              <button
                aria-label={PHOENIX_CRM_WEEKDAY_NAMES[weekday]}
                aria-pressed={selected}
                className={cn(
                  "min-h-10 rounded-none border px-1 text-sm font-black transition",
                  selected ? "border-orange-500 bg-orange-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300",
                )}
                disabled={disabled}
                key={weekday}
                onClick={() => tapDay(weekday)}
                type="button"
              >
                {PHOENIX_CRM_WEEKDAY_SHORT[weekday]}
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="mt-3">
          {onlyThatDay ? (
            <CrmButton className="w-full sm:w-auto" disabled={disabled} onClick={onNo}>
              No, only {dayName}
            </CrmButton>
          ) : (
            <div className="font-bold">
              <p>Receives</p>
              {/* A line a day: on a phone the days run on, and a time broken across two lines is misread. */}
              {weekTimingsText([...timings], false)
                .split(" · ")
                .map((line) => (
                  <p key={line}>{line}</p>
                ))}
            </div>
          )}
        </div>
      </CrmNote>
    </div>
  );
}
