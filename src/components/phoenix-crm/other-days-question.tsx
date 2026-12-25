"use client";

/**
 * Phoenix CRM — "Does this customer receive on other days too?": asked once, when a rep goes on or saves
 * with a single clinic day (owner, 25 Dec 2026: "Ask for other days").
 *
 * Reps saved the day they were standing there and nothing else, so doctors who receive all week read as
 * closed on every other planned day. The hours he typed are offered on the days he picks: nothing is
 * typed twice.
 *
 * 🔴 A QUESTION, NEVER A REFUSAL (golden rule #1: easy and blind). One tap says the one day is right, a
 * second press of Next or Save goes on without an answer, and it never says why it asks.
 */

import { useEffect, useRef, useState } from "react";

import { CrmButton, CrmNote } from "@/components/phoenix-crm/ui";
import {
  formatTimingWindow,
  PHOENIX_CRM_WEEKDAY_NAMES,
  PHOENIX_CRM_WEEKDAY_ORDER,
  PHOENIX_CRM_WEEKDAY_SHORT,
  soleReceivingDay,
  withSameHoursOn,
} from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";
import { cn } from "@/lib/utils";

/**
 * When the question is asked. `askFirst` is what Next and Save call before they go on: true once, the
 * first time there is a single clinic day, and never again on that form, answered or not.
 */
export function useOtherDaysQuestion(timings: ReadonlyArray<PhoenixCrmTiming>, alreadyAsked = false) {
  const [asked, setAsked] = useState(alreadyAsked);
  const [open, setOpen] = useState(false);
  const day = soleReceivingDay(timings);
  // Another day added, here or in the editor above, is the answer: taking it off again never reopens this.
  if (open && day === null) setOpen(false);
  return {
    /** The one day he has, while the question stands; null the moment he adds another. */
    day: open ? day : null,
    askFirst(): boolean {
      if (asked || day === null) {
        setOpen(false);
        return false;
      }
      setAsked(true);
      setOpen(true);
      return true;
    },
    /** A new customer on the same form is asked afresh. */
    reset() {
      setAsked(false);
      setOpen(false);
    },
  };
}

export function OtherDaysQuestion({
  className,
  day,
  disabled = false,
  onAdd,
  onNo,
  timings,
}: {
  className?: string;
  day: number;
  disabled?: boolean;
  /** The timings with the days he picked added on the same hours; he stays on the form to see them. */
  onAdd: (timings: PhoenixCrmTiming[]) => void;
  /** "No, only Saturday": the form goes on to what he pressed. */
  onNo: () => void;
  timings: ReadonlyArray<PhoenixCrmTiming>;
}) {
  const [days, setDays] = useState<number[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const dayName = PHOENIX_CRM_WEEKDAY_NAMES[day];
  const hours = timings
    .filter((timing) => timing.season === "normal" && timing.weekday === day)
    .map((timing) => formatTimingWindow(timing))
    .join(", ");

  // It opens where Next was, which on a phone is the foot of the screen.
  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "center" });
  }, []);

  function toggle(weekday: number) {
    setDays((current) => (current.includes(weekday) ? current.filter((entry) => entry !== weekday) : [...current, weekday]));
  }

  return (
    <div className={className} ref={boxRef}>
      <CrmNote title="Does this customer receive here on other days too?" tone="info">
        <p>
          Tap the days to add them with the {dayName} hours, {hours}. You can still change the hours above.
        </p>
        <div aria-label="Other days" className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group">
          {PHOENIX_CRM_WEEKDAY_ORDER.filter((weekday) => weekday !== day).map((weekday) => {
            const selected = days.includes(weekday);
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
                onClick={() => toggle(weekday)}
                type="button"
              >
                {PHOENIX_CRM_WEEKDAY_SHORT[weekday]}
              </button>
            );
          })}
        </div>
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          <CrmButton disabled={disabled || days.length === 0} onClick={() => onAdd(withSameHoursOn(timings, day, days))} variant="primary">
            Add these days
          </CrmButton>
          <CrmButton disabled={disabled} onClick={onNo}>
            No, only {dayName}
          </CrmButton>
        </div>
      </CrmNote>
    </div>
  );
}
